import { claimJob, failJob, finishJob, getAssetRow, type JobRow, type Pool } from '@cs/db';
import { spawn } from 'node:child_process';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFfmpegArgs, planVariants, progressPct, summarizeProbe, userMessageFrom, type ProbeSummary } from './ffmpeg-args';

export type WorkerConfig = {
  mediaRoot: string;
  ffmpegPath: string;
  ffprobePath: string;
  log: (msg: string) => void;
};

class ProcessError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}

function run(cmd: string, args: string[], onStdoutLine?: (line: string) => void): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let pending = '';
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += onStdoutLine ? '' : text;
      if (onStdoutLine) {
        pending += text;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        lines.forEach(onStdoutLine);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-8000);
    });
    child.on('error', (err) => reject(new ProcessError(err.message, stderr)));
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new ProcessError(`${cmd} terminou com código ${code}`, stderr));
    });
  });
}

export async function probe(cfg: WorkerConfig, file: string): Promise<{ summary: ProbeSummary; raw: unknown }> {
  const { stdout } = await run(cfg.ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const raw = JSON.parse(stdout);
  return { summary: summarizeProbe(raw), raw };
}

/** Processa um job de ingestão: ffprobe → ffmpeg → HLS → `ready`. */
export async function ingest(sql: Pool, cfg: WorkerConfig, job: JobRow): Promise<void> {
  const asset = await getAssetRow(sql, job.assetId);
  if (!asset || !asset.originalPath) {
    await finishJob(sql, job.id);
    return;
  }
  const input = join(cfg.mediaRoot, asset.originalPath);
  const finalDir = join(cfg.mediaRoot, 'hls', asset.id);
  const tmpDir = `${finalDir}.tmp`;

  try {
    const { summary, raw } = await probe(cfg, input);
    await sql`
      update assets set duration_ms = ${summary.durationMs}, width = ${summary.width}, height = ${summary.height},
             probe = ${sql.json(raw as never)}, processing_pct = 0, updated_at = now()
       where id = ${asset.id}`;

    await rm(tmpDir, { recursive: true, force: true });
    for (let i = 0; i < planVariants(summary.width, summary.height).length; i++) {
      await mkdir(join(tmpDir, `v${i}`), { recursive: true });
    }

    let lastWrite = 0;
    await run(cfg.ffmpegPath, [...buildFfmpegArgs(input, tmpDir, summary), '-progress', 'pipe:1', '-nostats'], (line) => {
      const pct = progressPct(line, summary.durationMs);
      if (pct === null || Date.now() - lastWrite < 5000) return;
      lastWrite = Date.now();
      sql`update assets set processing_pct = ${pct} where id = ${asset.id}`.catch(() => {});
    });

    if (!(await getAssetRow(sql, asset.id))) {
      await rm(tmpDir, { recursive: true, force: true });
      await finishJob(sql, job.id);
      return;
    }
    await rm(finalDir, { recursive: true, force: true });
    await rename(tmpDir, finalDir);

    await sql.begin(async (tx) => {
      await tx`
        update assets
           set status = 'ready', hls_path = ${`hls/${asset.id}/master.m3u8`}, ready_at = now(),
               error_message = null, processing_pct = null,
               first_public_at = case when visibility = 'public' and first_public_at is null then now() else first_public_at end,
               updated_at = now()
         where id = ${asset.id}`;
      await finishJob(tx, job.id);
    });
    cfg.log(`pronto: ${asset.publicId}`);
  } catch (err) {
    await rm(tmpDir, { recursive: true, force: true });
    const stderr = err instanceof ProcessError ? err.stderr : '';
    const technical = `${(err as Error).message}\n${stderr}`.slice(-2000);
    const final = await failJob(sql, job, technical, userMessageFrom(err, stderr));
    cfg.log(`${final ? 'falhou' : 'nova tentativa'}: ${asset.publicId}: ${(err as Error).message}`);
  }
}

/** Pega no próximo job e processa-o. Devolve `false` se a fila estava vazia. */
export async function processNextJob(sql: Pool, cfg: WorkerConfig): Promise<boolean> {
  const job = await claimJob(sql);
  if (!job) return false;
  await ingest(sql, cfg, job);
  return true;
}
