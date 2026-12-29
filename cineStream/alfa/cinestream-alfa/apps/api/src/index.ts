import { createSql, runMigrations, runSeed } from '@cs/db';
import { loadConfig } from './config';
import { hashPassword } from './passwords';
import { buildServer } from './server';

const config = loadConfig();
const sql = createSql(config.databaseUrl);

async function connectWithRetry(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await sql`select 1`;
      return;
    } catch (err) {
      if (attempt >= 30) throw err;
      console.log(`à espera da base de dados (${attempt})…`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

await connectWithRetry();
await runMigrations(sql, (m) => console.log(m));
if (config.seedOnStart) await runSeed(sql, hashPassword);

const app = buildServer({ sql, config }, { logger: true });
await app.listen({ host: '0.0.0.0', port: config.port });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    await sql.end({ timeout: 5 });
    process.exit(0);
  });
}
