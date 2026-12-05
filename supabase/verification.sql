-- READ ONLY. Safe to inspect after deployment; does not write or seed records.
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('sessions', 'movements', 'movement_undos') and c.relkind = 'r'
order by c.relname;

select tablename, policyname, roles, cmd from pg_catalog.pg_policies
where schemaname = 'public' and tablename in ('sessions', 'movements', 'movement_undos') order by tablename;

select p.proname as rpc, p.prosecdef as security_definer, p.proconfig as settings,
  pg_catalog.has_function_privilege('anon', p.oid, 'execute') as anonymous_can_call,
  pg_catalog.has_function_privilege('authenticated', p.oid, 'execute') as signed_in_can_call
from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in
  ('save_completed_session', 'get_tracker_session', 'list_tracker_sessions', 'delete_tracker_session')
order by p.proname;

select 'sessions' as table_name, count(*) as stored_rows from public.sessions
union all select 'movements', count(*) from public.movements
union all select 'movement_undos', count(*) from public.movement_undos;
