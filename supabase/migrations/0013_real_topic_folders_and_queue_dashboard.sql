-- Add a safe way for one-off Data Hunter results to get a real subject/topic folder.
create or replace function public.register_knowledge_topic(admin_token text,topic_name text,category_name text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare clean_name text; key_value text; topic_uuid uuid;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 clean_name:=left(btrim(coalesce(topic_name,'')),160);
 key_value:=private.normalize_topic_key(clean_name);
 if length(clean_name)<2 or length(key_value)<2 then raise exception 'Invalid topic name'; end if;
 if category_name not in ('Biyoloji','Tarih','Edebiyat') then raise exception 'Invalid category'; end if;
 insert into public.topics(topic,topic_key,status,category)
 values(clean_name,key_value,'pending',category_name)
 on conflict(topic_key) do update set
  category=excluded.category,
  status=case when public.topics.status='done' then 'done' else 'pending' end,
  error_message=null,
  updated_at=now()
 returning id into topic_uuid;
 return topic_uuid;
end; $$;
revoke all on function public.register_knowledge_topic(text,text,text) from public;
grant execute on function public.register_knowledge_topic(text,text,text) to anon,authenticated;

-- Mark a topic done only after the save RPC can count at least one linked knowledge chunk.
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
 if total_count>0 then
  update public.topics set status='done',error_message=null,updated_at=now() where id=topic_uuid;
 end if;
 return jsonb_build_object('inserted',inserted_count,'linked',linked_count,'total_for_topic',total_count);
end; $$;
revoke all on function public.save_wikipedia_chunks_v3(jsonb,text) from public;
grant execute on function public.save_wikipedia_chunks_v3(jsonb,text) to anon,authenticated;

-- Keep the active queue and successful history visible ahead of archived random discoveries.
create or replace function public.autonomous_research_dashboard(admin_token text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare result jsonb;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 select jsonb_build_object(
  'settings',(select to_jsonb(s) from public.autonomous_research_settings s where id=1),
  'stats',jsonb_build_object(
   'total',(select count(*) from public.autonomous_research_jobs where durum in ('pending','running','completed')),
   'pending',(select count(*) from public.autonomous_research_jobs where durum='pending'),
   'running',(select count(*) from public.autonomous_research_jobs where durum='running'),
   'completed',(select count(*) from public.autonomous_research_jobs where durum='completed'),
   'failed',(select count(*) from public.autonomous_research_jobs where durum='failed'),
   'knowledge_chunks',(select count(*) from public.bilgiler)
  ),
  'jobs',coalesce((
   select jsonb_agg(to_jsonb(j) order by
    case j.durum when 'running' then 0 when 'pending' then 1 when 'completed' then 2 else 3 end,
    j.updated_at desc,j.created_at desc)
   from (
    select q.*,(select count(*) from public.bilgiler b where b.topic_id=q.topic_id) as verified_chunks
    from public.autonomous_research_jobs q
    order by case q.durum when 'running' then 0 when 'pending' then 1 when 'completed' then 2 else 3 end,
             q.updated_at desc,q.created_at desc
    limit 150
   ) j
  ),'[]'::jsonb),
  'topics',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',t.id,'topic',t.topic,'status',t.status,'category',t.category,
    'source_url',t.source_url,'error_message',t.error_message,'created_at',t.created_at,
    'saved_chunks',(select count(*) from public.bilgiler b where b.topic_id=t.id)
   ) order by t.created_at desc)
   from (
    select * from public.topics
    where category in ('Biyoloji','Tarih','Edebiyat')
    order by created_at desc limit 60
   ) t
  ),'[]'::jsonb)
 ) into result;
 return result;
end; $$;
revoke all on function public.autonomous_research_dashboard(text) from public;
grant execute on function public.autonomous_research_dashboard(text) to anon,authenticated;
