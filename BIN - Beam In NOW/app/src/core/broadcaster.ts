// Broadcaster session: camera capture, the public announcement, and the tree
// coordinator that tells each viewer which peer to pull the stream from.

import type { AppConfig, VideoProfile } from './config';
import type { Identity } from './identity';
import { NostrClient } from './nostr';
import {
  ANNOUNCE_INTERVAL_MS,
  buildAnnouncement,
  randomStreamId,
  streamRef,
  type BroadcastType,
  type SignalMessage,
} from './protocol';
import { ChildServer } from './relay';
import { TreeCoordinator, type Assignment } from './tree';

export interface BroadcastSettings {
  title: string;
  summary: string;
  tags: string[];
  /** Fuzzed geohash, or null to stay off the map. */
  geohash: string | null;
  protectedMode: boolean;
  lowBandwidth: boolean;
  capacity: number;
  facingMode: 'user' | 'environment';
  type: BroadcastType;
}

export interface BroadcastEvents {
  onViewers?: (count: number) => void;
  onReactions?: (total: number) => void;
  onStatus?: (message: string) => void;
  onError?: (message: string) => void;
}

export async function captureCamera(profile: VideoProfile, facingMode: 'user' | 'environment'): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser cannot use the camera. Open the page over HTTPS in a current browser.');
  }
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: profile.width },
      height: { ideal: profile.height },
      frameRate: { ideal: profile.frameRate, max: profile.frameRate },
    },
    audio: { echoCancellation: true, noiseSuppression: true },
  });
}

export class BroadcastSession {
  readonly id = randomStreamId();
  readonly client: NostrClient;
  readonly ref: string;
  private readonly tree: TreeCoordinator;
  private readonly server: ChildServer;
  private readonly startedAt = Math.floor(Date.now() / 1000);
  private timers: ReturnType<typeof setInterval>[] = [];
  private stopSignals: (() => void) | null = null;
  private lastAnnouncedViewers = -1;
  private lastAnnouncedReactions = 0;
  private lastAnnounceAt = 0;
  private reactionTotal = 0;
  private wakeLock: WakeLockSentinel | null = null;
  private locationTimer: ReturnType<typeof setTimeout> | null = null;
  private ended = false;

  private peakViewers = 0;

  constructor(
    private readonly config: AppConfig,
    identity: Identity,
    public stream: MediaStream,
    private readonly settings: BroadcastSettings,
    iceServers: RTCIceServer[],
    private readonly events: BroadcastEvents = {},
  ) {
    this.client = new NostrClient(config.relays, identity);
    this.ref = streamRef(identity.pubkey, this.id);
    this.tree = new TreeCoordinator(identity.pubkey, settings.capacity, { maxDepth: config.maxTreeDepth });
    const profile = settings.lowBandwidth ? config.video.low : config.video.normal;
    this.server = new ChildServer(
      this.client,
      {
        streamRef: this.ref,
        iceServers,
        relayOnly: settings.protectedMode,
        capacity: settings.capacity,
        maxBitrate: profile.maxBitrate,
        maxFramerate: profile.frameRate,
      },
      () => this.syncRootChildren(),
    );
    this.server.setSource(stream);
  }

  get watchUrl(): string {
    const base = new URL('watch.html', document.baseURI);
    base.hash = `${this.client.pubkey}:${this.id}`;
    return base.toString();
  }

  get publicWatchUrl(): string {
    return `${this.config.publicUrl.replace(/\/$/, '')}/watch.html#${this.client.pubkey}:${this.id}`;
  }

  get viewerCount(): number {
    return this.tree.viewerCount;
  }

  get peak(): number {
    return this.peakViewers;
  }

  get startedAtSeconds(): number {
    return this.startedAt;
  }

  get reactions(): number {
    return this.reactionTotal;
  }

  /** Count reactions seen on the relays. The total goes out with the next announcement, so late viewers see it too. */
  addReactions(count: number): void {
    if (this.ended) return;
    this.reactionTotal += count;
    this.events.onReactions?.(this.reactionTotal);
  }

  /** Move the broadcast on the map, for example during a march. Republishes at most every 20 seconds. */
  updateLocation(geohash: string | null): void {
    if (geohash === this.settings.geohash || this.ended) return;
    this.settings.geohash = geohash;
    const wait = Math.max(0, this.lastAnnounceAt + 20_000 - Date.now());
    if (this.locationTimer) clearTimeout(this.locationTimer);
    this.locationTimer = setTimeout(() => void this.announce('live').catch(() => {}), wait);
  }

  /** Switch camera while live. Children receive the new tracks without reconnecting. */
  replaceSource(stream: MediaStream): void {
    const old = this.stream;
    this.stream = stream;
    this.server.setSource(stream);
    for (const track of old.getTracks()) if (!stream.getTracks().includes(track)) track.stop();
  }

  async start(): Promise<void> {
    this.stopSignals = this.client.onSignal((from, msg) => void this.handleSignal(from, msg));
    await this.announce('live');
    this.timers.push(setInterval(() => void this.announce('live'), ANNOUNCE_INTERVAL_MS));
    this.timers.push(setInterval(() => this.maintain(), 5000));
    await this.keepScreenOn();
    this.events.onStatus?.('Live. Viewers can find you on the map.');
  }

  /** Stop the broadcast and tell the network it ended. */
  async stop(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    if (this.locationTimer) clearTimeout(this.locationTimer);
    this.stopSignals?.();
    try {
      await this.announce('ended');
    } catch {
      // Viewers also treat a silent broadcaster as ended after a few minutes.
    }
    this.server.closeAll();
    for (const track of this.stream.getTracks()) track.stop();
    this.client.close();
    await this.wakeLock?.release().catch(() => {});
  }

  private async announce(status: 'live' | 'ended'): Promise<void> {
    const viewers = this.tree.viewerCount;
    await this.client.publish(
      buildAnnouncement({
        id: this.id,
        title: this.settings.title,
        summary: this.settings.summary,
        status,
        startedAt: this.startedAt,
        geohash: this.settings.geohash,
        tags: this.settings.tags,
        viewers,
        protectedMode: this.settings.protectedMode,
        type: this.settings.type,
        reactions: this.reactionTotal,
        watchUrl: this.publicWatchUrl,
      }),
    );
    this.lastAnnouncedViewers = viewers;
    this.lastAnnouncedReactions = this.reactionTotal;
    this.lastAnnounceAt = Date.now();
  }

  private async handleSignal(from: string, msg: SignalMessage): Promise<void> {
    if (msg.s !== this.ref || this.ended) return;
    switch (msg.t) {
      case 'join':
        await this.place(from, this.tree.join(from, msg.cap));
        break;
      case 'orphan':
        if (msg.lost === this.client.pubkey) this.server.remove(from);
        await this.place(from, this.tree.has(from) ? this.tree.orphan(from, msg.lost) : this.tree.join(from, 0));
        break;
      case 'report':
        this.tree.report(from, { parent: msg.parent, children: msg.children, capacity: msg.cap });
        break;
      case 'leave':
        this.tree.leave(from);
        this.server.remove(from);
        break;
      case 'answer':
        await this.server.answer(from, msg.sdp);
        break;
      default:
        break;
    }
    this.peakViewers = Math.max(this.peakViewers, this.tree.viewerCount);
    this.events.onViewers?.(this.tree.viewerCount);
  }

  private async place(child: string, assignment: Assignment | null): Promise<void> {
    if (!assignment) {
      await this.client.sendSignal(child, { t: 'full', s: this.ref, retryMs: 15_000 });
      return;
    }
    await this.client.sendSignal(child, { t: 'assign', s: this.ref, parent: assignment.parent, depth: assignment.depth });
    if (assignment.parent === this.client.pubkey) {
      await this.server.adopt(child);
    } else {
      await this.client.sendSignal(assignment.parent, { t: 'adopt', s: this.ref, child });
    }
  }

  /** The broadcaster is a tree node too. Its own report keeps the coordinator honest. */
  private syncRootChildren(): void {
    this.tree.report(this.client.pubkey, { parent: null, children: this.server.ids, capacity: this.server.capacity });
  }

  private maintain(): void {
    for (const id of this.tree.prune()) this.server.remove(id);
    this.events.onViewers?.(this.tree.viewerCount);
    const changed = this.tree.viewerCount !== this.lastAnnouncedViewers || this.reactionTotal !== this.lastAnnouncedReactions;
    // Refresh the public counts at most every 15 seconds.
    if (changed && Date.now() - this.lastAnnounceAt > 15_000) {
      void this.announce('live').catch(() => {});
    }
  }

  private async keepScreenOn(): Promise<void> {
    try {
      this.wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      this.events.onStatus?.('Keep the screen on: the camera stops when the phone locks.');
    }
  }
}
