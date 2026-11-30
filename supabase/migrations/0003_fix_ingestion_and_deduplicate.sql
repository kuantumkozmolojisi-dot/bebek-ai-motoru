-- 0003: fix pgcrypto schema resolution and prevent duplicate Wikipedia chunks.
-- pgcrypto is installed in the Supabase "extensions" schema in this project.

create unique index if not exists bilgiler_source_chunk_unique
  on public.bilgiler (kaynak_url, parca_sirasi)
  where kaynak_url is not null;

create or replace function public.delete_knowledge_row(row_id uuid, admin_token text)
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

  if expected_hash is null
     or encode(extensions.digest(admin_token, 'sha256'), 'hex') <> expected_hash then
    raise exception 'Unauthorized';
  end if;

  delete from public.bilgiler where id = row_id;
  return found;
end;
$$;

create or replace function public.save_wikipedia_chunks_v2(chunks jsonb, admin_token text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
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

  if jsonb_typeof(chunks) <> 'array' then
    raise exception 'chunks must be a JSON array';
  end if;

  item_count := jsonb_array_length(chunks);
  if item_count < 1 or item_count > 20 then
    raise exception 'chunk count must be between 1 and 20';
  end if;

  for item in select value from jsonb_array_elements(chunks) loop
    source_link := item ->> 'kaynak_url';
    heading := left(coalesce(item ->> 'baslik', ''), 300);
    body := item ->> 'icerik';

    if source_link is null or source_link not like 'https://tr.wikipedia.org/wiki/%' then
      raise exception 'Only Turkish Wikipedia source URLs are accepted';
    end if;
    if heading = '' or body is null or length(body) < 30 or length(body) > 5000 then
      raise exception 'Invalid chunk content';
    end if;

    insert into public.bilgiler (
      baslik, icerik, kaynak_adi, kaynak_url, konu, parca_sirasi, metadata
    )
    values (
      heading, body, 'Türkçe Vikipedi', source_link,
      left(coalesce(item ->> 'konu', ''), 160),
      greatest(0, coalesce((item ->> 'parca_sirasi')::integer, 0)),
      jsonb_build_object('ingestion', 'wikipedia-api', 'language', 'tr')
    )
    on conflict (kaynak_url, parca_sirasi)
      where kaynak_url is not null
      do nothing;

    get diagnostics affected = row_count;
    inserted_count := inserted_count + affected;
  end loop;

  return inserted_count;
end;
$$;

-- Do not leave the obsolete no-token ingestion RPC callable.
revoke execute on function public.save_wikipedia_chunks(jsonb) from public, anon, authenticated;
revoke execute on function public.save_wikipedia_chunks_v2(jsonb, text) from public, authenticated;
revoke execute on function public.delete_knowledge_row(uuid, text) from public, authenticated;
grant execute on function public.save_wikipedia_chunks_v2(jsonb, text) to anon;
grant execute on function public.delete_knowledge_row(uuid, text) to anon;
