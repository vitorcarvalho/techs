import type { Sql } from './pool';

/** Utilizadores de teste da alfa. Palavras-passe em claro de propósito (ver README da alfa). */
export const SEED_USERS = [
  { email: 'root@alfa.local', handle: 'root', displayName: 'Root (testes)', password: 'AlfaRoot!2026', isRoot: true },
  { email: 'aluno@alfa.local', handle: 'aluno', displayName: 'Aluno Teste', password: 'AlunoTeste!2026', isRoot: false },
] as const;

const INSTITUTIONS: { name: string; shortName: string | null; city: string | null }[] = [
  { name: 'Escola Superior de Teatro e Cinema', shortName: 'ESTC', city: 'Amadora' },
  { name: 'Escola Superior Artística do Porto', shortName: 'ESAP', city: 'Porto' },
  { name: 'ETIC — Escola de Tecnologias, Inovação e Criação', shortName: 'ETIC', city: 'Lisboa' },
  { name: 'Universidade Lusófona', shortName: 'Lusófona', city: 'Lisboa' },
  { name: 'Universidade da Beira Interior', shortName: 'UBI', city: 'Covilhã' },
  { name: 'Universidade Católica Portuguesa — Porto', shortName: 'UCP Porto', city: 'Porto' },
  { name: 'Escola Superior de Media Artes e Design', shortName: 'ESMAD', city: 'Vila do Conde' },
  { name: 'Escola de Teste', shortName: null, city: null },
];

/** Idempotente: pode correr em cada arranque. */
export async function runSeed(sql: Sql, hashPassword: (pw: string) => Promise<string>): Promise<void> {
  for (const inst of INSTITUTIONS) {
    await sql`
      insert into institutions (name, short_name, country, city)
      values (${inst.name}, ${inst.shortName}, 'PT', ${inst.city})
      on conflict (name, country) do nothing`;
  }

  const ids: Record<string, string> = {};
  for (const u of SEED_USERS) {
    const [existing] = await sql<{ id: string }[]>`select id from users where email = ${u.email}`;
    if (existing) {
      ids[u.handle] = existing.id;
      continue;
    }
    const hash = await hashPassword(u.password);
    const [row] = await sql<{ id: string }[]>`
      insert into users (email, handle, display_name, password_hash, is_root)
      values (${u.email}, ${u.handle}, ${u.displayName}, ${hash}, ${u.isRoot})
      returning id`;
    ids[u.handle] = row.id;
  }

  const [inst] = await sql<{ id: string }[]>`select id from institutions where name = 'Escola de Teste' and country = 'PT'`;
  const [org] = await sql<{ id: string }[]>`
    insert into organizations (slug, name, institution_id, country, created_by)
    values ('escola-teste', 'Escola de Teste', ${inst.id}, 'PT', ${ids.root})
    on conflict (slug) do update set slug = excluded.slug
    returning id`;
  await sql`
    insert into org_members (org_id, user_id, role) values (${org.id}, ${ids.root}, 'owner')
    on conflict do nothing`;
}
