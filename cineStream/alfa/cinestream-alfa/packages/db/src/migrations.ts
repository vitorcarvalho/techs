/**
 * Migrações por ordem. Em TypeScript (e não .sql) para irem dentro do bundle da API
 * sem passos extra de build. O SQL é o do guia 03 §1.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: '0001_init',
    sql: /* sql */ `
create extension if not exists citext;

create table users (
  id             uuid primary key default gen_random_uuid(),
  email          citext not null unique,
  handle         citext not null unique check (handle ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  display_name   text not null,
  password_hash  text not null,
  signup_kind    text not null default 'student' check (signup_kind in ('student', 'institution')),
  is_root        boolean not null default false,
  created_at     timestamptz not null default now()
);

create table sessions (
  id          text primary key,
  user_id     uuid not null references users on delete cascade,
  client      text not null default 'web' check (client in ('web', 'mobile')),
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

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
  slug            citext not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name            text not null,
  institution_id  uuid references institutions,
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

create table assets (
  id                   uuid primary key default gen_random_uuid(),
  public_id            text not null unique,
  owner_user_id        uuid references users,
  owner_org_id         uuid references organizations,
  check (num_nonnulls(owner_user_id, owner_org_id) = 1),
  uploaded_by          uuid not null references users,
  status               text not null default 'uploading'
                       check (status in ('uploading', 'processing', 'ready', 'failed')),
  visibility           text not null default 'private'
                       check (visibility in ('private', 'unlisted', 'public')),
  transfer_pending     boolean not null default false,
  title                text not null,
  synopsis             text,
  scope                text check (scope in ('exercise', 'short', 'final_project', 'documentary',
                                             'animation', 'music_video', 'experimental', 'other')),
  production_year      smallint check (production_year between 1888 and 2100),
  institution_id       uuid references institutions,
  institution_text     text,
  country              char(2),
  course               text,
  academic_year        text,
  supervisor           text,
  original_filename    text,
  original_size_bytes  bigint,
  original_path        text,
  hls_path             text,
  duration_ms          integer,
  width                integer,
  height               integer,
  probe                jsonb,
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
  user_id   uuid references users,
  position  smallint not null default 0
);
create index asset_credits_asset_idx on asset_credits (asset_id, position);
create index asset_credits_name_idx  on asset_credits using gin (to_tsvector('simple', name));

create table asset_languages (
  asset_id  uuid not null references assets on delete cascade,
  kind      text not null check (kind in ('audio', 'subtitle')),
  lang      text not null,
  primary key (asset_id, kind, lang)
);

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

create table jobs (
  id           bigserial primary key,
  asset_id     uuid not null references assets on delete cascade,
  kind         text not null check (kind in ('ingest')),
  status       text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts     smallint not null default 0,
  locked_at    timestamptz,
  last_error   text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index jobs_queue_idx on jobs (id) where status = 'queued';
`,
  },
];
