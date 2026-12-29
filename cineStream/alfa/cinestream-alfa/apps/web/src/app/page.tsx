'use client';

import { pt } from '@cs/client';
import { useInstitutions, useMe, usePublicAssets } from '@cs/client/react';
import { Scope, type PublicAssetQuery } from '@cs/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { AssetGrid } from '../components/asset-grid';
import { EmptyState, ErrorState, SkeletonGrid } from '../components/ui';

const PAGE = 24;

export default function HomePage() {
  const { data: me } = useMe();
  const institutions = useInstitutions();
  const [filters, setFilters] = useState<PublicAssetQuery>({});
  const [limit, setLimit] = useState(PAGE);
  const assets = usePublicAssets({ ...filters, limit });
  const activeCount = Object.values(filters).filter(Boolean).length;
  const hasFilters = activeCount > 0;
  const [showFilters, setShowFilters] = useState(false);

  const set = (patch: Partial<PublicAssetQuery>) => {
    setLimit(PAGE);
    setFilters((f) => ({ ...f, ...patch }));
  };

  return (
    <>
      <div className="row">
        <h1 style={{ marginBottom: '0.5rem' }}>Filmes de escolas e criadores</h1>
        <span className="spacer" />
        <button
          type="button"
          className="secondary filters-toggle"
          aria-expanded={showFilters}
          aria-controls="filters"
          onClick={() => setShowFilters((v) => !v)}
        >
          Filtros{activeCount > 0 && <span className="badge">{activeCount}</span>}
        </button>
      </div>

      <form id="filters" className={`filters${showFilters ? ' open' : ''}`} role="search" aria-label="Filtros" onSubmit={(e) => e.preventDefault()}>
        <div>
          <label htmlFor="f-scope">Âmbito</label>
          <select id="f-scope" value={filters.scope ?? ''} onChange={(e) => set({ scope: (e.target.value || undefined) as PublicAssetQuery['scope'] })}>
            <option value="">Todos</option>
            {Scope.options.map((s) => (
              <option key={s} value={s}>
                {pt.scope[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-inst">Instituição</label>
          <select id="f-inst" value={filters.institution ?? ''} onChange={(e) => set({ institution: e.target.value || undefined })}>
            <option value="">Todas</option>
            {institutions.data?.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.shortName ?? i.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-country">País</label>
          <input
            id="f-country"
            maxLength={2}
            placeholder="PT"
            value={filters.country ?? ''}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              set({ country: v.length === 2 ? v : undefined });
            }}
          />
        </div>
        {hasFilters && (
          <button type="button" className="secondary" onClick={() => set({ scope: undefined, institution: undefined, country: undefined })}>
            Limpar filtros
          </button>
        )}
      </form>

      {assets.isPending ? (
        <SkeletonGrid />
      ) : assets.isError ? (
        <ErrorState error={assets.error} onRetry={() => assets.refetch()} />
      ) : (
        <>
          <AssetGrid
            items={assets.data.items}
            empty={
              <EmptyState title={hasFilters ? 'Nenhum vídeo com estes filtros.' : 'Ainda não há vídeos públicos.'}>
                {me && !hasFilters && (
                  <Link href="/studio" className="button">
                    Carregar o primeiro
                  </Link>
                )}
              </EmptyState>
            }
          />
          {assets.data.nextCursor && limit < 100 && (
            <div className="row" style={{ justifyContent: 'center', marginTop: '1.5rem' }}>
              <button className="secondary" onClick={() => setLimit((l) => Math.min(100, l + PAGE))} disabled={assets.isFetching}>
                {assets.isFetching ? 'A carregar…' : 'Ver mais'}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
