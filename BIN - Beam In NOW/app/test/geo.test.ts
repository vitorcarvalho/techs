import { describe, expect, it } from 'vitest';
import { decodeGeohash, encodeGeohash, fuzzLocation, geohashPrefixes, isGeohash } from '../src/core/geo';

describe('geohash', () => {
  it('encodes the reference point from the geohash specification', () => {
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe('u4pruydqqvj');
  });

  it('round-trips within the cell error', () => {
    const cell = decodeGeohash(encodeGeohash(52.52, 13.405, 7));
    expect(Math.abs(cell.lat - 52.52)).toBeLessThanOrEqual(cell.latErr);
    expect(Math.abs(cell.lon - 13.405)).toBeLessThanOrEqual(cell.lonErr);
  });

  it('lists prefixes for exact-match relay filters', () => {
    expect(geohashPrefixes('eycs0', 2)).toEqual(['ey', 'eyc', 'eycs', 'eycs0']);
  });

  it('validates characters', () => {
    expect(isGeohash('eycs0')).toBe(true);
    expect(isGeohash('eyca!')).toBe(false);
    expect(isGeohash('')).toBe(false);
  });

  it('snaps nearby points to the same published centre', () => {
    const a = fuzzLocation(38.7077, -9.1365, 5);
    const b = fuzzLocation(38.7079, -9.1369, 5);
    expect(a.geohash).toBe(b.geohash);
    expect(a.centre).toEqual(b.centre);
    expect(a.centre.lat).not.toBe(38.7077);
  });
});
