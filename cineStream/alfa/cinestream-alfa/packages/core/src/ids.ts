const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Identificador público de 11 caracteres base62 (~65 bits), impossível de adivinhar. */
export function newPublicId(): string {
  const out: string[] = [];
  const buf = new Uint8Array(16);
  while (out.length < 11) {
    globalThis.crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < 248 && out.length < 11) out.push(ALPHABET[b % 62]);
    }
  }
  return out.join('');
}

/** Nome seguro para o disco: só letras, números, `.`, `-`, `_`. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(-150);
  return cleaned || 'original';
}

/** Título inicial a partir do nome do ficheiro. */
export function titleFromFilename(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').trim();
  return (base || 'Sem título').slice(0, 200);
}
