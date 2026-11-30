-- Seed discovery avoids scheduling topics that already have a substantial pool.
create or replace function public.autonomous_research_enqueue(admin_token text, topics jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare item jsonb; topic text; category text; added integer := 0; affected integer; existing_count integer;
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

    select count(*) into existing_count
    from public.bilgiler b
    where lower(btrim(coalesce(b.konu,''))) = lower(topic);
    if existing_count >= 5 then continue; end if;

    insert into public.autonomous_research_jobs (konu,kategori,oncelik)
    values (topic,category,greatest(1,least(1000,coalesce((item->>'oncelik')::integer,100))))
    on conflict (lower(btrim(konu))) do nothing;
    get diagnostics affected = row_count;
    added := added + affected;
  end loop;
  return added;
end;
$$;
revoke all on function public.autonomous_research_enqueue(text,jsonb) from public;
grant execute on function public.autonomous_research_enqueue(text,jsonb) to anon, authenticated;

-- Explicitly mark ingested source material as awaiting editorial review.
create or replace function public.save_wikipedia_chunks_v2(chunks jsonb, admin_token text)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'extensions'
as $function$
declare
  item jsonb;
  inserted_count integer := 0;
  item_count integer;
  source_link text;
  heading text;
  body text;
  expected_hash text;
  affected integer;
begin
  select value_hash into expected_hash
  from private.app_secrets
  where name = 'data_hunter_admin_token';

  if expected_hash is null
     or encode(extensions.digest(admin_token, 'sha256'), 'hex') <> expected_hash then
    raise exception 'Unauthorized';
  end if;

  if jsonb_typeof(chunks) <> 'array' then raise exception 'chunks must be a JSON array'; end if;
  item_count := jsonb_array_length(chunks);
  if item_count < 1 or item_count > 20 then raise exception 'chunk count must be between 1 and 20'; end if;

  for item in select value from jsonb_array_elements(chunks) loop
    source_link := item->>'kaynak_url';
    heading := left(coalesce(item->>'baslik', ''), 300);
    body := item->>'icerik';

    if source_link is null or source_link not like 'https://tr.wikipedia.org/wiki/%' then
      raise exception 'Only Turkish Wikipedia source URLs are accepted';
    end if;
    if heading = '' or body is null or length(body) < 30 or length(body) > 5000 then
      raise exception 'Invalid chunk content';
    end if;

    insert into public.bilgiler
      (baslik, icerik, kaynak_adi, kaynak_url, konu, parca_sirasi, metadata)
    values
      (heading, body, 'Türkçe Vikipedi', source_link,
       left(coalesce(item->>'konu', ''), 160),
       greatest(0, coalesce((item->>'parca_sirasi')::integer, 0)),
       jsonb_build_object(
         'ingestion', 'wikipedia-api',
         'language', 'tr',
         'research_mode', 'automated',
         'quality_status', 'needs_editorial_review',
         'license', 'CC BY-SA'
       ))
    on conflict do nothing;

    get diagnostics affected = row_count;
    inserted_count := inserted_count + affected;
  end loop;
  return inserted_count;
end;
$function$;
revoke all on function public.save_wikipedia_chunks_v2(jsonb,text) from public;
grant execute on function public.save_wikipedia_chunks_v2(jsonb,text) to anon, authenticated;
