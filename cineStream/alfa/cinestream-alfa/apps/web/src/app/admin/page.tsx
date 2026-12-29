'use client';

import { errorMessage, fieldErrors, formatBytes, pt } from '@cs/client';
import { useAdminOverview, useApi } from '@cs/client/react';
import type { Me } from '@cs/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { formatDate, StatusTag } from '../../components/common';
import { RequireLogin } from '../../components/require-login';
import { Dialog, EmptyState, ErrorState, Field, ProgressBar, SkeletonLines, useToast } from '../../components/ui';

function ResetPassword({ handle, onClose }: { handle: string; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const message = fieldErrors(error).password ?? (error ? errorMessage(error) : null);

  return (
    <Dialog title={`Nova palavra-passe para @${handle}`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.admin.resetPassword(handle, password);
            toast('Palavra-passe reposta. As sessões abertas dessa pessoa terminaram.');
            onClose();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="new-password" label="Palavra-passe (mínimo 8 caracteres)" error={message}>
          <input id="new-password" type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!message} />
        </Field>
        <div className="row" style={{ marginTop: '1rem' }}>
          <button type="submit" disabled={busy || password.length < 8}>
            Repor
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Admin({ me }: { me: Me }) {
  const overview = useAdminOverview();
  const [reset, setReset] = useState<string | null>(null);

  if (!me.user.isRoot) return <EmptyState title="Só a conta root acede a esta página." />;
  if (overview.isPending) return <SkeletonLines lines={6} />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => overview.refetch()} />;
  const o = overview.data;
  const usedPct = o.disk ? Math.round(((o.disk.totalBytes - o.disk.freeBytes) / o.disk.totalBytes) * 100) : null;

  return (
    <>
      <h1>Administração</h1>
      <dl className="facts panel">
        <div>
          <dt>Utilizadores</dt>
          <dd>{o.counts.users}</dd>
        </div>
        <div>
          <dt>Organizações</dt>
          <dd>{o.counts.orgs}</dd>
        </div>
        <div>
          <dt>Vídeos</dt>
          <dd>{o.counts.assets}</dd>
        </div>
        <div>
          <dt>Na fila</dt>
          <dd>{o.counts.queuedJobs}</dd>
        </div>
        {o.disk && (
          <div>
            <dt>Disco de media</dt>
            <dd>
              {formatBytes(o.disk.freeBytes)} livres de {formatBytes(o.disk.totalBytes)}
              <ProgressBar value={usedPct} label="Disco usado" />
            </dd>
          </div>
        )}
      </dl>

      <h2>Processamentos falhados</h2>
      {o.failedJobs.length ? (
        <div className="table-wrap">
          <table className="responsive">
            <thead>
              <tr>
                <th scope="col">Vídeo</th>
                <th scope="col">Tentativas</th>
                <th scope="col">Erro técnico</th>
              </tr>
            </thead>
            <tbody>
              {o.failedJobs.map((j) => (
                <tr key={j.id}>
                  <td data-label="Vídeo">{j.publicId}</td>
                  <td data-label="Tentativas">{j.attempts}</td>
                  <td data-label="Erro">
                    <code style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem' }}>{j.lastError ?? '—'}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Nenhum.</p>
      )}

      <h2>Vídeos</h2>
      <div className="table-wrap">
        <table className="responsive">
          <thead>
            <tr>
              <th scope="col">Título</th>
              <th scope="col">Estado</th>
              <th scope="col">Visibilidade</th>
              <th scope="col">Dono</th>
              <th scope="col">Criado</th>
            </tr>
          </thead>
          <tbody>
            {o.assets.map((a) => (
              <tr key={a.publicId}>
                <td className="cell-title">
                  {a.title}
                  <div className="hint">{a.publicId}</div>
                </td>
                <td data-label="Estado">
                  <StatusTag status={a.status} />
                  {a.errorMessage && <div className="hint">{a.errorMessage}</div>}
                </td>
                <td data-label="Visibilidade">
                  {pt.visibility[a.visibility]}
                  {a.transferPending && <div className="tag warn">⇄ pendente</div>}
                </td>
                <td data-label="Dono">{a.owner}</td>
                <td data-label="Criado">{formatDate(a.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">O root não vê o conteúdo de vídeos privados de outros; aqui só aparecem metadados técnicos.</p>

      <h2>Utilizadores</h2>
      <div className="table-wrap">
        <table className="responsive">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              <th scope="col">Email</th>
              <th scope="col">Criada</th>
              <th scope="col">
                <span className="visually-hidden">Acções</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {o.users.map((u) => (
              <tr key={u.handle}>
                <td className="cell-title">
                  <Link href={`/@${u.handle}`}>{u.displayName}</Link> {u.isRoot && <span className="tag">root</span>}
                  <div className="hint">@{u.handle}</div>
                </td>
                <td data-label="Email">{u.email}</td>
                <td data-label="Criada">{formatDate(u.createdAt)}</td>
                <td className="cell-actions">
                  <button className="secondary" onClick={() => setReset(u.handle)}>
                    Repor palavra-passe
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Organizações</h2>
      <ul className="list">
        {o.orgs.map((g) => (
          <li key={g.slug} className="row">
            <Link href={`/o/${g.slug}`}>{g.name}</Link>
            <span className="muted">
              {g.country} · {g.members} membro(s)
            </span>
          </li>
        ))}
      </ul>

      {reset && <ResetPassword handle={reset} onClose={() => setReset(null)} />}
    </>
  );
}

export default function AdminPage() {
  return <RequireLogin>{(me) => <Admin me={me} />}</RequireLogin>;
}
