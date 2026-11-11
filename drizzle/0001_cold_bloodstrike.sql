ALTER TABLE "chart_entry" DROP CONSTRAINT "ck_chart_entry_single_item";--> statement-breakpoint
DROP INDEX "ux_chart_entry_artist";--> statement-breakpoint
DROP INDEX "ux_chart_entry_album";--> statement-breakpoint
DROP INDEX "ux_chart_entry_track";--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_artist" ON "chart_entry" USING btree ("edition_id","artist_id") WHERE artist_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_album" ON "chart_entry" USING btree ("edition_id","album_id") WHERE album_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chart_entry_track" ON "chart_entry" USING btree ("edition_id","track_id") WHERE track_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "chart_entry" ADD CONSTRAINT "ck_chart_entry_single_item" CHECK (num_nonnulls(artist_id, album_id, track_id) = 1);