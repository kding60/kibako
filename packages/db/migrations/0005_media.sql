CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"record_id" uuid,
	"status" varchar(16) DEFAULT 'uploading' NOT NULL,
	"key_small" text NOT NULL,
	"key_medium" text NOT NULL,
	"key_large" text NOT NULL,
	"content_type" varchar(64) NOT NULL,
	"bytes" bigint NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"attached_at" timestamp with time zone,
	"detached_at" timestamp with time zone,
	CONSTRAINT "media_id_user_id_unique" UNIQUE("id","user_id"),
	CONSTRAINT "media_status_check" CHECK ("media"."status" in ('uploading', 'ready', 'deleting')),
	CONSTRAINT "media_bytes_check" CHECK ("media"."bytes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_record_fk" FOREIGN KEY ("record_id","user_id") REFERENCES "public"."records"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_user_status_idx" ON "media" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE INDEX "media_record_idx" ON "media" USING btree ("record_id");--> statement-breakpoint

-- Hand-written below (spec 02 "Review fixes" C4 / spec 07 §3): explicit grants + RLS ENABLE + FORCE +
-- tenant_isolation. DELETE is granted: GC and account purge remove rows (media rows are not audit data;
-- revisions keep the record history).
GRANT SELECT, INSERT, UPDATE, DELETE ON "media" TO app_user;
--> statement-breakpoint
ALTER TABLE "media" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "media" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "media";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "media" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
