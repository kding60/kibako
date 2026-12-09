-- 0001_rls (hand-written, spec 02 §2): runtime role, grants, RLS + FORCE on every app table.
-- Runs as the owner (DATABASE_URL_MIGRATIONS ?? DATABASE_URL). Idempotent where practical.

-- Runtime role. LOGIN + password are set out-of-band per environment (Neon console / db:dev).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint

-- withTenant runs `SET LOCAL ROLE app_user` in EVERY environment (M0 finding, spec 00 §8):
-- pglite-socket ignores the login user, and with a single DATABASE_URL (local dev / owner
-- connection) the connected role must be allowed to switch to app_user. On PostgreSQL >= 16
-- (Neon) a role's creator only receives ADMIN OPTION on it, which does NOT permit SET ROLE, so
-- grant membership with SET explicitly. INHERIT FALSE: the owner must not silently inherit
-- app_user's privileges. Re-running a GRANT is a no-op (notice), so this is idempotent.
DO $$ BEGIN
  IF current_setting('server_version_num')::int >= 160000 THEN
    EXECUTE format('GRANT app_user TO %I WITH INHERIT FALSE, SET TRUE', current_user);
  ELSE
    EXECUTE format('GRANT app_user TO %I', current_user);
  END IF;
END $$;
--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;
--> statement-breakpoint

-- Revisions are append-only for the runtime role.
REVOKE UPDATE, DELETE ON record_revisions FROM app_user;
--> statement-breakpoint

ALTER TABLE records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON records;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON records FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint

ALTER TABLE record_revisions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE record_revisions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON record_revisions;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON record_revisions FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint

ALTER TABLE pending_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE pending_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON pending_changes;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON pending_changes FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint

ALTER TABLE user_view_configs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_view_configs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON user_view_configs;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON user_view_configs FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint

ALTER TABLE user_pack_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_pack_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON user_pack_settings;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON user_pack_settings FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
