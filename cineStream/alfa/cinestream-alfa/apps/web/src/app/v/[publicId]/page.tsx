'use client';

import { formatDuration, pt } from '@cs/client';
import { useAsset } from '@cs/client/react';
import type { AssetDetail, Credit, CreditRole } from '@cs/contracts';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { OwnerLink, useCopyLink } from '../../../components/common';
import { Player } from '../../../components/player';
import { EmptyState, ErrorState, SkeletonLines } from '../../../components/ui';

function groupCredits(credits: Credit[]): [CreditRole, string[]][] {
  const map = new Map<CreditRole, string[]>();
  for (const c of credits) map.set(c.role, [...(map.get(c.role) ?? []), c.name]);
  return [...map.entries()];
}

const langList = (langs: string[]) => langs.map((l) => (l === 'zxx' ? 'Sem diálogos' : l)).join(', ');

function Playback({ asset }: { asset: AssetDetail }) {
  const { state } = asset.playback;
  if (state === 'playable' && asset.media.manifestUrl)
    return <Player manifestUrl={asset.media.manifestUrl} poster={asset.media.cardUrl} title={asset.title} />;
  const text = state === 'processing' ? pt.playback.processing : state === 'failed' ? pt.playback.failed : pt.playback.unavailable;
  return (
    <div className="state" role="status">
      <p>{text}</p>
    </div>
  );
}

export default function AssetPage() {
  const { publicId } = useParams<{ publicId: string }>();
  const asset = useAsset(publicId);
  const copy = useCopyLink();

  if (asset.isPending)
    return (
      <div className="detail-layout">
        <div className="skeleton skeleton-image" />
        <SkeletonLines lines={4} />
      </div>
    );
  if (asset.isError) {
    if ((asset.error as { status?: number }).status === 404)
      return (
        <EmptyState title="Este vídeo não existe ou não está disponível.">
          <Link href="/" className="button">
            Ir para o início
          </Link>
        </EmptyState>
      );
    return <ErrorState error={asset.error} onRetry={() => asset.refetch()} home />;
  }

  const a = asset.data;
  const meta = [a.directors.join(', '), a.productionYear, a.scope ? pt.scope[a.scope] : null, formatDuration(a.durationMs)].filter(Boolean);
  const school = [
    ['Instituição', a.institution],
    ['Curso', a.course],
    ['Ano lectivo', a.academicYear],
    ['Orientação', a.supervisor],
    ['País', a.country],
    ['Idioma do áudio', a.audioLangs.length ? langList(a.audioLangs) : null],
    ['Legendas', a.subtitleLangs.length ? langList(a.subtitleLangs) : null],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <article className="detail-layout">
      <div>
        <Playback asset={a} />
      </div>
      <div>
        <h1>{a.title}</h1>
        <p className="muted">{meta.join(' · ')}</p>
        <p>
          <span className="muted">Portefólio: </span>
          <OwnerLink owner={a.owner} />
        </p>
        <div className="row">
          {a.capabilities?.edit.allowed && (
            <Link href={`/studio/v/${a.publicId}`} className="button">
              Gerir
            </Link>
          )}
          <button className="secondary" onClick={() => copy(`/v/${a.publicId}`)}>
            Copiar link
          </button>
        </div>
        {a.synopsis && <p style={{ whiteSpace: 'pre-line' }}>{a.synopsis}</p>}
      </div>

      <section style={{ gridColumn: '1 / -1' }} aria-labelledby="ficha">
        <h2 id="ficha">Ficha</h2>
        <dl className="facts">
          {groupCredits(a.credits).map(([role, names]) => (
            <div key={role}>
              <dt>{pt.creditRole[role]}</dt>
              <dd>{names.join(', ')}</dd>
            </div>
          ))}
          {school.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}
