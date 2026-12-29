'use client';

import { errorMessage } from '@cs/client';
import { useStudioMutation, useTransfers } from '@cs/client/react';
import type { TransferItem } from '@cs/contracts';
import Link from 'next/link';
import { CardImage } from '../../../components/asset-grid';
import { CapButton, formatDate, ownerName } from '../../../components/common';
import { RequireLogin } from '../../../components/require-login';
import { EmptyState, ErrorState, SkeletonLines, useToast } from '../../../components/ui';

function Row({ t, incoming }: { t: TransferItem; incoming: boolean }) {
  const toast = useToast();
  const accept = useStudioMutation((api, id: string) => api.transfers.accept(id));
  const reject = useStudioMutation((api, id: string) => api.transfers.reject(id));
  const cancel = useStudioMutation((api, id: string) => api.transfers.cancel(id));
  const busy = accept.isPending || reject.isPending || cancel.isPending;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <tr>
      <td className="cell-image">
        <CardImage src={t.asset.cardUrl} />
      </td>
      <td className="cell-title">
        <strong>{t.asset.title}</strong>
        <div className="hint">
          {incoming ? `De ${ownerName(t.from)} (pedido por @${t.requestedBy.handle})` : `Para ${ownerName(t.to)}`}
        </div>
      </td>
      <td data-label="Pedido">{formatDate(t.createdAt)}</td>
      <td data-label="Expira">{formatDate(t.expiresAt)}</td>
      <td className="cell-actions">
        <div className="actions">
          {incoming ? (
            <>
              <CapButton cap={t.capabilities.accept} variant="primary" busy={busy} onClick={() => run(() => accept.mutateAsync(t.id), 'Transferência aceite. O vídeo está no seu Studio, privado.')}>
                Aceitar
              </CapButton>
              <CapButton cap={t.capabilities.reject} busy={busy} onClick={() => run(() => reject.mutateAsync(t.id), 'Pedido recusado.')}>
                Recusar
              </CapButton>
            </>
          ) : (
            <CapButton cap={t.capabilities.cancel} busy={busy} onClick={() => run(() => cancel.mutateAsync(t.id), 'Pedido cancelado.')}>
              Cancelar pedido
            </CapButton>
          )}
        </div>
      </td>
    </tr>
  );
}

function Table({ items, incoming }: { items: TransferItem[]; incoming: boolean }) {
  return (
    <div className="table-wrap">
      <table className="responsive">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Cartão</span>
            </th>
            <th scope="col">Vídeo</th>
            <th scope="col">Pedido</th>
            <th scope="col">Expira</th>
            <th scope="col">
              <span className="visually-hidden">Acções</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <Row key={t.id} t={t} incoming={incoming} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Transfers() {
  const inbox = useTransfers();
  if (inbox.isPending) return <SkeletonLines lines={4} />;
  if (inbox.isError) return <ErrorState error={inbox.error} onRetry={() => inbox.refetch()} />;
  const { incoming, outgoing } = inbox.data;
  return (
    <>
      <h1>Transferências</h1>
      <h2>Recebidas</h2>
      {incoming.length ? (
        <Table items={incoming} incoming />
      ) : (
        <EmptyState title="Sem pedidos recebidos.">
          <p className="muted">Quando alguém lhe transferir um vídeo (a si ou a uma organização que gere), aparece aqui.</p>
        </EmptyState>
      )}
      <h2>Enviadas</h2>
      {outgoing.length ? (
        <Table items={outgoing} incoming={false} />
      ) : (
        <EmptyState title="Sem pedidos enviados.">
          <p className="muted">
            Para transferir, abra um vídeo no <Link href="/studio">Studio</Link> e use “Transferir propriedade”.
          </p>
        </EmptyState>
      )}
    </>
  );
}

export default function TransfersPage() {
  return <RequireLogin>{() => <Transfers />}</RequireLogin>;
}
