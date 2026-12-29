import type { Capabilities, Capability, CapabilityReason, Visibility } from '@cs/contracts';
import { canCancelTransfer, canDecideTransfer, canDownloadOriginal, canManage } from './permissions';
import type { AssetForRules, TransferForRules, Viewer } from './types';

const yes: Capability = { allowed: true };
const no = (reason: CapabilityReason): Capability => ({ allowed: false, reason });

const ALL_VISIBILITIES: Visibility[] = ['private', 'unlisted', 'public'];

/**
 * O que o viewer pode fazer agora a este vídeo. Usa as mesmas funções que a API aplica
 * quando recebe o pedido, por isso o botão activo e a regra nunca divergem.
 */
export function capabilitiesFor(asset: AssetForRules, viewer: Viewer): Capabilities {
  const manager = canManage(asset, viewer);
  const managed = (): Capability => {
    if (!manager) return no('not_manager');
    if (asset.transferPending) return no('transfer_pending');
    return yes;
  };

  const edit = managed();
  const download = !manager
    ? no('not_manager')
    : asset.transferPending
      ? no('transfer_pending')
      : canDownloadOriginal(asset, viewer)
        ? yes
        : no('no_original');

  let retry = managed();
  if (retry.allowed && asset.status !== 'failed') retry = no('not_failed');

  return {
    edit,
    setVisibility: { ...edit, options: edit.allowed ? ALL_VISIBILITIES : [] },
    transfer: managed(),
    downloadOriginal: download,
    delete: managed(),
    retry,
  };
}

export function transferCapabilitiesFor(
  transfer: TransferForRules,
  asset: AssetForRules,
  viewer: Viewer,
): { accept: Capability; reject: Capability; cancel: Capability } {
  const decide = canDecideTransfer(transfer, viewer) ? yes : no('not_manager');
  return {
    accept: decide,
    reject: decide,
    cancel: canCancelTransfer(transfer, asset, viewer) ? yes : no('not_manager'),
  };
}
