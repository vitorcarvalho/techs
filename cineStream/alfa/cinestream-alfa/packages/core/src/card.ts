import type { Scope } from '@cs/contracts';

const SCOPE_LABEL: Record<Scope, string> = {
  exercise: 'EXERCÍCIO',
  short: 'CURTA-METRAGEM',
  final_project: 'PROJECTO FINAL',
  documentary: 'DOCUMENTÁRIO',
  animation: 'ANIMAÇÃO',
  music_video: 'VIDEOCLIPE',
  experimental: 'EXPERIMENTAL',
  other: 'OUTRO',
};

export type CardInput = {
  publicId: string;
  title: string;
  scope: Scope | null;
  durationMs: number | null;
  directors: readonly string[];
  productionYear: number | null;
  institution: string | null;
  country: string | null;
};

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

function hueOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

/** Quebra por palavras em até `maxLines` linhas de ~`perLine` caracteres, com reticências. */
export function wrapTitle(title: string, perLine = 28, maxLines = 2): string[] {
  const lines: string[] = [];
  let current = '';
  for (const raw of title.trim().split(/\s+/).filter(Boolean)) {
    const word = raw.length > perLine ? `${raw.slice(0, perLine - 1)}…` : raw;
    if (!current) current = word;
    else if (current.length + 1 + word.length <= perLine) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines.length ? lines : [''];
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, perLine - 1).trimEnd()}…`;
  return kept;
}

/** Cartão 1280×720 em SVG (guia 04 §6). Todo o texto é escapado. */
export function renderCardSvg(input: CardInput): string {
  const hue = hueOf(input.publicId);
  const top = [input.scope ? SCOPE_LABEL[input.scope] : null, input.durationMs ? formatDuration(input.durationMs) : null]
    .filter(Boolean)
    .join(' · ');
  const credit = [
    input.directors.length ? `Realização: ${input.directors.join(', ')}` : null,
    input.productionYear ? String(input.productionYear) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const place = [input.institution, input.country].filter(Boolean).join(' · ');
  const titleLines = wrapTitle(input.title);

  const tspans = titleLines
    .map((line, i) => `<tspan x="96" dy="${i === 0 ? 0 : 86}">${escapeXml(line)}</tspan>`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<rect width="1280" height="720" fill="hsl(${hue} 45% 22%)"/>
<rect x="0" y="0" width="16" height="720" fill="hsl(${hue} 60% 55%)"/>
<g font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" fill="#ffffff">
<text x="96" y="150" font-size="30" letter-spacing="3" opacity="0.8">${escapeXml(top)}</text>
<text x="96" y="300" font-size="72" font-weight="700">${tspans}</text>
<text x="96" y="560" font-size="34" opacity="0.92">${escapeXml(credit)}</text>
<text x="96" y="610" font-size="30" opacity="0.75">${escapeXml(place)}</text>
</g>
</svg>`;
}

/** Cartão genérico para quem não pode ver o vídeo: não revela nada. */
export function renderUnavailableCardSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
<rect width="1280" height="720" fill="#26262b"/>
<text x="640" y="370" text-anchor="middle" font-family="system-ui, sans-serif" font-size="44" fill="#bbbbc4">Vídeo indisponível</text>
</svg>`;
}
