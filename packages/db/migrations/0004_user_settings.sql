CREATE TABLE "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"allow_chat_approvals" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "record_revisions" ADD COLUMN "approved_via" varchar(16);--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_revisions" ADD CONSTRAINT "record_revisions_approved_via_check" CHECK ("record_revisions"."approved_via" in ('dashboard', 'chat'));--> statement-breakpoint

-- Hand-written below (spec 02 "Review fixes" C4: every app table gets explicit grants + RLS ENABLE +
-- FORCE + tenant_isolation in its own migration; nothing is auto-granted to app_user).
-- user_settings: no DELETE (a row is only ever created on first save and updated afterwards).
GRANT SELECT, INSERT, UPDATE ON "user_settings" TO app_user;
--> statement-breakpoint
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "user_settings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "user_settings";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "user_settings" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
