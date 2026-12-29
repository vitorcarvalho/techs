'use client';

import { errorMessage, fieldErrors } from '@cs/client';
import { keys, useApi, useInstitutions } from '@cs/client/react';
import type { SignupRequest } from '@cs/contracts';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Field } from '../../components/ui';
import { slugify } from '../../lib/text';

export default function SignupPage() {
  const api = useApi();
  const qc = useQueryClient();
  const router = useRouter();
  const institutions = useInstitutions();
  const [kind, setKind] = useState<SignupRequest['kind']>('student');
  const [form, setForm] = useState({ displayName: '', email: '', handle: '', password: '' });
  const [org, setOrg] = useState({ name: '', slug: '', institutionId: '', country: 'PT' });
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const fields = fieldErrors(error);
  const orgField = (k: string) => fields[`org.${k}`] ?? (k === 'slug' ? fields.slug : undefined);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.auth.signup({
        ...form,
        kind,
        org:
          kind === 'institution'
            ? { name: org.name, slug: org.slug, country: org.country.toUpperCase(), institutionId: org.institutionId || undefined }
            : undefined,
      });
      await qc.invalidateQueries({ queryKey: keys.me });
      router.push('/studio');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const input = (name: keyof typeof form, label: string, props: Record<string, unknown> = {}) => (
    <Field id={name} label={label} error={fields[name]}>
      <input
        id={name}
        value={form[name]}
        onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))}
        aria-invalid={!!fields[name]}
        required
        {...props}
      />
    </Field>
  );

  return (
    <div className="panel narrow">
      <h1>Criar conta</h1>
      <form onSubmit={submit} noValidate>
        <fieldset>
          <legend>Quem é?</legend>
          <label className="check">
            <input type="radio" name="kind" checked={kind === 'student'} onChange={() => setKind('student')} />
            Sou estudante ou criador
          </label>
          <label className="check">
            <input type="radio" name="kind" checked={kind === 'institution'} onChange={() => setKind('institution')} />
            Represento uma instituição
          </label>
        </fieldset>

        {input('displayName', 'Nome', { autoComplete: 'name', autoFocus: true })}
        {input('email', 'Email', { type: 'email', autoComplete: 'email' })}
        {input('handle', 'Handle (endereço do portefólio)', {
          autoComplete: 'username',
          autoCapitalize: 'none',
          autoCorrect: 'off',
          spellCheck: false,
          'aria-describedby': 'handle-hint',
          onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, handle: e.target.value.toLowerCase() })),
        })}
        <p className="hint" id="handle-hint">
          O seu portefólio fica em /@{form.handle || 'handle'}
        </p>
        {input('password', 'Palavra-passe', { type: 'password', autoComplete: 'new-password', minLength: 8 })}

        {kind === 'institution' && (
          <fieldset>
            <legend>Organização</legend>
            <Field id="org-name" label="Nome da organização" error={orgField('name')}>
              <input
                id="org-name"
                value={org.name}
                aria-invalid={!!orgField('name')}
                onChange={(e) => {
                  const name = e.target.value;
                  setOrg((o) => ({ ...o, name, slug: slugTouched ? o.slug : slugify(name) }));
                }}
              />
            </Field>
            <Field id="org-slug" label="Endereço curto" error={orgField('slug')} hint={`A página fica em /o/${org.slug || 'endereco'}`}>
              <input
                id="org-slug"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={org.slug}
                aria-invalid={!!orgField('slug')}
                onChange={(e) => {
                  setSlugTouched(true);
                  setOrg((o) => ({ ...o, slug: e.target.value.toLowerCase() }));
                }}
              />
            </Field>
            <Field id="org-inst" label="Instituição" error={orgField('institutionId')}>
              <select id="org-inst" value={org.institutionId} onChange={(e) => setOrg((o) => ({ ...o, institutionId: e.target.value }))}>
                <option value="">Outra / não está na lista</option>
                {institutions.data?.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="org-country" label="País" error={orgField('country')}>
              <input
                id="org-country"
                maxLength={2}
                value={org.country}
                aria-invalid={!!orgField('country')}
                onChange={(e) => setOrg((o) => ({ ...o, country: e.target.value.toUpperCase() }))}
              />
            </Field>
          </fieldset>
        )}

        {error != null && (
          <p className="field-error" role="alert">
            <span aria-hidden="true">⚠ </span>
            {errorMessage(error)}
          </p>
        )}
        <div className="row" style={{ marginTop: '1.25rem' }}>
          <button type="submit" disabled={busy}>
            {busy ? 'A criar…' : 'Criar conta'}
          </button>
          <Link href="/login">Já tenho conta</Link>
        </div>
      </form>
    </div>
  );
}
