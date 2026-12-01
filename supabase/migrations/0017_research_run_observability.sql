-- 0017: araştırma tur kilidi, konu bazlı sonuç kaydı ve kaynak kalite metaverisi.
-- Mevcut veri tablolarını silmez; uygulama eski RPC'leri kullanmaya devam edebilir.

create table if not exists public.autonomous_research_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'running' check (status in ('running','completed','failed')),
  requested_count integer not null default 0 check (requested_count between 0 and 100),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb not null default '{}'::jsonb
);
create unique index if not exists autonomous_research_one_active_run_uidx
  on public.autonomous_research_runs ((status)) where status = 'running';
alter table public.autonomous_research_runs enable row level security;
revoke all on public.autonomous_research_runs from public, anon, authenticated;

create table if not exists public.autonomous_research_run_topics (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.autonomous_research_runs(id) on delete cascade,
  job_id uuid not null references public.autonomous_research_jobs(id) on delete cascade,
  topic text not null,
  status text not null check (status in ('completed','skipped','failed')),
  reason text,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  source_url text,
  fetched_at timestamptz,
  quality_status text,
  created_at timestamptz not null default now(),
  unique (run_id, job_id)
);
create index if not exists autonomous_research_run_topics_run_idx
  on public.autonomous_research_run_topics (run_id, created_at);
alter table public.autonomous_research_run_topics enable row level security;
revoke all on public.autonomous_research_run_topics from public, anon, authenticated;

create or replace function public.research_run_start(admin_token text, p_requested integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, private, extensions as $$
declare new_id uuid;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_runs
    set status = 'failed', finished_at = now(),
        summary = coalesce(summary, '{}'::jsonb) || jsonb_build_object('error', 'stale_run_lock_released')
    where status = 'running' and started_at < now() - interval '10 minutes';
  begin
    insert into public.autonomous_research_runs (requested_count)
    values (greatest(1, least(100, coalesce(p_requested, 1))))
    returning id into new_id;
  exception when unique_violation then
    return jsonb_build_object(
      'status', 'busy',
      'run_id', (select id from public.autonomous_research_runs where status = 'running' order by started_at desc limit 1)
    );
  end;
  return jsonb_build_object('status', 'started', 'run_id', new_id);
end;
$$;

create or replace function public.research_record_topic_result(
  admin_token text, p_run_id uuid, p_job_id uuid, p_topic text, p_status text,
  p_reason text default null, p_duration_ms integer default 0, p_source_url text default null,
  p_fetched_at timestamptz default null, p_quality_status text default null
) returns void language plpgsql security definer
set search_path = pg_catalog, public, private, extensions as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if p_status not in ('completed','skipped','failed') then raise exception 'Invalid topic status'; end if;
  insert into public.autonomous_research_run_topics
    (run_id, job_id, topic, status, reason, duration_ms, source_url, fetched_at, quality_status)
  values
    (p_run_id, p_job_id, left(coalesce(p_topic, ''), 160), p_status, left(p_reason, 500),
     greatest(0, coalesce(p_duration_ms, 0)), p_source_url, p_fetched_at, p_quality_status)
  on conflict (run_id, job_id) do update set
    topic = excluded.topic, status = excluded.status, reason = excluded.reason,
    duration_ms = excluded.duration_ms, source_url = excluded.source_url,
    fetched_at = excluded.fetched_at, quality_status = excluded.quality_status;
end;
$$;

create or replace function public.research_run_finish(
  admin_token text, p_run_id uuid, p_status text, p_summary jsonb
) returns boolean language plpgsql security definer
set search_path = pg_catalog, public, private, extensions as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if p_status not in ('completed','failed') then raise exception 'Invalid run status'; end if;
  update public.autonomous_research_runs
    set status = p_status, finished_at = now(), summary = coalesce(p_summary, '{}'::jsonb)
    where id = p_run_id and status = 'running';
  return found;
end;
$$;

create or replace function public.research_update_source_metadata(admin_token text, p_pages jsonb)
returns integer language plpgsql security definer
set search_path = pg_catalog, public, private, extensions as $$
declare item jsonb; v_page_id bigint; v_url text; v_fetched_at timestamptz; v_quality text; v_updated integer := 0;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if jsonb_typeof(p_pages) <> 'array' or jsonb_array_length(p_pages) > 5 then raise exception 'Invalid source metadata'; end if;
  for item in select value from jsonb_array_elements(p_pages) loop
    v_page_id := (item->>'page_id')::bigint;
    v_url := item->>'url';
    v_fetched_at := nullif(item->>'fetched_at', '')::timestamptz;
    v_quality := coalesce(nullif(item->>'quality_status', ''), 'unknown');
    if v_url is null or v_url not like 'https://tr.wikipedia.org/wiki/%' then raise exception 'Invalid source URL'; end if;
    update public.wiki_pages set fetched_at = coalesce(v_fetched_at, now()), url = v_url
      where page_id = v_page_id;
    update public.bilgiler
      set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'source_fetched_at', coalesce(v_fetched_at, now()),
        'quality_status', v_quality,
        'source_url', v_url
      )
      where kaynak_url = v_url;
    v_updated := v_updated + 1;
  end loop;
  return v_updated;
end;
$$;

do $$
declare signature text;
begin
  foreach signature in array array[
    'public.research_run_start(text,integer)',
    'public.research_record_topic_result(text,uuid,uuid,text,text,text,integer,text,timestamp with time zone,text)',
    'public.research_run_finish(text,uuid,text,jsonb)',
    'public.research_update_source_metadata(text,jsonb)'
  ] loop
    execute format('revoke all on function %s from public', signature);
    execute format('grant execute on function %s to anon, authenticated', signature);
  end loop;
end $$;
