create table if not exists private.public_action_limits (
 fingerprint text not null, action text not null, window_started_at timestamptz not null default now(),
 request_count integer not null default 1, primary key(fingerprint,action)
);
revoke all on private.public_action_limits from public,anon,authenticated;
create or replace function public.consume_public_action_limit(p_admin_token text,p_fingerprint text,p_action text,p_limit integer default 5,p_window_seconds integer default 3600)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,private,extensions as $$
declare current_count integer;
begin
 if not private.authorize_data_hunter(p_admin_token) then raise exception 'Unauthorized'; end if;
 if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_action is null or length(p_action)<2 or length(p_action)>40 then raise exception 'Invalid rate limit key'; end if;
 insert into private.public_action_limits(fingerprint,action) values(p_fingerprint,p_action) on conflict(fingerprint,action) do nothing;
 update private.public_action_limits
 set window_started_at=case when window_started_at<=now()-make_interval(secs=>greatest(60,least(86400,coalesce(p_window_seconds,3600)))) then now() else window_started_at end,
 request_count=case when window_started_at<=now()-make_interval(secs=>greatest(60,least(86400,coalesce(p_window_seconds,3600)))) then 1 else request_count+1 end
 where fingerprint=p_fingerprint and action=p_action returning request_count into current_count;
 return current_count<=greatest(1,least(50,coalesce(p_limit,5)));
end; $$;
revoke all on function public.consume_public_action_limit(text,text,text,integer,integer) from public;
grant execute on function public.consume_public_action_limit(text,text,text,integer,integer) to anon,authenticated;
