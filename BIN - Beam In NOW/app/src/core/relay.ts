// Serves the stream to child peers. The broadcaster and every relaying viewer
// use the same code, because both do the same job: forward what they have.

import type { NostrClient } from './nostr';
import { capVideoBitrate, createOfferWithCandidates, createPeer, watchFailure } from './peer';

export interface ChildServerOptions {
  streamRef: string;
  iceServers: RTCIceServer[];
  relayOnly: boolean;
  capacity: number;
  maxBitrate: number;
  maxFramerate?: number;
}

interface Child {
  pc: RTCPeerConnection;
  stopWatch: () => void;
}

export class ChildServer {
  private readonly children = new Map<string, Child>();
  private source: MediaStream | null = null;

  constructor(
    private readonly client: NostrClient,
    private opts: ChildServerOptions,
    private readonly onChange: () => void = () => {},
  ) {}

  get ids(): string[] {
    return [...this.children.keys()];
  }

  get capacity(): number {
    return this.opts.capacity;
  }

  setCapacity(capacity: number): void {
    this.opts = { ...this.opts, capacity: Math.max(0, capacity) };
  }

  /**
   * Swap the media feeding all children. `replaceTrack` needs no renegotiation,
   * so children keep their connection while this node changes parent.
   */
  setSource(stream: MediaStream | null): void {
    this.source = stream;
    for (const { pc } of this.children.values()) void this.attachTracks(pc);
  }

  async adopt(child: string): Promise<void> {
    if (this.children.has(child)) this.remove(child);
    if (this.children.size >= this.opts.capacity) {
      await this.client.sendSignal(child, { t: 'reject', s: this.opts.streamRef, reason: 'full' });
      return;
    }
    const pc = createPeer({ iceServers: this.opts.iceServers, relayOnly: this.opts.relayOnly });
    pc.addTransceiver('video', { direction: 'sendonly' });
    pc.addTransceiver('audio', { direction: 'sendonly' });
    await this.attachTracks(pc);
    const stopWatch = watchFailure(pc, () => this.remove(child));
    this.children.set(child, { pc, stopWatch });
    this.onChange();
    const sdp = await createOfferWithCandidates(pc);
    await this.client.sendSignal(child, { t: 'offer', s: this.opts.streamRef, sdp });
  }

  async answer(child: string, sdp: string): Promise<void> {
    const entry = this.children.get(child);
    if (!entry || entry.pc.signalingState !== 'have-local-offer') return;
    await entry.pc.setRemoteDescription({ type: 'answer', sdp });
    await capVideoBitrate(entry.pc, this.opts.maxBitrate, this.opts.maxFramerate);
  }

  remove(child: string): void {
    const entry = this.children.get(child);
    if (!entry) return;
    entry.stopWatch();
    entry.pc.close();
    this.children.delete(child);
    this.onChange();
  }

  closeAll(): void {
    for (const id of [...this.children.keys()]) this.remove(id);
  }

  peer(child: string): RTCPeerConnection | undefined {
    return this.children.get(child)?.pc;
  }

  private async attachTracks(pc: RTCPeerConnection): Promise<void> {
    for (const transceiver of pc.getTransceivers()) {
      const kind = transceiver.receiver.track.kind;
      const track = this.source?.getTracks().find((t) => t.kind === kind) ?? null;
      if (transceiver.sender.track !== track) {
        try {
          await transceiver.sender.replaceTrack(track);
        } catch {
          // The connection may be closing. The failure watcher cleans up.
        }
      }
    }
  }
}
