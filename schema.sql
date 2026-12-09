-- CapyShelf — schéma Supabase
-- À coller dans Supabase : SQL Editor > New query > Run.
-- Usage anonyme par code de room (pas de comptes) : les politiques RLS
-- ci-dessous autorisent le rôle "anon" à lire/écrire. C'est adapté à un
-- jeu entre potes ; ne stocke aucune donnée sensible dans ces tables.

create extension if not exists pgcrypto;

create table if not exists public.shelf_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_client_id text not null,
  difficulty text not null default 'facile',
  rounds_count int not null default 10,
  state jsonb not null default '{"phase":"lobby"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shelf_players (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.shelf_rooms(code) on delete cascade,
  client_id text not null,
  pseudo text not null,
  is_host boolean not null default false,
  score int not null default 0,
  created_at timestamptz not null default now(),
  unique (room_code, client_id)
);

create table if not exists public.shelf_answers (
  id uuid primary key default gen_random_uuid(),
  room_code text not null references public.shelf_rooms(code) on delete cascade,
  round_index int not null,
  player_id uuid not null references public.shelf_players(id) on delete cascade,
  client_id text not null,
  answer jsonb not null default '{}'::jsonb,
  points int not null default 0,
  created_at timestamptz not null default now(),
  unique (room_code, round_index, player_id)
);

create index if not exists shelf_players_room_code_idx on public.shelf_players(room_code);
create index if not exists shelf_answers_room_code_idx on public.shelf_answers(room_code, round_index);

alter table public.shelf_rooms enable row level security;
alter table public.shelf_players enable row level security;
alter table public.shelf_answers enable row level security;

-- Droits d'accès pour les rôles anon/authenticated (sans eux : "permission denied")
grant select, insert, update, delete on public.shelf_rooms to anon, authenticated;
grant select, insert, update, delete on public.shelf_players to anon, authenticated;
grant select, insert, update, delete on public.shelf_answers to anon, authenticated;

-- Politiques anonymes (lecture/écriture pour le rôle anon et authenticated)
do $$
declare t text;
begin
  foreach t in array array['shelf_rooms','shelf_players','shelf_answers'] loop
    execute format('drop policy if exists "%s_anon_select" on public.%I', t, t);
    execute format('drop policy if exists "%s_anon_insert" on public.%I', t, t);
    execute format('drop policy if exists "%s_anon_update" on public.%I', t, t);
    execute format('drop policy if exists "%s_anon_delete" on public.%I', t, t);
    execute format('create policy "%s_anon_select" on public.%I for select to anon, authenticated using (true)', t, t);
    execute format('create policy "%s_anon_insert" on public.%I for insert to anon, authenticated with check (true)', t, t);
    execute format('create policy "%s_anon_update" on public.%I for update to anon, authenticated using (true) with check (true)', t, t);
    execute format('create policy "%s_anon_delete" on public.%I for delete to anon, authenticated using (true)', t, t);
  end loop;
end $$;

-- Realtime : diffuser les changements des 3 tables
do $$
begin
  alter publication supabase_realtime add table public.shelf_rooms;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.shelf_players;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.shelf_answers;
exception when duplicate_object then null;
end $$;

-- Nettoyage optionnel des vieilles rooms (à lancer à la main de temps en temps) :
-- delete from public.shelf_rooms where created_at < now() - interval '7 days';
