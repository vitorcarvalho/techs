import { migrations } from './migrations';
import type { Pool, Sql } from './pool';

/** Aplica as migrações em falta, por ordem, cada uma numa transacção. */
export async function runMigrations(sql: Pool, log: (msg: string) => void = () => {}): Promise<void> {
  await sql`create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())`;
  const done = new Set((await sql<{ id: string }[]>`select id from schema_migrations`).map((r) => r.id));
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into schema_migrations (id) values (${m.id})`;
    });
    log(`migração aplicada: ${m.id}`);
  }
}

export async function isSchemaReady(sql: Sql): Promise<boolean> {
  const last = migrations[migrations.length - 1].id;
  try {
    const rows = await sql`select 1 from schema_migrations where id = ${last}`;
    return rows.length > 0;
  } catch {
    return false;
  }
}
