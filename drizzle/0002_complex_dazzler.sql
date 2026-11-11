CREATE TABLE "sync_state" (
	"profile_id" bigint PRIMARY KEY NOT NULL,
	"backfill_started_at" timestamp with time zone,
	"backfill_next_page" integer DEFAULT 1 NOT NULL,
	"backfill_total_pages" integer DEFAULT 0 NOT NULL,
	"backfill_done" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "sync_state_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;