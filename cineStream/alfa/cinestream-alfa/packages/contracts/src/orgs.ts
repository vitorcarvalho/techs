import { z } from 'zod';
import { AssetCard } from './assets';
import { Country, Handle, IsoDate, OrgRole, Slug, Uuid } from './common';

export const Institution = z.object({
  id: Uuid,
  name: z.string(),
  shortName: z.string().nullable(),
  country: z.string(),
});
export type Institution = z.infer<typeof Institution>;

export const InstitutionList = z.object({ items: z.array(Institution) });

export const CreateOrgRequest = z.object({
  name: z.string().trim().min(2).max(120),
  slug: Slug,
  institutionId: Uuid.optional(),
  country: Country,
});
export type CreateOrgRequest = z.infer<typeof CreateOrgRequest>;

export const OrgPublic = z.object({
  slug: z.string(),
  name: z.string(),
  country: z.string(),
  institution: z.string().nullable(),
  myRole: OrgRole.nullable(),
  canManageMembers: z.boolean(),
  assets: z.array(AssetCard),
});
export type OrgPublic = z.infer<typeof OrgPublic>;

export const OrgMember = z.object({
  handle: z.string(),
  displayName: z.string(),
  role: OrgRole,
  joinedAt: IsoDate,
  /** Papéis que quem pede pode atribuir a este membro (vazio = não pode mudar). */
  assignableRoles: z.array(OrgRole),
  removable: z.boolean(),
});
export type OrgMember = z.infer<typeof OrgMember>;

export const OrgMemberList = z.object({
  items: z.array(OrgMember),
  /** Papéis que quem pede pode dar a um membro novo. */
  addableRoles: z.array(OrgRole),
});
export type OrgMemberList = z.infer<typeof OrgMemberList>;

export const AddMemberRequest = z.object({ handle: Handle, role: OrgRole });
export const UpdateMemberRequest = z.object({ role: OrgRole });

export const UserProfile = z.object({
  handle: z.string(),
  displayName: z.string(),
  assets: z.array(AssetCard),
});
export type UserProfile = z.infer<typeof UserProfile>;
