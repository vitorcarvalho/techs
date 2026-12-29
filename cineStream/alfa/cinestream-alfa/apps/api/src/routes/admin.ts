import { AdminOverview, Handle, ResetPasswordRequest } from '@cs/contracts';
import { failedJobs, findUserByHandle, listAllAssets, setPasswordHash } from '@cs/db';
import { z } from 'zod';
import { notFound } from '../errors';
import { diskUsage } from '../media';
import { hashPassword } from '../passwords';
import { route, type Deps } from '../route';

export function adminRoutes({ sql, config }: Deps) {
  return [
    route({
      method: 'GET',
      url: '/api/v1/admin/overview',
      summary: 'Visão geral para o utilizador raiz (só leitura)',
      access: 'root',
      response: AdminOverview,
      handler: async () => {
        const [counts] = await sql<{ users: number; orgs: number; assets: number; queuedJobs: number }[]>`
          select (select count(*)::int from users) as users,
                 (select count(*)::int from organizations) as orgs,
                 (select count(*)::int from assets) as assets,
                 (select count(*)::int from jobs where status = 'queued') as queued_jobs`;
        const users = await sql<{ handle: string; email: string; displayName: string; isRoot: boolean; createdAt: Date }[]>`
          select handle, email, display_name, is_root, created_at from users order by created_at desc limit 200`;
        const orgs = await sql<{ slug: string; name: string; country: string; members: number }[]>`
          select o.slug, o.name, o.country, (select count(*)::int from org_members m where m.org_id = o.id) as members
            from organizations o order by o.name limit 200`;
        const assets = await listAllAssets(sql, 200);
        return {
          counts,
          disk: await diskUsage(config.mediaRoot),
          users: users.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })),
          orgs,
          assets: assets.map((a) => ({
            publicId: a.publicId,
            title: a.title,
            status: a.status,
            visibility: a.visibility,
            transferPending: a.transferPending,
            owner: a.ownerOrgSlug ? `org:${a.ownerOrgSlug}` : `@${a.ownerUserHandle}`,
            createdAt: a.createdAt.toISOString(),
            errorMessage: a.errorMessage,
          })),
          failedJobs: await failedJobs(sql, 50),
        };
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/admin/users/:handle/password',
      summary: 'Repor a palavra-passe (não há email na alfa)',
      access: 'root',
      params: z.object({ handle: Handle }),
      body: ResetPasswordRequest,
      handler: async ({ params, body }) => {
        const user = await findUserByHandle(sql, params.handle);
        if (!user) throw notFound('Utilizador');
        await setPasswordHash(sql, user.id, await hashPassword(body.password));
      },
    }),
  ];
}
