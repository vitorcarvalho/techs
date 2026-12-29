'use client';

import { errorMessage, fieldErrors } from '@cs/client';
import { keys, useApi } from '@cs/client/react';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Field } from '../../components/ui';
import { safeNext } from '../../lib/text';

function LoginForm() {
  const api = useApi();
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const fields = fieldErrors(error);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.auth.login({ email, password });
      await qc.invalidateQueries({ queryKey: keys.me });
      router.push(safeNext(params.get('next')));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel narrow">
      <h1>Entrar</h1>
      <form onSubmit={submit} noValidate>
        <Field id="email" label="Email" error={fields.email}>
          <input id="email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!fields.email} />
        </Field>
        <Field id="password" label="Palavra-passe" error={fields.password}>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!fields.password}
          />
        </Field>
        {error != null && Object.keys(fields).length === 0 && (
          <p className="field-error" role="alert">
            <span aria-hidden="true">⚠ </span>
            {errorMessage(error)}
          </p>
        )}
        <div className="row" style={{ marginTop: '1.25rem' }}>
          <button type="submit" disabled={busy}>
            {busy ? 'A entrar…' : 'Entrar'}
          </button>
          <Link href="/signup">Criar conta</Link>
        </div>
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
