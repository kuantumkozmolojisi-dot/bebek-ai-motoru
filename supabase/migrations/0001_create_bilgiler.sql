-- Initial knowledge store. No crawler or ingestion endpoint is included yet.
create extension if not exists pgcrypto;

create table if not exists public.bilgiler (
  id uuid primary key default gen_random_uuid(),
  baslik text not null,
  icerik text not null,
  kaynak_adi text,
  kaynak_url text,
  konu text,
  parca_sirasi integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  olusturan_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bilgiler_icerik_fts_idx
  on public.bilgiler using gin (to_tsvector('simple', coalesce(baslik, '') || ' ' || coalesce(icerik, '')));

create index if not exists bilgiler_konu_idx on public.bilgiler (konu);

alter table public.bilgiler enable row level security;

-- Signed-in users can read the shared knowledge pool.
drop policy if exists "Authenticated users can read knowledge" on public.bilgiler;
create policy "Authenticated users can read knowledge"
  on public.bilgiler for select
  to authenticated
  using (true);

-- Users may only create and maintain rows attributed to themselves.
drop policy if exists "Users can insert own knowledge" on public.bilgiler;
create policy "Users can insert own knowledge"
  on public.bilgiler for insert
  to authenticated
  with check (auth.uid() = olusturan_id);

drop policy if exists "Users can update own knowledge" on public.bilgiler;
create policy "Users can update own knowledge"
  on public.bilgiler for update
  to authenticated
  using (auth.uid() = olusturan_id)
  with check (auth.uid() = olusturan_id);

drop policy if exists "Users can delete own knowledge" on public.bilgiler;
create policy "Users can delete own knowledge"
  on public.bilgiler for delete
  to authenticated
  using (auth.uid() = olusturan_id);
