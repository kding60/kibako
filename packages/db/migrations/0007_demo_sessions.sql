ALTER TABLE "session" ADD COLUMN "read_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint

-- Hand-written below (spec 09 D2, D8). "session" is a Better Auth table: owner-only, no RLS, and
-- app_user has no privileges on it (spec 02 Decision, 0003). Adding a column changes none of that,
-- so there are deliberately no GRANTs here.
-- The demo's rate limit counts read-only sessions per address in a window, and clean-up deletes the
-- expired ones; this partial index keeps both off the normal sessions.
CREATE INDEX IF NOT EXISTS "session_read_only_ip_created_idx" ON "session" ("ip_address", "created_at") WHERE "read_only";
