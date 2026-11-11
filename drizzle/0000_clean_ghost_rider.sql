CREATE TYPE "public"."chart_kind" AS ENUM('artist', 'album', 'track');--> statement-breakpoint
CREATE TYPE "public"."edition_status" AS ENUM('open', 'final', 'superseded');--> statement-breakpoint
CREATE TABLE "album" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "album_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"primary_artist_id" bigint NOT NULL,
	"title" text NOT NULL,
	"identity_key" text NOT NULL,
	"mbid" text,
	"merged_into_id" bigint,
	CONSTRAINT "album_identity_key_unique" UNIQUE("identity_key")
);
--> statement-breakpoint
CREATE TABLE "artist" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "artist_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"mbid" text,
	"merged_into_id" bigint,
	CONSTRAINT "artist_name_key_unique" UNIQUE("name_key")
);
--> statement-breakpoint
CREATE TABLE "chart_edition" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chart_edition_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"period_id" bigint NOT NULL,
	"kind" chart_kind NOT NULL,
	"status" "edition_status" DEFAULT 'open' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chart_entry" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chart_entry_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"edition_id" bigint NOT NULL,
	"artist_id" bigint,
	"album_id" bigint,
	"track_id" bigint,
	"position" integer NOT NULL,
	"plays" integer NOT NULL,
	"display_name" text NOT NULL,
	CONSTRAINT "ck_chart_entry_single_item" CHECK (num_nonnulls(artist_id, album_id, track_id) = 1)
);
--> statement-breakpoint
CREATE TABLE "chart_period" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chart_period_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"chart_set_id" bigint NOT NULL,
	"week_number" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chart_set" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "chart_set_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"profile_id" bigint NOT NULL,
	"name" text NOT NULL,
	"timezone" text NOT NULL,
	"week_starts_on" integer NOT NULL,
	"first_period_start" timestamp with time zone NOT NULL,
	"max_positions" integer DEFAULT 50 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lastfm_profile" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lastfm_profile_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"username" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scrobble" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scrobble_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"profile_id" bigint NOT NULL,
	"track_id" bigint NOT NULL,
	"album_id" bigint,
	"played_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "track" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "track_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"primary_artist_id" bigint NOT NULL,
	"title" text NOT NULL,
	"identity_key" text NOT NULL,
	"mbid" text,
	"merged_into_id" bigint,
	CONSTRAINT "track_identity_key_unique" UNIQUE("identity_key")
);
--> statement-breakpoint
ALTER TABLE "album" ADD CONSTRAINT "album_primary_artist_id_artist_id_fk" FOREIGN KEY ("primary_artist_id") REFERENCES "public"."artist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_edition" ADD CONSTRAINT "chart_edition_period_id_chart_period_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."chart_period"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_entry" ADD CONSTRAINT "chart_entry_edition_id_chart_edition_id_fk" FOREIGN KEY ("edition_id") REFERENCES "public"."chart_edition"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_entry" ADD CONSTRAINT "chart_entry_artist_id_artist_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_entry" ADD CONSTRAINT "chart_entry_album_id_album_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."album"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_entry" ADD CONSTRAINT "chart_entry_track_id_track_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."track"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_period" ADD CONSTRAINT "chart_period_chart_set_id_chart_set_id_fk" FOREIGN KEY ("chart_set_id") REFERENCES "public"."chart_set"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chart_set" ADD CONSTRAINT "chart_set_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scrobble" ADD CONSTRAINT "scrobble_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scrobble" ADD CONSTRAINT "scrobble_track_id_track_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."track"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scrobble" ADD CONSTRAINT "scrobble_album_id_album_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."album"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track" ADD CONSTRAINT "track_primary_artist_id_artist_id_fk" FOREIGN KEY ("primary_artist_id") REFERENCES "public"."artist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_edition_kind" ON "chart_edition" USING btree ("period_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_artist" ON "chart_entry" USING btree ("edition_id","artist_id") WHERE artist_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_album" ON "chart_entry" USING btree ("edition_id","album_id") WHERE album_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_track" ON "chart_entry" USING btree ("edition_id","track_id") WHERE track_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_position" ON "chart_entry" USING btree ("edition_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_period_number" ON "chart_period" USING btree ("chart_set_id","week_number");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_lastfm_profile_username" ON "lastfm_profile" USING btree ("username");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_scrobble_identity" ON "scrobble" USING btree ("profile_id","played_at","track_id");
