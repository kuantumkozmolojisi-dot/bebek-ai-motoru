alter table public.bilgiler add column if not exists topic_id uuid references public.topics(id) on delete set null;
create index if not exists bilgiler_topic_id_idx on public.bilgiler(topic_id);
create index if not exists topics_status_created_idx on public.topics(status,created_at desc);
insert into public.topics(topic,topic_key,status,category,source_url)
select j.konu,private.normalize_topic_key(j.konu),'done',j.kategori,
 (select b.kaynak_url from public.bilgiler b where lower(btrim(b.konu))=lower(btrim(j.konu)) and b.kaynak_url is not null order by b.created_at desc limit 1)
from public.autonomous_research_jobs j where j.durum='completed' and j.topic_id is null and length(private.normalize_topic_key(j.konu))>=2
on conflict(topic_key) do update set status='done',updated_at=now();
update public.autonomous_research_jobs j set topic_id=t.id from public.topics t
where j.topic_id is null and t.topic_key=private.normalize_topic_key(j.konu) and j.durum='completed';
update public.bilgiler b set topic_id=t.id from public.topics t
where b.topic_id is null and lower(btrim(coalesce(b.konu,'')))=lower(btrim(t.topic));
create or replace function public.save_wikipedia_chunks_v3(chunks jsonb,admin_token text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare item jsonb; item_count integer; source_link text; heading text; body text; expected_hash text; affected integer;
 inserted_count integer:=0; linked_count integer:=0; topic_uuid uuid; topic_name text; total_count integer;
begin
 select value_hash into expected_hash from private.app_secrets where name='data_hunter_admin_token';
 if expected_hash is null or encode(extensions.digest(coalesce(admin_token,''),'sha256'),'hex')<>expected_hash then raise exception 'Unauthorized'; end if;
 if jsonb_typeof(chunks)<>'array' then raise exception 'chunks must be a JSON array'; end if;
 item_count:=jsonb_array_length(chunks); if item_count<1 or item_count>20 then raise exception 'chunk count must be between 1 and 20'; end if;
 for item in select value from jsonb_array_elements(chunks) loop
  source_link:=item->>'kaynak_url'; heading:=left(coalesce(item->>'baslik',''),300); body:=item->>'icerik';
  topic_uuid:=nullif(item->>'topic_id','')::uuid; topic_name:=left(coalesce(item->>'konu',''),160);
  if topic_uuid is null or not exists(select 1 from public.topics where id=topic_uuid) then raise exception 'Every knowledge chunk must reference a registered topic'; end if;
  if source_link is null or source_link not like 'https://tr.wikipedia.org/wiki/%' then raise exception 'Only Turkish Wikipedia source URLs are accepted'; end if;
  if heading='' or body is null or length(body)<100 or length(body)>5000 then raise exception 'Invalid chunk content'; end if;
  insert into public.bilgiler(baslik,icerik,kaynak_adi,kaynak_url,konu,parca_sirasi,metadata,topic_id)
  values(heading,body,'Türkçe Vikipedi',source_link,topic_name,greatest(0,coalesce((item->>'parca_sirasi')::integer,0)),
   jsonb_build_object('ingestion','wikipedia-api','language','tr','research_mode','automated','quality_status','needs_editorial_review','license','CC BY-SA'),topic_uuid)
  on conflict do nothing;
  get diagnostics affected=row_count; inserted_count:=inserted_count+affected;
  update public.bilgiler set topic_id=topic_uuid,updated_at=now()
  where topic_id is null and icerik_fingerprint=md5(lower(regexp_replace(btrim(body),'\\s+',' ','g')));
  get diagnostics affected=row_count; linked_count:=linked_count+affected;
 end loop;
 select count(*) into total_count from public.bilgiler where topic_id=topic_uuid;
 return jsonb_build_object('inserted',inserted_count,'linked',linked_count,'total_for_topic',total_count);
end; $$;
revoke all on function public.save_wikipedia_chunks_v3(jsonb,text) from public;
grant execute on function public.save_wikipedia_chunks_v3(jsonb,text) to anon,authenticated;
create or replace function public.autonomous_research_finish(admin_token text,job_id uuid,succeeded boolean,scanned_pages integer default 0,saved_chunks integer default 0,error_message text default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare linked_topic_id uuid; verified_count integer:=0; job_updated boolean:=false; attempts integer:=0;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select topic_id,deneme_sayisi into linked_topic_id,attempts from public.autonomous_research_jobs where id=job_id;
 if linked_topic_id is not null then select count(*) into verified_count from public.bilgiler where topic_id=linked_topic_id; end if;
 update public.autonomous_research_jobs set
  durum=case when succeeded and verified_count>0 then 'completed' when attempts<3 then 'pending' else 'failed' end,
  taranan_sayfa=greatest(0,coalesce(scanned_pages,0)),kaydedilen_parca=verified_count,
  son_hata=case when succeeded and verified_count>0 then null else left(coalesce(error_message,'Bilgi havuzunda doğrulanmış kayıt bulunamadı.'),500) end,
  completed_at=case when succeeded and verified_count>0 or attempts>=3 then now() else null end,updated_at=now()
 where id=job_id and durum='running';
 job_updated:=found;
 if linked_topic_id is not null then
  update public.topics set
   status=case when succeeded and verified_count>0 then 'done' when attempts>=3 then 'failed' else 'pending' end,
   error_message=case when succeeded and verified_count>0 then null else left(coalesce(error_message,'Bilgi havuzunda doğrulanmış kayıt bulunamadı.'),500) end,
   updated_at=now() where id=linked_topic_id;
 end if;
 return job_updated and (not succeeded or verified_count>0);
end; $$;
revoke all on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) from public;
grant execute on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) to anon,authenticated;
create or replace function public.autonomous_research_dashboard(admin_token text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare result jsonb;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select jsonb_build_object(
  'settings',(select to_jsonb(s) from public.autonomous_research_settings s where id=1),
  'stats',jsonb_build_object('total',(select count(*) from public.autonomous_research_jobs),
   'pending',(select count(*) from public.autonomous_research_jobs where durum='pending'),
   'running',(select count(*) from public.autonomous_research_jobs where durum='running'),
   'completed',(select count(*) from public.autonomous_research_jobs where durum='completed'),
   'failed',(select count(*) from public.autonomous_research_jobs where durum='failed'),
   'knowledge_chunks',(select count(*) from public.bilgiler)),
  'jobs',coalesce((select jsonb_agg(to_jsonb(j) order by case j.durum when 'running' then 0 when 'pending' then 1 when 'failed' then 2 else 3 end,j.updated_at desc,j.created_at desc)
   from (select q.*,(select count(*) from public.bilgiler b where b.topic_id=q.topic_id) as verified_chunks
    from public.autonomous_research_jobs q order by q.updated_at desc limit 100) j),'[]'::jsonb),
  'topics',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'topic',t.topic,'status',t.status,'category',t.category,
   'source_url',t.source_url,'error_message',t.error_message,'created_at',t.created_at,
   'saved_chunks',(select count(*) from public.bilgiler b where b.topic_id=t.id)) order by t.created_at desc)
   from (select * from public.topics order by created_at desc limit 40) t),'[]'::jsonb)
 ) into result; return result;
end; $$;
revoke all on function public.autonomous_research_dashboard(text) from public;
grant execute on function public.autonomous_research_dashboard(text) to anon,authenticated;