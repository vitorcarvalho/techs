import { existsSync } from 'node:fs';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanup } from '../apps/worker/src/cleanup';
import { processNextJob, type WorkerConfig } from '../apps/worker/src/ingest';
import { hasFfmpeg, makeSampleVideo, startHarness, type Harness } from './support/app';

/**
 * Cenários de aceitação do guia 06 §4, só pela API (sem browser), com o worker real.
 * Se um cenário só passasse pela web, a regra estaria no sítio errado.
 */

const FFMPEG = hasFfmpeg();
const ROOT = { email: 'root@alfa.local', password: 'AlfaRoot!2026' };
const ALUNO = { email: 'aluno@alfa.local', password: 'AlunoTeste!2026' };

let h: Harness;
let workDir: string;
let sample: string;
let rootCookie: string;
let alunoCookie: string;
let worker: WorkerConfig;

const sha256 = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex');

async function newReadyAsset(cookie: string, owner: { type: 'user' } | { type: 'org'; slug: string } = { type: 'user' }) {
  const size = (await stat(sample)).size;
  const created = await h.call('POST', '/api/v1/studio/assets', { cookie, body: { filename: 'curta final.mp4', size, owner } });
  expect(created.status).toBe(201);
  const { asset, upload } = created.json;
  await h.upload(cookie, sample, { assetId: upload.metadata.assetId, filename: upload.metadata.filename, size }, `tus${Date.now()}${Math.random().toString(36).slice(2, 8)}`);
  while (await processNextJob(h.sql, worker));
  return { publicId: asset.publicId as string, assetId: upload.metadata.assetId as string };
}

const fullMetadata = {
  title: 'O Último Eléctrico',
  credits: [{ role: 'director', name: 'Ana Silva' }, { role: 'cast', name: 'Rui Costa' }],
  productionYear: 2026,
  scope: 'short',
  country: 'PT',
  audioLangs: ['pt-PT'],
};

beforeAll(async () => {
  h = await startHarness();
  workDir = await mkdtemp(join(tmpdir(), 'alfa-work-'));
  worker = { mediaRoot: h.mediaRoot, ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', log: () => {} };
  if (FFMPEG) sample = await makeSampleVideo(workDir);
  rootCookie = await h.login(ROOT.email, ROOT.password);
  alunoCookie = await h.login(ALUNO.email, ALUNO.password);
});

afterAll(async () => {
  await h?.close();
});

describe('base', () => {
  it('health e OpenAPI', async () => {
    expect((await h.call('GET', '/api/v1/health')).json).toMatchObject({ ok: true, version: expect.any(String) });
    const doc = (await h.call('GET', '/api/v1/openapi.json')).json;
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths)).toContain('/api/v1/studio/assets/{publicId}');
  });

  it('rota desconhecida devolve 404 em JSON', async () => {
    const r = await h.call('GET', '/api/v1/nada');
    expect(r.status).toBe(404);
    expect(r.json.error.code).toBe('not_found');
  });
});

describe('contas', () => {
  it('login com os utilizadores de teste e /me', async () => {
    const me = await h.call('GET', '/api/v1/me', { cookie: rootCookie });
    expect(me.status).toBe(200);
    expect(me.json.user).toMatchObject({ handle: 'root', isRoot: true });
    expect(me.json.orgs).toEqual([{ slug: 'escola-teste', name: 'Escola de Teste', role: 'owner' }]);
    expect(me.json.publishAs.map((p: { type: string }) => p.type)).toEqual(['user', 'org']);
  });

  it('palavra-passe errada → mensagem genérica; sem sessão → 401', async () => {
    const r = await h.call('POST', '/api/v1/auth/login', { body: { email: ROOT.email, password: 'errada' }, origin: null });
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe('invalid_credentials');
    const u = await h.call('POST', '/api/v1/auth/login', { body: { email: 'ninguem@x.pt', password: 'x' }, origin: null });
    expect(u.json.error.code).toBe('invalid_credentials');
    expect((await h.call('GET', '/api/v1/me')).status).toBe(401);
  });

  it('registo como estudante e email repetido', async () => {
    const body = { email: 'nova@alfa.local', handle: 'nova', displayName: 'Nova', password: 'segredo123', kind: 'student' };
    const r = await h.call('POST', '/api/v1/auth/signup', { body, origin: null });
    expect(r.status).toBe(201);
    expect(String(r.headers['set-cookie'])).toContain('HttpOnly');
    const dup = await h.call('POST', '/api/v1/auth/signup', { body: { ...body, handle: 'outra' }, origin: null });
    expect(dup.json.error.code).toBe('email_taken');
    const dupHandle = await h.call('POST', '/api/v1/auth/signup', { body: { ...body, email: 'x@alfa.local' }, origin: null });
    expect(dupHandle.json.error.code).toBe('handle_taken');
  });

  it('registo como instituição cria pessoa + organização (owner)', async () => {
    const bad = await h.call('POST', '/api/v1/auth/signup', {
      origin: null,
      body: { email: 'esc@alfa.local', handle: 'escola', displayName: 'Escola', password: 'segredo123', kind: 'institution' },
    });
    expect(bad.status).toBe(400);
    const r = await h.call('POST', '/api/v1/auth/signup', {
      origin: null,
      body: {
        email: 'esc@alfa.local', handle: 'escola', displayName: 'Escola', password: 'segredo123', kind: 'institution',
        org: { name: 'Escola Nova', slug: 'escola-nova', country: 'PT' },
      },
    });
    expect(r.status).toBe(201);
    const cookie = String(r.headers['set-cookie']).split(';')[0];
    const me = await h.call('GET', '/api/v1/me', { cookie });
    expect(me.json.orgs).toEqual([{ slug: 'escola-nova', name: 'Escola Nova', role: 'owner' }]);
  });

  it('app móvel: token Bearer em vez de cookie, sem verificação de Origin', async () => {
    const r = await h.call('POST', '/api/v1/auth/login', { body: { ...ALUNO, client: 'mobile' }, origin: null });
    expect(r.headers['set-cookie']).toBeUndefined();
    const token = r.json.token as string;
    expect(token).toBeTruthy();
    expect((await h.call('GET', '/api/v1/me', { token })).json.user.handle).toBe('aluno');
    const org = await h.call('POST', '/api/v1/orgs', { token, origin: null, body: { name: 'Coletivo', slug: 'coletivo', country: 'PT' } });
    expect(org.status).toBe(201);
    const logout = await h.call('POST', '/api/v1/auth/logout', { token, body: {}, origin: null });
    expect(logout.status).toBe(204);
    expect((await h.call('GET', '/api/v1/me', { token })).status).toBe(401);
  });

  it('cookie de outro site é recusado (Origin diferente ou ausente)', async () => {
    const evil = await h.call('POST', '/api/v1/orgs', { cookie: alunoCookie, origin: 'http://evil.example', body: { name: 'X', slug: 'xxx', country: 'PT' } });
    expect(evil.status).toBe(403);
    expect(evil.json.error.code).toBe('origin_mismatch');
    const none = await h.call('POST', '/api/v1/orgs', { cookie: alunoCookie, origin: null, body: { name: 'X', slug: 'xxx', country: 'PT' } });
    expect(none.json.error.code).toBe('origin_mismatch');
  });

  it('validação devolve os campos inválidos', async () => {
    const r = await h.call('POST', '/api/v1/orgs', { cookie: alunoCookie, body: { name: 'X', slug: 'A B', country: 'pt' } });
    expect(r.status).toBe(400);
    expect(Object.keys(r.json.error.fields)).toEqual(expect.arrayContaining(['body.name', 'body.slug', 'body.country']));
  });

  it('instituições para o seletor', async () => {
    const r = await h.call('GET', '/api/v1/institutions?q=ESTC');
    expect(r.json.items[0].shortName).toBe('ESTC');
  });
});

describe.skipIf(!FFMPEG)('upload, ingestão e reprodução', () => {
  let publicId: string;
  let assetId: string;

  it('cria o vídeo e devolve instruções de upload', async () => {
    const size = (await stat(sample)).size;
    const r = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'curta_final_v3.mp4', size, owner: { type: 'user' } } });
    expect(r.status).toBe(201);
    expect(r.json.asset).toMatchObject({ status: 'uploading', visibility: 'private', title: 'curta final v3' });
    expect(r.json.upload).toMatchObject({ endpoint: '/files/', metadata: { filename: 'curta_final_v3.mp4' } });
    expect(r.json.asset.upload).not.toBeNull();
    publicId = r.json.asset.publicId;
    assetId = r.json.upload.metadata.assetId;
  });

  it('pre-create rejeita sem sessão, com outro utilizador ou tamanho diferente', async () => {
    const size = (await stat(sample)).size;
    const meta = { assetId, filename: 'curta_final_v3.mp4' };
    expect((await h.hook('pre-create', { Size: size, MetaData: meta })).json).toMatchObject({ RejectUpload: true, HTTPResponse: { StatusCode: 401 } });
    expect((await h.hook('pre-create', { Size: size, MetaData: meta }, { Cookie: [rootCookie] })).json.HTTPResponse.StatusCode).toBe(403);
    expect((await h.hook('pre-create', { Size: size + 1, MetaData: meta }, { Cookie: [alunoCookie] })).json.HTTPResponse.StatusCode).toBe(409);
    expect((await h.hook('pre-create', { Size: size, MetaData: { filename: 'x' } }, { Cookie: [alunoCookie] })).json.RejectUpload).toBe(true);
  });

  it('durante o upload já se editam metadados e visibilidade', async () => {
    const r = await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { title: 'Título provisório', visibility: 'unlisted' } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ title: 'Título provisório', visibility: 'unlisted', status: 'uploading' });
  });

  it('post-finish move o original intacto e põe na fila', async () => {
    const size = (await stat(sample)).size;
    await h.upload(alunoCookie, sample, { assetId, filename: 'curta_final_v3.mp4', size }, 'abc123');
    const original = join(h.mediaRoot, 'originals', assetId, 'curta_final_v3.mp4');
    expect(await sha256(original)).toBe(await sha256(sample));
    expect(existsSync(join(h.mediaRoot, 'uploads', 'abc123'))).toBe(false);
    expect(existsSync(join(h.mediaRoot, 'uploads', 'abc123.info'))).toBe(false);
    const s = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(s.json.status).toBe('processing');
    expect(s.json.upload).toBeNull();
    const again = await h.hook('pre-create', { Size: size, MetaData: { assetId, filename: 'x' } }, { Cookie: [alunoCookie] });
    expect(again.json.HTTPResponse.StatusCode).toBe(409);
  });

  it('o worker gera HLS e o vídeo fica pronto', async () => {
    expect(await processNextJob(h.sql, worker)).toBe(true);
    expect(await processNextJob(h.sql, worker)).toBe(false);
    const s = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(s.json.status).toBe('ready');
    expect(s.json.technical).toMatchObject({ width: 640, height: 360 });
    expect(s.json.technical.durationMs).toBeGreaterThan(2500);
    expect(s.json.media.manifestUrl).toBe(`/media/hls/${assetId}/master.m3u8`);
    const master = await readFile(join(h.mediaRoot, 'hls', assetId, 'master.m3u8'), 'utf8');
    expect(master).toContain('#EXT-X-STREAM-INF');
    expect(existsSync(join(h.mediaRoot, 'hls', assetId, 'v0', 'index.m3u8'))).toBe(true);
    expect(existsSync(join(h.mediaRoot, 'hls', `${assetId}.tmp`))).toBe(false);
  });

  it('não listado: toca com o link, não aparece em listas', async () => {
    const d = await h.call('GET', `/api/v1/assets/${publicId}`);
    expect(d.json.playback.state).toBe('playable');
    expect(d.json.capabilities).toBeNull();
    expect((await h.call('GET', '/api/v1/assets')).json.items).toHaveLength(0);
    const auth = await h.call('GET', '/internal/media/authorize', { headers: { 'x-forwarded-uri': `/media/hls/${assetId}/v0/seg_00000.ts` } });
    expect(auth.status).toBe(204);
  });

  it('público exige os campos obrigatórios e indica os que faltam', async () => {
    const r = await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { visibility: 'public' } });
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe('publish_requirements_missing');
    expect(Object.keys(r.json.error.fields)).toEqual(['credits.director', 'productionYear', 'scope', 'country', 'audioLangs']);
    const s = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(s.json.publishRequirements.met).toBe(false);
  });

  it('com os campos preenchidos fica público: lista, pesquisa e portefólio', async () => {
    const r = await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { ...fullMetadata, visibility: 'public' } });
    expect(r.status).toBe(200);
    expect(r.json.publishRequirements).toEqual({ met: true, missing: [] });
    expect(r.json.credits).toEqual(fullMetadata.credits);

    const list = await h.call('GET', '/api/v1/assets');
    expect(list.json.items.map((a: { publicId: string }) => a.publicId)).toEqual([publicId]);
    expect(list.json.items[0].directors).toEqual(['Ana Silva']);
    expect((await h.call('GET', '/api/v1/assets?q=Silva')).json.items).toHaveLength(1);
    expect((await h.call('GET', '/api/v1/assets?q=Eléctrico')).json.items).toHaveLength(1);
    expect((await h.call('GET', '/api/v1/assets?q=inexistente')).json.items).toHaveLength(0);
    expect((await h.call('GET', '/api/v1/assets?country=PT&lang=pt-PT&scope=short')).json.items).toHaveLength(1);
    expect((await h.call('GET', '/api/v1/assets?scope=animation')).json.items).toHaveLength(0);
    expect((await h.call('GET', '/api/v1/users/aluno')).json.assets).toHaveLength(1);
    // tirar o realizador de um público também é recusado
    const strip = await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { credits: [] } });
    expect(strip.status).toBe(422);
  });

  it('cartão SVG com os metadados', async () => {
    const r = await h.call('GET', `/api/v1/assets/${publicId}/card.svg`);
    expect(r.headers['content-type']).toContain('image/svg+xml');
    expect(r.body).toContain('O Último Eléctrico');
    expect(r.body).toContain('Realização: Ana Silva · 2026');
  });

  it('original: só quem gere descarrega', async () => {
    const s = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(s.json.media.originalUrl).toBe(`/media/originals/${assetId}/curta_final_v3.mp4`);
    const uri = { 'x-forwarded-uri': s.json.media.originalUrl };
    expect((await h.call('GET', '/internal/media/authorize', { headers: uri })).status).toBe(403);
    expect((await h.call('GET', '/internal/media/authorize', { headers: uri, cookie: rootCookie })).status).toBe(403);
    expect((await h.call('GET', '/internal/media/authorize', { headers: uri, cookie: alunoCookie })).status).toBe(204);
    expect((await h.call('GET', '/internal/media/authorize', { headers: { 'x-forwarded-uri': '/media/hls/../../etc/passwd' } })).status).toBe(404);
  });

  it('privado: 404 para anónimos e root, incluindo manifesto e segmentos', async () => {
    await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { visibility: 'private' } });
    expect((await h.call('GET', `/api/v1/assets/${publicId}`)).status).toBe(404);
    for (const path of ['master.m3u8', 'v0/seg_00000.ts']) {
      const uri = { 'x-forwarded-uri': `/media/hls/${assetId}/${path}` };
      expect((await h.call('GET', '/internal/media/authorize', { headers: uri })).status).toBe(403);
      expect((await h.call('GET', '/internal/media/authorize', { headers: uri, cookie: rootCookie })).status).toBe(403);
    }
    const rootView = await h.call('GET', `/api/v1/assets/${publicId}`, { cookie: rootCookie });
    expect(rootView.json.playback.state).toBe('unavailable');
    expect(rootView.json.capabilities.edit).toEqual({ allowed: false, reason: 'not_manager' });
    expect((await h.call('GET', `/api/v1/assets/${publicId}/card.svg`)).body).toContain('Vídeo indisponível');
    expect((await h.call('GET', `/api/v1/assets/${publicId}`, { cookie: alunoCookie })).json.playback.state).toBe('playable');
  });

  it('apagar remove as pastas e o vídeo', async () => {
    const r = await h.call('DELETE', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(r.status).toBe(204);
    expect(existsSync(join(h.mediaRoot, 'originals', assetId))).toBe(false);
    expect(existsSync(join(h.mediaRoot, 'hls', assetId))).toBe(false);
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).status).toBe(404);
  });

  it('vertical de telemóvel fica 720 de largura', async () => {
    const vertical = await makeSampleVideo(workDir, { width: 720, height: 1280, seconds: 2 });
    const size = (await stat(vertical)).size;
    const c = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'v.mp4', size, owner: { type: 'user' } } });
    await h.upload(alunoCookie, vertical, { assetId: c.json.upload.metadata.assetId, filename: 'v.mp4', size }, 'vert1');
    await processNextJob(h.sql, worker);
    const s = await h.call('GET', `/api/v1/studio/assets/${c.json.asset.publicId}`, { cookie: alunoCookie });
    expect(s.json.status).toBe('ready');
    expect(s.json.technical).toMatchObject({ width: 720, height: 1280 });
    await h.call('DELETE', `/api/v1/studio/assets/${c.json.asset.publicId}`, { cookie: alunoCookie });
  });

  it('ficheiro que não é vídeo falha à 2.ª tentativa com mensagem; retry volta à fila', async () => {
    const fake = join(workDir, 'documento.mp4');
    await writeFile(fake, 'isto não é um vídeo');
    const size = (await stat(fake)).size;
    const c = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'documento.mp4', size, owner: { type: 'user' } } });
    const id = c.json.asset.publicId;
    await h.upload(alunoCookie, fake, { assetId: c.json.upload.metadata.assetId, filename: 'documento.mp4', size }, 'fake1');
    await processNextJob(h.sql, worker);
    expect((await h.call('GET', `/api/v1/studio/assets/${id}`, { cookie: alunoCookie })).json.status).toBe('processing');
    await processNextJob(h.sql, worker);
    const failed = await h.call('GET', `/api/v1/studio/assets/${id}`, { cookie: alunoCookie });
    expect(failed.json.status).toBe('failed');
    expect(failed.json.errorMessage).toBeTruthy();
    expect(failed.json.capabilities.retry.allowed).toBe(true);

    const retry = await h.call('POST', `/api/v1/studio/assets/${id}/retry`, { cookie: alunoCookie, body: {} });
    expect(retry.json.status).toBe('processing');
    const notFailed = await h.call('POST', `/api/v1/studio/assets/${id}/retry`, { cookie: alunoCookie, body: {} });
    expect(notFailed.json.error.code).toBe('not_failed');

    const admin = await h.call('GET', '/api/v1/admin/overview', { cookie: rootCookie });
    expect(admin.json.failedJobs.length).toBeGreaterThan(0);
    await h.call('DELETE', `/api/v1/studio/assets/${id}`, { cookie: alunoCookie });
  });
});

describe.skipIf(!FFMPEG)('transferências', () => {
  const inbox = (cookie: string) => h.call('GET', '/api/v1/studio/transfers', { cookie });

  it('aluno → escola-teste: bloqueia tudo enquanto pendente; aceite fica privado do lado da escola', async () => {
    const { publicId, assetId } = await newReadyAsset(alunoCookie);
    await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { ...fullMetadata, visibility: 'public' } });

    const t = await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'org', slug: 'escola-teste' } } });
    expect(t.status).toBe(201);
    expect(t.json.transfer.to).toEqual({ type: 'org', slug: 'escola-teste', name: 'Escola de Teste' });
    expect(t.json.capabilities.edit.reason).toBe('transfer_pending');

    expect((await h.call('GET', `/api/v1/assets/${publicId}`)).json.playback.state).toBe('unavailable');
    expect((await h.call('GET', '/api/v1/assets')).json.items.some((a: { publicId: string }) => a.publicId === publicId)).toBe(false);
    const hls = { 'x-forwarded-uri': `/media/hls/${assetId}/master.m3u8` };
    for (const cookie of [undefined, alunoCookie, rootCookie]) {
      expect((await h.call('GET', '/internal/media/authorize', { headers: hls, cookie })).status).toBe(403);
    }
    const orig = { 'x-forwarded-uri': `/media/originals/${assetId}/curta_final.mp4` };
    expect((await h.call('GET', '/internal/media/authorize', { headers: orig, cookie: alunoCookie })).status).toBe(403);
    expect((await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { title: 'x' } })).json.error.code).toBe('transfer_pending');
    expect((await h.call('DELETE', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).json.error.code).toBe('transfer_pending');

    const dup = await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'user', handle: 'root' } } });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe('transfer_exists');

    const rootInbox = await inbox(rootCookie);
    expect(rootInbox.json.incoming).toHaveLength(1);
    const item = rootInbox.json.incoming[0];
    expect(item.capabilities).toMatchObject({ accept: { allowed: true }, cancel: { allowed: false } });
    expect((await inbox(alunoCookie)).json.outgoing[0].capabilities.cancel.allowed).toBe(true);
    expect((await h.call('GET', '/api/v1/me', { cookie: rootCookie })).json.pendingIncomingTransfers).toBe(1);

    expect((await h.call('POST', `/api/v1/studio/transfers/${item.id}/accept`, { cookie: alunoCookie, body: {} })).status).toBe(403);
    expect((await h.call('POST', `/api/v1/studio/transfers/${item.id}/accept`, { cookie: rootCookie, body: {} })).status).toBe(204);

    const after = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: rootCookie });
    expect(after.json).toMatchObject({ visibility: 'private', owner: { type: 'org', slug: 'escola-teste' }, transfer: null });
    expect(after.json.capabilities.edit.allowed).toBe(true);
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).status).toBe(404);
    expect((await h.call('GET', '/api/v1/studio/assets', { cookie: alunoCookie })).json.items.some((a: { publicId: string }) => a.publicId === publicId)).toBe(false);

    // sentido inverso: escola-teste → aluno
    const back = await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: rootCookie, body: { to: { type: 'user', handle: 'aluno' } } });
    expect(back.status).toBe(201);
    const incoming = (await inbox(alunoCookie)).json.incoming[0];
    expect((await h.call('POST', `/api/v1/studio/transfers/${incoming.id}/accept`, { cookie: alunoCookie, body: {} })).status).toBe(204);
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).json.owner).toMatchObject({ type: 'user', handle: 'aluno' });
  });

  it('recusar e cancelar repõem a visibilidade anterior; transferir para si próprio é recusado', async () => {
    const { publicId } = await newReadyAsset(alunoCookie);
    await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { ...fullMetadata, visibility: 'public' } });
    const self = await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'user', handle: 'aluno' } } });
    expect(self.json.error.code).toBe('transfer_to_self');
    const unknown = await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'user', handle: 'ninguem' } } });
    expect(unknown.status).toBe(404);

    await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'org', slug: 'escola-teste' } } });
    const id1 = (await inbox(rootCookie)).json.incoming[0].id;
    expect((await h.call('POST', `/api/v1/studio/transfers/${id1}/reject`, { cookie: rootCookie, body: {} })).status).toBe(204);
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).json).toMatchObject({ visibility: 'public', transfer: null });

    await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'org', slug: 'escola-teste' } } });
    const id2 = (await inbox(alunoCookie)).json.outgoing[0].id;
    expect((await h.call('POST', `/api/v1/studio/transfers/${id2}/cancel`, { cookie: rootCookie, body: {} })).status).toBe(403);
    expect((await h.call('POST', `/api/v1/studio/transfers/${id2}/cancel`, { cookie: alunoCookie, body: {} })).status).toBe(204);
    expect((await h.call('GET', `/api/v1/assets/${publicId}`)).json.playback.state).toBe('playable');
    expect((await h.call('POST', `/api/v1/studio/transfers/${id2}/accept`, { cookie: rootCookie, body: {} })).status).toBe(404);
  });

  it('expira ao fim do prazo (limpeza do worker) e aceitar fora de prazo falha', async () => {
    const { publicId } = await newReadyAsset(alunoCookie);
    await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'org', slug: 'escola-teste' } } });
    const id = (await inbox(rootCookie)).json.incoming[0].id;
    await h.sql`update ownership_transfers set expires_at = now() - interval '1 minute' where id = ${id}`;
    const late = await h.call('POST', `/api/v1/studio/transfers/${id}/accept`, { cookie: rootCookie, body: {} });
    expect(late.json.error.code).toBe('transfer_expired');
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).json.transfer).toBeNull();

    await h.call('POST', `/api/v1/studio/assets/${publicId}/transfer`, { cookie: alunoCookie, body: { to: { type: 'org', slug: 'escola-teste' } } });
    await h.sql`update ownership_transfers set expires_at = now() - interval '1 minute' where status = 'pending'`;
    const r = await cleanup(h.sql, h.mediaRoot);
    expect(r.expiredTransfers).toBe(1);
    expect((await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie })).json.transfer).toBeNull();
  });
});

describe.skipIf(!FFMPEG)('organizações e papéis', () => {
  it('membro vê privados da organização mas não gere; não gere membros', async () => {
    expect((await h.call('POST', '/api/v1/orgs/escola-teste/members', { cookie: rootCookie, body: { handle: 'aluno', role: 'member' } })).status).toBe(204);
    const { publicId } = await newReadyAsset(rootCookie, { type: 'org', slug: 'escola-teste' });

    const asMember = await h.call('GET', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie });
    expect(asMember.status).toBe(200);
    expect(asMember.json.capabilities.edit).toEqual({ allowed: false, reason: 'not_manager' });
    expect(asMember.json.media.originalUrl).toBeNull();
    expect((await h.call('GET', `/api/v1/assets/${publicId}`, { cookie: alunoCookie })).json.playback.state).toBe('playable');
    expect((await h.call('PATCH', `/api/v1/studio/assets/${publicId}`, { cookie: alunoCookie, body: { title: 'x' } })).status).toBe(403);
    expect((await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'a.mp4', size: 1, owner: { type: 'org', slug: 'escola-teste' } } })).status).toBe(403);

    const members = await h.call('GET', '/api/v1/orgs/escola-teste/members', { cookie: alunoCookie });
    expect(members.json.addableRoles).toEqual([]);
    expect((await h.call('POST', '/api/v1/orgs/escola-teste/members', { cookie: alunoCookie, body: { handle: 'nova', role: 'member' } })).status).toBe(403);
  });

  it('nunca fica sem owner; owner gere papéis', async () => {
    const del = await h.call('DELETE', '/api/v1/orgs/escola-teste/members/root', { cookie: rootCookie });
    expect(del.json.error.code).toBe('last_owner');
    const demote = await h.call('PATCH', '/api/v1/orgs/escola-teste/members/root', { cookie: rootCookie, body: { role: 'admin' } });
    expect(demote.json.error.code).toBe('last_owner');
    expect((await h.call('PATCH', '/api/v1/orgs/escola-teste/members/aluno', { cookie: rootCookie, body: { role: 'admin' } })).status).toBe(204);
    const list = await h.call('GET', '/api/v1/orgs/escola-teste/members', { cookie: rootCookie });
    expect(list.json.items.find((m: { handle: string }) => m.handle === 'aluno').role).toBe('admin');
    const publishAs = (await h.call('GET', '/api/v1/me', { cookie: alunoCookie })).json.publishAs;
    expect(publishAs).toContainEqual({ type: 'org', slug: 'escola-teste', name: 'Escola de Teste' });
    expect((await h.call('DELETE', '/api/v1/orgs/escola-teste/members/aluno', { cookie: rootCookie })).status).toBe(204);
    expect((await h.call('GET', '/api/v1/orgs/escola-teste/members', { cookie: alunoCookie })).status).toBe(403);
    const page = await h.call('GET', '/api/v1/orgs/escola-teste');
    expect(page.json).toMatchObject({ slug: 'escola-teste', myRole: null, canManageMembers: false });
  });
});

describe('administração e limpeza', () => {
  it('só o root vê /admin e repõe palavras-passe', async () => {
    expect((await h.call('GET', '/api/v1/admin/overview', { cookie: alunoCookie })).status).toBe(403);
    const o = await h.call('GET', '/api/v1/admin/overview', { cookie: rootCookie });
    expect(o.status).toBe(200);
    expect(o.json.counts.users).toBeGreaterThanOrEqual(2);
    const reset = await h.call('POST', '/api/v1/admin/users/nova/password', { cookie: rootCookie, body: { password: 'outra-pass-1' } });
    expect(reset.status).toBe(204);
    expect(await h.login('nova@alfa.local', 'outra-pass-1')).toContain('cs_session=');
  });

  it('upload cancelado (post-terminate) apaga o vídeo; abandonados são limpos', async () => {
    const c = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'a.mp4', size: 10, owner: { type: 'user' } } });
    await h.hook('post-terminate', { ID: 'x1', MetaData: { assetId: c.json.upload.metadata.assetId } });
    expect((await h.call('GET', `/api/v1/studio/assets/${c.json.asset.publicId}`, { cookie: alunoCookie })).status).toBe(404);

    const d = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'b.mp4', size: 10, owner: { type: 'user' } } });
    await h.sql`update assets set created_at = now() - interval '2 days' where public_id = ${d.json.asset.publicId}`;
    await writeFile(join(h.mediaRoot, 'uploads', 'old'), 'x');
    const r = await cleanup(h.sql, h.mediaRoot, Date.now() + 3 * 86_400_000);
    expect(r.abandonedAssets).toBe(1);
    expect(r.removedUploadFiles).toBeGreaterThanOrEqual(1);
  });

  it('demasiado grande e logout', async () => {
    const big = await h.call('POST', '/api/v1/studio/assets', { cookie: alunoCookie, body: { filename: 'a.mp4', size: 21 * 1024 ** 3, owner: { type: 'user' } } });
    expect(big.json.error.code).toBe('too_large');
    const out = await h.call('POST', '/api/v1/auth/logout', { cookie: alunoCookie, body: {} });
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0');
    expect((await h.call('GET', '/api/v1/me', { cookie: alunoCookie })).status).toBe(401);
  });
});
