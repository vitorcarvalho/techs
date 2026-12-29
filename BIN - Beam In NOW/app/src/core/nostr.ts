// Nostr transport. Many independent relays carry discovery and signaling, so
// no single operator can switch the network off, and the app keeps working if
// some relays are blocked or down.

import { SimplePool } from 'nostr-tools/pool';
import { finalizeEvent } from 'nostr-tools/pure';
import * as nip44 from 'nostr-tools/nip44';
import type { Filter } from 'nostr-tools';
import type { Identity } from './identity';
import { KIND_SIGNAL, parseSignal, type EventTemplate, type SignalMessage, type SignedEvent } from './protocol';

export type SignalHandler = (from: string, message: SignalMessage) => void;

/** Signals older than this are replays or stale and are ignored. */
const SIGNAL_MAX_AGE_S = 60;

export class NostrClient {
  readonly pool: SimplePool;
  private readonly conversationKeys = new Map<string, Uint8Array>();
  private readonly seen = new Set<string>();
  private signalSub: { close: () => void } | null = null;
  private readonly signalHandlers = new Set<SignalHandler>();

  private readonly ownsPool: boolean;

  /** Pass `pool` to give a second key its own client over the same relay connections. */
  constructor(
    readonly relays: string[],
    readonly identity: Identity,
    pool?: SimplePool,
  ) {
    this.ownsPool = !pool;
    this.pool = pool ?? new SimplePool({ enablePing: true, enableReconnect: true });
  }

  get pubkey(): string {
    return this.identity.pubkey;
  }

  sign(template: EventTemplate): SignedEvent {
    return finalizeEvent(template, this.identity.secretKey) as SignedEvent;
  }

  /** Publish to every relay. Resolves once one relay accepts, rejects if all fail. */
  async publish(template: EventTemplate, timeoutMs = 6000): Promise<SignedEvent> {
    const event = this.sign(template);
    const attempts = this.pool.publish(this.relays, event, { maxWait: timeoutMs });
    await Promise.any(attempts).catch(() => {
      throw new Error('No relay accepted the event. Check your connection or try other relays.');
    });
    return event;
  }

  subscribe(filter: Filter, onevent: (event: SignedEvent) => void, oneose?: () => void): { close: () => void } {
    return this.pool.subscribe(this.relays, filter, {
      onevent: (event) => {
        if (this.markSeen(event.id)) onevent(event as SignedEvent);
      },
      oneose,
    });
  }

  async sendSignal(to: string, message: SignalMessage): Promise<void> {
    const content = nip44.encrypt(JSON.stringify(message), this.conversationKey(to));
    await this.publish({
      kind: KIND_SIGNAL,
      created_at: Math.floor(Date.now() / 1000),
      tags: [['p', to]],
      content,
    });
  }

  onSignal(handler: SignalHandler): () => void {
    this.signalHandlers.add(handler);
    this.signalSub ??= this.subscribe(
      { kinds: [KIND_SIGNAL], '#p': [this.pubkey], since: Math.floor(Date.now() / 1000) - 10 },
      (event) => this.handleSignal(event),
    );
    return () => this.signalHandlers.delete(handler);
  }

  relayStatus(): { url: string; connected: boolean }[] {
    const status = this.pool.listConnectionStatus();
    return this.relays.map((url) => ({ url, connected: status.get(url) ?? status.get(`${url}/`) ?? false }));
  }

  close(): void {
    this.signalSub?.close();
    this.signalSub = null;
    // nostr-tools sends unsubscribe messages asynchronously, so give them time to leave before the sockets close.
    if (this.ownsPool) setTimeout(() => this.pool.close(this.relays), 250);
  }

  private handleSignal(event: SignedEvent): void {
    if (Math.floor(Date.now() / 1000) - event.created_at > SIGNAL_MAX_AGE_S) return;
    let plaintext: string;
    try {
      plaintext = nip44.decrypt(event.content, this.conversationKey(event.pubkey));
    } catch {
      return;
    }
    const message = parseSignal(plaintext);
    if (!message) return;
    for (const handler of this.signalHandlers) handler(event.pubkey, message);
  }

  private conversationKey(pubkey: string): Uint8Array {
    let key = this.conversationKeys.get(pubkey);
    if (!key) {
      key = nip44.getConversationKey(this.identity.secretKey, pubkey);
      this.conversationKeys.set(pubkey, key);
    }
    return key;
  }

  private markSeen(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 5000) {
      const first = this.seen.values().next().value;
      if (first) this.seen.delete(first);
    }
    return true;
  }
}
