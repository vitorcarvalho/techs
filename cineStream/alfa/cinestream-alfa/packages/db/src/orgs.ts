import type { OrgRole } from '@cs/contracts';
import type { Sql } from './pool';

export type OrgRow = {
  id: string;
  slug: string;
  name: string;
  institutionId: string | null;
  country: string;
  createdBy: string;
  createdAt: Date;
};

export type OrgView = OrgRow & { institutionLabel: string | null };

export async function insertOrgWithOwner(
  sql: Sql,
  o: { slug: string; name: string; institutionId: string | null; country: string; ownerId: string },
): Promise<OrgRow> {
  const [org] = await sql<OrgRow[]>`
    insert into organizations (slug, name, institution_id, country, created_by)
    values (${o.slug}, ${o.name}, ${o.institutionId}, ${o.country}, ${o.ownerId})
    returning *`;
  await sql`insert into org_members (org_id, user_id, role) values (${org.id}, ${o.ownerId}, 'owner')`;
  return org;
}

export async function findOrgBySlug(sql: Sql, slug: string): Promise<OrgView | null> {
  const [o] = await sql<OrgView[]>`
    select o.*, coalesce(i.short_name, i.name) as institution_label
      from organizations o left join institutions i on i.id = o.institution_id
     where o.slug = ${slug}`;
  return o ?? null;
}

export async function orgsOfUser(sql: Sql, userId: string): Promise<{ id: string; slug: string; name: string; role: OrgRole }[]> {
  return sql`
    select o.id, o.slug, o.name, m.role
      from org_members m join organizations o on o.id = m.org_id
     where m.user_id = ${userId}
     order by o.name`;
}

export type MemberRow = { userId: string; handle: string; displayName: string; role: OrgRole; createdAt: Date };

export async function listMembers(sql: Sql, orgId: string): Promise<MemberRow[]> {
  return sql<MemberRow[]>`
    select m.user_id, u.handle, u.display_name, m.role, m.created_at
      from org_members m join users u on u.id = m.user_id
     where m.org_id = ${orgId}
     order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.handle`;
}

export async function countOwners(sql: Sql, orgId: string): Promise<number> {
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from org_members where org_id = ${orgId} and role = 'owner'`;
  return r.n;
}

export async function findMember(sql: Sql, orgId: string, userId: string): Promise<MemberRow | null> {
  const [m] = await sql<MemberRow[]>`
    select m.user_id, u.handle, u.display_name, m.role, m.created_at
      from org_members m join users u on u.id = m.user_id
     where m.org_id = ${orgId} and m.user_id = ${userId}`;
  return m ?? null;
}

export async function upsertMember(sql: Sql, orgId: string, userId: string, role: OrgRole): Promise<void> {
  await sql`
    insert into org_members (org_id, user_id, role) values (${orgId}, ${userId}, ${role})
    on conflict (org_id, user_id) do update set role = excluded.role`;
}

export async function removeMember(sql: Sql, orgId: string, userId: string): Promise<void> {
  await sql`delete from org_members where org_id = ${orgId} and user_id = ${userId}`;
}

export type InstitutionRow = { id: string; name: string; shortName: string | null; country: string };

export async function searchInstitutions(sql: Sql, q: string | null): Promise<InstitutionRow[]> {
  const like = q ? `%${q}%` : null;
  return sql<InstitutionRow[]>`
    select id, name, short_name, country from institutions
     where ${like}::text is null or name ilike ${like} or short_name ilike ${like}
     order by name limit 50`;
}
