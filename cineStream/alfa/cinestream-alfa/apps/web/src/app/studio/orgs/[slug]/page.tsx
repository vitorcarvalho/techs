'use client';

import { errorMessage, fieldErrors, pt } from '@cs/client';
import { keys, useApi, useOrg, useOrgMembers } from '@cs/client/react';
import type { OrgMember, OrgRole } from '@cs/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { formatDate } from '../../../../components/common';
import { RequireLogin } from '../../../../components/require-login';
import { Dialog, EmptyState, ErrorState, Field, SkeletonLines, useToast } from '../../../../components/ui';

function useMemberMutation<T>(slug: string, fn: (args: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.members(slug) }),
        qc.invalidateQueries({ queryKey: keys.org(slug) }),
        qc.invalidateQueries({ queryKey: keys.me }),
      ]),
  });
}

function MemberRow({ slug, m }: { slug: string; m: OrgMember }) {
  const api = useApi();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const setRole = useMemberMutation(slug, (role: OrgRole) => api.orgs.setRole(slug, m.handle, role));
  const remove = useMemberMutation(slug, () => api.orgs.removeMember(slug, m.handle));

  return (
    <tr>
      <td className="cell-title">
        <Link href={`/@${m.handle}`}>{m.displayName}</Link>
        <div className="hint">@{m.handle}</div>
      </td>
      <td data-label="Papel">
        {m.assignableRoles.length > 0 ? (
          <>
            <label htmlFor={`role-${m.handle}`} className="visually-hidden">
              Papel de {m.displayName}
            </label>
            <select
              id={`role-${m.handle}`}
              value={m.role}
              disabled={setRole.isPending}
              style={{ width: 'auto' }}
              onChange={async (e) => {
                try {
                  await setRole.mutateAsync(e.target.value as OrgRole);
                  toast('Papel actualizado.');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              }}
            >
              {[...new Set([m.role, ...m.assignableRoles])].map((r) => (
                <option key={r} value={r}>
                  {pt.orgRole[r]}
                </option>
              ))}
            </select>
          </>
        ) : (
          pt.orgRole[m.role]
        )}
      </td>
      <td data-label="Desde">{formatDate(m.joinedAt)}</td>
      <td className="cell-actions">
        {m.removable && (
          <button className="danger" onClick={() => setConfirm(true)}>
            Remover
          </button>
        )}
        {confirm && (
          <Dialog title={`Remover ${m.displayName}?`} onClose={() => setConfirm(false)}>
            <p>Deixa de ver os vídeos privados da organização e de os gerir.</p>
            <div className="row">
              <button
                className="danger"
                disabled={remove.isPending}
                onClick={async () => {
                  try {
                    await remove.mutateAsync(undefined);
                    toast('Membro removido.');
                  } catch (err) {
                    toast(errorMessage(err), 'error');
                  }
                  setConfirm(false);
                }}
              >
                Remover
              </button>
              <button className="secondary" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
            </div>
          </Dialog>
        )}
      </td>
    </tr>
  );
}

function AddMember({ slug, roles }: { slug: string; roles: OrgRole[] }) {
  const api = useApi();
  const toast = useToast();
  const [handle, setHandle] = useState('');
  const [role, setRole] = useState<OrgRole>(roles.includes('member') ? 'member' : roles[0]!);
  const [error, setError] = useState<unknown>(null);
  const add = useMemberMutation(slug, (args: { handle: string; role: OrgRole }) => api.orgs.addMember(slug, args.handle, args.role));
  const f = fieldErrors(error);
  const message = f.handle ?? (error ? errorMessage(error) : null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await add.mutateAsync({ handle: handle.trim().replace(/^@/, '').toLowerCase(), role });
      toast('Membro adicionado.');
      setHandle('');
    } catch (err) {
      setError(err);
    }
  };

  return (
    <form className="row" onSubmit={submit} style={{ alignItems: 'end' }} noValidate>
      <div style={{ flex: 1, minWidth: '12rem' }}>
        <Field id="new-member" label="Handle da pessoa" error={message}>
          <input id="new-member" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@handle" value={handle} onChange={(e) => setHandle(e.target.value)} aria-invalid={!!message} />
        </Field>
      </div>
      <div>
        <label htmlFor="new-role">Papel</label>
        <select id="new-role" value={role} onChange={(e) => setRole(e.target.value as OrgRole)} style={{ width: 'auto' }}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {pt.orgRole[r]}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" disabled={!handle.trim() || add.isPending}>
        Adicionar
      </button>
    </form>
  );
}

function Members() {
  const { slug } = useParams<{ slug: string }>();
  const org = useOrg(slug);
  const members = useOrgMembers(slug);

  if (org.isPending || members.isPending) return <SkeletonLines lines={4} />;
  if (org.isError) return <ErrorState error={org.error} onRetry={() => org.refetch()} home />;
  if (members.isError) {
    if ((members.error as { status?: number }).status === 403)
      return <EmptyState title="Só membros da organização vêem esta página." />;
    return <ErrorState error={members.error} onRetry={() => members.refetch()} />;
  }

  return (
    <>
      <p>
        <Link href="/studio/orgs">← Organizações</Link>
      </p>
      <h1>{org.data.name}: membros</h1>
      <p className="muted">
        Owner e Admin gerem membros e vídeos da organização. Membro vê os vídeos privados, mas não os gere.
      </p>
      <div className="table-wrap">
        <table className="responsive">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              <th scope="col">Papel</th>
              <th scope="col">Desde</th>
              <th scope="col">
                <span className="visually-hidden">Acções</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {members.data.items.map((m) => (
              <MemberRow key={m.handle} slug={slug} m={m} />
            ))}
          </tbody>
        </table>
      </div>
      {members.data.addableRoles.length > 0 && (
        <>
          <h2>Adicionar membro</h2>
          <AddMember slug={slug} roles={members.data.addableRoles} />
        </>
      )}
    </>
  );
}

export default function MembersPage() {
  return <RequireLogin>{() => <Members />}</RequireLogin>;
}
