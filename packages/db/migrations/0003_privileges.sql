-- 0003_privileges (hand-written): least-privilege grants for the runtime role app_user.
-- Decision (spec 02, post-M2): app_user has NO privileges on Better Auth tables (user, session,
-- account, verification, jwks, oauth_*) — Better Auth always uses the owner/auth connection — and
-- nothing is auto-granted: every app table is granted explicitly here (and in future migrations).
-- Runs as the owner. Role attributes / dangerous memberships are hardened on EVERY migration run
-- by runMigrations (sql/harden-app-user.sql), not here.

-- 1. Undo 0001's blanket default privileges, so future tables (e.g. new auth tables) are NOT
--    granted to app_user automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM app_user;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM app_user;
--> statement-breakpoint

-- 2. Start from nothing on every existing table / sequence in public (incl. all auth tables).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_user;
--> statement-breakpoint
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_user;
--> statement-breakpoint

-- 3. Explicit per-table grants. Every table listed here has RLS ENABLE + FORCE (0001_rls); a
--    catalog test asserts that every table app_user can touch is RLS-protected.
-- records: no DELETE — archiving is a status change, and revisions reference records.
GRANT SELECT, INSERT, UPDATE ON records TO app_user;
--> statement-breakpoint
-- record_revisions: append-only audit trail.
GRANT SELECT, INSERT ON record_revisions TO app_user;
--> statement-breakpoint
-- pending_changes: resolved by status change, never deleted.
GRANT SELECT, INSERT, UPDATE ON pending_changes TO app_user;
--> statement-breakpoint
-- user_view_configs: "reset to default" deletes the override row.
GRANT SELECT, INSERT, UPDATE, DELETE ON user_view_configs TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON user_pack_settings TO app_user;
