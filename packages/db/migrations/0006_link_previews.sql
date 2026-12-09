CREATE TABLE "link_fetch_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_previews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"record_id" uuid NOT NULL,
	"url" varchar(2048) NOT NULL,
	"status" varchar(16) NOT NULL,
	"failure" varchar(32),
	"title" varchar(300),
	"site_name" varchar(100),
	"description" varchar(500),
	"final_url" varchar(2048),
	"image_url" varchar(2048),
	"photo_state" varchar(16) DEFAULT 'none' NOT NULL,
	"image_media_id" uuid,
	"attempted_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "link_previews_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "link_previews_user_record_url_unique" UNIQUE("user_id","record_id","url"),
	CONSTRAINT "link_previews_status_check" CHECK ("link_previews"."status" in ('pending', 'ready', 'failed')),
	CONSTRAINT "link_previews_photo_state_check" CHECK ("link_previews"."photo_state" in ('none', 'applied', 'declined', 'had_photo', 'no_image', 'quota_full', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "record_revisions" DROP CONSTRAINT "record_revisions_actor_check";--> statement-breakpoint
ALTER TABLE "link_fetch_attempts" ADD CONSTRAINT "link_fetch_attempts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_previews" ADD CONSTRAINT "link_previews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_previews" ADD CONSTRAINT "link_previews_record_fk" FOREIGN KEY ("record_id","user_id") REFERENCES "public"."records"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_fetch_attempts_user_attempted_idx" ON "link_fetch_attempts" USING btree ("user_id","attempted_at");--> statement-breakpoint
CREATE INDEX "link_previews_user_attempted_idx" ON "link_previews" USING btree ("user_id","attempted_at");--> statement-breakpoint
ALTER TABLE "record_revisions" ADD CONSTRAINT "record_revisions_actor_check" CHECK ("record_revisions"."actor" in ('agent', 'user', 'system'));--> statement-breakpoint

-- Hand-written below (spec 08 §2, spec 02 C4): the composite FK to media with a column-list SET NULL
-- (GC deleting a held photo must not break or delete the preview row; PostgreSQL 15+), explicit
-- grants, RLS ENABLE + FORCE + tenant_isolation. DELETE is granted: old links' rows are pruned.
ALTER TABLE "link_previews" ADD CONSTRAINT "link_previews_media_fk" FOREIGN KEY ("image_media_id","user_id") REFERENCES "public"."media"("id","user_id") ON DELETE SET NULL ("image_media_id") ON UPDATE no action;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "link_previews" TO app_user;
--> statement-breakpoint
ALTER TABLE "link_previews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "link_previews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "link_previews";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "link_previews" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
--> statement-breakpoint

-- link_fetch_attempts (spec 08 §3.1 step 3): append and prune only (no UPDATE), RLS like every app table.
GRANT SELECT, INSERT, DELETE ON "link_fetch_attempts" TO app_user;
--> statement-breakpoint
ALTER TABLE "link_fetch_attempts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "link_fetch_attempts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "link_fetch_attempts";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "link_fetch_attempts" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
