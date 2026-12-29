/** Só aceitamos destinos internos depois do login (evita redireccionar para outro site). */
export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/studio';
}

/** Endereço curto sugerido a partir do nome: "Escola Superior de Cinema" → "escola-superior-de-cinema". */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** "pt, en  pt-PT" → ["pt", "en", "pt-PT"]. A validação é da API. */
export function parseLangs(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}
