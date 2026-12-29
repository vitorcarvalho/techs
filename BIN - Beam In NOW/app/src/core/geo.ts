// Geohash helpers. Broadcast locations are published as geohash cells, never
// raw GPS, so the map shows a cell centre rather than where the person stands.

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

export interface LatLon {
  lat: number;
  lon: number;
}

export function encodeGeohash(lat: number, lon: number, precision: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('invalid coordinates');
  if (precision < 1 || precision > 12) throw new Error('precision must be 1..12');
  let latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
  let hash = '';
  let bit = 0, ch = 0, even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (lonMin + lonMax) / 2;
      if (lon >= mid) { ch = (ch << 1) | 1; lonMin = mid; } else { ch <<= 1; lonMax = mid; }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) { ch = (ch << 1) | 1; latMin = mid; } else { ch <<= 1; latMax = mid; }
    }
    even = !even;
    if (++bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

export interface GeohashCell extends LatLon {
  latErr: number;
  lonErr: number;
}

export function decodeGeohash(hash: string): GeohashCell {
  let latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
  let even = true;
  for (const c of hash.toLowerCase()) {
    const idx = BASE32.indexOf(c);
    if (idx < 0) throw new Error(`invalid geohash character: ${c}`);
    for (let n = 4; n >= 0; n--) {
      const bitOn = (idx >> n) & 1;
      if (even) {
        const mid = (lonMin + lonMax) / 2;
        if (bitOn) lonMin = mid; else lonMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (bitOn) latMin = mid; else latMax = mid;
      }
      even = !even;
    }
  }
  return {
    lat: (latMin + latMax) / 2,
    lon: (lonMin + lonMax) / 2,
    latErr: (latMax - latMin) / 2,
    lonErr: (lonMax - lonMin) / 2,
  };
}

export function isGeohash(value: string): boolean {
  return value.length >= 1 && value.length <= 12 && [...value].every((c) => BASE32.includes(c));
}

/** All prefixes from `min` to the full hash, so relays can filter by exact `#g` match at any zoom. */
export function geohashPrefixes(hash: string, min = 2): string[] {
  const out: string[] = [];
  for (let i = Math.max(1, min); i <= hash.length; i++) out.push(hash.slice(0, i));
  return out;
}

/**
 * Snap a position to the centre of its geohash cell. Snapping, unlike random
 * jitter, cannot be averaged out by watching repeated announcements.
 */
export function fuzzLocation(lat: number, lon: number, precision: number): { geohash: string; centre: LatLon } {
  const geohash = encodeGeohash(lat, lon, precision);
  const { lat: clat, lon: clon } = decodeGeohash(geohash);
  return { geohash, centre: { lat: clat, lon: clon } };
}

/** Approximate half-width of a geohash cell in kilometres at a given precision. */
export function cellRadiusKm(precision: number): number {
  const table = [2500, 630, 78, 20, 2.4, 0.61, 0.076, 0.019, 0.0024, 0.0006, 0.000074, 0.000019];
  return table[Math.min(Math.max(precision, 1), 12) - 1];
}
