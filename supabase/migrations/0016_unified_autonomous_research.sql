-- 0016: Tek araştırma hattı, otonom konu keşfi, tekrar engelleme ve veri onarımı.
-- Veri silmez. Eski RPC'ler geriye dönük uyumluluk için yerinde kalır.

-- 1) Eski görev bitirme fonksiyonundaki "error_message is ambiguous" hatasını gider.
create or replace function public.autonomous_research_finish(
 admin_token text,job_id uuid,succeeded boolean,scanned_pages integer default 0,
 saved_chunks integer default 0,error_message text default null
) returns boolean
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare linked_topic_id uuid; attempts integer:=0; job_updated boolean:=false;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select j.topic_id,j.deneme_sayisi into linked_topic_id,attempts
 from public.autonomous_research_jobs j where j.id=autonomous_research_finish.job_id;

 update public.autonomous_research_jobs j set
  durum=case when succeeded then 'completed' when attempts<3 then 'pending' else 'failed' end,
  taranan_sayfa=greatest(0,coalesce(scanned_pages,0)),
  kaydedilen_parca=greatest(0,coalesce(saved_chunks,0)),
  son_hata=case when succeeded then null else left(coalesce(autonomous_research_finish.error_message,'Araştırma tamamlanamadı.'),500) end,
  completed_at=case when succeeded or attempts>=3 then now() else null end,
  updated_at=now()
 where j.id=autonomous_research_finish.job_id and j.durum='running';
 job_updated:=found;

 if linked_topic_id is not null then
  update public.topics t set
   status=case when succeeded then 'done' when attempts>=3 then 'failed' else 'pending' end,
   error_message=case when succeeded then null else left(coalesce(autonomous_research_finish.error_message,'Araştırma tamamlanamadı.'),500) end,
   updated_at=now()
  where t.id=linked_topic_id;
 end if;
 return job_updated;
end; $$;

-- 2) Ziyaret edilen sayfalar: aynı sayfa otonom keşifte ikinci kez aranmaz.
create table if not exists public.wiki_pages (
  page_id bigint primary key,
  title text not null,
  url text not null,
  fetched_at timestamptz not null default now()
);
create index if not exists wiki_pages_title_idx on public.wiki_pages (lower(title));
alter table public.wiki_pages enable row level security;
revoke all on table public.wiki_pages from public, anon, authenticated;

-- 3) Bir bilgi parçası birden çok konu klasöründe görünebilir.
create table if not exists public.topic_chunks (
  topic_id uuid not null references public.topics(id) on delete cascade,
  bilgi_id uuid not null references public.bilgiler(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (topic_id, bilgi_id)
);
create index if not exists topic_chunks_bilgi_idx on public.topic_chunks (bilgi_id);
alter table public.topic_chunks enable row level security;
revoke all on table public.topic_chunks from public, anon, authenticated;
grant select on table public.topic_chunks to anon, authenticated;
drop policy if exists "Public can read topic links" on public.topic_chunks;
create policy "Public can read topic links" on public.topic_chunks for select to anon, authenticated using (true);

insert into public.topic_chunks (topic_id, bilgi_id, created_at)
select b.topic_id, b.id, b.created_at from public.bilgiler b where b.topic_id is not null
on conflict do nothing;

-- 4) Her konuda klasör açılabilsin.
alter table public.autonomous_research_jobs add column if not exists wiki_page_id bigint;
create unique index if not exists autonomous_research_jobs_page_uidx
  on public.autonomous_research_jobs (wiki_page_id) where wiki_page_id is not null;
alter table public.autonomous_research_jobs drop constraint if exists autonomous_research_jobs_kategori_check;
alter table public.autonomous_research_jobs add constraint autonomous_research_jobs_kategori_check
  check (length(btrim(kategori)) between 2 and 40);
alter table public.topics drop constraint if exists topics_category_check;
alter table public.topics add constraint topics_category_check check (length(btrim(category)) between 2 and 40);

drop policy if exists "Public can read curriculum topic folders" on public.topics;
drop policy if exists "Public can read topic folders" on public.topics;
create policy "Public can read topic folders" on public.topics for select to anon, authenticated
  using (status = 'done');

alter table public.autonomous_research_settings drop constraint if exists autonomous_research_settings_batch_size_check;
alter table public.autonomous_research_settings add constraint autonomous_research_settings_batch_size_check
  check (batch_size between 1 and 10);

-- Yazma işlemleri yalnızca belirteç kontrollü fonksiyonlardan yapılır.
revoke insert, update, delete, truncate, references, trigger on table public.bilgiler from anon, authenticated;
revoke all on table public.autonomous_research_jobs from anon, authenticated;
revoke all on table public.autonomous_research_settings from anon, authenticated;

-- 5) Konu ekleme (elle veya keşif). Daha önce görülen konu/sayfa atlanır.
create or replace function public.research_enqueue(admin_token text, items jsonb)
returns integer language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare item jsonb; v_name text; v_key text; v_category text; v_page bigint; v_topic uuid; v_added integer := 0;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 100 then raise exception 'Invalid items'; end if;
  for item in select value from jsonb_array_elements(items) loop
    exit when v_added >= greatest(1, coalesce((item->>'limit')::integer, 100));
    v_name := btrim(coalesce(item->>'konu',''));
    v_key := private.normalize_topic_key(v_name);
    v_category := coalesce(nullif(btrim(item->>'kategori'),''), 'Otomatik');
    v_page := nullif(item->>'page_id','')::bigint;
    if length(v_name) < 2 or length(v_name) > 120 or length(v_key) < 2 then continue; end if;
    if exists (select 1 from public.topics t where t.topic_key = v_key) then continue; end if;
    if exists (select 1 from public.autonomous_research_jobs j where lower(btrim(j.konu)) = lower(v_name)) then continue; end if;
    if v_page is not null and (
         exists (select 1 from public.wiki_pages w where w.page_id = v_page or lower(w.title) = lower(v_name))
      or exists (select 1 from public.autonomous_research_jobs j where j.wiki_page_id = v_page)
      or exists (select 1 from public.bilgiler b where lower(b.baslik) = lower(v_name))
    ) then continue; end if;

    insert into public.topics (topic, topic_key, status, category)
    values (v_name, v_key, 'pending', case when v_category = 'Otomatik' then 'Genel Bilgiler' else v_category end)
    returning id into v_topic;
    insert into public.autonomous_research_jobs (konu, kategori, oncelik, topic_id, wiki_page_id)
    values (v_name, v_category, greatest(1, least(1000, coalesce((item->>'oncelik')::integer, 50))), v_topic, v_page);
    v_added := v_added + 1;
  end loop;
  return v_added;
end; $$;

-- 6) Elle arama: konuyu kaydeder ve hemen sahiplenir. Daha önce arandıysa tekrar aramaz.
create or replace function public.research_request(admin_token text, p_konu text, p_kategori text default null, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare v_name text; v_key text; v_category text; v_topic public.topics%rowtype; v_job public.autonomous_research_jobs%rowtype; v_total integer := 0;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  v_name := btrim(coalesce(p_konu,''));
  v_key := private.normalize_topic_key(v_name);
  v_category := nullif(btrim(coalesce(p_kategori,'')),'');
  if length(v_name) < 2 or length(v_name) > 120 or length(v_key) < 2 then raise exception 'Invalid topic'; end if;
  perform pg_advisory_xact_lock(hashtext('research:' || v_key));

  select * into v_topic from public.topics t where t.topic_key = v_key;
  select * into v_job from public.autonomous_research_jobs j
   where j.topic_id = v_topic.id or lower(btrim(j.konu)) = lower(v_name)
   order by (j.topic_id = v_topic.id) desc nulls last limit 1;
  if v_topic.id is null and v_job.topic_id is not null then
    select * into v_topic from public.topics t where t.id = v_job.topic_id;
  end if;

  if v_job.id is not null and v_job.durum = 'running' and v_job.updated_at > now() - interval '10 minutes' then
    return jsonb_build_object('status','busy');
  end if;
  if v_topic.id is not null then
    select count(*) into v_total from public.topic_chunks c where c.topic_id = v_topic.id;
  end if;
  if v_total > 0 and v_topic.status = 'done' and not coalesce(p_force,false) then
    return jsonb_build_object('status','already','topic_id',v_topic.id,'total',v_total,'category',v_topic.category,'topic',v_topic.topic);
  end if;

  if v_topic.id is null then
    insert into public.topics (topic, topic_key, status, category)
    values (v_name, v_key, 'pending', coalesce(v_category,'Genel Bilgiler')) returning * into v_topic;
  elsif v_category is not null then
    update public.topics set category = v_category, updated_at = now() where id = v_topic.id returning * into v_topic;
  end if;

  if v_job.id is null then
    insert into public.autonomous_research_jobs (konu, kategori, oncelik, topic_id, durum, deneme_sayisi, started_at)
    values (v_name, coalesce(v_category,'Otomatik'), 1, v_topic.id, 'running', 1, now()) returning * into v_job;
  else
    update public.autonomous_research_jobs set
      durum = 'running', deneme_sayisi = 1, topic_id = v_topic.id, kategori = coalesce(v_category, kategori),
      son_hata = null, completed_at = null, started_at = now(), updated_at = now()
    where id = v_job.id returning * into v_job;
  end if;
  return jsonb_build_object('status','claimed','job',to_jsonb(v_job));
end; $$;

-- 7) Sıradaki görevi sahiplen. Takılan görevler en fazla 3 kez denenir.
create or replace function public.research_claim(admin_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare v_job public.autonomous_research_jobs%rowtype;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_jobs set
    durum = case when deneme_sayisi < 3 then 'pending' else 'failed' end,
    son_hata = 'Önceki çalışma zaman aşımına uğradı.', updated_at = now()
  where durum = 'running' and updated_at < now() - interval '10 minutes';

  select * into v_job from public.autonomous_research_jobs
  where durum = 'pending'
  order by deneme_sayisi asc, oncelik asc, created_at asc
  for update skip locked limit 1;
  if v_job.id is null then return null; end if;

  update public.autonomous_research_jobs
  set durum = 'running', deneme_sayisi = deneme_sayisi + 1, started_at = now(), updated_at = now(), son_hata = null
  where id = v_job.id returning * into v_job;
  update public.autonomous_research_settings set last_run_at = now(), updated_at = now() where id = 1;
  return to_jsonb(v_job);
end; $$;

-- 8) Sayfaları kaydet ve görevi TEK işlemde tamamla (yarım kalmış durum oluşamaz).
create or replace function public.research_complete(admin_token text, p_job_id uuid, p_category text, pages jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare
  v_job public.autonomous_research_jobs%rowtype; v_topic uuid; v_category text; page jsonb; chunk record;
  v_url text; v_title text; v_body text; v_id uuid; v_inserted integer := 0; v_updated integer := 0; v_existing integer := 0;
  v_total integer; v_pages integer := 0;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  if jsonb_typeof(pages) <> 'array' or jsonb_array_length(pages) not between 1 and 5 then raise exception 'Invalid pages'; end if;
  select * into v_job from public.autonomous_research_jobs where id = p_job_id for update;
  if v_job.id is null or v_job.durum <> 'running' then raise exception 'Job is not running'; end if;

  v_category := case when v_job.kategori = 'Otomatik'
    then coalesce(nullif(btrim(coalesce(p_category,'')),''), 'Genel Bilgiler') else v_job.kategori end;
  v_topic := v_job.topic_id;
  if v_topic is null then
    insert into public.topics (topic, topic_key, status, category)
    values (v_job.konu, private.normalize_topic_key(v_job.konu), 'pending', v_category)
    on conflict (topic_key) do update set updated_at = now()
    returning id into v_topic;
  end if;

  for page in select value from jsonb_array_elements(pages) loop
    v_url := page->>'url'; v_title := left(coalesce(page->>'title',''), 300);
    if v_url is null or v_url not like 'https://tr.wikipedia.org/wiki/%' or v_title = '' then raise exception 'Invalid page source'; end if;
    if jsonb_typeof(page->'chunks') <> 'array' or jsonb_array_length(page->'chunks') > 20 then raise exception 'Invalid chunk list'; end if;
    v_pages := v_pages + 1;
    insert into public.wiki_pages (page_id, title, url) values ((page->>'page_id')::bigint, v_title, v_url)
    on conflict (page_id) do update set title = excluded.title, url = excluded.url, fetched_at = now();

    for chunk in select value as body, (ordinality - 1)::integer as idx
                 from jsonb_array_elements_text(page->'chunks') with ordinality loop
      v_body := chunk.body;
      if length(v_body) < 100 or length(v_body) > 5000 then raise exception 'Invalid chunk content'; end if;
      v_id := null;
      select b.id into v_id from public.bilgiler b
       where b.icerik_fingerprint = md5(lower(regexp_replace(btrim(v_body), '\s+', ' ', 'g')));
      if v_id is not null then
        v_existing := v_existing + 1;
      else
        select b.id into v_id from public.bilgiler b where b.kaynak_url = v_url and b.parca_sirasi = chunk.idx;
        if v_id is not null then
          update public.bilgiler set baslik = v_title, icerik = v_body, updated_at = now() where id = v_id;
          v_updated := v_updated + 1;
        else
          insert into public.bilgiler (baslik, icerik, kaynak_adi, kaynak_url, konu, parca_sirasi, metadata, topic_id)
          values (v_title, v_body, 'Türkçe Vikipedi', v_url, left(v_job.konu,160), chunk.idx,
            jsonb_build_object('ingestion','wikipedia-api','language','tr','research_mode','automated',
              'quality_status','needs_editorial_review','license','CC BY-SA'), v_topic)
          returning id into v_id;
          v_inserted := v_inserted + 1;
        end if;
      end if;
      insert into public.topic_chunks (topic_id, bilgi_id) values (v_topic, v_id) on conflict do nothing;
      update public.bilgiler set topic_id = v_topic where id = v_id and topic_id is null;
    end loop;
  end loop;

  select count(*) into v_total from public.topic_chunks where topic_id = v_topic;
  if v_total = 0 then raise exception 'No knowledge saved'; end if;

  update public.topics set status = 'done', category = v_category, error_message = null, updated_at = now() where id = v_topic;
  update public.autonomous_research_jobs set
    durum = 'completed', kategori = v_category, topic_id = v_topic, taranan_sayfa = v_pages, kaydedilen_parca = v_total,
    son_hata = null, completed_at = now(), updated_at = now()
  where id = p_job_id;
  return jsonb_build_object('inserted',v_inserted,'updated',v_updated,'existing',v_existing,'total',v_total,'category',v_category);
end; $$;

create or replace function public.research_fail(admin_token text, p_job_id uuid, p_message text)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare v_job public.autonomous_research_jobs%rowtype; v_total integer := 0; v_message text;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  select * into v_job from public.autonomous_research_jobs where id = p_job_id for update;
  if v_job.id is null or v_job.durum <> 'running' then return; end if;
  v_message := left(coalesce(p_message,'Araştırma tamamlanamadı.'),500);
  select count(*) into v_total from public.topic_chunks where topic_id = v_job.topic_id;
  update public.autonomous_research_jobs set
    durum = case when v_total > 0 then 'completed' when deneme_sayisi < 3 then 'pending' else 'failed' end,
    son_hata = v_message, kaydedilen_parca = v_total,
    completed_at = case when v_total > 0 or deneme_sayisi >= 3 then now() else null end, updated_at = now()
  where id = p_job_id;
  update public.topics set
    status = case when v_total > 0 then 'done' when v_job.deneme_sayisi >= 3 then 'failed' else 'pending' end,
    error_message = v_message, updated_at = now()
  where id = v_job.topic_id;
end; $$;

-- 9) Keşif tohumları, ayarlar ve panel.
create or replace function public.research_seeds(admin_token text, p_count integer default 3)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  return coalesce((select jsonb_agg(s.baslik) from (
    select d.baslik from (select distinct b.baslik from public.bilgiler b) d
    order by random() limit greatest(1, least(10, p_count))
  ) s), '[]'::jsonb);
end; $$;

create or replace function public.research_set_settings(admin_token text, p_enabled boolean, p_batch_size integer)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_settings
  set enabled = coalesce(p_enabled,false), batch_size = greatest(1, least(10, coalesce(p_batch_size,10))), updated_at = now()
  where id = 1;
end; $$;

create or replace function public.research_dashboard(admin_token text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from public.autonomous_research_settings s where id = 1),
    'stats', jsonb_build_object(
      'pending', (select count(*) from public.autonomous_research_jobs where durum = 'pending'),
      'running', (select count(*) from public.autonomous_research_jobs where durum = 'running'),
      'completed', (select count(*) from public.autonomous_research_jobs where durum = 'completed'),
      'chunks', (select count(*) from public.bilgiler)
    ),
    'jobs', coalesce((select jsonb_agg(to_jsonb(q)) from (
      select id, konu, kategori, durum, deneme_sayisi, kaydedilen_parca, son_hata, updated_at
      from public.autonomous_research_jobs
      where not (durum = 'failed' and deneme_sayisi = 0)
      order by (durum = 'running') desc, updated_at desc
      limit 30
    ) q), '[]'::jsonb)
  );
end; $$;

do $$
declare signature text;
begin
  foreach signature in array array[
    'public.research_enqueue(text,jsonb)',
    'public.research_request(text,text,text,boolean)',
    'public.research_claim(text)',
    'public.research_complete(text,uuid,text,jsonb)',
    'public.research_fail(text,uuid,text)',
    'public.research_seeds(text,integer)',
    'public.research_set_settings(text,boolean,integer)',
    'public.research_dashboard(text)'
  ] loop
    execute format('revoke all on function %s from public', signature);
    execute format('grant execute on function %s to anon, authenticated', signature);
  end loop;
end $$;

-- 10) Herkese açık, salt okunur klasör listesi (RLS geçerlidir).
create or replace function public.knowledge_folders()
returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $$
  select jsonb_build_object(
    'total', (select count(*) from public.bilgiler),
    'folders', coalesce((select jsonb_agg(to_jsonb(f) order by f.category, f.topic) from (
      select t.id, t.topic, t.category, count(*)::integer as count, max(c.created_at) as updated_at
      from public.topics t join public.topic_chunks c on c.topic_id = t.id
      group by t.id, t.topic, t.category
    ) f), '[]'::jsonb)
  );
$$;
revoke all on function public.knowledge_folders() from public;
grant execute on function public.knowledge_folders() to anon, authenticated;

-- 11) Mevcut veriyi onar: verisi olan takılı görevler tamamlanır, diğerleri temiz biçimde kuyruğa döner.
update public.autonomous_research_jobs j set
  durum = 'completed', son_hata = null, completed_at = coalesce(j.completed_at, now()), updated_at = now(),
  kaydedilen_parca = (select count(*) from public.topic_chunks c where c.topic_id = j.topic_id)
where j.durum in ('pending','running') and exists (select 1 from public.topic_chunks c where c.topic_id = j.topic_id);

update public.autonomous_research_jobs
set durum = 'pending', deneme_sayisi = 0, son_hata = null, started_at = null, updated_at = now()
where durum in ('pending','running');

update public.topics t set status = 'done', error_message = null, updated_at = now()
where t.status <> 'done' and exists (select 1 from public.topic_chunks c where c.topic_id = t.id);

update public.autonomous_research_settings set enabled = true, batch_size = 10, updated_at = now() where id = 1;
