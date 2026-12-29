'use client';

import { keys, useApi, useMe } from '@cs/client/react';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

function NavLink({ href, children, exact = false }: { href: string; children: ReactNode; exact?: boolean }) {
  const path = usePathname();
  const current = exact ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} aria-current={current ? 'page' : undefined}>
      {children}
    </Link>
  );
}

export function Header() {
  const { data: me } = useMe();
  const api = useApi();
  const qc = useQueryClient();
  const router = useRouter();

  const logout = async () => {
    await api.auth.logout();
    qc.setQueryData(keys.me, null);
    await qc.invalidateQueries();
    router.push('/');
  };

  return (
    <header className="header">
      <div className="inner">
        <Link href="/" className="brand" aria-label="Alfa, início">
          ALFA
        </Link>
        <nav aria-label="Principal">
          <NavLink href="/" exact>
            Início
          </NavLink>
          <NavLink href="/search">Pesquisar</NavLink>
          {me && (
            <NavLink href="/studio" exact>
              Studio
            </NavLink>
          )}
          {me && (
            <NavLink href="/studio/transfers">
              Transferências
              {me.pendingIncomingTransfers > 0 && (
                <span className="badge" aria-label={`${me.pendingIncomingTransfers} pendentes`}>
                  {me.pendingIncomingTransfers}
                </span>
              )}
            </NavLink>
          )}
          {me && <NavLink href="/studio/orgs">Organizações</NavLink>}
          {me?.user.isRoot && <NavLink href="/admin">Admin</NavLink>}
        </nav>
        {me ? (
          <div className="row">
            <Link href={`/@${me.user.handle}`} className="muted">
              @{me.user.handle}
            </Link>
            <button className="secondary" onClick={logout}>
              Sair
            </button>
          </div>
        ) : (
          <div className="row">
            <Link href="/login" className="button secondary">
              Entrar
            </Link>
            <Link href="/signup" className="button">
              Criar conta
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
