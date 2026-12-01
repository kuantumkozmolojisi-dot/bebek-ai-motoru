-- Use unambiguous RPC argument names for PostgREST.
drop function if exists public.autonomous_research_set_settings(text, boolean, integer);
create function public.autonomous_research_set_settings(admin_token text, p_enabled boolean, p_batch_size integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare result jsonb;
begin
  if not private.authorize_data_hunter(admin_token) then raise exception 'Unauthorized'; end if;
  update public.autonomous_research_settings s
  set enabled = coalesce(p_enabled,false),
      batch_size = greatest(1,least(3,coalesce(p_batch_size,1))),
      updated_at = now()
  where s.id=1
  returning to_jsonb(s) into result;
  return result;
end;
$$;
revoke all on function public.autonomous_research_set_settings(text,boolean,integer) from public;
grant execute on function public.autonomous_research_set_settings(text,boolean,integer) to anon, authenticated;
