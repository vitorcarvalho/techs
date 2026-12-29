import { describe, expect, it } from 'vitest';
import {
  buildAnnouncement,
  isLive,
  mergeAnnouncement,
  normaliseTags,
  parseAnnouncement,
  parseSignal,
  splitTitle,
  type SignedEvent,
  type StreamInfo,
} from '../src/core/protocol';

const PK = 'a'.repeat(64);

function sign(t: ReturnType<typeof buildAnnouncement>): SignedEvent {
  return { ...t, id: '0'.repeat(64), pubkey: PK, sig: '0'.repeat(128) };
}

describe('announcement', () => {
  const base = {
    id: '0123456789abcdef',
    title: 'Avenida da Liberdade',
    status: 'live' as const,
    startedAt: 1000,
    geohash: 'eycs0',
    tags: ['#Protest', 'lisboa', 'beaminnow'],
    viewers: 7,
    protectedMode: true,
    watchUrl: 'https://bin.pt/watch.html#x',
    now: 2000,
  };

  it('round-trips the fields viewers need', () => {
    const info = parseAnnouncement(sign(buildAnnouncement(base)))!;
    expect(info).toMatchObject({
      pubkey: PK,
      id: base.id,
      title: base.title,
      status: 'live',
      geohash: 'eycs0',
      tags: ['protest', 'lisboa'],
      viewers: 7,
      protectedMode: true,
      updatedAt: 2000,
    });
  });

  it('carries the broadcast type and reaction total', () => {
    const info = parseAnnouncement(sign(buildAnnouncement({ ...base, type: 'protest', reactions: 42 })))!;
    expect(info.type).toBe('protest');
    expect(info.reactions).toBe(42);
  });

  it('falls back to a general broadcast for old or unknown types', () => {
    const tpl = buildAnnouncement(base);
    expect(parseAnnouncement(sign(tpl))!.type).toBe('general');
    tpl.tags = tpl.tags.map((t) => (t[0] === 'bin' ? ['bin', '1', 'open'] : t));
    expect(parseAnnouncement(sign(tpl))!.type).toBe('general');
    tpl.tags = tpl.tags.map((t) => (t[0] === 'bin' ? ['bin', '1', 'open', 'toString'] : t));
    expect(parseAnnouncement(sign(tpl))!.type).toBe('general');
  });

  it('omits the NIP-53 streaming tag so other clients do not try HLS', () => {
    const tpl = buildAnnouncement(base);
    expect(tpl.tags.some((t) => t[0] === 'streaming')).toBe(false);
  });

  it('rejects events from other apps or versions', () => {
    const tpl = buildAnnouncement(base);
    tpl.tags = tpl.tags.filter((t) => t[0] !== 'bin');
    expect(parseAnnouncement(sign(tpl))).toBeNull();
  });

  it('treats a silent broadcaster as ended', () => {
    const info = parseAnnouncement(sign(buildAnnouncement(base)))!;
    expect(isLive(info, 2000 * 1000 + 60_000)).toBe(true);
    expect(isLive(info, 2000 * 1000 + 10 * 60_000)).toBe(false);
  });

  it('keeps only the newest version of a stream', () => {
    const map = new Map<string, StreamInfo>();
    const older = parseAnnouncement(sign(buildAnnouncement({ ...base, now: 10 })))!;
    const newer = parseAnnouncement(sign(buildAnnouncement({ ...base, now: 20, viewers: 9 })))!;
    expect(mergeAnnouncement(map, newer)).toBe(true);
    expect(mergeAnnouncement(map, older)).toBe(false);
    expect([...map.values()][0].viewers).toBe(9);
  });
});

describe('signal parsing', () => {
  it('accepts valid messages', () => {
    expect(parseSignal(JSON.stringify({ t: 'join', s: 'x', cap: 2, mobile: true }))).toEqual({ t: 'join', s: 'x', cap: 2, mobile: true });
    expect(parseSignal(JSON.stringify({ t: 'assign', s: 'x', parent: PK, depth: 1 }))?.t).toBe('assign');
  });

  it('rejects malformed or oversized input', () => {
    expect(parseSignal('not json')).toBeNull();
    expect(parseSignal(JSON.stringify({ t: 'join', s: 'x', cap: 999 }))).toBeNull();
    expect(parseSignal(JSON.stringify({ t: 'assign', s: 'x', parent: 'nothex', depth: 1 }))).toBeNull();
    expect(parseSignal(JSON.stringify({ t: 'offer', s: 'x', sdp: 'a'.repeat(30_000) }))).toBeNull();
    expect(parseSignal(JSON.stringify({ t: 'unknown', s: 'x' }))).toBeNull();
  });
});

describe('splitTitle', () => {
  it('turns hashtags into tags and keeps the title as typed', () => {
    expect(splitTitle('March on #Lisboa  #climate now')).toEqual({ title: 'March on #Lisboa #climate now', tags: ['lisboa', 'climate'] });
  });

  it('falls back to a default title', () => {
    expect(splitTitle('   ').title).toBe('Live now');
  });
});

describe('normaliseTags', () => {
  it('cleans, de-duplicates and caps tags', () => {
    expect(normaliseTags(['#A', 'a', ' b ', 'c!', 'd', 'e', 'f', 'g'])).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
