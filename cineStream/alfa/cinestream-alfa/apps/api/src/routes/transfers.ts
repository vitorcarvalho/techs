import { PublicId, StudioAsset, TransferInbox, TransferRequest } from '@cs/contracts';
import { canCancelTransfer, canDecideTransfer, canManage, canSeeInStudio, type Viewer } from '@cs/core';
import {
  acceptTransfer,
  closeTransfer,
  findOrgBySlug,
  findUserByHandle,
  getAssetView,
  listIncoming,
  listOutgoing,
  lockAsset,
  lockPendingTransfer,
  insertTransfer,
  uniqueViolation,
  type Sql,
} from '@cs/db';
import { z } from 'zod';
import { ApiError, forbidden, notFound } from '../errors';
import { rulesOf, toStudio, toTransferItem } from '../presenters';
import { route, type Deps } from '../route';

const TransferParams = z.object({ id: z.string().uuid() });

export function transferRoutes({ sql, config }: Deps) {
  /** Decide (aceitar/recusar) ou cancela um pedido, numa transacção com os dois registos bloqueados. */
  const decide = async (id: string, viewer: Viewer, userId: string, action: 'accept' | 'reject' | 'cancel') => {
    const expired = await sql.begin(async (tx) => {
      const t = await lockPendingTransfer(tx, id);
      if (!t) throw notFound('Pedido de transferência');
      const asset = (await lockAsset(tx, t.assetId))!;
      const allowed =
        action === 'cancel'
          ? canCancelTransfer(t, asset, viewer)
          : canDecideTransfer(t, viewer);
      if (!allowed) throw forbidden('Não pode responder a este pedido');

      if (t.expiresAt.getTime() < Date.now()) {
        await closeTransfer(tx, t, 'expired', null);
        return true;
      }
      if (action === 'accept') await acceptTransfer(tx, t, userId);
      else await closeTransfer(tx, t, action === 'reject' ? 'rejected' : 'cancelled', userId);
      return false;
    });
    if (expired) throw new ApiError(409, 'transfer_expired', 'O pedido expirou');
  };

  return [
    route({
      method: 'POST',
      url: '/api/v1/studio/assets/:publicId/transfer',
      summary: 'Pedir transferência de propriedade',
      access: 'user',
      params: z.object({ publicId: PublicId }),
      body: TransferRequest,
      response: StudioAsset,
      status: 201,
      handler: async ({ params, body, auth }) => {
        const viewer = auth.viewer;
        const view = await getAssetView(sql, { publicId: params.publicId });
        if (!view || !canSeeInStudio(rulesOf(view), viewer)) throw notFound('Vídeo');

        const target =
          body.to.type === 'user'
            ? { toUserId: (await findUserByHandle(sql, body.to.handle))?.id ?? null, toOrgId: null }
            : { toUserId: null, toOrgId: (await findOrgBySlug(sql, body.to.slug))?.id ?? null };
        if (!target.toUserId && !target.toOrgId) throw notFound(body.to.type === 'user' ? 'Utilizador' : 'Organização');

        try {
          await sql.begin(async (tx) => {
            const a = (await lockAsset(tx, view.id))!;
            if (!canManage(a, viewer)) throw forbidden('Só quem gere o vídeo');
            if (a.transferPending) throw new ApiError(409, 'transfer_exists', 'Já há um pedido pendente');
            if ((target.toUserId && target.toUserId === a.ownerUserId) || (target.toOrgId && target.toOrgId === a.ownerOrgId)) {
              throw new ApiError(409, 'transfer_to_self', 'O destino já é o dono');
            }
            await insertTransfer(tx, {
              assetId: a.id,
              fromUserId: a.ownerUserId,
              fromOrgId: a.ownerOrgId,
              ...target,
              requestedBy: auth.user!.id,
              visibilityBefore: a.visibility,
            });
          });
        } catch (err) {
          if (uniqueViolation(err)) throw new ApiError(409, 'transfer_exists', 'Já há um pedido pendente');
          throw err;
        }
        return toStudio((await getAssetView(sql, { id: view.id }))!, viewer, config);
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/studio/transfers',
      summary: 'Pedidos recebidos e enviados',
      access: 'user',
      response: TransferInbox,
      handler: async ({ auth }) => {
        const [incoming, outgoing] = [await listIncoming(sql, auth.user!.id), await listOutgoing(sql, auth.user!.id)];
        return {
          incoming: incoming.map((t) => toTransferItem(t, auth.viewer)),
          outgoing: outgoing.map((t) => toTransferItem(t, auth.viewer)),
        };
      },
    }),

    ...(['accept', 'reject', 'cancel'] as const).map((action) =>
      route({
        method: 'POST',
        url: `/api/v1/studio/transfers/:id/${action}`,
        summary: { accept: 'Aceitar transferência', reject: 'Recusar transferência', cancel: 'Cancelar pedido' }[action],
        access: 'user',
        params: TransferParams,
        handler: async ({ params, auth }) => {
          await decide(params.id, auth.viewer, auth.user!.id, action);
        },
      }),
    ),
  ];
}
