import {
  AddMemberRequest,
  CreateOrgRequest,
  Handle,
  InstitutionList,
  OrgMemberList,
  OrgPublic,
  Slug,
  UpdateMemberRequest,
  UserProfile,
} from '@cs/contracts';
import { addableRoles, assignableRoles, canManageMembers, canRemoveMember } from '@cs/core';
import {
  countOwners,
  findMember,
  findOrgBySlug,
  findUserByHandle,
  foreignKeyViolation,
  insertOrgWithOwner,
  listListed,
  listMembers,
  removeMember,
  searchInstitutions,
  uniqueViolation,
  upsertMember,
} from '@cs/db';
import { z } from 'zod';
import { ApiError, forbidden, notFound } from '../errors';
import { toCard } from '../presenters';
import { route, type Deps } from '../route';
import { uniqueToError } from './auth';

const SlugParams = z.object({ slug: Slug });
const MemberParams = z.object({ slug: Slug, handle: Handle });

export function orgRoutes({ sql }: Deps) {
  const loadOrg = async (slug: string) => {
    const org = await findOrgBySlug(sql, slug);
    if (!org) throw notFound('Organização');
    return org;
  };

  return [
    route({
      method: 'GET',
      url: '/api/v1/institutions',
      summary: 'Lista de instituições para o seletor',
      access: 'public',
      query: z.object({ q: z.string().trim().max(100).optional() }),
      response: InstitutionList,
      handler: async ({ query }) => ({ items: await searchInstitutions(sql, query.q || null) }),
    }),

    route({
      method: 'POST',
      url: '/api/v1/orgs',
      summary: 'Criar organização (quem cria fica owner)',
      access: 'user',
      body: CreateOrgRequest,
      response: OrgPublic,
      status: 201,
      handler: async ({ body, auth }) => {
        try {
          const org = await sql.begin((tx) =>
            insertOrgWithOwner(tx, {
              slug: body.slug,
              name: body.name,
              institutionId: body.institutionId ?? null,
              country: body.country,
              ownerId: auth.user!.id,
            }),
          );
          const view = (await findOrgBySlug(sql, org.slug))!;
          return {
            slug: view.slug,
            name: view.name,
            country: view.country,
            institution: view.institutionLabel,
            myRole: 'owner' as const,
            canManageMembers: true,
            assets: [],
          };
        } catch (err) {
          const c = uniqueViolation(err);
          if (c) throw uniqueToError(c);
          if (foreignKeyViolation(err)) throw new ApiError(400, 'validation_failed', 'Instituição desconhecida', { 'body.institutionId': 'unknown' });
          throw err;
        }
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/orgs/:slug',
      summary: 'Página da organização com os vídeos públicos',
      access: 'public',
      params: SlugParams,
      response: OrgPublic,
      handler: async ({ params, auth }) => {
        const org = await loadOrg(params.slug);
        const myRole = auth.viewer?.roles[org.id] ?? null;
        const assets = await listListed(sql, { ownerOrgId: org.id }, 0, 48);
        return {
          slug: org.slug,
          name: org.name,
          country: org.country,
          institution: org.institutionLabel,
          myRole,
          canManageMembers: canManageMembers(myRole),
          assets: assets.slice(0, 48).map(toCard),
        };
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/orgs/:slug/members',
      summary: 'Membros (só para membros)',
      access: 'user',
      params: SlugParams,
      response: OrgMemberList,
      handler: async ({ params, auth }) => {
        const org = await loadOrg(params.slug);
        const myRole = auth.viewer?.roles[org.id] ?? null;
        if (!myRole) throw forbidden('Só membros da organização');
        const members = await listMembers(sql, org.id);
        const owners = members.filter((m) => m.role === 'owner').length;
        return {
          addableRoles: addableRoles(myRole),
          items: members.map((m) => ({
            handle: m.handle,
            displayName: m.displayName,
            role: m.role,
            joinedAt: m.createdAt.toISOString(),
            assignableRoles: assignableRoles(myRole, m.role, owners),
            removable: canRemoveMember(myRole, m.role, owners),
          })),
        };
      },
    }),

    route({
      method: 'POST',
      url: '/api/v1/orgs/:slug/members',
      summary: 'Adicionar membro pelo handle',
      access: 'user',
      params: SlugParams,
      body: AddMemberRequest,
      handler: async ({ params, body, auth }) => {
        const org = await loadOrg(params.slug);
        const myRole = auth.viewer?.roles[org.id] ?? null;
        if (!addableRoles(myRole).includes(body.role)) throw forbidden('Não pode dar este papel');
        const user = await findUserByHandle(sql, body.handle);
        if (!user) throw notFound('Utilizador');
        const existing = await findMember(sql, org.id, user.id);
        if (existing) {
          const owners = await countOwners(sql, org.id);
          if (!assignableRoles(myRole, existing.role, owners).includes(body.role) && existing.role !== body.role) {
            throw forbidden('Não pode mudar o papel deste membro');
          }
        }
        await upsertMember(sql, org.id, user.id, body.role);
      },
    }),

    route({
      method: 'PATCH',
      url: '/api/v1/orgs/:slug/members/:handle',
      summary: 'Mudar o papel de um membro',
      access: 'user',
      params: MemberParams,
      body: UpdateMemberRequest,
      handler: async ({ params, body, auth }) => {
        const org = await loadOrg(params.slug);
        const myRole = auth.viewer?.roles[org.id] ?? null;
        const user = await findUserByHandle(sql, params.handle);
        const member = user ? await findMember(sql, org.id, user.id) : null;
        if (!user || !member) throw notFound('Membro');
        if (member.role === body.role) return;
        const owners = await countOwners(sql, org.id);
        if (!assignableRoles(myRole, member.role, owners).includes(body.role)) {
          if (member.role === 'owner' && owners <= 1) throw new ApiError(409, 'last_owner', 'A organização ficaria sem owner');
          throw forbidden('Não pode mudar o papel deste membro');
        }
        await upsertMember(sql, org.id, user.id, body.role);
      },
    }),

    route({
      method: 'DELETE',
      url: '/api/v1/orgs/:slug/members/:handle',
      summary: 'Remover membro',
      access: 'user',
      params: MemberParams,
      handler: async ({ params, auth }) => {
        const org = await loadOrg(params.slug);
        const myRole = auth.viewer?.roles[org.id] ?? null;
        const user = await findUserByHandle(sql, params.handle);
        const member = user ? await findMember(sql, org.id, user.id) : null;
        if (!user || !member) throw notFound('Membro');
        const owners = await countOwners(sql, org.id);
        if (!canRemoveMember(myRole, member.role, owners)) {
          if (member.role === 'owner' && owners <= 1) throw new ApiError(409, 'last_owner', 'A organização ficaria sem owner');
          throw forbidden('Não pode remover este membro');
        }
        await removeMember(sql, org.id, user.id);
      },
    }),

    route({
      method: 'GET',
      url: '/api/v1/users/:handle',
      summary: 'Portefólio público de uma pessoa',
      access: 'public',
      params: z.object({ handle: Handle }),
      response: UserProfile,
      handler: async ({ params }) => {
        const user = await findUserByHandle(sql, params.handle);
        if (!user) throw notFound('Utilizador');
        const assets = await listListed(sql, { ownerUserId: user.id }, 0, 48);
        return { handle: user.handle, displayName: user.displayName, assets: assets.slice(0, 48).map(toCard) };
      },
    }),
  ];
}
