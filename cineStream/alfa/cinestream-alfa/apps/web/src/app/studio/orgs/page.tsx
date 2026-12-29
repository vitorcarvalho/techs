'use client';

import { errorMessage, fieldErrors, pt } from '@cs/client';
import { useInstitutions, useStudioMutation } from '@cs/client/react';
import type { CreateOrgRequest, Me } from '@cs/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { RequireLogin } from '../../../components/require-login';
import { EmptyState, Field, useToast } from '../../../components/ui';
import { slugify } from '../../../lib/text';

function CreateOrg() {
  const toast = useToast();
  const institutions = useInstitutions();
  const create = useStudioMutation((api, body: CreateOrgRequest) => api.orgs.create(body));
  const [form, setForm] = useState({ name: '', slug: '', institutionId: '', country: 'PT' });
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const f = fieldErrors(error);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const org = await create.mutateAsync({
        name: form.name,
        slug: form.slug,
        country: form.country,
        institutionId: form.institutionId || undefined,
      });
      toast(`Organização “${org.name}” criada.`);
      setForm({ name: '', slug: '', institutionId: '', country: 'PT' });
      setSlugTouched(false);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <form className="panel" onSubmit={submit} noValidate style={{ maxWidth: '32rem' }}>
      <Field id="org-name" label="Nome" error={f.name}>
        <input
          id="org-name"
          value={form.name}
          aria-invalid={!!f.name}
          onChange={(e) => {
            const name = e.target.value;
            setForm((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(name) }));
          }}
        />
      </Field>
      <Field id="org-slug" label="Endereço curto" error={f.slug} hint={`A página fica em /o/${form.slug || 'endereco'}`}>
        <input
          id="org-slug"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={form.slug}
          aria-invalid={!!f.slug}
          onChange={(e) => {
            setSlugTouched(true);
            setForm((x) => ({ ...x, slug: e.target.value.toLowerCase() }));
          }}
        />
      </Field>
      <Field id="org-inst" label="Instituição" error={f.institutionId}>
        <select id="org-inst" value={form.institutionId} onChange={(e) => setForm((x) => ({ ...x, institutionId: e.target.value }))}>
          <option value="">Outra / não está na lista</option>
          {institutions.data?.items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </Field>
      <Field id="org-country" label="País" error={f.country}>
        <input id="org-country" maxLength={2} value={form.country} aria-invalid={!!f.country} onChange={(e) => setForm((x) => ({ ...x, country: e.target.value.toUpperCase() }))} />
      </Field>
      {error != null && Object.keys(f).length === 0 && (
        <p className="field-error" role="alert">
          ⚠ {errorMessage(error)}
        </p>
      )}
      <div className="row" style={{ marginTop: '1rem' }}>
        <button type="submit" disabled={create.isPending || !form.name.trim()}>
          {create.isPending ? 'A criar…' : 'Criar organização'}
        </button>
      </div>
    </form>
  );
}

function Orgs({ me }: { me: Me }) {
  return (
    <>
      <h1>Organizações</h1>
      {me.orgs.length ? (
        <ul className="list">
          {me.orgs.map((o) => (
            <li key={o.slug} className="row">
              <Link href={`/o/${o.slug}`}>
                <strong>{o.name}</strong>
              </Link>
              <span className="tag">{pt.orgRole[o.role]}</span>
              <span className="spacer" />
              <Link href={`/studio/orgs/${o.slug}`} className="button secondary">
                Membros
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Ainda não pertence a nenhuma organização.">
          <p className="muted">Uma organização (escola, colectivo, produtora) pode ser dona de vídeos e ter vários membros.</p>
        </EmptyState>
      )}
      <h2>Criar organização</h2>
      <CreateOrg />
    </>
  );
}

export default function OrgsPage() {
  return <RequireLogin>{(me) => <Orgs me={me} />}</RequireLogin>;
}
