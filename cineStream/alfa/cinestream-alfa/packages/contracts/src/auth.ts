import { z } from 'zod';
import { Country, Handle, OrgRole, Slug, Uuid } from './common';

export const SessionClient = z.enum(['web', 'mobile']);
export type SessionClient = z.infer<typeof SessionClient>;

export const SignupRequest = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  handle: Handle,
  displayName: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(200),
  kind: z.enum(['student', 'institution']),
  client: SessionClient.optional(),
  org: z
    .object({
      name: z.string().trim().min(2).max(120),
      slug: Slug,
      institutionId: Uuid.optional(),
      country: Country,
    })
    .optional(),
});
export type SignupRequest = z.infer<typeof SignupRequest>;

export const LoginRequest = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
  client: SessionClient.optional(),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

export const MeUser = z.object({
  handle: z.string(),
  displayName: z.string(),
  email: z.string(),
  isRoot: z.boolean(),
});

export const PublishAsOption = z.discriminatedUnion('type', [
  z.object({ type: z.literal('user'), handle: z.string(), displayName: z.string() }),
  z.object({ type: z.literal('org'), slug: z.string(), name: z.string() }),
]);
export type PublishAsOption = z.infer<typeof PublishAsOption>;

export const Me = z.object({
  user: MeUser,
  orgs: z.array(z.object({ slug: z.string(), name: z.string(), role: OrgRole })),
  publishAs: z.array(PublishAsOption),
  pendingIncomingTransfers: z.number().int(),
});
export type Me = z.infer<typeof Me>;

export const AuthResponse = z.object({
  user: MeUser,
  /** Só quando `client: "mobile"`. Na web a sessão vai no cookie. */
  token: z.string().optional(),
});
export type AuthResponse = z.infer<typeof AuthResponse>;
