import type { AssetStatus, Credit, Scope, Visibility } from '@cs/contracts';
import type { Sql } from './pool';

export type AssetRow = {
  id: string;
  publicId: string;
  ownerUserId: string | null;
  ownerOrgId: string | null;
  uploadedBy: string;
  status: AssetStatus;
  visibility: Visibility;
  transferPending: boolean;
  title: string;
  synopsis: string | null;
  scope: Scope | null;
  productionYear: number | null;
  institutionId: string | null;
  institutionText: string | null;
  country: string | null;
  course: string | null;
  academicYear: string | null;
  supervisor: string | null;
  originalFilename: string | null;
  originalSizeBytes: string | null;
  originalPath: string | null;
  hlsPath: string | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  processingPct: number | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  readyAt: Date | null;
  firstPublicAt: Date | null;
};

export type PendingTransferView = {
  id: string;
  toUserHandle: string | null;
  toUserName: string | null;
  toOrgSlug: string | null;
  toOrgName: string | null;
  expiresAt: string;
};

/** Vídeo com tudo o que os ecrãs precisam (dono, instituição, créditos, idiomas, transferência). */
export type AssetView = AssetRow & {
  ownerUserHandle: string | null;
  ownerUserDisplayName: string | null;
  ownerOrgSlug: string | null;
  ownerOrgName: string | null;
  institutionLabel: string | null;
  credits: Credit[];
  audioLangs: string[];
  subtitleLangs: string[];
  pendingTransfer: PendingTransferView | null;
};

const COLUMNS = (sql: Sql) => sql`
  a.id, a.public_id, a.owner_user_id, a.owner_org_id, a.uploaded_by, a.status, a.visibility,
  a.transfer_pending, a.title, a.synopsis, a.scope, a.production_year, a.institution_id,
  a.institution_text, a.country, a.course, a.academic_year, a.supervisor, a.original_filename,
  a.original_size_bytes, a.original_path, a.hls_path, a.duration_ms, a.width, a.height,
  a.processing_pct, a.error_message, a.created_at, a.updated_at, a.ready_at, a.first_public_at`;

const VIEW = (sql: Sql) => sql`
  select ${COLUMNS(sql)},
         ou.handle as owner_user_handle, ou.display_name as owner_user_display_name,
         oo.slug as owner_org_slug, oo.name as owner_org_name,
         coalesce(i.short_name, i.name, a.institution_text) as institution_label,
         coalesce((select json_agg(json_build_object('role', c.role, 'name', c.name) order by c.position)
                     from asset_credits c where c.asset_id = a.id), '[]'::json) as credits,
         coalesce((select json_agg(l.lang order by l.lang) from asset_languages l
                    where l.asset_id = a.id and l.kind = 'audio'), '[]'::json) as audio_langs,
         coalesce((select json_agg(l.lang order by l.lang) from asset_languages l
                    where l.asset_id = a.id and l.kind = 'subtitle'), '[]'::json) as subtitle_langs,
         (select json_build_object('id', t.id, 'toUserHandle', tu.handle, 'toUserName', tu.display_name,
                                   'toOrgSlug', tor.slug, 'toOrgName', tor.name, 'expiresAt', t.expires_at)
            from ownership_transfers t
            left join users tu on tu.id = t.to_user_id
            left join organizations tor on tor.id = t.to_org_id
           where t.asset_id = a.id and t.status = 'pending') as pending_transfer
    from assets a
    left join users ou on ou.id = a.owner_user_id
    left join organizations oo on oo.id = a.owner_org_id
    left join institutions i on i.id = a.institution_id`;

const LISTED = (sql: Sql) => sql`a.visibility = 'public' and a.status = 'ready' and not a.transfer_pending`;

export async function getAssetView(sql: Sql, by: { publicId: string } | { id: string }): Promise<AssetView | null> {
  const where = 'publicId' in by ? sql`a.public_id = ${by.publicId}` : sql`a.id = ${by.id}`;
  const [row] = await sql<AssetView[]>`${VIEW(sql)} where ${where}`;
  return row ?? null;
}

export async function getAssetRow(sql: Sql, id: string): Promise<AssetRow | null> {
  const [row] = await sql<AssetRow[]>`select ${COLUMNS(sql)} from assets a where a.id = ${id}`;
  return row ?? null;
}

export async function lockAsset(sql: Sql, id: string): Promise<AssetRow | null> {
  const [row] = await sql<AssetRow[]>`select ${COLUMNS(sql)} from assets a where a.id = ${id} for update`;
  return row ?? null;
}

export type PublicFilters = {
  q?: string;
  institution?: string;
  country?: string;
  lang?: string;
  scope?: string;
  ownerUserId?: string;
  ownerOrgId?: string;
};

/** Vídeos listados (públicos e prontos), com filtros e pesquisa. Devolve `limit + 1` para saber se há mais. */
export async function listListed(sql: Sql, f: PublicFilters, offset: number, limit: number): Promise<AssetView[]> {
  const q = f.q?.trim() || null;
  return sql<AssetView[]>`
    ${VIEW(sql)}
    where ${LISTED(sql)}
      and (${q}::text is null
           or a.search @@ plainto_tsquery('simple', ${q})
           or exists (select 1 from asset_credits c where c.asset_id = a.id
                       and to_tsvector('simple', c.name) @@ plainto_tsquery('simple', ${q})))
      and (${f.institution ?? null}::uuid is null or a.institution_id = ${f.institution ?? null})
      and (${f.country ?? null}::text is null or a.country = ${f.country ?? null})
      and (${f.scope ?? null}::text is null or a.scope = ${f.scope ?? null})
      and (${f.lang ?? null}::text is null or exists (
             select 1 from asset_languages l where l.asset_id = a.id and l.kind = 'audio' and l.lang = ${f.lang ?? null}))
      and (${f.ownerUserId ?? null}::uuid is null or a.owner_user_id = ${f.ownerUserId ?? null})
      and (${f.ownerOrgId ?? null}::uuid is null or a.owner_org_id = ${f.ownerOrgId ?? null})
    order by a.first_public_at desc nulls last, a.id
    limit ${limit + 1} offset ${offset}`;
}

/** Studio: vídeos da pessoa e das organizações onde tem algum papel. */
export async function listStudio(sql: Sql, userId: string): Promise<AssetView[]> {
  return sql<AssetView[]>`
    ${VIEW(sql)}
    where a.owner_user_id = ${userId}
       or a.owner_org_id in (select org_id from org_members where user_id = ${userId})
    order by a.created_at desc`;
}

export async function listAllAssets(sql: Sql, limit: number): Promise<AssetView[]> {
  return sql<AssetView[]>`${VIEW(sql)} order by a.created_at desc limit ${limit}`;
}

export async function insertAsset(
  sql: Sql,
  a: {
    publicId: string;
    ownerUserId: string | null;
    ownerOrgId: string | null;
    uploadedBy: string;
    title: string;
    originalFilename: string;
    originalSizeBytes: number;
  },
): Promise<AssetRow> {
  const [row] = await sql<AssetRow[]>`
    insert into assets (public_id, owner_user_id, owner_org_id, uploaded_by, title, original_filename, original_size_bytes)
    values (${a.publicId}, ${a.ownerUserId}, ${a.ownerOrgId}, ${a.uploadedBy}, ${a.title}, ${a.originalFilename}, ${a.originalSizeBytes})
    returning id`;
  return (await getAssetRow(sql, row.id))!;
}

export type AssetFields = Partial<
  Pick<
    AssetRow,
    | 'title'
    | 'synopsis'
    | 'scope'
    | 'productionYear'
    | 'institutionId'
    | 'institutionText'
    | 'country'
    | 'course'
    | 'academicYear'
    | 'supervisor'
    | 'visibility'
    | 'firstPublicAt'
  >
>;

export async function updateAssetFields(sql: Sql, id: string, fields: AssetFields): Promise<void> {
  const keys = Object.keys(fields) as (keyof AssetFields)[];
  if (keys.length === 0) return;
  await sql`update assets set ${sql(fields, keys)}, updated_at = now() where id = ${id}`;
}

export async function replaceCredits(sql: Sql, assetId: string, credits: readonly Credit[]): Promise<void> {
  await sql`delete from asset_credits where asset_id = ${assetId}`;
  for (const [i, c] of credits.entries()) {
    await sql`insert into asset_credits (asset_id, role, name, position) values (${assetId}, ${c.role}, ${c.name}, ${i})`;
  }
}

export async function replaceLanguages(
  sql: Sql,
  assetId: string,
  kind: 'audio' | 'subtitle',
  langs: readonly string[],
): Promise<void> {
  await sql`delete from asset_languages where asset_id = ${assetId} and kind = ${kind}`;
  for (const lang of new Set(langs)) {
    await sql`insert into asset_languages (asset_id, kind, lang) values (${assetId}, ${kind}, ${lang})`;
  }
}

export async function deleteAsset(sql: Sql, id: string): Promise<void> {
  await sql`delete from assets where id = ${id}`;
}

/** Upload terminado: guarda o caminho do original, passa a `processing` e põe na fila. */
export async function markUploaded(sql: Sql, id: string, originalPath: string): Promise<void> {
  await sql`
    update assets set original_path = ${originalPath}, status = 'processing', updated_at = now()
     where id = ${id}`;
  await sql`insert into jobs (asset_id, kind) values (${id}, 'ingest')`;
}

export async function requeueFailed(sql: Sql, id: string): Promise<void> {
  await sql`
    update assets set status = 'processing', error_message = null, processing_pct = null, updated_at = now()
     where id = ${id}`;
  await sql`insert into jobs (asset_id, kind) values (${id}, 'ingest')`;
}

/** Uploads começados há mais de `hours` e nunca terminados. */
export async function abandonedUploads(sql: Sql, hours: number): Promise<{ id: string }[]> {
  return sql`select id from assets where status = 'uploading' and created_at < now() - make_interval(hours => ${hours})`;
}
