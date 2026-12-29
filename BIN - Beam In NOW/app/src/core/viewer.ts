// Viewer session: asks the broadcaster for a place in the tree, receives the
// stream from the assigned parent, and forwards it to its own children.

import type { AppConfig } from './config';
import type { Identity } from './identity';
import { NostrClient } from './nostr';
import { acceptOffer, createPeer, inboundVideoBytes, watchFailure } from './peer';
import { KIND_LIVE, parseAnnouncement, streamRef, type SignalMessage, type StreamInfo } from './protocol';
import { ChildServer } from './relay';

export interface ViewerSettings {
  /** Children this viewer may serve. 0 means watch only. */
  capacity: number;
  mobile: boolean;
  /** Relay-only ICE: hides this viewer's IP from its parent and children. */
  relayOnly: boolean;
}

export type ViewerState = 'joining' | 'waiting' | 'connecting' | 'playing' | 'reconnecting' | 'full' | 'ended';

export interface ViewerEvents {
  onStream?: (stream: MediaStream) => void;
  onState?: (state: ViewerState, detail?: string) => void;
  onInfo?: (info: StreamInfo) => void;
  onChildren?: (count: number) => void;
}

const REPORT_INTERVAL_MS = 10_000;
const ASSIGN_TIMEOUT_MS = 8000;
const OFFER_TIMEOUT_MS = 10_000;
const FREEZE_CHECK_MS = 3000;

export class ViewerSession {
  readonly client: NostrClient;
  readonly ref: string;
  private readonly server: ChildServer;
  private parent: string | null = null;
  private parentPc: RTCPeerConnection | null = null;
  private stopParentWatch: (() => void) | null = null;
  private connected = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private stopSignals: (() => void) | null = null;
  private infoSub: { close: () => void } | null = null;
  private readonly earlyOffers = new Map<string, { sdp: string; at: number }>();
  private lastBytes = -1;
  private frozenChecks = 0;
  private stopped = false;

  constructor(
    private readonly config: AppConfig,
    identity: Identity,
    readonly broadcaster: string,
    readonly streamId: string,
    private readonly settings: ViewerSettings,
    private readonly iceServers: RTCIceServer[],
    private readonly events: ViewerEvents = {},
  ) {
    this.client = new NostrClient(config.relays, identity);
    this.ref = streamRef(broadcaster, streamId);
    this.server = new ChildServer(
      this.client,
      {
        streamRef: this.ref,
        iceServers,
        relayOnly: settings.relayOnly,
        capacity: settings.capacity,
        maxBitrate: config.video.normal.maxBitrate,
      },
      () => {
        this.events.onChildren?.(this.server.ids.length);
        void this.report();
      },
    );
  }

  get childCount(): number {
    return this.server.ids.length;
  }

  get parentId(): string | null {
    return this.parent;
  }

  async start(): Promise<void> {
    this.stopSignals = this.client.onSignal((from, msg) => void this.handleSignal(from, msg));
    this.infoSub = this.client.subscribe(
      { kinds: [KIND_LIVE], authors: [this.broadcaster], '#d': [this.streamId] },
      (event) => {
        const info = parseAnnouncement(event);
        if (!info) return;
        this.events.onInfo?.(info);
        if (info.status === 'ended') this.end('The broadcaster ended this stream.');
      },
    );
    this.timers.push(setInterval(() => void this.report(), REPORT_INTERVAL_MS));
    this.timers.push(setInterval(() => void this.checkFrozen(), FREEZE_CHECK_MS));
    await this.join();
  }

  stop(): void {
    if (this.stopped) return;
    void this.client.sendSignal(this.broadcaster, { t: 'leave', s: this.ref }).catch(() => {});
    this.teardown();
  }

  private async join(): Promise<void> {
    this.setState('joining');
    await this.client.sendSignal(this.broadcaster, {
      t: 'join',
      s: this.ref,
      cap: this.settings.capacity,
      mobile: this.settings.mobile,
    });
    this.armTimer(ASSIGN_TIMEOUT_MS, () => void this.join());
  }

  private async handleSignal(from: string, msg: SignalMessage): Promise<void> {
    if (msg.s !== this.ref || this.stopped) return;
    const fromBroadcaster = from === this.broadcaster;
    switch (msg.t) {
      case 'assign':
        if (!fromBroadcaster) return;
        if (msg.parent === this.parent && this.connected) {
          this.clearTimer();
          return;
        }
        this.parent = msg.parent;
        this.setState('waiting');
        this.armTimer(OFFER_TIMEOUT_MS, () => void this.lostParent());
        {
          // Relays do not guarantee order, so the parent's offer may arrive first.
          const early = this.earlyOffers.get(msg.parent);
          this.earlyOffers.clear();
          if (early && Date.now() - early.at < OFFER_TIMEOUT_MS) await this.acceptParentOffer(early.sdp);
        }
        break;
      case 'full':
        if (!fromBroadcaster) return;
        this.setState('full', 'The stream has no free relay slots right now. Retrying.');
        this.armTimer(msg.retryMs, () => void this.join());
        break;
      case 'adopt':
        if (fromBroadcaster && this.connected) await this.server.adopt(msg.child);
        break;
      case 'offer':
        if (from === this.parent) await this.acceptParentOffer(msg.sdp);
        else if (this.earlyOffers.size < 4) this.earlyOffers.set(from, { sdp: msg.sdp, at: Date.now() });
        break;
      case 'answer':
        await this.server.answer(from, msg.sdp);
        break;
      case 'reject':
        if (from === this.parent) await this.lostParent();
        break;
      default:
        break;
    }
  }

  private async acceptParentOffer(sdp: string): Promise<void> {
    this.clearTimer();
    this.closeParent();
    this.setState('connecting');
    const pc = createPeer({ iceServers: this.iceServers, relayOnly: this.settings.relayOnly });
    this.parentPc = pc;
    const inbound = new MediaStream();
    pc.ontrack = (event) => {
      for (const t of inbound.getTracks()) if (t.kind === event.track.kind) inbound.removeTrack(t);
      inbound.addTrack(event.track);
      this.events.onStream?.(inbound);
      this.server.setSource(inbound);
    };
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'connected' && this.parentPc === pc) {
        this.connected = true;
        this.lastBytes = -1;
        this.frozenChecks = 0;
        this.setState('playing');
        void this.report();
      }
    });
    this.stopParentWatch = watchFailure(pc, () => {
      if (this.parentPc === pc) void this.lostParent();
    });
    const answer = await acceptOffer(pc, sdp);
    await this.client.sendSignal(this.parent!, { t: 'answer', s: this.ref, sdp: answer });
    this.armTimer(OFFER_TIMEOUT_MS + 5000, () => {
      if (!this.connected) void this.lostParent();
    });
  }

  /** Ask for a new parent. Children stay connected and get the new feed through `replaceTrack`. */
  private async lostParent(): Promise<void> {
    if (this.stopped) return;
    const lost = this.parent;
    this.closeParent();
    this.setState('reconnecting');
    if (!lost) {
      await this.join();
      return;
    }
    await this.client.sendSignal(this.broadcaster, { t: 'orphan', s: this.ref, lost });
    this.armTimer(ASSIGN_TIMEOUT_MS, () => void this.join());
  }

  private async report(): Promise<void> {
    if (this.stopped || !this.parent) return;
    await this.client
      .sendSignal(this.broadcaster, {
        t: 'report',
        s: this.ref,
        parent: this.connected ? this.parent : null,
        children: this.server.ids,
        cap: this.server.capacity,
      })
      .catch(() => {});
  }

  /** A parent can stay "connected" while sending nothing. Treat six silent seconds as a loss. */
  private async checkFrozen(): Promise<void> {
    if (!this.connected || !this.parentPc) return;
    const bytes = await inboundVideoBytes(this.parentPc);
    if (bytes === this.lastBytes) {
      if (++this.frozenChecks >= 2) await this.lostParent();
    } else {
      this.frozenChecks = 0;
      this.lastBytes = bytes;
    }
  }

  private closeParent(): void {
    this.connected = false;
    this.stopParentWatch?.();
    this.stopParentWatch = null;
    this.parentPc?.close();
    this.parentPc = null;
  }

  private end(detail: string): void {
    this.setState('ended', detail);
    this.teardown();
  }

  private teardown(): void {
    this.stopped = true;
    this.clearTimer();
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.stopSignals?.();
    this.infoSub?.close();
    this.server.closeAll();
    this.closeParent();
    this.client.close();
  }

  private setState(state: ViewerState, detail?: string): void {
    this.events.onState?.(state, detail);
  }

  private armTimer(ms: number, fn: () => void): void {
    this.clearTimer();
    this.pendingTimer = setTimeout(fn, ms);
  }

  private clearTimer(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
  }

  get relayCount(): number {
    return this.config.relays.length;
  }
}
