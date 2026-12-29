import { describe, expect, it, vi } from 'vitest';
import { createApi, createHttp } from './index';

/** Cada função do cliente chama o método e o caminho certos (o contrato com a API, partilhado com a app móvel). */
function recordingApi(respond: () => Response = () => new Response(null, { status: 204 })) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    return respond();
  });
  const api = createApi(createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: fetch as unknown as typeof globalThis.fetch }));
  return { api, calls };
}

describe('createApi', () => {
  it('mapeia cada operação para o método e caminho da API', async () => {
    const { api, calls } = recordingApi();
    const all: [() => Promise<unknown>, string][] = [
      [() => api.auth.logout(), 'POST /api/v1/auth/logout'],
      [() => api.orgs.addMember('escola', 'ana', 'member'), 'POST /api/v1/orgs/escola/members'],
      [() => api.orgs.setRole('escola', 'ana', 'admin'), 'PATCH /api/v1/orgs/escola/members/ana'],
      [() => api.orgs.removeMember('escola', 'ana'), 'DELETE /api/v1/orgs/escola/members/ana'],
      [() => api.studio.remove('abcdefghijk'), 'DELETE /api/v1/studio/assets/abcdefghijk'],
      [() => api.transfers.accept('t1'), 'POST /api/v1/studio/transfers/t1/accept'],
      [() => api.transfers.reject('t1'), 'POST /api/v1/studio/transfers/t1/reject'],
      [() => api.transfers.cancel('t1'), 'POST /api/v1/studio/transfers/t1/cancel'],
      [() => api.admin.resetPassword('ana', 'nova-pass-1'), 'POST /api/v1/admin/users/ana/password'],
    ];
    for (const [call] of all) await call();
    expect(calls).toEqual(all.map(([, expected]) => expected));
  });

  it('operações com resposta validam com o contrato (resposta vazia é rejeitada)', async () => {
    const { api, calls } = recordingApi(() => Response.json({}));
    const withSchema: (() => Promise<unknown>)[] = [
      () => api.auth.signup({ email: 'a@b.pt', handle: 'ana', displayName: 'Ana', password: '12345678', kind: 'student' }),
      () => api.auth.login({ email: 'a@b.pt', password: 'x' }),
      () => api.auth.me(),
      () => api.institutions.search('lis'),
      () => api.orgs.create({ name: 'Escola', slug: 'escola', country: 'PT' }),
      () => api.orgs.get('escola'),
      () => api.orgs.members('escola'),
      () => api.users.profile('ana'),
      () => api.assets.list({ q: 'curta', limit: 10 }),
      () => api.assets.get('abcdefghijk'),
      () => api.studio.create({ filename: 'a.mp4', size: 1, owner: { type: 'user' } }),
      () => api.studio.list(),
      () => api.studio.get('abcdefghijk'),
      () => api.studio.patch('abcdefghijk', { title: 'x' }),
      () => api.studio.retry('abcdefghijk'),
      () => api.studio.transfer('abcdefghijk', { type: 'org', slug: 'escola' }),
      () => api.transfers.inbox(),
      () => api.admin.overview(),
    ];
    for (const call of withSchema) await expect(call()).rejects.toThrow();
    expect(calls).toContain('GET /api/v1/institutions?q=lis');
    expect(calls).toContain('GET /api/v1/assets?q=curta&limit=10');
    expect(calls).toContain('POST /api/v1/studio/assets/abcdefghijk/transfer');
    expect(calls).toHaveLength(withSchema.length);
  });
});
