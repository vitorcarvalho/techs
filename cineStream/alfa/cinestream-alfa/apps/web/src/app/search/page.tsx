'use client';

import { usePublicAssets } from '@cs/client/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AssetGrid } from '../../components/asset-grid';
import { EmptyState, ErrorState, SkeletonGrid } from '../../components/ui';

function Results({ q }: { q: string }) {
  const router = useRouter();
  const assets = usePublicAssets({ q, limit: 48 });
  if (assets.isPending) return <SkeletonGrid />;
  if (assets.isError) return <ErrorState error={assets.error} onRetry={() => assets.refetch()} />;
  return (
    <AssetGrid
      items={assets.data.items}
      empty={
        <EmptyState title={`Sem resultados para "${q}".`}>
          <p className="muted">Experimente outra palavra: título, nome de quem realizou ou instituição.</p>
          <button className="secondary" onClick={() => router.replace('/search')}>
            Limpar pesquisa
          </button>
        </EmptyState>
      }
    />
  );
}

function Search() {
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get('q')?.trim() ?? '';
  const [text, setText] = useState(q);

  return (
    <>
      <h1>Pesquisar</h1>
      <form
        className="search-box"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          router.replace(t ? `/search?q=${encodeURIComponent(t)}` : '/search');
        }}
      >
        <label htmlFor="q" className="visually-hidden">
          Pesquisar vídeos
        </label>
        <input
          id="q"
          type="search"
          autoFocus
          placeholder="Título, realização, instituição…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit">Pesquisar</button>
      </form>
      {q ? <Results key={q} q={q} /> : <p className="muted">Escreva o que procura e carregue em Enter.</p>}
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<SkeletonGrid />}>
      <Search />
    </Suspense>
  );
}
