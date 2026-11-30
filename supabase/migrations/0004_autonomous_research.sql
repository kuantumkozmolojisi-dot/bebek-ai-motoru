-- Otonom araştırma kuyruğu. Ana bilgi havuzundan ayrı bir kontrol katmanıdır.
create table if not exists public.autonomous_research_jobs (
  id uuid primary key default gen_random_uuid(),
  konu text not null,
  kategori text not null default 'Genel Bilgiler'
    check (kategori in ('Biyoloji','Tarih','Edebiyat','Genel Bilgiler')),
  durum text not null default 'pending'
    check (durum in ('pending','running','completed','failed')),
  oncelik integer not null default 100,
  deneme_sayisi integer not null default 0,
  taranan_sayfa integer not null default 0,
  kaydedilen_parca integer not null default 0,
  son_hata text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create unique index if not exists autonomous_research_jobs_topic_uidx
  on public.autonomous_research_jobs (lower(btrim(konu)));
create index if not exists autonomous_research_jobs_queue_idx
  on public.autonomous_research_jobs (durum, oncelik, created_at);

create table if not exists public.autonomous_research_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  batch_size smallint not null default 1 check (batch_size between 1 and 3),
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.autonomous_research_settings (id) values (1)
on conflict (id) do nothing;

alter table public.autonomous_research_jobs enable row level security;
alter table public.autonomous_research_settings enable row level security;

create or replace function private.authorize_data_hunter(p_admin_token text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare expected_hash text;
begin
  select value_hash into expected_hash
  from private.app_secrets
  where name = 'data_hunter_admin_token';
  return expected_hash is not null
    and encode(extensions.digest(coalesce(p_admin_token, ''), 'sha256'), 'hex') = expected_hash;
end;
$$;
revoke all on function private.authorize_data_hunter(text) from public;

create or replace function public.autonomous_research_dashboard(admin_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare result jsonb;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  select jsonb_build_object(
    'settings', (select to_jsonb(s) from public.autonomous_research_settings s where id=1),
    'stats', jsonb_build_object(
      'total', (select count(*) from public.autonomous_research_jobs),
      'pending', (select count(*) from public.autonomous_research_jobs where durum='pending'),
      'running', (select count(*) from public.autonomous_research_jobs where durum='running'),
      'completed', (select count(*) from public.autonomous_research_jobs where durum='completed'),
      'failed', (select count(*) from public.autonomous_research_jobs where durum='failed')
    ),
    'jobs', coalesce((
      select jsonb_agg(to_jsonb(j) order by
        case j.durum when 'running' then 0 when 'pending' then 1 when 'failed' then 2 else 3 end,
        j.oncelik, j.created_at desc)
      from (select * from public.autonomous_research_jobs order by created_at desc limit 60) j
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function public.autonomous_research_enqueue(admin_token text, topics jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare item jsonb; topic text; category text; added integer := 0; affected integer;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if jsonb_typeof(topics) <> 'array' or jsonb_array_length(topics) > 100 then
    raise exception 'topics must be an array with at most 100 items';
  end if;
  for item in select value from jsonb_array_elements(topics) loop
    topic := btrim(coalesce(item->>'konu',''));
    category := coalesce(item->>'kategori','Genel Bilgiler');
    if length(topic) < 2 or length(topic) > 120 then continue; end if;
    if category not in ('Biyoloji','Tarih','Edebiyat','Genel Bilgiler') then category := 'Genel Bilgiler'; end if;
    insert into public.autonomous_research_jobs (konu,kategori,oncelik)
    values (topic,category,greatest(1,least(1000,coalesce((item->>'oncelik')::integer,100))))
    on conflict (lower(btrim(konu))) do nothing;
    get diagnostics affected = row_count;
    added := added + affected;
  end loop;
  return added;
end;
$$;

create or replace function public.autonomous_research_set_settings(admin_token text, enabled boolean, batch_size integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare result jsonb;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_settings
  set enabled = coalesce(autonomous_research_set_settings.enabled,false),
      batch_size = greatest(1,least(3,coalesce(autonomous_research_set_settings.batch_size,1))),
      updated_at = now()
  where id=1
  returning to_jsonb(autonomous_research_settings.*) into result;
  return result;
end;
$$;

create or replace function public.autonomous_research_claim(admin_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare claimed public.autonomous_research_jobs%rowtype;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_jobs
  set durum='pending', updated_at=now(), son_hata='Önceki çalışan iş zaman aşımına uğradı; yeniden kuyruğa alındı.'
  where durum='running' and updated_at < now() - interval '30 minutes';
  if not exists (select 1 from public.autonomous_research_settings where id=1 and enabled=true) then
    return null;
  end if;
  select * into claimed from public.autonomous_research_jobs
  where durum='pending'
  order by oncelik asc, created_at asc
  for update skip locked
  limit 1;
  if claimed.id is null then return null; end if;
  update public.autonomous_research_jobs
  set durum='running', deneme_sayisi=deneme_sayisi+1, started_at=now(), updated_at=now(), son_hata=null
  where id=claimed.id returning * into claimed;
  update public.autonomous_research_settings set last_run_at=now(), updated_at=now() where id=1;
  return to_jsonb(claimed);
end;
$$;

create or replace function public.autonomous_research_finish(
  admin_token text, job_id uuid, succeeded boolean,
  scanned_pages integer default 0, saved_chunks integer default 0, error_message text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_jobs
  set durum = case when succeeded then 'completed' when deneme_sayisi < 3 then 'pending' else 'failed' end,
      taranan_sayfa = greatest(0,coalesce(scanned_pages,0)),
      kaydedilen_parca = greatest(0,coalesce(saved_chunks,0)),
      son_hata = case when succeeded then null else left(coalesce(error_message,'Araştırma başarısız.'),500) end,
      completed_at = case when succeeded or deneme_sayisi >= 3 then now() else null end,
      updated_at = now()
  where id=job_id and durum='running';
  return found;
end;
$$;

grant execute on function public.autonomous_research_dashboard(text) to anon, authenticated;
grant execute on function public.autonomous_research_enqueue(text,jsonb) to anon, authenticated;
grant execute on function public.autonomous_research_set_settings(text,boolean,integer) to anon, authenticated;
grant execute on function public.autonomous_research_claim(text) to anon, authenticated;
grant execute on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) to anon, authenticated;
