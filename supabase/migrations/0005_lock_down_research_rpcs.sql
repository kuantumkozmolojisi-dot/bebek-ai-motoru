-- Public RPC functions are callable only by Supabase client roles and still require the private admin token.
revoke all on function public.autonomous_research_dashboard(text) from public;
revoke all on function public.autonomous_research_enqueue(text,jsonb) from public;
revoke all on function public.autonomous_research_set_settings(text,boolean,integer) from public;
revoke all on function public.autonomous_research_claim(text) from public;
revoke all on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) from public;
grant execute on function public.autonomous_research_dashboard(text) to anon, authenticated;
grant execute on function public.autonomous_research_enqueue(text,jsonb) to anon, authenticated;
grant execute on function public.autonomous_research_set_settings(text,boolean,integer) to anon, authenticated;
grant execute on function public.autonomous_research_claim(text) to anon, authenticated;
grant execute on function public.autonomous_research_finish(text,uuid,boolean,integer,integer,text) to anon, authenticated;
