CREATE TYPE "public"."image_lookup_status" AS ENUM('found', 'not_found', 'failed');--> statement-breakpoint
CREATE TYPE "public"."image_provider" AS ENUM('lastfm', 'cover_art_archive', 'user_upload');--> statement-breakpoint
CREATE TABLE "image_asset" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "image_asset_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"provider" "image_provider" NOT NULL,
	"provider_key" text NOT NULL,
	"image_url" text NOT NULL,
	"thumbnail_url" text,
	"source_page_url" text,
	"credit" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "image_lookup" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "image_lookup_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"artist_id" bigint,
	"album_id" bigint,
	"track_id" bigint,
	"provider" "image_provider" NOT NULL,
	"status" "image_lookup_status" NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retry_after" timestamp with time zone,
	"last_error" text,
	CONSTRAINT "ck_image_lookup_single_entity" CHECK (num_nonnulls(artist_id, album_id, track_id) = 1)
);
--> statement-breakpoint
CREATE TABLE "image_override" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "image_override_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"profile_id" bigint NOT NULL,
	"artist_id" bigint,
	"album_id" bigint,
	"track_id" bigint,
	"image_asset_id" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_image_override_single_entity" CHECK (num_nonnulls(artist_id, album_id, track_id) = 1)
);
--> statement-breakpoint
ALTER TABLE "album" ADD COLUMN "default_image_asset_id" bigint;--> statement-breakpoint
ALTER TABLE "artist" ADD COLUMN "default_image_asset_id" bigint;--> statement-breakpoint
ALTER TABLE "track" ADD COLUMN "default_image_asset_id" bigint;--> statement-breakpoint
ALTER TABLE "image_lookup" ADD CONSTRAINT "image_lookup_artist_id_artist_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_lookup" ADD CONSTRAINT "image_lookup_album_id_album_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."album"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_lookup" ADD CONSTRAINT "image_lookup_track_id_track_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."track"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_override" ADD CONSTRAINT "image_override_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_override" ADD CONSTRAINT "image_override_artist_id_artist_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artist"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_override" ADD CONSTRAINT "image_override_album_id_album_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."album"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_override" ADD CONSTRAINT "image_override_track_id_track_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."track"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "image_override" ADD CONSTRAINT "image_override_image_asset_id_image_asset_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."image_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_asset_provider_key" ON "image_asset" USING btree ("provider","provider_key");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_lookup_artist_provider" ON "image_lookup" USING btree ("artist_id","provider") WHERE artist_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_lookup_album_provider" ON "image_lookup" USING btree ("album_id","provider") WHERE album_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_lookup_track_provider" ON "image_lookup" USING btree ("track_id","provider") WHERE track_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_override_artist_profile" ON "image_override" USING btree ("profile_id","artist_id") WHERE artist_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_override_album_profile" ON "image_override" USING btree ("profile_id","album_id") WHERE album_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_image_override_track_profile" ON "image_override" USING btree ("profile_id","track_id") WHERE track_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "album" ADD CONSTRAINT "album_default_image_asset_id_image_asset_id_fk" FOREIGN KEY ("default_image_asset_id") REFERENCES "public"."image_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist" ADD CONSTRAINT "artist_default_image_asset_id_image_asset_id_fk" FOREIGN KEY ("default_image_asset_id") REFERENCES "public"."image_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "track" ADD CONSTRAINT "track_default_image_asset_id_image_asset_id_fk" FOREIGN KEY ("default_image_asset_id") REFERENCES "public"."image_asset"("id") ON DELETE no action ON UPDATE no action;