'use client';

import { pt } from '@cs/client';
import { useOrg } from '@cs/client/react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AssetGrid } from '../../../components/asset-grid';
import { EmptyState, ErrorState, SkeletonGrid } from '../../../components/ui';

export default function OrgPage() {
  const { slug } = useParams<{ slug: string }>();
  const org = useOrg(slug);

  if (org.isPending) return <SkeletonGrid />;
  if (org.isError) {
    if ((org.error as { status?: number }).status === 404)
      return (
        <EmptyState title="Esta organização não existe.">
          <Link href="/" className="button">
            Ir para o início
          </Link>
        </EmptyState>
      );
    return <ErrorState error={org.error} onRetry={() => org.refetch()} home />;
  }
  const o = org.data;
  return (
    <>
      <div className="row">
        <h1 style={{ marginBottom: 0 }}>{o.name}</h1>
        <span className="spacer" />
        {o.myRole && (
          <Link href={`/studio/orgs/${o.slug}`} className="button secondary">
            {o.canManageMembers ? 'Gerir membros' : 'Ver membros'}
          </Link>
        )}
      </div>
      <p className="muted">
        {[o.institution, o.country].filter(Boolean).join(' · ')}
        {o.myRole && ` · O seu papel: ${pt.orgRole[o.myRole]}`}
      </p>
      <AssetGrid items={o.assets} empty={<EmptyState title="Ainda sem vídeos públicos." />} />
    </>
  );
}
