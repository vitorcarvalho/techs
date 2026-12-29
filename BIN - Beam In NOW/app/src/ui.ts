export function $(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`missing element ${selector}`);
  return node;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) node.append(child);
  return node;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function toast(message: string, ms = 4000): void {
  let box = document.getElementById('toast');
  if (!box) {
    box = el('div', { id: 'toast', className: 'toast' });
    box.setAttribute('role', 'status');
    document.body.append(box);
  }
  box.textContent = message;
  box.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box!.classList.remove('show'), ms);
}

export function timeAgo(unixSeconds: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unixSeconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

// Stroke icons on a 24 px grid, drawn for BIN in the style of the logo.
const ICONS: Record<string, string> = {
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  flip: '<path d="M21 12a9 9 0 0 1-15.5 6.3L3 16M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M3 21v-5h5"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  record: '<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',
  mute: '<path d="M11 5 6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7zM22 2 11 13"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
};

export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] ?? '';
  return svg;
}

/** Fill every `<svg data-icon="name">` placeholder in the page. */
export function hydrateIcons(root: ParentNode = document): void {
  for (const svg of root.querySelectorAll<SVGSVGElement>('svg[data-icon]')) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    svg.innerHTML = ICONS[svg.dataset.icon ?? ''] ?? '';
  }
}

let backdrop: HTMLElement | null = null;

export function openSheet(sheet: HTMLElement): void {
  if (!backdrop) {
    backdrop = el('div', { className: 'sheet-backdrop' });
    backdrop.addEventListener('click', () => document.querySelectorAll<HTMLElement>('.sheet.open').forEach(closeSheet));
    document.body.append(backdrop);
  }
  sheet.hidden = false;
  requestAnimationFrame(() => {
    sheet.classList.add('open');
    backdrop!.classList.add('open');
  });
  sheet.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => (b.onclick = () => closeSheet(sheet)));
  (sheet.querySelector<HTMLElement>('[autofocus], button, input') ?? sheet).focus({ preventScroll: true });
}

export function closeSheet(sheet: HTMLElement): void {
  sheet.classList.remove('open');
  if (!document.querySelector('.sheet.open')) backdrop?.classList.remove('open');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll<HTMLElement>('.sheet.open').forEach(closeSheet);
});

/** Native share sheet on phones, clipboard elsewhere. */
export async function shareLink(url: string, title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ url, title, text: `${title} · live on BIN` });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
    }
  }
  await navigator.clipboard.writeText(url);
  toast('Link copied.');
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export function floatReactions(layer: HTMLElement, count: number, emoji: string): void {
  if (reducedMotion.matches) return;
  for (let i = 0; i < Math.min(count, 8); i++) {
    setTimeout(() => {
      const h = el('span', { className: 'reaction-float', textContent: emoji });
      h.style.setProperty('--dx', `${Math.round(Math.random() * 40 - 20)}px`);
      h.addEventListener('animationend', () => h.remove());
      layer.append(h);
    }, i * 140);
  }
}

export function registerServiceWorker(): void {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    void navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
