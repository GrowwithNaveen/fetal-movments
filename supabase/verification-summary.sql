-- One read-only result so CLI clients that display only the final result still
-- report tables, RLS policies, RPC access and private helper restrictions.
select pg_catalog.jsonb_build_object(
  'tables', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'name', c.relname, 'rls', c.relrowsecurity,
    'authenticated_select', pg_catalog.has_table_privilege('authenticated', c.oid, 'select'),
    'authenticated_insert', pg_catalog.has_table_privilege('authenticated', c.oid, 'insert'),
    'authenticated_update', pg_catalog.has_table_privilege('authenticated', c.oid, 'update'),
    'authenticated_delete', pg_catalog.has_table_privilege('authenticated', c.oid, 'delete'),
    'anonymous_select', pg_catalog.has_table_privilege('anon', c.oid, 'select')
  ) order by c.relname) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('sessions', 'movements', 'movement_undos') and c.relkind = 'r'),
  'policies', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', tablename, 'name', policyname, 'roles', roles, 'command', cmd, 'condition', qual))
    from pg_catalog.pg_policies where schemaname = 'public' and tablename in ('sessions', 'movements', 'movement_undos')),
  'functions', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'name', p.proname, 'definer', p.prosecdef, 'settings', p.proconfig,
    'anonymous_execute', pg_catalog.has_function_privilege('anon', p.oid, 'execute'),
    'authenticated_execute', pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
  ) order by p.proname) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('save_completed_session', 'get_tracker_session', 'list_tracker_sessions', 'delete_tracker_session')),
  'private_schema_access', pg_catalog.has_schema_privilege('authenticated', 'movement_private', 'usage')
) as verification;
