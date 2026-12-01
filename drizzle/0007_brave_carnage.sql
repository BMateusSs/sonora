CREATE TABLE "album_debut_override" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "album_debut_override_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"profile_id" bigint NOT NULL,
	"album_id" bigint NOT NULL,
	"week_number" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_album_debut_override_week_number" CHECK (week_number > 0)
);
--> statement-breakpoint
ALTER TABLE "album_debut_override" ADD CONSTRAINT "album_debut_override_profile_id_lastfm_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."lastfm_profile"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "album_debut_override" ADD CONSTRAINT "album_debut_override_album_id_album_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."album"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_album_debut_override_profile_album" ON "album_debut_override" USING btree ("profile_id","album_id");