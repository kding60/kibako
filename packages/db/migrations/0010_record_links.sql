CREATE TABLE "record_links" (
	"user_id" text NOT NULL,
	"from_record_id" uuid NOT NULL,
	"to_record_id" uuid NOT NULL,
	"path" varchar(128) NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "record_links_pk" PRIMARY KEY("user_id","from_record_id","path","to_record_id"),
	CONSTRAINT "record_links_not_self" CHECK ("record_links"."from_record_id" <> "record_links"."to_record_id")
);
--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_from_fk" FOREIGN KEY ("from_record_id","user_id") REFERENCES "public"."records"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_links" ADD CONSTRAINT "record_links_to_fk" FOREIGN KEY ("to_record_id","user_id") REFERENCES "public"."records"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "record_links_inbound_idx" ON "record_links" USING btree ("user_id","to_record_id","created_at" DESC NULLS LAST);--> statement-breakpoint

-- Hand-written below (like 0009): explicit grants and RLS ENABLE + FORCE + tenant_isolation. No UPDATE:
-- a link is added or removed, never changed.
GRANT SELECT, INSERT, DELETE ON "record_links" TO app_user;
--> statement-breakpoint
ALTER TABLE "record_links" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "record_links" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON "record_links";
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "record_links" FOR ALL
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));
