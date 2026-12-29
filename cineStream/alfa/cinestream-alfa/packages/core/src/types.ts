import type { AssetStatus, OrgRole, Visibility } from '@cs/contracts';

/** Quem faz o pedido, com os papéis já carregados. `null` = visitante. */
export type Viewer = {
  userId: string;
  isRoot: boolean;
  /** orgId → papel nessa organização. */
  roles: Readonly<Record<string, OrgRole>>;
} | null;

/** O mínimo de um vídeo que as regras precisam. */
export type AssetForRules = {
  ownerUserId: string | null;
  ownerOrgId: string | null;
  status: AssetStatus;
  visibility: Visibility;
  transferPending: boolean;
  originalPath: string | null;
};

export type TransferForRules = {
  toUserId: string | null;
  toOrgId: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
};
