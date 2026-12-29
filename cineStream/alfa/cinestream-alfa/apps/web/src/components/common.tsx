'use client';

import { pt } from '@cs/client';
import type { AssetStatus, Capability, Owner } from '@cs/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useToast } from './ui';

export const ownerName = (o: Owner) => (o.type === 'user' ? o.displayName : o.name);
export const ownerHref = (o: Owner) => (o.type === 'user' ? `/@${o.handle}` : `/o/${o.slug}`);

export function OwnerLink({ owner }: { owner: Owner }) {
  return <Link href={ownerHref(owner)}>{ownerName(owner)}</Link>;
}

/**
 * Botão ligado a uma `capability` da API. Quando não é permitido, fica desactivado e o motivo
 * aparece em texto ao lado (não só no hover — init §26: não depender de rato nem só de cor).
 */
export function CapButton({
  cap,
  onClick,
  children,
  variant = 'secondary',
  busy = false,
}: {
  cap: Capability;
  onClick: () => void;
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
}) {
  const reason = !cap.allowed && cap.reason ? pt.reason[cap.reason] : undefined;
  return (
    <span className="cap">
      <button
        className={variant === 'primary' ? undefined : variant}
        disabled={!cap.allowed || busy}
        onClick={onClick}
        title={reason}
      >
        {children}
      </button>
      {reason && <span className="hint">{reason}</span>}
    </span>
  );
}

const statusIcon: Record<AssetStatus, string> = { uploading: '↑', processing: '⟳', ready: '✓', failed: '⚠' };
const statusClass: Record<AssetStatus, string> = { uploading: 'warn', processing: 'warn', ready: 'good', failed: 'bad' };

/** Estado com ícone + texto (não só cor). */
export function StatusTag({ status, pct }: { status: AssetStatus; pct?: number | null }) {
  return (
    <span className={`tag ${statusClass[status]}`}>
      <span aria-hidden="true">{statusIcon[status]}</span>
      {pt.status[status]}
      {status === 'processing' && pct != null ? ` ${pct}%` : ''}
    </span>
  );
}

export function useCopyLink() {
  const toast = useToast();
  return async (path: string) => {
    const url = new URL(path, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copiado.');
    } catch {
      // Em HTTP simples (sem HTTPS) a API de clipboard pode não existir; mostramos o link para copiar à mão.
      window.prompt('Copie o link:', url);
    }
  };
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-PT');
}
