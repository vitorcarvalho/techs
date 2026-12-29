import { describe, expect, it, vi } from 'vitest';
import { ApiError, buildQuery, createApi, createHttp, errorMessage, fieldErrors, formatBytes, formatDuration, pt, studioPollInterval, tusOptionsFrom } from './index';

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('http', () => {
  it('cookie: envia credenciais do mesmo site e não põe Authorization', async () => {
    const f = fakeFetch(200, { items: [] });
    const http = createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: f as unknown as typeof fetch });
    await http.request('GET', '/api/v1/institutions', { query: { q: 'estc', empty: '' } });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/v1/institutions?q=estc');
    expect(init?.credentials).toBe('same-origin');
    expect((init?.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('bearer: põe o token e não envia cookies', async () => {
    const f = fakeFetch(200, {});
    const http = createHttp({ baseUrl: 'https://x', auth: { kind: 'bearer', getToken: () => 'tok' }, fetch: f as unknown as typeof fetch });
    await http.request('POST', '/api/v1/auth/logout', { body: {} });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://x/api/v1/auth/logout');
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect((init?.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(init?.credentials).toBe('omit');
  });

  it('converte o corpo de erro da API em ApiError com código', async () => {
    const f = fakeFetch(409, { error: { code: 'transfer_pending', message: 'x' } });
    const api = createApi(createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: f as unknown as typeof fetch }));
    const err = await api.studio.remove('aaaaaaaaaaa').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('transfer_pending');
    expect(errorMessage(err)).toBe(pt.error.transfer_pending);
  });

  it('erro sem corpo conhecido vira internal / bad_request', async () => {
    const f500 = fakeFetch(500, 'oops');
    const http = createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: f500 as unknown as typeof fetch });
    await expect(http.request('GET', '/x')).rejects.toMatchObject({ code: 'internal', status: 500 });
  });

  it('falha de rede vira ApiError network', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const http = createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: f as unknown as typeof fetch });
    const err = (await http.request('GET', '/x').catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe('network');
    expect(errorMessage(err)).toBe(pt.error.network);
  });

  it('204 devolve undefined', async () => {
    const http = createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: fakeFetch(204, null) as unknown as typeof fetch });
    await expect(http.request('DELETE', '/x')).resolves.toBeUndefined();
  });

  it('valida a resposta com o esquema do contrato', async () => {
    const api = createApi(createHttp({ baseUrl: '', auth: { kind: 'cookie' }, fetch: fakeFetch(200, { wrong: true }) as unknown as typeof fetch }));
    await expect(api.auth.me()).rejects.toThrow();
  });
});

describe('upload e utilitários', () => {
  const upload = { endpoint: '/files/', chunkSize: 1024, metadata: { assetId: '6f1c3c2e-6e8a-4b51-9f6f-1b2c3d4e5f60', filename: 'a.mov' } };

  it('tusOptionsFrom usa o que a API devolve', async () => {
    const o = await tusOptionsFrom(upload, { kind: 'cookie' });
    expect(o.endpoint).toBe('/files/');
    expect(o.chunkSize).toBe(1024);
    expect(o.metadata).toEqual(upload.metadata);
    expect(o.headers).toEqual({});
  });

  it('tusOptionsFrom com bearer acrescenta Authorization (app móvel)', async () => {
    const o = await tusOptionsFrom(upload, { kind: 'bearer', getToken: async () => 't' }, 'https://h');
    expect(o.endpoint).toBe('https://h/files/');
    expect(o.headers.authorization).toBe('Bearer t');
  });

  it('polling só enquanto carrega ou processa', () => {
    expect(studioPollInterval('uploading')).toBe(3000);
    expect(studioPollInterval('processing')).toBe(3000);
    expect(studioPollInterval('ready')).toBe(false);
    expect(studioPollInterval(undefined)).toBe(false);
  });

  it('formatos', () => {
    expect(formatDuration(761_000)).toBe('12:41');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatDuration(null)).toBe('—');
    expect(formatBytes(4_823_112_099)).toBe('4,5 GB');
    expect(formatBytes(512)).toBe('512 B');
    expect(buildQuery({ a: 1, b: undefined, c: null })).toBe('?a=1');
    expect(buildQuery(undefined)).toBe('');
  });

  it('errorMessage para erros desconhecidos', () => {
    expect(errorMessage(new Error('x'))).toBe(pt.error.internal);
  });

  it('fieldErrors traduz validação e conflitos para o campo certo', () => {
    const validation = new ApiError(400, 'validation_failed', 'x', {
      handle: 'handle_format',
      password: 'Too small: expected string to have >=8 characters',
      'org.country': 'country_format',
      title: 'qualquer coisa',
    });
    expect(fieldErrors(validation)).toEqual({
      handle: pt.field.handle_format,
      password: pt.field.password_short,
      'org.country': pt.field.country_format,
      title: pt.field.invalid,
    });
    expect(fieldErrors(new ApiError(409, 'email_taken', 'x'))).toEqual({ email: pt.error.email_taken });
    expect(fieldErrors(new Error('x'))).toEqual({});
  });
});
