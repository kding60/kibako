-- Runtime-role hardening, executed by runMigrations after EVERY migration run (not a journal
-- migration, so it re-applies even if someone altered app_user out-of-band). Runs as the owner.
-- Only attributes that are actually set are changed: on Neon the owner is a non-superuser
-- CREATEROLE role, and Postgres refuses to let it even *mention* SUPERUSER / BYPASSRLS. If a
-- dangerous attribute or membership is present and cannot be removed, this fails loudly.
DO $$
DECLARE
  r record;
  m record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole INTO r FROM pg_roles WHERE rolname = 'app_user';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF r.rolsuper THEN EXECUTE 'ALTER ROLE app_user NOSUPERUSER'; END IF;
  IF r.rolbypassrls THEN EXECUTE 'ALTER ROLE app_user NOBYPASSRLS'; END IF;
  IF r.rolcreatedb THEN EXECUTE 'ALTER ROLE app_user NOCREATEDB'; END IF;
  IF r.rolcreaterole THEN EXECUTE 'ALTER ROLE app_user NOCREATEROLE'; END IF;
  -- Predefined roles that bypass table privileges (and RLS-adjacent checks) entirely.
  FOR m IN
    SELECT DISTINCT g.rolname
    FROM pg_auth_members am
    JOIN pg_roles g ON g.oid = am.roleid
    WHERE am.member = (SELECT oid FROM pg_roles WHERE rolname = 'app_user')
      AND g.rolname IN ('pg_read_all_data', 'pg_write_all_data', 'neon_superuser')
  LOOP
    EXECUTE format('REVOKE %I FROM app_user', m.rolname);
  END LOOP;
END $$;
