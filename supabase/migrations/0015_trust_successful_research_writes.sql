-- A successful knowledge insert RPC is the source of truth for completion.
-- Do not block topic/job completion on a second row-count query.
create or replace function public.save_wikipedia_chunks_v3(chunks jsonb,admin_token text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare item jsonb; item_count integer; source_link text; heading text; body text; expected_hash text; affected integer;
 inserted_count integer:=0; linked_count integer:=0; topic_uuid uuid; topic_name text;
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
  where topic_id is null and icerik_fingerprint=md5(lower(regexp_replace(btrim(body),E'\\s+',' ','g')));
  get diagnostics affected=row_count; linked_count:=linked_count+affected;
 end loop;

 -- The successful RPC is authoritative; finish the topic without another count query.
 update public.topics set status='done',error_message=null,updated_at=now() where id=topic_uuid;
 return jsonb_build_object('inserted',inserted_count,'linked',linked_count,'total_for_topic',inserted_count+linked_count);
end; $$;
revoke all on function public.save_wikipedia_chunks_v3(jsonb,text) from public;
grant execute on function public.save_wikipedia_chunks_v3(jsonb,text) to anon,authenticated;

create or replace function public.autonomous_research_finish(
 admin_token text,job_id uuid,succeeded boolean,scanned_pages integer default 0,
 saved_chunks integer default 0,error_message text default null
) returns boolean
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare linked_topic_id uuid; attempts integer:=0; job_updated boolean:=false;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select topic_id,deneme_sayisi into linked_topic_id,attempts
 from public.autonomous_research_jobs where id=job_id;

 -- A successful write/save RPC completes the job; do not perform a second verification count.
 update public.autonomous_research_jobs set
  durum=case when succeeded then 'completed' when attempts<3 then 'pending' else 'failed' end,
  taranan_sayfa=greatest(0,coalesce(scanned_pages,0)),
  kaydedilen_parca=greatest(0,coalesce(saved_chunks,0)),
  son_hata=case when succeeded then null else left(coalesce(error_message,'Araştırma tamamlanamadı.'),500) end,
  completed_at=case when succeeded or attempts>=3 then now() else null end,
  updated_at=now()
 where id=job_id and durum='running';
 job_updated:=found;

 if linked_topic_id is not null then
  update public.topics set
   status=case when succeeded then 'done' when attempts>=3 then 'failed' else 'pending' end,
   error_message=case when succeeded then null else left(coalesce(error_message,'Araştırma tamamlanamadı.'),500) end,
   updated_at=now()
  where id=linked_topic_id;
 end if;
 return job_updated;
end; $$;
revoke all on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) from public;
grant execute on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) to anon,authenticated;
