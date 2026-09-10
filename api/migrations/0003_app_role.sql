-- The API must NOT connect as the database owner.
--
-- The bootstrap superuser (`pocketflow`) owns the tables and runs migrations,
-- and superusers bypass row-level security unconditionally -- so connecting the
-- API as that role makes every policy in 0002 decorative. This creates an
-- ordinary, non-superuser role for the application to log in as; RLS applies to
-- it normally.
--
-- The password is set outside version control by ops/bootstrap-role.sh.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pocketflow_app') THEN
    CREATE ROLE pocketflow_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO pocketflow_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pocketflow_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pocketflow_app;

-- Anything created by later migrations is reachable too.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pocketflow_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO pocketflow_app;

-- Reachable only via an explicit `SET LOCAL ROLE`, never inherited passively.
GRANT pocketflow_system TO pocketflow_app WITH INHERIT FALSE;

-- The migration table is written by the owner only; the app never touches it.
-- (Guarded because sqlx creates this table itself on first run.)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = '_sqlx_migrations') THEN
    REVOKE ALL ON TABLE _sqlx_migrations FROM pocketflow_app;
  END IF;
END $$;
