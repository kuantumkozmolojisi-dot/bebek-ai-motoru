-- Data transparency, guarded deletion and preview ingestion.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_secrets (
  name text primary key,
  value_hash text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.app_secrets from public, anon, authenticated;

-- Store only the SHA-256 digest of the preview-only admin token.
insert into private.app_secrets(name,value_hash)
values ('data_hunter_admin_token','1e1f406f57b8f04e7b502948276aef4aab546308094491b7c28e777e9f2aff4f')
on conflict (name) do update set value_hash=excluded.value_hash, updated_at=now();
grant usage on schema public to anon;
grant select on public.bilgiler to anon;
drop policy if exists "Public can read collected knowledge" on public.bilgiler;
create policy "Public can read collected knowledge"
  on public.bilgiler for select to anon using (true);

create or replace function public.delete_knowledge_row(row_id uuid, admin_token text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, private as $$
declare expected_hash text;
begin
  select value_hash into expected_hash from private.app_secrets where name='data_hunter_admin_token';
  if expected_hash is null or encode(digest(admin_token,'sha256'),'hex') <> expected_hash then raise exception 'Unauthorized'; end if;
  delete from public.bilgiler where id=row_id;
  return found;
end; $$;
revoke all on function public.delete_knowledge_row(uuid,text) from public;
grant execute on function public.delete_knowledge_row(uuid,text) to anon;

create or replace function public.save_wikipedia_chunks_v2(chunks jsonb, admin_token text)
returns integer language plpgsql security definer
set search_path = pg_catalog, public, private as $$
declare item jsonb; inserted_count integer:=0; item_count integer; source_link text; heading text; body text; expected_hash text;
begin
  select value_hash into expected_hash from private.app_secrets where name='data_hunter_admin_token';
  if expected_hash is null or encode(digest(admin_token,'sha256'),'hex') <> expected_hash then raise exception 'Unauthorized'; end if;
  if jsonb_typeof(chunks) <> 'array' then raise exception 'chunks must be a JSON array'; end if;
  item_count:=jsonb_array_length(chunks);
  if item_count<1 or item_count>20 then raise exception 'chunk count must be between 1 and 20'; end if;
  for item in select value from jsonb_array_elements(chunks) loop
    source_link:=item->>'kaynak_url'; heading:=left(coalesce(item->>'baslik',''),300); body:=item->>'icerik';
    if source_link is null or source_link not like 'https://tr.wikipedia.org/wiki/%' then raise exception 'Only Turkish Wikipedia source URLs are accepted'; end if;
    if heading='' or body is null or length(body)<30 or length(body)>5000 then raise exception 'Invalid chunk content'; end if;
    insert into public.bilgiler(baslik,icerik,kaynak_adi,kaynak_url,konu,parca_sirasi,metadata)
    values(heading,body,'Türkçe Vikipedi',source_link,left(coalesce(item->>'konu',''),160),greatest(0,coalesce((item->>'parca_sirasi')::integer,0)),jsonb_build_object('ingestion','wikipedia-api','language','tr'));
    inserted_count:=inserted_count+1;
  end loop;
  return inserted_count;
end; $$;
revoke all on function public.save_wikipedia_chunks_v2(jsonb,text) from public;
grant execute on function public.save_wikipedia_chunks_v2(jsonb,text) to anon;
