import {
  AssetCardPage,
  AssetDetail,
  CreateAssetRequest,
  CreateAssetResponse,
  MAX_UPLOAD_BYTES,
  PatchAssetRequest,
  PublicAssetQuery,
  PublicId,
  StudioAsset,
  StudioAssetList,
} from '@cs/contracts';
import {
  canManage,
  canPlay,
  canPublishAsOrg,
  canSeeInStudio,
  newPublicId,
  publishRequirements,
  renderCardSvg,
  renderUnavailableCardSvg,
  titleFromFilename,
  type Viewer,
} from '@cs/core';
import {
  deleteAsset,
  findOrgBySlug,
  foreignKeyViolation,
  getAssetView,
  insertAsset,
  listListed,
  listStudio,
  lockAsset,
  replaceCredits,
  replaceLanguages,
  requeueFailed,
  uniqueViolation,
  updateAssetFields,
  type AssetFields,
  type AssetView,
} from '@cs/db';
import { z } from 'zod';
import { resolveAuth } from '../auth';
import { ApiError, forbidden, notFound } from '../errors';
import { removeAssetFiles } from '../media';
import { decodeCursor, encodeCursor, rulesOf, toCard, toDetail, toStudio, uploadInstructions } from '../presenters';
import { route, type Deps } from '../route';
import type { FastifyInstance } from 'fastify';

const IdParams = z.object({ publicId: PublicId });

export function assetRoutes({ sql, config }: Deps) {
  /** Carrega para o Studio: 404 se não pode ver, 403 se vê mas não gere (quando `manage`). */
  const loadForStudio = async (publicId: string, viewer: Viewer, manage: boolean): Promise<AssetView> => {
    const a = await getAssetView(sql, { publicId });
    if (!a || !canSeeInStudio(rulesOf(a), viewer)) throw notFound('Vídeo');
    if (manage && !canManage(rulesOf(a), viewer)) throw forbidden('Só quem gere o vídeo');
    return a;
  };

  const studioView = async (publicId: string, viewer: Viewer) =>
    toStudio((await getAssetView(sql, { publicId }))!, viewer, config);

  return [
    route({
      method: 'GET',
      url: '/api/v1/assets',
      summary: 'Vídeos públicos (página inicial e pesquisa)',
      access: 'public',
      query: PublicAssetQuery,
      response: AssetCardPage,
      handler: async ({ query }) => {
        const limit = query.limit ?? 24;
        const offset = decodeCursor(query.cursor);
        const rows = await listListed(sql, query, offset, limit);
        return {
          items: rows.slice(0, limit).map(toCard),
          nextCursor: rows.length > limit ? encodeCursor(offset + limit) : null,
        };
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/assets/:publicId',
      summary: 'Página do vídeo, com o estado de reprodução decidido pela API',
      access: 'public',
      params: IdParams,
      response: AssetDetail,
      handler: async ({ params, auth }) => {
        const a = await getAssetView(sql, { publicId: params.publicId });
        const detail = a && toDetail(a, auth.viewer);
        if (!detail) throw notFound('Vídeo');
        return detail;
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/studio/assets',
      summary: 'Criar vídeo antes do upload; devolve as instruções de upload',
      access: 'user',
      body: CreateAssetRequest,
      response: CreateAssetResponse,
      status: 201,
      handler: async ({ body, auth }) => {
        if (body.size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'too_large', 'Ficheiro maior do que 20 GB');
        let ownerOrgId: string | null = null;
        if (body.owner.type === 'org') {
          const org = await findOrgBySlug(sql, body.owner.slug);
          if (!org) throw notFound('Organização');
          if (!canPublishAsOrg(auth.viewer, org.id)) throw forbidden('Não pode publicar em nome desta organização');
          ownerOrgId = org.id;
        }
        let created;
        for (let attempt = 0; ; attempt++) {
          try {
            created = await insertAsset(sql, {
              publicId: newPublicId(),
              ownerUserId: ownerOrgId ? null : auth.user!.id,
              ownerOrgId,
              uploadedBy: auth.user!.id,
              title: titleFromFilename(body.filename),
              originalFilename: body.filename,
              originalSizeBytes: body.size,
            });
            break;
          } catch (err) {
            if (attempt < 3 && uniqueViolation(err)) continue;
            throw err;
          }
        }
        const view = (await getAssetView(sql, { id: created.id }))!;
        return { asset: toStudio(view, auth.viewer, config), upload: uploadInstructions(view, config) };
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/studio/assets',
      summary: 'Os meus vídeos e os das minhas organizações',
      access: 'user',
      response: StudioAssetList,
      handler: async ({ auth }) => ({
        items: (await listStudio(sql, auth.user!.id)).map((a) => toStudio(a, auth.viewer, config)),
      }),
    }),

    route({
      method: 'GET',
      url: '/api/v1/studio/assets/:publicId',
      summary: 'Vídeo no Studio (para polling durante upload e processamento)',
      access: 'user',
      params: IdParams,
      response: StudioAsset,
      handler: async ({ params, auth }) => toStudio(await loadForStudio(params.publicId, auth.viewer, false), auth.viewer, config),
    }),

    route({
      method: 'PATCH',
      url: '/api/v1/studio/assets/:publicId',
      summary: 'Editar metadados e visibilidade',
      access: 'user',
      params: IdParams,
      body: PatchAssetRequest,
      response: StudioAsset,
      handler: async ({ params, body, auth }) => {
        const current = await loadForStudio(params.publicId, auth.viewer, true);
        await sql.begin(async (tx) => {
          const locked = (await lockAsset(tx, current.id))!;
          if (locked.transferPending) throw new ApiError(409, 'transfer_pending', 'Transferência pendente');

          const visibility = body.visibility ?? locked.visibility;
          if (visibility === 'public') {
            const req = publishRequirements({
              title: body.title ?? locked.title,
              credits: body.credits ?? current.credits,
              productionYear: body.productionYear !== undefined ? body.productionYear : locked.productionYear,
              scope: body.scope !== undefined ? body.scope : locked.scope,
              country: body.country !== undefined ? body.country : locked.country,
              audioLangs: body.audioLangs ?? current.audioLangs,
            });
            if (!req.met) {
              throw new ApiError(
                422,
                'publish_requirements_missing',
                'Faltam campos para publicar',
                Object.fromEntries(req.missing.map((f) => [f, 'required'])),
              );
            }
          }

          const { credits, audioLangs, subtitleLangs, ...scalar } = body;
          const fields: AssetFields = { ...scalar };
          if (visibility === 'public' && locked.status === 'ready' && !locked.firstPublicAt) fields.firstPublicAt = new Date();
          try {
            await updateAssetFields(tx, locked.id, fields);
          } catch (err) {
            if (foreignKeyViolation(err)) {
              throw new ApiError(400, 'validation_failed', 'Instituição desconhecida', { 'body.institutionId': 'unknown' });
            }
            throw err;
          }
          if (credits) await replaceCredits(tx, locked.id, credits);
          if (audioLangs) await replaceLanguages(tx, locked.id, 'audio', audioLangs);
          if (subtitleLangs) await replaceLanguages(tx, locked.id, 'subtitle', subtitleLangs);
          await tx`update assets set updated_at = now() where id = ${locked.id}`;
        });
        return studioView(params.publicId, auth.viewer);
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/studio/assets/:publicId/retry',
      summary: 'Voltar a processar um vídeo que falhou',
      access: 'user',
      params: IdParams,
      response: StudioAsset,
      handler: async ({ params, auth }) => {
        const a = await loadForStudio(params.publicId, auth.viewer, true);
        if (a.transferPending) throw new ApiError(409, 'transfer_pending', 'Transferência pendente');
        if (a.status !== 'failed') throw new ApiError(409, 'not_failed', 'O vídeo não falhou');
        await sql.begin((tx) => requeueFailed(tx, a.id));
        return studioView(params.publicId, auth.viewer);
      },
    }),

    route({
      method: 'DELETE',
      url: '/api/v1/studio/assets/:publicId',
      summary: 'Apagar vídeo (base de dados e ficheiros)',
      access: 'user',
      params: IdParams,
      handler: async ({ params, auth }) => {
        const a = await loadForStudio(params.publicId, auth.viewer, true);
        if (a.transferPending) throw new ApiError(409, 'transfer_pending', 'Transferência pendente');
        await deleteAsset(sql, a.id);
        await removeAssetFiles(config.mediaRoot, a.id);
      },
    }),
  ];
}

/** Cartão SVG: resposta não-JSON, por isso fica fora do registo de rotas. */
export function mountCardRoute(app: FastifyInstance, { sql }: Deps): void {
  app.get('/api/v1/assets/:publicId/card.svg', async (req, reply) => {
    const { publicId } = req.params as { publicId: string };
    const auth = await resolveAuth(sql, req.headers);
    const a = PublicId.safeParse(publicId).success ? await getAssetView(sql, { publicId }) : null;
    const visible = a && (canPlay(rulesOf(a), auth.viewer) || canSeeInStudio(rulesOf(a), auth.viewer));
    const svg = visible
      ? renderCardSvg({
          publicId: a.publicId,
          title: a.title,
          scope: a.scope,
          durationMs: a.durationMs,
          directors: a.credits.filter((c) => c.role === 'director').map((c) => c.name),
          productionYear: a.productionYear,
          institution: a.institutionLabel,
          country: a.country,
        })
      : renderUnavailableCardSvg();
    return reply
      .header('content-type', 'image/svg+xml; charset=utf-8')
      .header('cache-control', 'private, max-age=60')
      .header('x-content-type-options', 'nosniff')
      .send(svg);
  });
}
