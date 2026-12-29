import type {
  AssetCard,
  AssetDetail,
  Owner,
  PlaybackState,
  StudioAsset,
  TransferItem,
  UploadInstructions,
} from '@cs/contracts';
import {
  canDownloadOriginal,
  canManage,
  canPlay,
  canSeeInStudio,
  capabilitiesFor,
  publishRequirements,
  transferCapabilitiesFor,
  type AssetForRules,
  type Viewer,
} from '@cs/core';
import type { AssetView, TransferView } from '@cs/db';
import type { Config } from './config';
import { cardUrl, manifestUrl, originalUrl } from './media';

/** Converte linhas da base de dados nas respostas que os ecrãs usam (guia 07 §5). */

const iso = (d: Date | string | null): string | null => (d == null ? null : new Date(d).toISOString());

export function rulesOf(a: AssetView): AssetForRules {
  return {
    ownerUserId: a.ownerUserId,
    ownerOrgId: a.ownerOrgId,
    status: a.status,
    visibility: a.visibility,
    transferPending: a.transferPending,
    originalPath: a.originalPath,
  };
}

export function ownerOf(a: AssetView): Owner {
  return a.ownerOrgId
    ? { type: 'org', slug: a.ownerOrgSlug ?? '', name: a.ownerOrgName ?? '' }
    : { type: 'user', handle: a.ownerUserHandle ?? '', displayName: a.ownerUserDisplayName ?? '' };
}

function mediaOf(a: AssetView, viewer: Viewer) {
  const rules = rulesOf(a);
  return {
    manifestUrl: canPlay(rules, viewer) ? manifestUrl(a.id) : null,
    cardUrl: cardUrl(a.publicId, a.updatedAt),
    originalUrl: canDownloadOriginal(rules, viewer) && a.originalPath ? originalUrl(a.originalPath) : null,
  };
}

export function toCard(a: AssetView): AssetCard {
  return {
    publicId: a.publicId,
    title: a.title,
    directors: a.credits.filter((c) => c.role === 'director').map((c) => c.name),
    productionYear: a.productionYear,
    durationMs: a.durationMs,
    institution: a.institutionLabel,
    country: a.country,
    scope: a.scope,
    owner: ownerOf(a),
    cardUrl: cardUrl(a.publicId, a.updatedAt),
  };
}

function workMetadata(a: AssetView) {
  return {
    synopsis: a.synopsis,
    credits: a.credits,
    audioLangs: a.audioLangs,
    subtitleLangs: a.subtitleLangs,
    course: a.course,
    academicYear: a.academicYear,
    supervisor: a.supervisor,
  };
}

/**
 * Página pública do vídeo. Devolve `null` quando a resposta deve ser 404 (privado sem permissão,
 * ou ainda não tocável para quem não o gere).
 */
export function toDetail(a: AssetView, viewer: Viewer): AssetDetail | null {
  const rules = rulesOf(a);
  const play = canPlay(rules, viewer);
  const studio = canSeeInStudio(rules, viewer);
  const lockedButShared = a.transferPending && a.visibility !== 'private';
  if (!play && !studio && !lockedButShared) return null;

  let state: PlaybackState;
  if (play) state = 'playable';
  else if (a.transferPending) state = 'unavailable';
  else if (a.status === 'uploading' || a.status === 'processing') state = 'processing';
  else if (a.status === 'failed') state = 'failed';
  else state = 'unavailable';

  return {
    ...toCard(a),
    ...workMetadata(a),
    playback: { state },
    media: mediaOf(a, viewer),
    capabilities: studio ? capabilitiesFor(rules, viewer) : null,
  };
}

export function uploadInstructions(a: AssetView, config: Config): UploadInstructions {
  return {
    endpoint: config.uploadEndpoint,
    chunkSize: config.uploadChunkSize,
    metadata: { assetId: a.id, filename: a.originalFilename ?? 'video' },
  };
}

export function toStudio(a: AssetView, viewer: Viewer, config: Config): StudioAsset {
  const rules = rulesOf(a);
  const t = a.pendingTransfer;
  return {
    publicId: a.publicId,
    title: a.title,
    scope: a.scope,
    productionYear: a.productionYear,
    institutionId: a.institutionId,
    institutionText: a.institutionText,
    institution: a.institutionLabel,
    country: a.country,
    ...workMetadata(a),
    status: a.status,
    visibility: a.visibility,
    owner: ownerOf(a),
    transfer: t
      ? {
          id: t.id,
          to: t.toOrgSlug
            ? { type: 'org', slug: t.toOrgSlug, name: t.toOrgName ?? '' }
            : { type: 'user', handle: t.toUserHandle ?? '', displayName: t.toUserName ?? '' },
          expiresAt: iso(t.expiresAt)!,
        }
      : null,
    processingPct: a.processingPct,
    errorMessage: a.errorMessage,
    technical: {
      durationMs: a.durationMs,
      width: a.width,
      height: a.height,
      originalFilename: a.originalFilename,
      originalSizeBytes: a.originalSizeBytes == null ? null : Number(a.originalSizeBytes),
    },
    createdAt: iso(a.createdAt)!,
    readyAt: iso(a.readyAt),
    capabilities: capabilitiesFor(rules, viewer),
    publishRequirements: publishRequirements({
      title: a.title,
      credits: a.credits,
      productionYear: a.productionYear,
      scope: a.scope,
      country: a.country,
      audioLangs: a.audioLangs,
    }),
    media: mediaOf(a, viewer),
    upload: a.status === 'uploading' && canManage(rules, viewer) ? uploadInstructions(a, config) : null,
  };
}

export function toTransferItem(t: TransferView, viewer: Viewer): TransferItem {
  const owner = (userHandle: string | null, userName: string | null, orgSlug: string | null, orgName: string | null): Owner =>
    orgSlug ? { type: 'org', slug: orgSlug, name: orgName ?? '' } : { type: 'user', handle: userHandle ?? '', displayName: userName ?? '' };
  const asset: AssetForRules = {
    ownerUserId: t.assetOwnerUserId,
    ownerOrgId: t.assetOwnerOrgId,
    status: t.assetStatus,
    visibility: t.assetVisibility,
    transferPending: t.assetTransferPending,
    originalPath: t.assetOriginalPath,
  };
  return {
    id: t.id,
    asset: { publicId: t.assetPublicId, title: t.assetTitle, cardUrl: cardUrl(t.assetPublicId, t.assetUpdatedAt) },
    from: owner(t.fromUserHandle, t.fromUserName, t.fromOrgSlug, t.fromOrgName),
    to: owner(t.toUserHandle, t.toUserName, t.toOrgSlug, t.toOrgName),
    requestedBy: { handle: t.requesterHandle, displayName: t.requesterName },
    createdAt: iso(t.createdAt)!,
    expiresAt: iso(t.expiresAt)!,
    capabilities: transferCapabilitiesFor({ toUserId: t.toUserId, toOrgId: t.toOrgId, status: t.status }, asset, viewer),
  };
}

export function encodeCursor(offset: number): string {
  return Buffer.from(String(offset)).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const n = Number(Buffer.from(cursor, 'base64url').toString());
  return Number.isInteger(n) && n >= 0 ? n : 0;
}
