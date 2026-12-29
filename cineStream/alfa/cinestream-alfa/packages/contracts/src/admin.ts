import { z } from 'zod';
import { AssetStatus, IsoDate, Visibility } from './common';

export const AdminOverview = z.object({
  counts: z.object({ users: z.number(), orgs: z.number(), assets: z.number(), queuedJobs: z.number() }),
  disk: z.object({ totalBytes: z.number(), freeBytes: z.number() }).nullable(),
  users: z.array(
    z.object({ handle: z.string(), email: z.string(), displayName: z.string(), isRoot: z.boolean(), createdAt: IsoDate }),
  ),
  orgs: z.array(z.object({ slug: z.string(), name: z.string(), country: z.string(), members: z.number() })),
  assets: z.array(
    z.object({
      publicId: z.string(),
      title: z.string(),
      status: AssetStatus,
      visibility: Visibility,
      transferPending: z.boolean(),
      owner: z.string(),
      createdAt: IsoDate,
      errorMessage: z.string().nullable(),
    }),
  ),
  failedJobs: z.array(z.object({ id: z.string(), publicId: z.string(), attempts: z.number(), lastError: z.string().nullable() })),
});
export type AdminOverview = z.infer<typeof AdminOverview>;

export const ResetPasswordRequest = z.object({ password: z.string().min(8).max(200) });
