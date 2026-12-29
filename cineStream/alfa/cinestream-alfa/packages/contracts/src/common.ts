import { z } from 'zod';

export const Visibility = z.enum(['private', 'unlisted', 'public']);
export type Visibility = z.infer<typeof Visibility>;

export const AssetStatus = z.enum(['uploading', 'processing', 'ready', 'failed']);
export type AssetStatus = z.infer<typeof AssetStatus>;

export const Scope = z.enum([
  'exercise',
  'short',
  'final_project',
  'documentary',
  'animation',
  'music_video',
  'experimental',
  'other',
]);
export type Scope = z.infer<typeof Scope>;

export const CreditRole = z.enum([
  'director',
  'cast',
  'writer',
  'producer',
  'cinematography',
  'editor',
  'sound',
  'music',
  'other',
]);
export type CreditRole = z.infer<typeof CreditRole>;

export const OrgRole = z.enum(['owner', 'admin', 'member']);
export type OrgRole = z.infer<typeof OrgRole>;

export const Handle = z.string().regex(/^[a-z0-9][a-z0-9_-]{2,29}$/, 'handle_format');
export const Slug = z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/, 'slug_format');
export const Country = z.string().regex(/^[A-Z]{2}$/, 'country_format');
/** BCP 47 simplificado: `pt`, `pt-PT`, `en`; `zxx` = sem diálogos. */
export const Lang = z.string().regex(/^(zxx|[a-z]{2,3}(-[A-Z]{2})?)$/, 'lang_format');
export const PublicId = z.string().regex(/^[0-9A-Za-z]{11}$/, 'public_id_format');
export const Uuid = z.string().uuid();
export const IsoDate = z.string();

export const Credit = z.object({ role: CreditRole, name: z.string().trim().min(1).max(200) });
export type Credit = z.infer<typeof Credit>;

export const UserSummary = z.object({ handle: z.string(), displayName: z.string() });
export type UserSummary = z.infer<typeof UserSummary>;

export const Owner = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), handle: z.string(), displayName: z.string() }),
  z.object({ type: z.literal('org'), slug: z.string(), name: z.string() }),
]);
export type Owner = z.infer<typeof Owner>;

/** Destino ou dono escolhido pelo utilizador num pedido. */
export const OwnerRef = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), handle: Handle }),
  z.object({ type: z.literal('org'), slug: Slug }),
]);
export type OwnerRef = z.infer<typeof OwnerRef>;

export const PageQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export function page<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
