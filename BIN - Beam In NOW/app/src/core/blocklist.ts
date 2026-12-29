// Client-side filtering. Each mirror publishes its own list and each user keeps
// a local mute list. Nobody can delete a stream from the network, but nobody
// is forced to show one either.

export interface Blocklist {
  isBlocked(pubkey: string): boolean;
  mute(pubkey: string): void;
}

const MUTE_KEY = 'bin.muted';

export async function loadBlocklist(url: string | null): Promise<Blocklist> {
  const remote = new Set<string>();
  if (url) {
    try {
      const res = await fetch(new URL(url, document.baseURI), { cache: 'no-cache' });
      if (res.ok) {
        const body = (await res.json()) as { pubkeys?: unknown };
        if (Array.isArray(body.pubkeys)) for (const p of body.pubkeys) if (typeof p === 'string') remote.add(p.toLowerCase());
      }
    } catch {
      // No list available: show everything, which is the safer failure for free expression.
    }
  }
  const local = new Set<string>(JSON.parse(localStorage.getItem(MUTE_KEY) ?? '[]') as string[]);
  return {
    isBlocked: (pubkey) => remote.has(pubkey) || local.has(pubkey),
    mute: (pubkey) => {
      local.add(pubkey);
      localStorage.setItem(MUTE_KEY, JSON.stringify([...local]));
    },
  };
}
