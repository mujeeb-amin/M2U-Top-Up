-- Run with psql while connected as the intended application runtime role.
-- Read-only diagnostic. No role or database changes are performed.
SELECT current_database() AS database_name, current_user AS runtime_role;
SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname = current_user;
SELECT has_schema_privilege(current_user, 'public', 'USAGE') AS schema_usage,
       has_schema_privilege(current_user, 'public', 'CREATE') AS schema_create;
SELECT schemaname, tablename, tableowner
FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user;
SELECT c.relname AS table_name,
       has_table_privilege(current_user, c.oid, 'SELECT') AS can_select,
       has_table_privilege(current_user, c.oid, 'INSERT') AS can_insert,
       has_table_privilege(current_user, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(current_user, c.oid, 'DELETE') AS can_delete,
       has_table_privilege(current_user, c.oid, 'TRUNCATE') AS can_truncate
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
ORDER BY c.relname;
-- Expected: no privileged role attributes, no CREATE on public, no owned
-- application tables, no TRUNCATE, no write access to _prisma_migrations.
-- Validate grants against the application on a disposable database first.
