// Wire format. Discovery reuses Nostr NIP-53 live events (kind 30311) so any
// relay stores them. Signaling uses an ephemeral kind that relays forward but
// do not keep, and its content is NIP-44 encrypted to the recipient.

import { geohashPrefixes, isGeohash } from './geo';

export const PROTOCOL_VERSION = '1';
export const APP_TAG = 'beaminnow';

export const KIND_LIVE = 30311;
export const KIND_CHAT = 1311;
export const KIND_SIGNAL = 25050;
export const KIND_HEARTS = 25051;
export const KIND_REPORT = 1984;

/** Republish interval for the announcement. Viewers treat silence as "ended". */
export const ANNOUNCE_INTERVAL_MS = 60_000;
export const ANNOUNCE_STALE_MS = 3 * ANNOUNCE_INTERVAL_MS;

export interface EventTemplate {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
}

export interface SignedEvent extends EventTemplate {
  id: string;
  pubkey: string;
  sig: string;
}

export type StreamStatus = 'live' | 'ended';

/** What kind of broadcast it is. It picks the reaction viewers send. */
export type BroadcastType = 'general' | 'protest' | 'event' | 'outdoors';

export interface BroadcastTypeInfo {
  label: string;
  hint: string;
  /** Emoji used for the reaction button and the floating reactions. */
  reaction: string;
  /** Name of the reaction, for buttons and screen readers. */
  reactionName: string;
}

export const BROADCAST_TYPES: Record<BroadcastType, BroadcastTypeInfo> = {
  general: { label: 'General', hint: 'Anything else', reaction: '\u2764\uFE0F', reactionName: 'Heart' },
  protest: { label: 'Protest', hint: 'Marches, rallies, strikes', reaction: '\u{1F4AA}', reactionName: 'Support' },
  event: { label: 'Event', hint: 'Concerts, festivals, games', reaction: '\u{1F3B5}', reactionName: 'Cheer' },
  outdoors: { label: 'Outdoors', hint: 'Walks, trips, views', reaction: '\u{1F3DE}\uFE0F', reactionName: 'Wow' },
};

export function parseBroadcastType(value: string | undefined): BroadcastType {
  return value && Object.hasOwn(BROADCAST_TYPES, value) ? (value as BroadcastType) : 'general';
}

export interface StreamInfo {
  /** Broadcaster public key. It also identifies the tree coordinator. */
  pubkey: string;
  /** NIP-53 `d` identifier, unique per broadcast. */
  id: string;
  title: string;
  summary: string;
  status: StreamStatus;
  startedAt: number;
  updatedAt: number;
  geohash: string | null;
  tags: string[];
  viewers: number;
  /** True when the broadcaster only accepts relayed (TURN) connections. */
  protectedMode: boolean;
  type: BroadcastType;
  /** Reactions received so far, as counted by the broadcaster. */
  reactions: number;
}

export interface AnnounceInput {
  id: string;
  title: string;
  summary?: string;
  status: StreamStatus;
  startedAt: number;
  geohash: string | null;
  tags?: string[];
  viewers: number;
  protectedMode: boolean;
  type?: BroadcastType;
  reactions?: number;
  watchUrl: string;
  now?: number;
}

export function streamRef(pubkey: string, id: string): string {
  return `${KIND_LIVE}:${pubkey}:${id}`;
}

export function buildAnnouncement(input: AnnounceInput): EventTemplate {
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const tags: string[][] = [
    ['d', input.id],
    ['title', clip(input.title, 120)],
    ['status', input.status],
    ['starts', String(input.startedAt)],
    ['current_participants', String(Math.max(0, Math.floor(input.viewers)))],
    ['t', APP_TAG],
    ['bin', PROTOCOL_VERSION, input.protectedMode ? 'protected' : 'open', input.type ?? 'general'],
    ['reactions', String(Math.max(0, Math.floor(input.reactions ?? 0)))],
    // NIP-31 fallback text. There is deliberately no `streaming` tag, so other
    // NIP-53 clients do not try to play a WebRTC tree as if it were HLS.
    ['alt', `BIN live broadcast: ${clip(input.title, 80)}. Watch at ${input.watchUrl}`],
  ];
  if (input.summary) tags.push(['summary', clip(input.summary, 500)]);
  if (input.status === 'ended') tags.push(['ends', String(now)]);
  for (const t of normaliseTags(input.tags ?? [])) tags.push(['t', t]);
  if (input.geohash) for (const g of geohashPrefixes(input.geohash, 2)) tags.push(['g', g]);
  return { kind: KIND_LIVE, created_at: now, tags, content: '' };
}

export function parseAnnouncement(event: SignedEvent): StreamInfo | null {
  if (event.kind !== KIND_LIVE) return null;
  const first = (name: string) => event.tags.find((t) => t[0] === name)?.[1];
  const bin = event.tags.find((t) => t[0] === 'bin');
  if (!bin || bin[1] !== PROTOCOL_VERSION) return null;
  const id = first('d');
  if (!id || !/^[0-9a-f]{8,64}$/.test(id)) return null;
  const status = first('status');
  if (status !== 'live' && status !== 'ended') return null;
  const geos = event.tags.filter((t) => t[0] === 'g' && isGeohash(t[1] ?? '')).map((t) => t[1]);
  const geohash = geos.sort((a, b) => b.length - a.length)[0] ?? null;
  const tags = event.tags.filter((t) => t[0] === 't' && t[1] !== APP_TAG).map((t) => t[1]);
  return {
    pubkey: event.pubkey,
    id,
    title: first('title') ?? 'Untitled',
    summary: first('summary') ?? '',
    status,
    startedAt: Number(first('starts') ?? event.created_at),
    updatedAt: event.created_at,
    geohash,
    tags,
    viewers: Number(first('current_participants') ?? 0) || 0,
    protectedMode: bin[2] === 'protected',
    type: parseBroadcastType(bin[3]),
    reactions: Number(first('reactions') ?? 0) || 0,
  };
}

/** A stream is live if it says so and its broadcaster republished recently. */
export function isLive(info: StreamInfo, nowMs = Date.now()): boolean {
  return info.status === 'live' && nowMs - info.updatedAt * 1000 < ANNOUNCE_STALE_MS;
}

/** Keep only the newest announcement per (pubkey, d), as NIP-01 does for addressable events. */
export function mergeAnnouncement(map: Map<string, StreamInfo>, info: StreamInfo): boolean {
  const key = `${info.pubkey}:${info.id}`;
  const prev = map.get(key);
  if (prev && prev.updatedAt >= info.updatedAt) return false;
  map.set(key, info);
  return true;
}

// Signaling messages. All travel encrypted, so relays see only the recipient.

export type SignalMessage =
  | { t: 'join'; s: string; cap: number; mobile: boolean }
  | { t: 'assign'; s: string; parent: string; depth: number }
  | { t: 'adopt'; s: string; child: string }
  | { t: 'full'; s: string; retryMs: number }
  | { t: 'offer'; s: string; sdp: string }
  | { t: 'answer'; s: string; sdp: string }
  | { t: 'reject'; s: string; reason: string }
  | { t: 'report'; s: string; parent: string | null; children: string[]; cap: number }
  | { t: 'orphan'; s: string; lost: string }
  | { t: 'leave'; s: string };

const HEX64 = /^[0-9a-f]{64}$/;
const MAX_SDP = 20_000;

export function parseSignal(raw: string): SignalMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  if (typeof o.s !== 'string' || o.s.length > 200) return null;
  const s = o.s;
  const num = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
  switch (o.t) {
    case 'join':
      return num(o.cap, 16) ? { t: 'join', s, cap: Math.floor(o.cap as number), mobile: o.mobile === true } : null;
    case 'assign':
      return typeof o.parent === 'string' && HEX64.test(o.parent) && num(o.depth, 64)
        ? { t: 'assign', s, parent: o.parent, depth: o.depth as number }
        : null;
    case 'adopt':
      return typeof o.child === 'string' && HEX64.test(o.child) ? { t: 'adopt', s, child: o.child } : null;
    case 'full':
      return num(o.retryMs, 600_000) ? { t: 'full', s, retryMs: o.retryMs as number } : null;
    case 'offer':
    case 'answer':
      return typeof o.sdp === 'string' && o.sdp.length < MAX_SDP ? { t: o.t, s, sdp: o.sdp } : null;
    case 'reject':
      return { t: 'reject', s, reason: typeof o.reason === 'string' ? o.reason.slice(0, 100) : 'rejected' };
    case 'report': {
      const parent = o.parent === null ? null : typeof o.parent === 'string' && HEX64.test(o.parent) ? o.parent : undefined;
      const children = Array.isArray(o.children) ? o.children.filter((c): c is string => typeof c === 'string' && HEX64.test(c)) : null;
      if (parent === undefined || !children || children.length > 16 || !num(o.cap, 16)) return null;
      return { t: 'report', s, parent, children, cap: Math.floor(o.cap as number) };
    }
    case 'orphan':
      return typeof o.lost === 'string' && HEX64.test(o.lost) ? { t: 'orphan', s, lost: o.lost } : null;
    case 'leave':
      return { t: 'leave', s };
    default:
      return null;
  }
}

export function normaliseTags(tags: string[]): string[] {
  const out = new Set<string>();
  for (const raw of tags) {
    const t = raw.trim().toLowerCase().replace(/^#/, '').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 32);
    if (t && t !== APP_TAG) out.add(t);
    if (out.size >= 5) break;
  }
  return [...out];
}

/** Hashtags typed in the title become discovery tags. The title keeps them as written. */
export function splitTitle(raw: string): { title: string; tags: string[] } {
  const tags = [...raw.matchAll(/#([\p{L}\p{N}_-]{2,32})/gu)].map((m) => m[1]);
  const title = raw.replace(/\s+/g, ' ').trim().slice(0, 120);
  return { title: title || 'Live now', tags: normaliseTags(tags) };
}

export function randomStreamId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function clip(value: string, max: number): string {
  const v = value.trim();
  return v.length > max ? `${v.slice(0, max - 1)}…` : v;
}
