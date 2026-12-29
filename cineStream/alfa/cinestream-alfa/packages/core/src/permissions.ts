import type { OrgRole } from '@cs/contracts';
import type { AssetForRules, TransferForRules, Viewer } from './types';

/** Regras do guia 03 §3. Única implementação; a API e o worker usam-nas, os clientes nunca. */

export function roleIn(viewer: Viewer, orgId: string | null, roles: readonly OrgRole[]): boolean {
  if (!viewer || !orgId) return false;
  const role = viewer.roles[orgId];
  return role !== undefined && roles.includes(role);
}

export function canManage(asset: AssetForRules, viewer: Viewer): boolean {
  if (!viewer) return false;
  if (asset.ownerUserId) return asset.ownerUserId === viewer.userId;
  return roleIn(viewer, asset.ownerOrgId, ['owner', 'admin']);
}

function isOrgMember(asset: AssetForRules, viewer: Viewer): boolean {
  return roleIn(viewer, asset.ownerOrgId, ['member']);
}

export function canSeeInStudio(asset: AssetForRules, viewer: Viewer): boolean {
  if (!viewer) return false;
  return canManage(asset, viewer) || isOrgMember(asset, viewer) || viewer.isRoot;
}

export function canPlay(asset: AssetForRules, viewer: Viewer): boolean {
  if (asset.status !== 'ready' || asset.transferPending) return false;
  return (
    asset.visibility === 'public' ||
    asset.visibility === 'unlisted' ||
    canManage(asset, viewer) ||
    isOrgMember(asset, viewer)
  );
}

export function isListed(asset: AssetForRules): boolean {
  return asset.status === 'ready' && !asset.transferPending && asset.visibility === 'public';
}

export function canDownloadOriginal(asset: AssetForRules, viewer: Viewer): boolean {
  return canManage(asset, viewer) && !asset.transferPending && asset.originalPath !== null;
}

export function canDecideTransfer(transfer: TransferForRules, viewer: Viewer): boolean {
  if (!viewer || transfer.status !== 'pending') return false;
  if (transfer.toUserId) return transfer.toUserId === viewer.userId;
  return roleIn(viewer, transfer.toOrgId, ['owner', 'admin']);
}

export function canCancelTransfer(transfer: TransferForRules, asset: AssetForRules, viewer: Viewer): boolean {
  return transfer.status === 'pending' && canManage(asset, viewer);
}

/** Pode carregar vídeos em nome desta organização? */
export function canPublishAsOrg(viewer: Viewer, orgId: string): boolean {
  return roleIn(viewer, orgId, ['owner', 'admin']);
}
