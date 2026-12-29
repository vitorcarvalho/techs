// Keys. A broadcaster gets a fresh key for every broadcast, so two
// broadcasts cannot be linked to one person through the key alone.

import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';

export interface Identity {
  secretKey: Uint8Array;
  pubkey: string;
  /** False for throwaway keys that live only in memory. */
  persistent: boolean;
}

const VIEWER_KEY = 'bin.viewer.sk';

export function ephemeralIdentity(): Identity {
  const secretKey = generateSecretKey();
  return { secretKey, pubkey: getPublicKey(secretKey), persistent: false };
}

/** Viewer key for this tab only, so chat names stay stable during one session. */
export function viewerIdentity(): Identity {
  const stored = sessionStorage.getItem(VIEWER_KEY);
  if (stored) {
    const secretKey = hexToBytes(stored);
    return { secretKey, pubkey: getPublicKey(secretKey), persistent: false };
  }
  const id = ephemeralIdentity();
  sessionStorage.setItem(VIEWER_KEY, bytesToHex(id.secretKey));
  return id;
}

/** Remove every stored key and setting from this device. */
export function wipeLocalData(): void {
  sessionStorage.removeItem(VIEWER_KEY);
  for (const store of [localStorage, sessionStorage]) {
    for (const key of Object.keys(store)) if (key.startsWith('bin.')) store.removeItem(key);
  }
}

export function shortName(pubkey: string): string {
  const adjectives = ['amber', 'brave', 'calm', 'deep', 'eager', 'fair', 'gold', 'happy', 'iron', 'jade', 'keen', 'lucid', 'mild', 'noble', 'open', 'proud'];
  const nouns = ['owl', 'fox', 'lynx', 'wren', 'hare', 'kite', 'seal', 'crow', 'deer', 'moth', 'newt', 'orca', 'puma', 'rook', 'swan', 'toad'];
  const a = parseInt(pubkey.slice(0, 2), 16) % adjectives.length;
  const n = parseInt(pubkey.slice(2, 4), 16) % nouns.length;
  return `${adjectives[a]}-${nouns[n]}-${pubkey.slice(4, 8)}`;
}

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2) throw new Error('invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
