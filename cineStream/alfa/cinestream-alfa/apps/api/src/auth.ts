import type { SessionClient } from '@cs/contracts';
import type { Viewer } from '@cs/core';
import { deleteSession, findSessionUser, insertSession, rolesOf, type Sql, type UserRow } from '@cs/db';
import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from './errors';

export const SESSION_COOKIE = 'cs_session';

export type RequestAuth = {
  user: UserRow | null;
  viewer: Viewer;
  sessionId: string | null;
  transport: 'cookie' | 'bearer' | null;
};

export const ANONYMOUS: RequestAuth = { user: null, viewer: null, sessionId: null, transport: null };

export function sessionIdOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

type Headers = { authorization?: string | string[]; cookie?: string | string[] };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Sessão a partir de `Authorization: Bearer` (app móvel) ou do cookie (web), por esta ordem. */
export async function resolveAuth(sql: Sql, headers: Headers): Promise<RequestAuth> {
  const authz = first(headers.authorization);
  let token: string | null = null;
  let transport: RequestAuth['transport'] = null;
  if (authz?.startsWith('Bearer ')) {
    token = authz.slice(7).trim();
    transport = 'bearer';
  } else {
    const c = parseCookies(first(headers.cookie))[SESSION_COOKIE];
    if (c) {
      token = c;
      transport = 'cookie';
    }
  }
  if (!token) return ANONYMOUS;
  const sessionId = sessionIdOf(token);
  const user = await findSessionUser(sql, sessionId);
  if (!user) return ANONYMOUS;
  return {
    user,
    sessionId,
    transport,
    viewer: { userId: user.id, isRoot: user.isRoot, roles: await rolesOf(sql, user.id) },
  };
}

export async function createSession(
  sql: Sql,
  userId: string,
  client: SessionClient,
  days: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + days * 86_400_000);
  await insertSession(sql, { id: sessionIdOf(token), userId, client, expiresAt });
  return { token, expiresAt };
}

export async function endSession(sql: Sql, sessionId: string | null): Promise<void> {
  if (sessionId) await deleteSession(sql, sessionId);
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearSessionCookie(secure: boolean): string {
  return sessionCookie('', 0, secure);
}

/**
 * Protecção contra pedidos de outros sites para sessões por cookie: a origem tem de ser o
 * próprio host (serve para IP da LAN, nome Tailscale ou domínio, sem configurar nada).
 */
export function assertSameOrigin(headers: { origin?: string; host?: string; 'x-forwarded-host'?: string | string[] }): void {
  const origin = headers.origin;
  const host = first(headers['x-forwarded-host']) ?? headers.host;
  if (!origin || !host) throw new ApiError(403, 'origin_mismatch', 'Pedido sem origem');
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, 'origin_mismatch', 'Origem inválida');
  }
  if (originHost !== host.split(',')[0].trim()) throw new ApiError(403, 'origin_mismatch', 'Origem diferente do site');
}
