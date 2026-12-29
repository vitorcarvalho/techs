import { ApiErrorBody, type ErrorCode } from '@cs/contracts';
import type { z } from 'zod';

/** Web: cookie (o browser trata dele). App móvel: token guardado pelo cliente. */
export type AuthTransport = { kind: 'cookie' } | { kind: 'bearer'; getToken: () => string | null | Promise<string | null> };

export type HttpOptions = {
  /** '' na web (mesmo host); URL completo na app móvel. */
  baseUrl: string;
  auth: AuthTransport;
  fetch?: typeof fetch;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'network',
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export type Http = {
  request<T>(method: string, path: string, opts?: { body?: unknown; query?: Record<string, unknown>; schema?: z.ZodType<T> }): Promise<T>;
  options: HttpOptions;
};

export function buildQuery(query: Record<string, unknown> | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function createHttp(options: HttpOptions): Http {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function request<T>(
    method: string,
    path: string,
    opts: { body?: unknown; query?: Record<string, unknown>; schema?: z.ZodType<T> } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    if (options.auth.kind === 'bearer') {
      const token = await options.auth.getToken();
      if (token) headers.authorization = `Bearer ${token}`;
    }

    let res: Response;
    try {
      res = await doFetch(`${options.baseUrl}${path}${buildQuery(opts.query)}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: options.auth.kind === 'cookie' ? 'same-origin' : 'omit',
      });
    } catch (err) {
      throw new ApiError(0, 'network', (err as Error).message);
    }

    if (res.status === 204) return undefined as T;
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = ApiErrorBody.safeParse(json);
      if (parsed.success) {
        const e = parsed.data.error;
        throw new ApiError(res.status, e.code, e.message, e.fields);
      }
      throw new ApiError(res.status, res.status >= 500 ? 'internal' : 'bad_request', `HTTP ${res.status}`);
    }
    return opts.schema ? opts.schema.parse(json) : (json as T);
  }

  return { request, options };
}
