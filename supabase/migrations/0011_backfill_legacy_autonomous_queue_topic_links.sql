-- Backfill every legacy queued job. Old pending jobs otherwise have no topic_id
-- and the stricter worker correctly refuses to save content without that relation.
insert into public.topics(topic,topic_key,status,category,source_url)
select j.konu,private.normalize_topic_key(j.konu),
 case when j.durum='completed' then 'done' when j.durum='failed' then 'failed' else 'pending' end,
 j.kategori,
 (select b.kaynak_url from public.bilgiler b where lower(btrim(b.konu))=lower(btrim(j.konu)) and b.kaynak_url is not null order by b.created_at desc limit 1)
from public.autonomous_research_jobs j
where length(private.normalize_topic_key(j.konu))>=2
on conflict(topic_key) do update set
 status=case when public.topics.status='done' or excluded.status='done' then 'done'
             when public.topics.status='failed' and excluded.status='pending' then 'failed'
             else excluded.status end,
 updated_at=now();

update public.autonomous_research_jobs j
set topic_id=t.id
from public.topics t
where j.topic_id is null and t.topic_key=private.normalize_topic_key(j.konu);

update public.bilgiler b set topic_id=t.id from public.topics t
where b.topic_id is null and lower(btrim(coalesce(b.konu,'')))=lower(btrim(t.topic));

create or replace function public.autonomous_topics_register(admin_token text,topics jsonb)
returns integer language plpgsql security definer
set search_path=pg_catalog,public,private,extensions as $$
declare item jsonb; topic_name text; key_value text; category_value text; new_id uuid; affected integer; added integer:=0;
begin
 if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
 if jsonb_typeof(topics)<>'array' or jsonb_array_length(topics)>50 then raise exception 'Invalid topics'; end if;
 for item in select value from jsonb_array_elements(topics) loop
  topic_name:=left(btrim(coalesce(item->>'topic','')),160);
  key_value:=private.normalize_topic_key(topic_name);
  category_value:=coalesce(item->>'category','Genel Bilgiler');
  if length(topic_name)<2 or length(key_value)<2 then continue; end if;
  if category_value not in ('Biyoloji','Tarih','Edebiyat','Genel Bilgiler') then category_value:='Genel Bilgiler'; end if;
  insert into public.topics(topic,topic_key,status,category,source_url)
  values(topic_name,key_value,'pending',category_value,item->>'source_url')
  on conflict(topic_key) do nothing returning id into new_id;
  get diagnostics affected=row_count;
  if affected=1 then added:=added+1; else
   select id into new_id from public.topics where topic_key=key_value;
  end if;
  insert into public.autonomous_research_jobs(konu,kategori,oncelik,topic_id)
  values(topic_name,category_value,50,new_id)
  on conflict(lower(btrim(konu))) do nothing;
  update public.autonomous_research_jobs
  set topic_id=new_id
  where topic_id is null and lower(btrim(konu))=lower(btrim(topic_name));
 end loop;
 return added;
end; $$;
revoke all on function public.autonomous_topics_register(text,jsonb) from public;
grant execute on function public.autonomous_topics_register(text,jsonb) to anon,authenticated;
