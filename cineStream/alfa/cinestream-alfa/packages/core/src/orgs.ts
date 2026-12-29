import type { OrgRole } from '@cs/contracts';

/** Regras de membros de uma organização (guia 01 §2). */

export function canManageMembers(actorRole: OrgRole | null): boolean {
  return actorRole === 'owner' || actorRole === 'admin';
}

/** Papéis que o actor pode dar a alguém novo. */
export function addableRoles(actorRole: OrgRole | null): OrgRole[] {
  if (actorRole === 'owner') return ['owner', 'admin', 'member'];
  if (actorRole === 'admin') return ['admin', 'member'];
  return [];
}

/** Papéis para os quais o actor pode mudar um membro com o papel `current`. */
export function assignableRoles(actorRole: OrgRole | null, current: OrgRole, ownerCount: number): OrgRole[] {
  if (!canManageMembers(actorRole)) return [];
  if (current === 'owner' && actorRole !== 'owner') return [];
  if (current === 'owner' && ownerCount <= 1) return [];
  return addableRoles(actorRole).filter((r) => r !== current);
}

export function canRemoveMember(actorRole: OrgRole | null, target: OrgRole, ownerCount: number): boolean {
  if (!canManageMembers(actorRole)) return false;
  if (target === 'owner' && actorRole !== 'owner') return false;
  if (target === 'owner' && ownerCount <= 1) return false;
  return true;
}
