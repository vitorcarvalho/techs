import type { Visibility } from '@cs/contracts';
import type { Pool, Sql } from './pool';

export type TransferRow = {
  id: string;
  assetId: string;
  fromUserId: string | null;
  fromOrgId: string | null;
  toUserId: string | null;
  toOrgId: string | null;
  requestedBy: string;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
  visibilityBefore: Visibility;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
};

export type TransferView = TransferRow & {
  assetPublicId: string;
  assetTitle: string;
  assetUpdatedAt: Date;
  assetOwnerUserId: string | null;
  assetOwnerOrgId: string | null;
  assetStatus: 'uploading' | 'processing' | 'ready' | 'failed';
  assetVisibility: Visibility;
  assetTransferPending: boolean;
  assetOriginalPath: string | null;
  fromUserHandle: string | null;
  fromUserName: string | null;
  fromOrgSlug: string | null;
  fromOrgName: string | null;
  toUserHandle: string | null;
  toUserName: string | null;
  toOrgSlug: string | null;
  toOrgName: string | null;
  requesterHandle: string;
  requesterName: string;
};

const VIEW = (sql: Sql) => sql`
  select t.*,
         a.public_id as asset_public_id, a.title as asset_title, a.updated_at as asset_updated_at,
         a.owner_user_id as asset_owner_user_id, a.owner_org_id as asset_owner_org_id,
         a.status as asset_status, a.visibility as asset_visibility,
         a.transfer_pending as asset_transfer_pending, a.original_path as asset_original_path,
         fu.handle as from_user_handle, fu.display_name as from_user_name,
         fo.slug as from_org_slug, fo.name as from_org_name,
         tu.handle as to_user_handle, tu.display_name as to_user_name,
         tor.slug as to_org_slug, tor.name as to_org_name,
         r.handle as requester_handle, r.display_name as requester_name
    from ownership_transfers t
    join assets a on a.id = t.asset_id
    join users r on r.id = t.requested_by
    left join users fu on fu.id = t.from_user_id
    left join organizations fo on fo.id = t.from_org_id
    left join users tu on tu.id = t.to_user_id
    left join organizations tor on tor.id = t.to_org_id`;

export async function insertTransfer(
  sql: Sql,
  t: {
    assetId: string;
    fromUserId: string | null;
    fromOrgId: string | null;
    toUserId: string | null;
    toOrgId: string | null;
    requestedBy: string;
    visibilityBefore: Visibility;
  },
): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into ownership_transfers (asset_id, from_user_id, from_org_id, to_user_id, to_org_id, requested_by, visibility_before)
    values (${t.assetId}, ${t.fromUserId}, ${t.fromOrgId}, ${t.toUserId}, ${t.toOrgId}, ${t.requestedBy}, ${t.visibilityBefore})
    returning id`;
  await sql`update assets set transfer_pending = true, updated_at = now() where id = ${t.assetId}`;
  return row.id;
}

export async function lockPendingTransfer(sql: Sql, id: string): Promise<TransferRow | null> {
  const [row] = await sql<TransferRow[]>`select * from ownership_transfers where id = ${id} and status = 'pending' for update`;
  return row ?? null;
}

export async function getTransferView(sql: Sql, id: string): Promise<TransferView | null> {
  const [row] = await sql<TransferView[]>`${VIEW(sql)} where t.id = ${id}`;
  return row ?? null;
}

/** Aceitar: o dono passa a ser o destino e o vídeo fica privado (guia 03 §4). */
export async function acceptTransfer(sql: Sql, t: TransferRow, decidedBy: string): Promise<void> {
  await sql`
    update assets set owner_user_id = ${t.toUserId}, owner_org_id = ${t.toOrgId},
           visibility = 'private', transfer_pending = false, updated_at = now()
     where id = ${t.assetId}`;
  await sql`
    update ownership_transfers set status = 'accepted', decided_at = now(), decided_by = ${decidedBy}
     where id = ${t.id}`;
}

/** Recusar, cancelar ou expirar: repõe o estado anterior. */
export async function closeTransfer(
  sql: Sql,
  t: TransferRow,
  status: 'rejected' | 'cancelled' | 'expired',
  decidedBy: string | null,
): Promise<void> {
  await sql`
    update assets set transfer_pending = false, visibility = ${t.visibilityBefore}, updated_at = now()
     where id = ${t.assetId}`;
  await sql`
    update ownership_transfers set status = ${status}, decided_at = now(), decided_by = ${decidedBy}
     where id = ${t.id}`;
}

/** Pedidos pendentes para a pessoa ou para organizações onde é owner/admin. */
export async function listIncoming(sql: Sql, userId: string): Promise<TransferView[]> {
  return sql<TransferView[]>`
    ${VIEW(sql)}
    where t.status = 'pending'
      and (t.to_user_id = ${userId}
           or t.to_org_id in (select org_id from org_members where user_id = ${userId} and role in ('owner', 'admin')))
    order by t.created_at desc`;
}

/** Pedidos pendentes sobre vídeos que a pessoa gere. */
export async function listOutgoing(sql: Sql, userId: string): Promise<TransferView[]> {
  return sql<TransferView[]>`
    ${VIEW(sql)}
    where t.status = 'pending'
      and (t.from_user_id = ${userId}
           or t.from_org_id in (select org_id from org_members where user_id = ${userId} and role in ('owner', 'admin')))
    order by t.created_at desc`;
}

export async function countIncoming(sql: Sql, userId: string): Promise<number> {
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from ownership_transfers t
     where t.status = 'pending'
       and (t.to_user_id = ${userId}
            or t.to_org_id in (select org_id from org_members where user_id = ${userId} and role in ('owner', 'admin')))`;
  return r.n;
}

/** Expira pedidos fora de prazo. Devolve quantos expirou. */
export async function expireDueTransfers(sql: Pool): Promise<number> {
  let n = 0;
  for (;;) {
    const done = await sql.begin(async (tx) => {
      const [t] = await tx<TransferRow[]>`
        select * from ownership_transfers
         where status = 'pending' and expires_at < now()
         order by expires_at limit 1 for update skip locked`;
      if (!t) return false;
      await closeTransfer(tx, t, 'expired', null);
      return true;
    });
    if (!done) return n;
    n++;
  }
}
