CREATE TABLE "record_covers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"record_id" uuid NOT NULL,
	"lookup_key" varchar(600) NOT NULL,
	"status" varchar(16) NOT NULL,
	"provider" varchar(32),
	"image_url" varchar(2048),
	"large_image_url" varchar(2048),
	"source_url" varchar(2048),
	"attempted_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "record_covers_user_record_unique" UNIQUE("user_id","record_id"),
	CONSTRAINT "record_covers_status_check" CHECK ("record_covers"."status" in ('pending', 'found', 'none', 'failed', 'removed'))
);
--> statement-breakpoint
ALTER TABLE "record_covers" ADD CONSTRAINT "record_covers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_covers" ADD CONSTRAINT "record_covers_record_fk" FOREIGN KEY ("record_id","user_id") REFERENCES "public"."records"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- Hand-written below (like 0006): explicit grants and RLS ENABLE + FORCE + tenant_isolation. No DELETE:
-- a record keeps its one row, which is only ever replaced.
GRANT SELECT, INSERT, UPDATE ON "record_covers" TO app_user;
--> statement-breakpoint
ALTER TABLE "record_covers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "record_covers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "record_covers";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "record_covers" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
