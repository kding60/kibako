/**
 * M0 spike: shared DDL proving pgvector + RLS (ENABLE + FORCE) + a NOSUPERUSER NOBYPASSRLS role
 * work on PGlite. Executed as the PGlite owner (`postgres`, superuser). Kept as documentation
 * for M2 (real migrations live in packages/db/migrations).
 */
export const SPIKE_SETUP_SQL = `
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE items (
  id serial PRIMARY KEY,
  label text NOT NULL,
  embedding vector(3) NOT NULL
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

CREATE TABLE notes (
  id serial PRIMARY KEY,
  user_id text NOT NULL,
  body text NOT NULL
);
GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;

ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notes FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));

INSERT INTO notes (user_id, body) VALUES ('u1', 'u1 note a'), ('u1', 'u1 note b'), ('u2', 'u2 note');
`;
