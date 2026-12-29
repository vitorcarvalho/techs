import type { Sql } from './pool';

export type JobRow = {
  id: string;
  assetId: string;
  kind: 'ingest';
  status: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  lockedAt: Date | null;
  lastError: string | null;
};

export const MAX_ATTEMPTS = 2;

/** Pega no próximo job da fila (guia 03 §4). */
export async function claimJob(sql: Sql): Promise<JobRow | null> {
  const [job] = await sql<JobRow[]>`
    update jobs set status = 'running', locked_at = now(), attempts = attempts + 1
     where id = (select id from jobs where status = 'queued' order by id for update skip locked limit 1)
    returning *`;
  return job ?? null;
}

export async function finishJob(sql: Sql, jobId: string): Promise<void> {
  await sql`update jobs set status = 'done', finished_at = now() where id = ${jobId}`;
}

/** Falha: volta à fila se ainda há tentativas; senão o job e o vídeo ficam `failed`. Devolve `true` se falhou de vez. */
export async function failJob(sql: Sql, job: JobRow, error: string, userMessage: string): Promise<boolean> {
  if (job.attempts < MAX_ATTEMPTS) {
    await sql`update jobs set status = 'queued', locked_at = null, last_error = ${error} where id = ${job.id}`;
    return false;
  }
  await sql`update jobs set status = 'failed', finished_at = now(), last_error = ${error} where id = ${job.id}`;
  await sql`
    update assets set status = 'failed', error_message = ${userMessage}, processing_pct = null, updated_at = now()
     where id = ${job.assetId}`;
  return true;
}

/** Jobs em `running` há demasiado tempo (worker morreu a meio) voltam à fila. */
export async function requeueStuckJobs(sql: Sql, olderThanMinutes: number): Promise<number> {
  const rows = await sql`
    update jobs set status = 'queued', locked_at = null
     where status = 'running' and locked_at < now() - make_interval(mins => ${olderThanMinutes})
    returning id`;
  return rows.length;
}

export async function failedJobs(sql: Sql, limit: number) {
  return sql<{ id: string; publicId: string; attempts: number; lastError: string | null }[]>`
    select j.id::text as id, a.public_id, j.attempts, j.last_error
      from jobs j join assets a on a.id = j.asset_id
     where j.status = 'failed' order by j.id desc limit ${limit}`;
}
