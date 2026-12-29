import type { OrgRole, SessionClient } from '@cs/contracts';
import type { Sql } from './pool';

export type UserRow = {
  id: string;
  email: string;
  handle: string;
  displayName: string;
  passwordHash: string;
  isRoot: boolean;
  createdAt: Date;
};

export async function findUserByEmail(sql: Sql, email: string): Promise<UserRow | null> {
  const [u] = await sql<UserRow[]>`select * from users where email = ${email}`;
  return u ?? null;
}

export async function findUserByHandle(sql: Sql, handle: string): Promise<UserRow | null> {
  const [u] = await sql<UserRow[]>`select * from users where handle = ${handle}`;
  return u ?? null;
}

export async function findUserById(sql: Sql, id: string): Promise<UserRow | null> {
  const [u] = await sql<UserRow[]>`select * from users where id = ${id}`;
  return u ?? null;
}

export async function insertUser(
  sql: Sql,
  u: { email: string; handle: string; displayName: string; passwordHash: string; signupKind: 'student' | 'institution' },
): Promise<UserRow> {
  const [row] = await sql<UserRow[]>`
    insert into users (email, handle, display_name, password_hash, signup_kind)
    values (${u.email}, ${u.handle}, ${u.displayName}, ${u.passwordHash}, ${u.signupKind})
    returning *`;
  return row;
}

export async function setPasswordHash(sql: Sql, userId: string, hash: string): Promise<void> {
  await sql`update users set password_hash = ${hash} where id = ${userId}`;
  await sql`delete from sessions where user_id = ${userId}`;
}

export async function rolesOf(sql: Sql, userId: string): Promise<Record<string, OrgRole>> {
  const rows = await sql<{ orgId: string; role: OrgRole }[]>`select org_id, role from org_members where user_id = ${userId}`;
  return Object.fromEntries(rows.map((r) => [r.orgId, r.role]));
}

// Sessões ------------------------------------------------------------------

export async function insertSession(
  sql: Sql,
  s: { id: string; userId: string; client: SessionClient; expiresAt: Date },
): Promise<void> {
  await sql`insert into sessions (id, user_id, client, expires_at) values (${s.id}, ${s.userId}, ${s.client}, ${s.expiresAt})`;
}

export async function findSessionUser(sql: Sql, sessionId: string): Promise<UserRow | null> {
  const [u] = await sql<UserRow[]>`
    select u.* from sessions s join users u on u.id = s.user_id
     where s.id = ${sessionId} and s.expires_at > now()`;
  return u ?? null;
}

export async function deleteSession(sql: Sql, sessionId: string): Promise<void> {
  await sql`delete from sessions where id = ${sessionId}`;
}

export async function deleteExpiredSessions(sql: Sql): Promise<void> {
  await sql`delete from sessions where expires_at < now()`;
}
