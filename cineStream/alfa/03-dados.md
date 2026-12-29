# 03 — Dados

Esquema PostgreSQL 16 da alfa, estados do vídeo e regras de permissão. A migração inicial é este SQL; `packages/db` pode usar Drizzle (ou SQL directo com `postgres.js`) por cima. Só a API e o worker acedem à base de dados (ver [`07`](07-api-e-clientes.md)).

---

## 1. Esquema

```sql
-- 0001_init.sql
create extension if not exists citext;
create extension if not exists pgcrypto;   -- gen_random_uuid()

-- Pessoas ---------------------------------------------------------------

create table users (
  id             uuid primary key default gen_random_uuid(),
  email          citext not null unique,
  handle         citext not null unique
                 check (handle ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  display_name   text not null,
  password_hash  text not null,                 -- argon2id
  signup_kind    text not null default 'student'
                 check (signup_kind in ('student', 'institution')),  -- só o caminho do onboarding
  is_root        boolean not null default false,
  created_at     timestamptz not null default now()
);

create table sessions (
  id          text primary key,                 -- sha256(token) em hex; o token só existe no cliente
  user_id     uuid not null references users on delete cascade,
  client      text not null default 'web'
              check (client in ('web', 'mobile')),  -- web: cookie; mobile: Authorization: Bearer
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

-- Instituições (lista de referência) e organizações (contas) -------------

create table institutions (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  short_name  text,
  country     char(2) not null,
  city        text,
  website     text,
  unique (name, country)
);

create table organizations (
  id              uuid primary key default gen_random_uuid(),
  slug            citext not null unique
                  check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name            text not null,
  institution_id  uuid references institutions,   -- a organização pode representar uma instituição da lista
  country         char(2) not null,
  created_by      uuid not null references users,
  created_at      timestamptz not null default now()
);

create table org_members (
  org_id      uuid not null references organizations on delete cascade,
  user_id     uuid not null references users on delete cascade,
  role        text not null check (role in ('owner', 'admin', 'member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index org_members_user_idx on org_members (user_id);

-- Vídeos ----------------------------------------------------------------

create table assets (
  id                   uuid primary key default gen_random_uuid(),
  public_id            text not null unique,      -- 11 caracteres base62, usado nos URLs públicos

  owner_user_id        uuid references users,
  owner_org_id         uuid references organizations,
  check (num_nonnulls(owner_user_id, owner_org_id) = 1),
  uploaded_by          uuid not null references users,

  status               text not null default 'uploading'
                       check (status in ('uploading', 'processing', 'ready', 'failed')),
  visibility           text not null default 'private'
                       check (visibility in ('private', 'unlisted', 'public')),
  transfer_pending     boolean not null default false,

  -- metadados de obra
  title                text not null,
  synopsis             text,
  scope                text check (scope in ('exercise', 'short', 'final_project', 'documentary',
                                             'animation', 'music_video', 'experimental', 'other')),
  production_year      smallint check (production_year between 1888 and 2100),
  institution_id       uuid references institutions,
  institution_text     text,                       -- quando não está na lista
  country              char(2),
  course               text,
  academic_year        text,                       -- ex.: '2025/26'
  supervisor           text,

  -- técnicos (preenchidos pelo upload e pelo worker)
  original_filename    text,
  original_size_bytes  bigint,
  original_path        text,                       -- relativo a MEDIA_ROOT: originals/{id}/{nome}
  hls_path             text,                       -- relativo a MEDIA_ROOT: hls/{id}/master.m3u8
  duration_ms          integer,
  width                integer,
  height               integer,
  probe                jsonb,                      -- saída do ffprobe, para diagnóstico
  processing_pct       smallint check (processing_pct between 0 and 100),
  error_message        text,

  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  ready_at             timestamptz,
  first_public_at      timestamptz,

  search               tsvector generated always as (
                         setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                         setweight(to_tsvector('simple', coalesce(synopsis, '')), 'C')
                       ) stored
);
create index assets_owner_user_idx on assets (owner_user_id);
create index assets_owner_org_idx  on assets (owner_org_id);
create index assets_public_idx     on assets (first_public_at desc)
  where visibility = 'public' and status = 'ready' and not transfer_pending;
create index assets_search_idx     on assets using gin (search);

create table asset_credits (
  id        uuid primary key default gen_random_uuid(),
  asset_id  uuid not null references assets on delete cascade,
  role      text not null check (role in ('director', 'cast', 'writer', 'producer',
                                          'cinematography', 'editor', 'sound', 'music', 'other')),
  name      text not null,
  user_id   uuid references users,                 -- ligação futura a uma conta; null na alfa
  position  smallint not null default 0
);
create index asset_credits_asset_idx on asset_credits (asset_id, position);
create index asset_credits_name_idx  on asset_credits using gin (to_tsvector('simple', name));

create table asset_languages (
  asset_id  uuid not null references assets on delete cascade,
  kind      text not null check (kind in ('audio', 'subtitle')),
  lang      text not null,                         -- BCP 47: 'pt-PT', 'pt-BR', 'en'; 'zxx' = sem diálogos
  primary key (asset_id, kind, lang)
);

-- Transferências ----------------------------------------------------------

create table ownership_transfers (
  id                    uuid primary key default gen_random_uuid(),
  asset_id              uuid not null references assets on delete cascade,
  from_user_id          uuid references users,
  from_org_id           uuid references organizations,
  to_user_id            uuid references users,
  to_org_id             uuid references organizations,
  check (num_nonnulls(from_user_id, from_org_id) = 1),
  check (num_nonnulls(to_user_id, to_org_id) = 1),
  requested_by          uuid not null references users,
  status                text not null default 'pending'
                        check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  visibility_before     text not null check (visibility_before in ('private', 'unlisted', 'public')),
  created_at            timestamptz not null default now(),
  expires_at            timestamptz not null default now() + interval '14 days',
  decided_at            timestamptz,
  decided_by            uuid references users
);
create unique index one_pending_transfer_per_asset
  on ownership_transfers (asset_id) where status = 'pending';
create index transfers_to_user_idx on ownership_transfers (to_user_id) where status = 'pending';
create index transfers_to_org_idx  on ownership_transfers (to_org_id)  where status = 'pending';

-- Fila de trabalho --------------------------------------------------------

create table jobs (
  id           bigserial primary key,
  asset_id     uuid not null references assets on delete cascade,
  kind         text not null check (kind in ('ingest')),
  status       text not null default 'queued'
               check (status in ('queued', 'running', 'done', 'failed')),
  attempts     smallint not null default 0,
  locked_at    timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index jobs_queue_idx on jobs (id) where status = 'queued';
```

### Seed

O script `db/seed.ts` (corre uma vez, idempotente) cria:

- utilizador `root@alfa.local` / handle `root` / palavra-passe `AlfaRoot!2026`, `is_root = true`;
- utilizador `aluno@alfa.local` / handle `aluno` / palavra-passe `AlunoTeste!2026`;
- organização `escola-teste` ("Escola de Teste", `PT`), com `root` como `owner`;
- uma lista curta de instituições portuguesas para o seletor (ESTC, ESAP, ETIC, Universidade Lusófona, UBI, Universidade Católica Portuguesa — Porto, ESMAD), mais "Escola de Teste".

As palavras-passe vão em claro no seed e na documentação (alfa). Na base de dados ficam sempre como hash argon2id.

## 2. Estados do vídeo

```mermaid
stateDiagram-v2
  [*] --> uploading: POST /api/v1/studio/assets
  uploading --> processing: upload terminado (hook post-finish)
  uploading --> [*]: upload cancelado ou abandonado (apaga o asset)
  processing --> ready: worker conclui HLS
  processing --> failed: ffprobe/ffmpeg falha 2 vezes
  failed --> processing: dono pede "tentar outra vez"
  ready --> [*]: dono apaga
  failed --> [*]: dono apaga
```

Visibilidade e bloqueio de transferência são **independentes** do estado: um vídeo pode estar `processing` e já `public`; aparece ao público quando passar a `ready`.

Um vídeo **toca** se, e só se: `status = 'ready'` e `transfer_pending = false` e o pedido passa a regra de visibilidade.

## 3. Regras de permissão

Implementadas num único módulo (`packages/core/permissions.ts`), funções puras sem acesso à base de dados (recebem o asset e os papéis do viewer já carregados). Usadas pelas rotas da API, pela rota interna `/internal/media/authorize` e para calcular as `capabilities` devolvidas aos clientes ([`07`](07-api-e-clientes.md) §5.1). **Nunca** reimplementadas na web ou na app móvel. Não espalhar `if`s pelo código.

```ts
type Viewer = { userId: string; isRoot: boolean } | null;

// quem gere: dono pessoa, ou owner/admin da organização dona
canManage(asset, viewer) =
  viewer && (
    asset.owner_user_id === viewer.userId ||
    (asset.owner_org_id && roleIn(asset.owner_org_id, viewer.userId, ['owner', 'admin']))
  )

// ver os metadados no Studio (incluindo durante transferência)
canSeeInStudio(asset, viewer) =
  canManage(asset, viewer) ||
  (asset.owner_org_id && roleIn(asset.owner_org_id, viewer.userId, ['member'])) ||
  viewer?.isRoot

// tocar o vídeo
canPlay(asset, viewer) =
  asset.status === 'ready' &&
  !asset.transfer_pending &&
  (
    asset.visibility === 'public' ||
    asset.visibility === 'unlisted' ||
    canManage(asset, viewer) ||
    (asset.owner_org_id && roleIn(asset.owner_org_id, viewer?.userId, ['member']))
  )

// aparecer em listas públicas, pesquisa, portefólios
isListed(asset) =
  asset.status === 'ready' && !asset.transfer_pending && asset.visibility === 'public'

// descarregar o original
canDownloadOriginal(asset, viewer) =
  canManage(asset, viewer) && !asset.transfer_pending && asset.original_path !== null

// responder a uma transferência pendente
canDecideTransfer(transfer, viewer) =
  transfer.to_user_id === viewer.userId ||
  (transfer.to_org_id && roleIn(transfer.to_org_id, viewer.userId, ['owner', 'admin']))

// cancelar uma transferência pendente: quem gere o vídeo do lado de origem
canCancelTransfer(transfer, asset, viewer) = canManage(asset, viewer)
```

O `root` vê tudo no Studio e em `/admin`, mas **não** passa `canManage` nem `canPlay` em vídeos privados de outros. Assim os testes com `root` mostram o que um utilizador normal veria.

## 4. Transacções que importam

**Pedir transferência**

```sql
begin;
select * from assets where id = $1 for update;
-- verificar canManage e que não há pendente
insert into ownership_transfers (asset_id, from_user_id, from_org_id, to_user_id, to_org_id,
                                 requested_by, visibility_before)
values (...);
update assets set transfer_pending = true, updated_at = now() where id = $1;
commit;
```

**Aceitar**

```sql
begin;
select * from ownership_transfers where id = $1 and status = 'pending' for update;
select * from assets where id = $asset for update;
update assets
   set owner_user_id = $to_user_id, owner_org_id = $to_org_id,
       visibility = 'private', transfer_pending = false, updated_at = now()
 where id = $asset;
update ownership_transfers set status = 'accepted', decided_at = now(), decided_by = $viewer
 where id = $1;
commit;
```

**Recusar / cancelar / expirar**

```sql
update assets set transfer_pending = false, visibility = $visibility_before, updated_at = now()
 where id = $asset;
update ownership_transfers set status = $novo_estado, decided_at = now(), decided_by = $viewer
 where id = $1;
```

A visibilidade não muda durante o bloqueio (a app recusa `PATCH` de visibilidade enquanto `transfer_pending`), por isso repor `visibility_before` é só uma salvaguarda.

**Pegar num job** (worker)

```sql
update jobs
   set status = 'running', locked_at = now(), attempts = attempts + 1
 where id = (
   select id from jobs
    where status = 'queued'
    order by id
    for update skip locked
    limit 1
 )
returning *;
```

## 5. Consultas principais

**Página inicial (públicos recentes)**

```sql
select a.public_id, a.title, a.production_year, a.duration_ms, a.country, a.scope,
       coalesce(i.short_name, i.name, a.institution_text) as institution
  from assets a
  left join institutions i on i.id = a.institution_id
 where a.visibility = 'public' and a.status = 'ready' and not a.transfer_pending
 order by a.first_public_at desc
 limit 24 offset $1;
```

**Pesquisa** — texto em título/sinopse **ou** nome nos créditos, mais filtros opcionais (instituição, país, idioma de áudio, âmbito):

```sql
select distinct a.*
  from assets a
  left join asset_credits c on c.asset_id = a.id
  left join asset_languages l on l.asset_id = a.id and l.kind = 'audio'
 where a.visibility = 'public' and a.status = 'ready' and not a.transfer_pending
   and ( $q is null
         or a.search @@ plainto_tsquery('simple', $q)
         or to_tsvector('simple', c.name) @@ plainto_tsquery('simple', $q) )
   and ($institution_id is null or a.institution_id = $institution_id)
   and ($country is null or a.country = $country)
   and ($lang is null or l.lang = $lang)
   and ($scope is null or a.scope = $scope)
 order by a.first_public_at desc
 limit 24 offset $page;
```

A configuração `'simple'` não faz stemming nem remove acentos; para a alfa chega. Mais tarde: `unaccent` + dicionário português.

**Studio de uma pessoa** — vídeos onde é dona, mais vídeos das organizações onde tem papel:

```sql
select a.*, o.slug as owner_org_slug, m.role as my_org_role
  from assets a
  left join organizations o on o.id = a.owner_org_id
  left join org_members m on m.org_id = a.owner_org_id and m.user_id = $viewer
 where a.owner_user_id = $viewer or m.user_id is not null
 order by a.created_at desc;
```
