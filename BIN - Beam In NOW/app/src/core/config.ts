// Runtime configuration. It is a static JSON file next to the app, so a mirror
// operator can change relays or TURN without rebuilding.

export interface VideoProfile {
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
}

export interface AppConfig {
  relays: string[];
  iceServers: RTCIceServer[];
  /** Endpoint that returns short-lived TURN credentials as `RTCIceServer[]` or `{ iceServers }`. */
  turnCredentialsUrl: string | null;
  /** Default geohash precision for published locations. 7 is a cell about 150 m wide (±75 m). */
  locationPrecision: number;
  /** Device fixes less accurate than this many metres are rejected as network or VPN guesses. */
  maxLocationErrorM: number;
  maxTreeDepth: number;
  broadcasterCapacity: { desktop: number; mobile: number };
  relayCapacity: { desktop: number; mobile: number };
  video: { normal: VideoProfile; low: VideoProfile };
  tiles: { url: string; attribution: string };
  blocklistUrl: string | null;
  /** Address used in shared watch links. Defaults to the folder this page is served from. */
  publicUrl: string;
}

export const DEFAULT_CONFIG: AppConfig = {
  relays: ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://offchain.pub'],
  iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  turnCredentialsUrl: null,
  locationPrecision: 7,
  maxLocationErrorM: 500,
  maxTreeDepth: 6,
  broadcasterCapacity: { desktop: 3, mobile: 2 },
  relayCapacity: { desktop: 3, mobile: 1 },
  video: {
    normal: { width: 960, height: 540, frameRate: 24, maxBitrate: 900_000 },
    low: { width: 480, height: 270, frameRate: 15, maxBitrate: 300_000 },
  },
  tiles: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  blocklistUrl: 'blocklist.json',
  publicUrl: 'https://bin.pt',
};

let cached: Promise<AppConfig> | null = null;

export function loadConfig(): Promise<AppConfig> {
  cached ??= (async () => {
    let fileConfig: Partial<AppConfig> = {};
    try {
      const res = await fetch(new URL('config.json', document.baseURI), { cache: 'no-cache' });
      if (res.ok) fileConfig = (await res.json()) as Partial<AppConfig>;
    } catch {
      // A missing or broken file must not stop the app. Defaults apply.
    }
    const config: AppConfig = { ...DEFAULT_CONFIG, ...fileConfig };
    // The same files work at a site root or in a subfolder, so shared links follow wherever they are hosted.
    if (!fileConfig.publicUrl && /^https?:$/.test(location.protocol)) {
      config.publicUrl = new URL('./', document.baseURI).href.replace(/\/$/, '');
    }
    // `?relays=wss://a,wss://b` lets a user route around a blocked relay without a new build.
    const override = new URLSearchParams(location.search).get('relays') ?? sessionStorage.getItem('bin.relays');
    if (override) {
      const relays = override.split(',').map((r) => r.trim()).filter((r) => /^wss?:\/\//.test(r));
      if (relays.length) {
        config.relays = relays;
        sessionStorage.setItem('bin.relays', relays.join(','));
      }
    }
    return config;
  })();
  return cached;
}

/** STUN servers plus TURN credentials if a credential endpoint is configured. */
export async function resolveIceServers(config: AppConfig): Promise<{ servers: RTCIceServer[]; hasTurn: boolean }> {
  const servers = [...config.iceServers];
  let hasTurn = servers.some((s) => toUrls(s).some((u) => u.startsWith('turn')));
  if (config.turnCredentialsUrl) {
    try {
      const res = await fetch(config.turnCredentialsUrl, { cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as RTCIceServer[] | { iceServers: RTCIceServer[] | RTCIceServer };
        const extra = Array.isArray(body) ? body : Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers];
        // Port 53 is blocked by browsers and only delays ICE.
        for (const s of extra) servers.push({ ...s, urls: toUrls(s).filter((u) => !u.includes(':53')) });
        hasTurn = hasTurn || extra.some((s) => toUrls(s).some((u) => u.startsWith('turn')));
      }
    } catch {
      // Without TURN, protected mode stays unavailable and the UI says so.
    }
  }
  return { servers, hasTurn };
}

export function isMobileDevice(): boolean {
  const native = (window as Window & { BinNative?: { isNativePlatform?: () => boolean } }).BinNative;
  if (native?.isNativePlatform?.()) return true;
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  // iPadOS 13+ reports itself as a Macintosh.
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile !== undefined) return uaData.mobile;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** Phones go live. Computers watch. Tests and `?broadcast=1` can override. */
export function canBroadcast(): boolean {
  const flag = new URLSearchParams(location.search).get('broadcast');
  if (flag === '0') return false;
  if (flag === '1') return true;
  if (navigator.webdriver) return true;
  return isMobileDevice();
}

export function applyWatchOnlyClass(): void {
  document.documentElement.classList.toggle('watch-only', !canBroadcast());
}

/** True on http:// hosts that are not localhost. Camera and GPS are blocked there. */
export function isInsecureHttp(): boolean {
  return location.protocol === 'http:' && !window.isSecureContext;
}

export function toHttpsHref(href: string = location.href): string {
  const url = new URL(href, location.href);
  url.protocol = 'https:';
  return url.href;
}

/** Point Go live links at HTTPS when this page was opened over HTTP. */
export function upgradeGoLiveLinks(): void {
  if (!isInsecureHttp()) return;
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="broadcast"]')) {
    link.href = toHttpsHref(link.href);
  }
}

/** Cellular viewers relay to nobody, because their uplink and data plan are scarce. */
export function isCellular(): boolean {
  const conn = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
  return conn?.type === 'cellular' || conn?.saveData === true;
}

function toUrls(server: RTCIceServer): string[] {
  return Array.isArray(server.urls) ? server.urls : [server.urls];
}
