'use client';

import { useMe } from '@cs/client/react';
import type { Me } from '@cs/contracts';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

/** Redirecciona para /login quando não há sessão. A autorização a sério é sempre da API. */
export function RequireLogin({ children }: { children: (me: Me) => ReactNode }) {
  const { data: me, isLoading } = useMe();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!isLoading && me === null) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [isLoading, me, path, router]);

  if (!me) return <p className="muted">A carregar…</p>;
  return <>{children(me)}</>;
}
