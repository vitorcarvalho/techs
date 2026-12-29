import { buildServer } from '../../apps/api/src/server';
import type { Config } from '../../apps/api/src/config';
import { hashPassword } from '../../apps/api/src/passwords';
import { runSeed } from '@cs/db';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestDb, type TestDb } from './pg';

export const HOST = 'alfa.test';

export type Harness = Awaited<ReturnType<typeof startHarness>>;

export function hasFfmpeg(): boolean {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Vídeo de teste de 3 s com áudio, gerado pelo próprio ffmpeg. */
export async function makeSampleVideo(dir: string, opts: { width?: number; height?: number; seconds?: number } = {}): Promise<string> {
  const out = join(dir, `sample-${opts.width ?? 640}x${opts.height ?? 360}.mp4`);
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `testsrc=size=${opts.width ?? 640}x${opts.height ?? 360}:rate=25`,
    '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-t', String(opts.seconds ?? 3),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out,
  ]);
  return out;
}

export async function startHarness() {
  const db: TestDb = await startTestDb();
  await runSeed(db.sql, hashPassword);
  const mediaRoot = await mkdtemp(join(tmpdir(), 'alfa-media-'));
  await mkdir(join(mediaRoot, 'uploads'), { recursive: true });
  const config: Config = {
    port: 0,
    databaseUrl: 'test',
    mediaRoot,
    sessionDays: 30,
    cookieSecure: false,
    uploadEndpoint: '/files/',
    uploadChunkSize: 1024 * 1024,
    authorizeCacheMs: 0,
    seedOnStart: false,
  };
  const app = buildServer({ sql: db.sql, config });
  await app.ready();

  type Opts = { cookie?: string; token?: string; body?: unknown; origin?: string | null; headers?: Record<string, string> };

  async function call(method: string, url: string, opts: Opts = {}) {
    const headers: Record<string, string> = { host: HOST, ...opts.headers };
    if (opts.origin !== null) headers.origin = opts.origin ?? `http://${HOST}`;
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    const res = await app.inject({
      method: method as 'GET',
      url,
      headers,
      ...(opts.body !== undefined ? { payload: opts.body as object } : {}),
    });
    let json: any = null;
    try {
      json = res.json();
    } catch {
      json = null;
    }
    return { status: res.statusCode, json, headers: res.headers, body: res.body };
  }

  async function login(email: string, password: string): Promise<string> {
    const res = await call('POST', '/api/v1/auth/login', { body: { email, password }, origin: null });
    if (res.status !== 200) throw new Error(`login falhou: ${res.status} ${res.body}`);
    const setCookie = String(res.headers['set-cookie']);
    return setCookie.split(';')[0];
  }

  async function hook(type: string, upload: { ID?: string; Size?: number; MetaData?: Record<string, string> }, header: Record<string, string[]> = {}) {
    return call('POST', '/internal/hooks/tusd', {
      origin: null,
      body: { Type: type, Event: { Upload: upload, HTTPRequest: { Method: 'POST', URI: '/files/', Header: header } } },
    });
  }

  /** Simula o tusd: pre-create (com o cookie), ficheiro em uploads/, post-finish. */
  async function upload(cookie: string, file: string, asset: { assetId: string; filename: string; size: number }, tusId: string) {
    const meta = { assetId: asset.assetId, filename: asset.filename };
    const pre = await hook('pre-create', { Size: asset.size, MetaData: meta }, { Cookie: [cookie] });
    if (pre.json?.RejectUpload) throw new Error(`pre-create rejeitado: ${JSON.stringify(pre.json)}`);
    await copyFile(file, join(mediaRoot, 'uploads', tusId));
    await writeFile(join(mediaRoot, 'uploads', `${tusId}.info`), '{}');
    return hook('post-finish', { ID: tusId, Size: asset.size, MetaData: meta });
  }

  return {
    db,
    sql: db.sql,
    app,
    config,
    mediaRoot,
    call,
    login,
    hook,
    upload,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}
