-- 14: privilegios. Ninguna funcion nueva recibe EXECUTE por defecto; solo public.api (authenticated) y public.respaldo (anon).
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres in schema app revoke execute on functions from public, anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
do $$ begin
  begin
    alter default privileges for role supabase_admin in schema public revoke execute on functions from public, anon, authenticated;
  exception when others then raise notice 'supabase_admin default privileges no modificables: %', sqlerrm; end;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function public.api(text, jsonb) to authenticated;
grant execute on function public.respaldo(text, text) to anon;
