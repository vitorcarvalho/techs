'use client';

import { formatDuration, pt } from '@cs/client';
import type { AssetCard } from '@cs/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { EmptyState } from './ui';

/** Imagem 16:9 com fallback quando falta ou falha (init §22.3). */
export function CardImage({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <div className="image-fallback" aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} />;
}

export function cardMeta(a: AssetCard): string {
  return [a.directors.join(', '), a.productionYear, a.scope ? pt.scope[a.scope] : null, formatDuration(a.durationMs)]
    .filter(Boolean)
    .join(' · ');
}

export function AssetGrid({ items, empty }: { items: AssetCard[]; empty?: ReactNode }) {
  if (items.length === 0) return <>{empty ?? <EmptyState title="Ainda não há vídeos aqui." />}</>;
  return (
    <ul className="grid" role="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
      {items.map((a) => (
        <li key={a.publicId}>
          <Link href={`/v/${a.publicId}`} className="card">
            <CardImage src={a.cardUrl} />
            <div className="title">{a.title}</div>
            <div className="meta">{cardMeta(a)}</div>
            <div className="meta">{[a.institution, a.country].filter(Boolean).join(' · ')}</div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
