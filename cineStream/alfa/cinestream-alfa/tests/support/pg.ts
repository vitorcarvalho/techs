import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { createSql, runMigrations, type Pool } from '@cs/db';
import { createServer } from 'node:net';

/**
 * Postgres em memória (PGlite) servido por socket, para os testes usarem o mesmo cliente
 * (`postgres.js`) e o mesmo SQL que a API em produção. Sem Docker nem Postgres instalado.
 */
export type TestDb = { sql: Pool; reset: () => Promise<void>; close: () => Promise<void> };

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export async function startTestDb(): Promise<TestDb> {
  const db = await PGlite.create({ extensions: { citext } });
  const port = await freePort();
  const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
  await server.start();
  const sql = createSql(`postgres://postgres:postgres@127.0.0.1:${port}/postgres`, { max: 1 });
  await runMigrations(sql);

  return {
    sql,
    reset: async () => {
      await sql`truncate jobs, ownership_transfers, asset_languages, asset_credits, assets, org_members,
                organizations, sessions, users, institutions restart identity cascade`;
    },
    close: async () => {
      await sql.end({ timeout: 1 });
      await server.stop();
      await db.close();
    },
  };
}
