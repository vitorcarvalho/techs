import { abandonedUploads, deleteAsset, deleteExpiredSessions, expireDueTransfers, requeueStuckJobs, type Pool } from '@cs/db';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const UPLOAD_MAX_AGE_HOURS = 24;
const STUCK_JOB_MINUTES = 60;

/** Limpeza periódica (guia 02 §9). Devolve contagens para log e testes. */
export async function cleanup(sql: Pool, mediaRoot: string, now = Date.now()) {
  const expiredTransfers = await expireDueTransfers(sql);
  const requeuedJobs = await requeueStuckJobs(sql, STUCK_JOB_MINUTES);

  let abandonedAssets = 0;
  for (const { id } of await abandonedUploads(sql, UPLOAD_MAX_AGE_HOURS)) {
    await deleteAsset(sql, id);
    abandonedAssets++;
  }

  let removedUploadFiles = 0;
  const dir = join(mediaRoot, 'uploads');
  const entries = await readdir(dir).catch(() => [] as string[]);
  for (const name of entries) {
    const path = join(dir, name);
    const s = await stat(path).catch(() => null);
    if (s && now - s.mtimeMs > UPLOAD_MAX_AGE_HOURS * 3_600_000) {
      await rm(path, { force: true, recursive: true });
      removedUploadFiles++;
    }
  }

  await deleteExpiredSessions(sql);
  return { expiredTransfers, requeuedJobs, abandonedAssets, removedUploadFiles };
}
