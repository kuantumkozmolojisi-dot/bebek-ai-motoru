create table if not exists public.topics (
 id uuid primary key default gen_random_uuid(),
 topic text not null check(length(btrim(topic)) between 2 and 160),
 topic_key text not null unique,
 status text not null default 'pending' check(status in ('pending','done','failed')),
 category text not null default 'Genel Bilgiler' check(category in ('Biyoloji','Tarih','Edebiyat','Genel Bilgiler')),
 source_url text,error_message text,created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.topics enable row level security;
revoke all on table public.topics from public,anon,authenticated;
create or replace function private.normalize_topic_key(p_topic text) returns text language sql immutable set search_path=pg_catalog as $$
 select trim(both '-' from regexp_replace(regexp_replace(lower(translate(btrim(coalesce(p_topic,'')),'ÇĞİÖŞÜçğıöşü','CGIOSUcgiosu')),'[^a-z0-9]+','-','g'),'-+','-','g'));
$$;
revoke all on function private.normalize_topic_key(text) from public,anon,authenticated;
alter table public.autonomous_research_jobs add column if not exists topic_id uuid references public.topics(id) on delete set null;
create index if not exists autonomous_research_jobs_topic_id_idx on public.autonomous_research_jobs(topic_id);
alter table public.autonomous_research_settings drop constraint if exists autonomous_research_settings_batch_size_check;
alter table public.autonomous_research_settings add constraint autonomous_research_settings_batch_size_check check(batch_size between 1 and 5);
create or replace function public.autonomous_topics_register(admin_token text,topics jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare item jsonb; topic_name text; key_value text; category_value text; new_id uuid; added integer:=0;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 if jsonb_typeof(topics)<>'array' or jsonb_array_length(topics)>50 then raise exception 'Invalid topics'; end if;
 for item in select value from jsonb_array_elements(topics) loop
  exit when added>=5;
  topic_name:=left(btrim(coalesce(item->>'topic','')),160); key_value:=private.normalize_topic_key(topic_name);
  category_value:=coalesce(item->>'category','Genel Bilgiler');
  if length(topic_name)<2 or length(key_value)<2 then continue; end if;
  if category_value not in ('Biyoloji','Tarih','Edebiyat','Genel Bilgiler') then category_value:='Genel Bilgiler'; end if;
  insert into public.topics(topic,topic_key,status,category,source_url)
  values(topic_name,key_value,'pending',category_value,item->>'source_url')
  on conflict(topic_key) do nothing returning id into new_id;
  if new_id is not null then
   insert into public.autonomous_research_jobs(konu,kategori,oncelik,topic_id)
   values(topic_name,category_value,50,new_id) on conflict(lower(btrim(konu))) do nothing;
   added:=added+1; new_id:=null;
  end if;
 end loop;
 return added;
end; $$;
revoke all on function public.autonomous_topics_register(text,jsonb) from public;
grant execute on function public.autonomous_topics_register(text,jsonb) to anon,authenticated;
create or replace function public.autonomous_research_dashboard(admin_token text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare result jsonb;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select jsonb_build_object(
  'settings',(select to_jsonb(s) from public.autonomous_research_settings s where id=1),
  'stats',jsonb_build_object('total',(select count(*) from public.autonomous_research_jobs),'pending',(select count(*) from public.autonomous_research_jobs where durum='pending'),'running',(select count(*) from public.autonomous_research_jobs where durum='running'),'completed',(select count(*) from public.autonomous_research_jobs where durum='completed'),'failed',(select count(*) from public.autonomous_research_jobs where durum='failed')),
  'jobs',coalesce((select jsonb_agg(to_jsonb(j) order by case j.durum when 'running' then 0 when 'pending' then 1 when 'failed' then 2 else 3 end,j.oncelik,j.created_at desc) from (select * from public.autonomous_research_jobs order by created_at desc limit 60) j),'[]'::jsonb),
  'topics',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'topic',t.topic,'status',t.status,'category',t.category,'source_url',t.source_url,'error_message',t.error_message,'created_at',t.created_at) order by t.created_at desc) from (select * from public.topics order by created_at desc limit 25) t),'[]'::jsonb)
 ) into result; return result;
end; $$;
revoke all on function public.autonomous_research_dashboard(text) from public;
grant execute on function public.autonomous_research_dashboard(text) to anon,authenticated;
drop function if exists public.autonomous_research_set_settings(text,boolean,integer);
create function public.autonomous_research_set_settings(admin_token text,p_enabled boolean,p_batch_size integer) returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare result jsonb;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 update public.autonomous_research_settings s set enabled=coalesce(p_enabled,false),batch_size=greatest(1,least(5,coalesce(p_batch_size,1))),updated_at=now() where s.id=1 returning to_jsonb(s) into result; return result;
end; $$;
revoke all on function public.autonomous_research_set_settings(text,boolean,integer) from public;
grant execute on function public.autonomous_research_set_settings(text,boolean,integer) to anon,authenticated;
create or replace function public.autonomous_research_finish(admin_token text,job_id uuid,succeeded boolean,scanned_pages integer default 0,saved_chunks integer default 0,error_message text default null) returns boolean language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare linked_topic_id uuid; terminal_failure boolean;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 update public.autonomous_research_jobs set durum=case when succeeded then 'completed' when deneme_sayisi<3 then 'pending' else 'failed' end,
 taranan_sayfa=greatest(0,coalesce(scanned_pages,0)),kaydedilen_parca=greatest(0,coalesce(saved_chunks,0)),
 son_hata=case when succeeded then null else left(coalesce(error_message,'Araştırma başarısız.'),500) end,
 completed_at=case when succeeded or deneme_sayisi>=3 then now() else null end,updated_at=now()
 where id=job_id and durum='running' returning topic_id,(not succeeded and deneme_sayisi>=3) into linked_topic_id,terminal_failure;
 if linked_topic_id is not null then
  update public.topics set status=case when succeeded then 'done' when terminal_failure then 'failed' else 'pending' end,
  error_message=case when succeeded then null else left(coalesce(error_message,'Araştırma başarısız.'),500) end,updated_at=now() where id=linked_topic_id;
 end if; return found;
end; $$;
revoke all on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) from public;
grant execute on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) to anon,authenticated;

-- Enable the requested daily autonomous discovery and process five topics per run.
update public.autonomous_research_settings set enabled=true,batch_size=5,updated_at=now() where id=1;
