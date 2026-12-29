import { canDownloadOriginal, canManage, canPlay } from '@cs/core';
import { deleteAsset, getAssetRow, lockAsset, markUploaded } from '@cs/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { resolveAuth } from '../auth';
import { moveUploadToOriginal, parseMediaUri, removeUpload } from '../media';
import type { Deps } from '../route';

/**
 * Rotas chamadas só de dentro da rede do compose (tusd e Caddy). O Caddy devolve 404 a
 * `/internal/*` vindo de fora.
 */

const HookBody = z.object({
  Type: z.string(),
  Event: z.object({
    Upload: z
      .object({
        ID: z.string().optional().default(''),
        Size: z.number().optional().default(0),
        MetaData: z.record(z.string(), z.string()).optional().default({}),
      })
      .passthrough(),
    HTTPRequest: z
      .object({ Header: z.record(z.string(), z.array(z.string())).optional().default({}) })
      .passthrough()
      .optional(),
  }),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const reject = (status: number, message: string) => ({
  RejectUpload: true,
  HTTPResponse: { StatusCode: status, Body: JSON.stringify({ error: { code: 'forbidden', message } }), Header: { 'Content-Type': 'application/json' } },
});

function headerOf(headers: Record<string, string[]>, name: string): string | undefined {
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? headers[key][0] : undefined;
}

export function mountInternalRoutes(app: FastifyInstance, { sql, config }: Deps): void {
  app.post('/internal/hooks/tusd', async (req, reply) => {
    const parsed = HookBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: { code: 'bad_request', message: 'Hook inválido' } });
    const { Type, Event } = parsed.data;
    const assetId = Event.Upload.MetaData.assetId ?? '';
    const tusId = Event.Upload.ID;
    if (!UUID.test(assetId)) return reply.send(Type === 'pre-create' ? reject(400, 'assetId em falta') : {});

    if (Type === 'pre-create') {
      const headers = Event.HTTPRequest?.Header ?? {};
      const auth = await resolveAuth(sql, { cookie: headerOf(headers, 'cookie'), authorization: headerOf(headers, 'authorization') });
      if (!auth.user) return reply.send(reject(401, 'Sessão necessária'));
      const asset = await getAssetRow(sql, assetId);
      if (!asset) return reply.send(reject(404, 'Vídeo não encontrado'));
      if (!canManage(asset, auth.viewer)) return reply.send(reject(403, 'Sem permissão'));
      if (asset.status !== 'uploading') return reply.send(reject(409, 'Este vídeo já foi carregado'));
      if (Number(asset.originalSizeBytes) !== Event.Upload.Size) return reply.send(reject(409, 'Tamanho diferente do registado'));
      return reply.send({});
    }

    if (Type === 'post-finish') {
      await sql.begin(async (tx) => {
        const asset = await lockAsset(tx, assetId);
        if (!asset || asset.status !== 'uploading') {
          await removeUpload(config.mediaRoot, tusId);
          return;
        }
        const rel = await moveUploadToOriginal(config.mediaRoot, tusId, assetId, asset.originalFilename ?? 'original');
        await markUploaded(tx, assetId, rel);
      });
      return reply.send({});
    }

    if (Type === 'post-terminate') {
      const asset = await getAssetRow(sql, assetId);
      if (asset?.status === 'uploading') await deleteAsset(sql, assetId);
      return reply.send({});
    }

    return reply.send({});
  });

  const cache = new Map<string, { ok: boolean; exp: number }>();

  app.get('/internal/media/authorize', async (req, reply) => {
    const uri = String(req.headers['x-forwarded-uri'] ?? '');
    const target = parseMediaUri(uri);
    if (!target) return reply.code(404).send();

    const auth = await resolveAuth(sql, req.headers);
    const key = `${auth.sessionId ?? 'anon'}:${target.area}:${target.assetId}`;
    const hit = cache.get(key);
    if (hit && hit.exp > Date.now()) return reply.code(hit.ok ? 204 : 403).send();

    const asset = await getAssetRow(sql, target.assetId);
    if (!asset) return reply.code(404).send();
    const ok = target.area === 'hls' ? canPlay(asset, auth.viewer) : canDownloadOriginal(asset, auth.viewer);
    if (config.authorizeCacheMs > 0) {
      if (cache.size > 10_000) cache.clear();
      cache.set(key, { ok, exp: Date.now() + config.authorizeCacheMs });
    }
    return reply.code(ok ? 204 : 403).send();
  });
}
