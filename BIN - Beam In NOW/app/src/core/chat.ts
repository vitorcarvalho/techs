// Live chat (NIP-53 kind 1311) and hearts. Chat goes through relays rather
// than the video tree, so a relaying viewer leaving never drops messages.

import type { NostrClient } from './nostr';
import { KIND_CHAT, KIND_HEARTS, KIND_REPORT } from './protocol';

export interface ChatMessage {
  id: string;
  pubkey: string;
  text: string;
  at: number;
}

export interface ChatEvents {
  onMessage?: (message: ChatMessage) => void;
  onHearts?: (count: number) => void;
}

const MAX_TEXT = 280;
const SEND_GAP_MS = 2000;
const HEART_FLUSH_MS = 2000;

export class LiveChat {
  private sub: { close: () => void } | null = null;
  private lastSent = 0;
  private pendingHearts = 0;
  private heartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly client: NostrClient,
    readonly ref: string,
    private readonly blocked: (pubkey: string) => boolean = () => false,
  ) {}

  start(events: ChatEvents, sinceSeconds = 3600): void {
    const since = Math.floor(Date.now() / 1000) - sinceSeconds;
    this.sub = this.client.subscribe({ kinds: [KIND_CHAT, KIND_HEARTS], '#a': [this.ref], since, limit: 200 }, (event) => {
      if (this.blocked(event.pubkey)) return;
      if (event.kind === KIND_CHAT) {
        const text = event.content.slice(0, MAX_TEXT).trim();
        if (text) events.onMessage?.({ id: event.id, pubkey: event.pubkey, text, at: event.created_at });
      } else {
        const n = Math.min(Math.max(parseInt(event.content, 10) || 1, 1), 50);
        events.onHearts?.(n);
      }
    });
  }

  async send(text: string): Promise<void> {
    const clean = text.trim().slice(0, MAX_TEXT);
    if (!clean) return;
    const wait = this.lastSent + SEND_GAP_MS - Date.now();
    if (wait > 0) throw new Error('Slow down: one message every two seconds.');
    this.lastSent = Date.now();
    await this.client.publish({
      kind: KIND_CHAT,
      created_at: Math.floor(Date.now() / 1000),
      tags: [['a', this.ref, '', 'root']],
      content: clean,
    });
  }

  /** Hearts are batched, so a fast tapper sends one event every two seconds. */
  heart(): void {
    this.pendingHearts++;
    this.heartTimer ??= setTimeout(() => {
      const count = this.pendingHearts;
      this.pendingHearts = 0;
      this.heartTimer = null;
      void this.client
        .publish({
          kind: KIND_HEARTS,
          created_at: Math.floor(Date.now() / 1000),
          tags: [['a', this.ref]],
          content: String(Math.min(count, 50)),
        })
        .catch(() => {});
    }, HEART_FLUSH_MS);
  }

  /** NIP-56 report. Mirror operators can read reports to maintain their blocklist. */
  async report(broadcaster: string, reason: 'illegal' | 'spam' | 'impersonation' | 'other', note: string): Promise<void> {
    await this.client.publish({
      kind: KIND_REPORT,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['p', broadcaster, reason],
        ['a', this.ref],
      ],
      content: note.slice(0, 500),
    });
  }

  stop(): void {
    this.sub?.close();
    if (this.heartTimer) clearTimeout(this.heartTimer);
  }
}
