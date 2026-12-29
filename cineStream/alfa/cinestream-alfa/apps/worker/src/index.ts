import { createSql, isSchemaReady } from '@cs/db';
import { cleanup } from './cleanup';
import { processNextJob, type WorkerConfig } from './ingest';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Falta a variável de ambiente DATABASE_URL');

const sql = createSql(databaseUrl, { max: 3 });
const cfg: WorkerConfig = {
  mediaRoot: process.env.MEDIA_ROOT ?? '/srv/media',
  ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
  ffprobePath: process.env.FFPROBE_PATH ?? 'ffprobe',
  log: (msg) => console.log(`[worker] ${msg}`),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopping = true;
  });
}

while (!(await isSchemaReady(sql))) {
  cfg.log('à espera das migrações da API…');
  await sleep(3000);
}

let lastCleanup = 0;
while (!stopping) {
  try {
    if (Date.now() - lastCleanup > 60_000) {
      lastCleanup = Date.now();
      const r = await cleanup(sql, cfg.mediaRoot);
      if (Object.values(r).some((n) => n > 0)) cfg.log(`limpeza: ${JSON.stringify(r)}`);
    }
    if (!(await processNextJob(sql, cfg))) await sleep(2000);
  } catch (err) {
    cfg.log(`erro no ciclo: ${(err as Error).message}`);
    await sleep(5000);
  }
}
await sql.end({ timeout: 5 });
