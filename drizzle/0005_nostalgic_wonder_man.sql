CREATE TABLE "year_end_image_override" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "year_end_image_override_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"profile_id" bigint NOT NULL,
	"year" integer NOT NULL,
	"image_asset_id" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_year_end_image_override_year" CHECK ("year" BETWEEN 1900 AND 9999)
);
--> statement-breakpoint
ALTER TABLE "year_end_image_override" ADD CONSTRAINT "year_end_image_override_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "year_end_image_override" ADD CONSTRAINT "year_end_image_override_image_asset_id_image_asset_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."image_asset"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_year_end_image_override_profile_year" ON "year_end_image_override" USING btree ("profile_id","year");