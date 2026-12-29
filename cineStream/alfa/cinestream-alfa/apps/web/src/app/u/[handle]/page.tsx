'use client';

import { useUserProfile } from '@cs/client/react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AssetGrid } from '../../../components/asset-grid';
import { EmptyState, ErrorState, SkeletonGrid } from '../../../components/ui';

export default function UserPage() {
  const { handle } = useParams<{ handle: string }>();
  const profile = useUserProfile(decodeURIComponent(handle));

  if (profile.isPending) return <SkeletonGrid />;
  if (profile.isError) {
    if ((profile.error as { status?: number }).status === 404)
      return (
        <EmptyState title="Esta pessoa não existe.">
          <Link href="/" className="button">
            Ir para o início
          </Link>
        </EmptyState>
      );
    return <ErrorState error={profile.error} onRetry={() => profile.refetch()} home />;
  }
  const p = profile.data;
  return (
    <>
      <h1>{p.displayName}</h1>
      <p className="muted">@{p.handle}</p>
      <AssetGrid items={p.assets} empty={<EmptyState title="Ainda sem vídeos públicos." />} />
    </>
  );
}
