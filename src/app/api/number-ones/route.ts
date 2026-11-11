import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { database } from "@/infrastructure/database/client";
import { chartSet, lastfmProfile } from "@/infrastructure/database/schema";

export const dynamic = "force-dynamic";

interface NumberOneRow extends Record<string, unknown> {
  kind: "artist" | "album" | "track";
  item_id: number;
  name: string;
  artist: string | null;
  album: string | null;
  image_url: string | null;
  weeks_at_number_one: number;
  week_numbers: number[];
  last_week: number;
}

export async function GET() {
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id }).from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername));
  if (!profile) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  const [set] = await database.select({ id: chartSet.id }).from(chartSet)
    .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora")));
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });

  const result = await database.execute<NumberOneRow>(sql`
    WITH number_one_weeks AS (
      SELECT 'artist'::text AS kind, entry.artist_id AS item_id, count(*)::int AS weeks_at_number_one,
        array_agg(period.week_number::int ORDER BY period.week_number DESC) AS week_numbers, max(period.week_number)::int AS last_week
      FROM chart_entry entry
      JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'artist' AND edition.status <> 'superseded'
        AND entry.position = 1 AND entry.artist_id IS NOT NULL AND period.ends_at <= now()
      GROUP BY entry.artist_id
      UNION ALL
      SELECT 'album', entry.album_id, count(*)::int, array_agg(period.week_number::int ORDER BY period.week_number DESC), max(period.week_number)::int
      FROM chart_entry entry
      JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'album' AND edition.status <> 'superseded'
        AND entry.position = 1 AND entry.album_id IS NOT NULL AND period.ends_at <= now()
      GROUP BY entry.album_id
      UNION ALL
      SELECT 'track', entry.track_id, count(*)::int, array_agg(period.week_number::int ORDER BY period.week_number DESC), max(period.week_number)::int
      FROM chart_entry entry
      JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'track' AND edition.status <> 'superseded'
        AND entry.position = 1 AND entry.track_id IS NOT NULL AND period.ends_at <= now()
      GROUP BY entry.track_id
    ), ranked_track_albums AS (
      SELECT scrobble.track_id, al.title, al.default_image_asset_id,
        row_number() OVER (PARTITION BY scrobble.track_id ORDER BY count(*) DESC, al.title ASC, al.id ASC) AS rank
      FROM scrobble
      JOIN album al ON al.id = scrobble.album_id
      WHERE scrobble.profile_id = ${profile.id} AND scrobble.removed_at IS NULL
      GROUP BY scrobble.track_id, al.id, al.title, al.default_image_asset_id
    ), item_details AS (
      SELECT 'artist'::text AS kind, artist.id AS item_id, artist.name AS name,
        NULL::text AS artist, NULL::text AS album, image.image_url
      FROM artist LEFT JOIN image_asset image ON image.id = artist.default_image_asset_id
      UNION ALL
      SELECT 'album', album.id, album.title, artist.name, NULL::text, image.image_url
      FROM album JOIN artist ON artist.id = album.primary_artist_id
      LEFT JOIN image_asset image ON image.id = album.default_image_asset_id
      UNION ALL
      SELECT 'track', track.id, track.title, artist.name, ranked_track_albums.title,
        COALESCE(track_image.image_url, album_image.image_url)
      FROM track JOIN artist ON artist.id = track.primary_artist_id
      LEFT JOIN ranked_track_albums ON ranked_track_albums.track_id = track.id AND ranked_track_albums.rank = 1
      LEFT JOIN image_asset track_image ON track_image.id = track.default_image_asset_id
      LEFT JOIN image_asset album_image ON album_image.id = ranked_track_albums.default_image_asset_id
    )
    SELECT number_one_weeks.kind, item_details.item_id, item_details.name, item_details.artist, item_details.album,
      item_details.image_url, number_one_weeks.weeks_at_number_one, number_one_weeks.week_numbers, number_one_weeks.last_week
    FROM number_one_weeks JOIN item_details USING (kind, item_id)
    ORDER BY number_one_weeks.kind, number_one_weeks.last_week DESC, number_one_weeks.weeks_at_number_one DESC, item_details.name ASC
  `);

  return NextResponse.json({ items: result.rows.map((row) => ({
    kind: row.kind, itemId: Number(row.item_id), name: row.name, artist: row.artist, album: row.album,
    imageUrl: row.image_url, weeksAtNumberOne: Number(row.weeks_at_number_one),
    weeks: row.week_numbers.map(Number), lastWeek: Number(row.last_week),
  })) }, { headers: { "Cache-Control": "no-store" } });
}
