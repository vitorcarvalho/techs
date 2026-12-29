// Device location. Broadcasts are placed with the phone's location services
// (GPS, Wi-Fi, cell). A coarse result is usually an IP or network guess, which
// a VPN can move to another country, so the app rejects it instead of using it.

export interface Fix {
  lat: number;
  lon: number;
  /** Radius of the 68% confidence circle, in metres, as reported by the device. */
  accuracy: number;
  source: 'native' | 'browser';
  at: number;
}

export type FixProblem = 'denied' | 'unavailable' | 'imprecise' | 'timeout' | 'unsupported';

export class LocationError extends Error {
  constructor(
    readonly problem: FixProblem,
    message: string,
    readonly best: Fix | null = null,
  ) {
    super(message);
  }
}

/** Reject anything worse than this. IP-based guesses are usually kilometres off. */
export const MAX_ACCURACY_M = 500;
/** Stop waiting early once a fix is this good. */
export const GOOD_ACCURACY_M = 30;

export function isPreciseEnough(fix: Fix, max = MAX_ACCURACY_M): boolean {
  return Number.isFinite(fix.accuracy) && fix.accuracy > 0 && fix.accuracy <= max;
}

export function betterFix(a: Fix | null, b: Fix): Fix {
  if (!a) return b;
  // A newer fix wins unless it is much less accurate.
  if (b.accuracy <= a.accuracy) return b;
  return b.at - a.at > 60_000 && b.accuracy < a.accuracy * 2 ? b : a;
}

export function describeProblem(problem: FixProblem, best: Fix | null): string {
  switch (problem) {
    case 'denied':
      return 'Location permission is off. Allow location for BIN in your phone settings to appear on the map.';
    case 'imprecise':
      return `Your location is too imprecise (±${Math.round(best?.accuracy ?? 0)} m). Turn on precise location or GPS, then try again.`;
    case 'timeout':
      return 'No GPS fix yet. Move near a window or outdoors and try again.';
    case 'unsupported':
      return 'This device cannot share its location.';
    default:
      return 'Location services are unavailable. Check that location is on.';
  }
}

interface NativeGeolocation {
  watchPosition(
    options: { enableHighAccuracy: boolean; timeout?: number; maximumAge?: number },
    callback: (position: GeolocationPosition | null, err?: { message?: string; code?: string | number }) => void,
  ): Promise<string>;
  clearWatch(options: { id: string }): Promise<void>;
  requestPermissions?(): Promise<{ location: string }>;
}

/** Native geolocation injected by a wrapper app. The WebView apps use the browser API instead. */
function nativeGeolocation(): NativeGeolocation | null {
  const win = window as unknown as {
    BinNative?: { geolocation?: NativeGeolocation };
    Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Geolocation?: NativeGeolocation } };
  };
  if (win.BinNative?.geolocation) return win.BinNative.geolocation;
  const cap = win.Capacitor;
  return cap?.isNativePlatform?.() && cap.Plugins?.Geolocation ? cap.Plugins.Geolocation : null;
}

function toFix(pos: GeolocationPosition, source: Fix['source']): Fix {
  return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, source, at: pos.timestamp || Date.now() };
}

/**
 * Follow the device position. `onFix` receives every fix that passes the
 * precision check. Returns a function that stops watching.
 */
export function watchLocation(onFix: (fix: Fix) => void, onError: (err: LocationError) => void, max = MAX_ACCURACY_M): () => void {
  let best: Fix | null = null;
  const handle = (fix: Fix) => {
    best = betterFix(best, fix);
    if (isPreciseEnough(fix, max)) onFix(fix);
    else onError(new LocationError('imprecise', describeProblem('imprecise', fix), fix));
  };
  const fail = (problem: FixProblem) => onError(new LocationError(problem, describeProblem(problem, best), best));

  const native = nativeGeolocation();
  if (native) {
    let id: string | null = null;
    let stopped = false;
    void (async () => {
      try {
        const perm = await native.requestPermissions?.();
        if (perm && perm.location === 'denied') return fail('denied');
        id = await native.watchPosition({ enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }, (pos, err) => {
          if (err || !pos) return fail(String(err?.message ?? '').toLowerCase().includes('denied') ? 'denied' : 'unavailable');
          handle(toFix(pos, 'native'));
        });
        if (stopped && id) await native.clearWatch({ id });
      } catch {
        fail('unavailable');
      }
    })();
    return () => {
      stopped = true;
      if (id) void native.clearWatch({ id });
    };
  }

  if (!('geolocation' in navigator)) {
    queueMicrotask(() => fail('unsupported'));
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => handle(toFix(pos, 'browser')),
    (err) => fail(err.code === err.PERMISSION_DENIED ? 'denied' : err.code === err.TIMEOUT ? 'timeout' : 'unavailable'),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** Wait for one precise fix, returning early once it is very good. */
export function getPreciseFix(timeoutMs = 15_000, max = MAX_ACCURACY_M): Promise<Fix> {
  return new Promise((resolve, reject) => {
    let best: Fix | null = null;
    let lastError: LocationError | null = null;
    const finish = () => {
      stop();
      clearTimeout(timer);
      if (best) resolve(best);
      else reject(lastError ?? new LocationError('timeout', describeProblem('timeout', null)));
    };
    const stop = watchLocation(
      (fix) => {
        best = betterFix(best, fix);
        if (fix.accuracy <= GOOD_ACCURACY_M) finish();
      },
      (err) => {
        lastError = err;
        if (err.problem === 'denied' || err.problem === 'unsupported') finish();
      },
      max,
    );
    const timer = setTimeout(finish, timeoutMs);
  });
}
