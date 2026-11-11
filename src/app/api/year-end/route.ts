import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { database } from "@/infrastructure/database/client";
import { chartSet, lastfmProfile } from "@/infrastructure/database/schema";
import { SALES_WEIGHTS } from "@/domain/charts/sales";
import { findProfileId, saveYearEndBannerImage } from "@/infrastructure/database/catalog";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id }).from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername));
  if (!profile) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  const [set] = await database.select({ id: chartSet.id, timezone: chartSet.timezone }).from(chartSet)
    .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora")));
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });

  const url = new URL(request.url);
  const rawYear = url.searchParams.get("year");
  const currentYearRows = await database.execute<{ current_year: number }>(sql`
    SELECT extract(year FROM now() AT TIME ZONE ${set.timezone})::int AS current_year
  `);
  const currentYear = Number(currentYearRows.rows[0]?.current_year);
  const annualLeaders = await database.execute<{
    year: number;
    item_id: number;
    name: string;
    plays: number;
    image_url: string | null;
    year_image_url: string | null;
  }>(sql`
    WITH scrobbles_by_year AS (
      SELECT extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int AS year, s.track_id
      FROM scrobble s
      WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL
        AND (
          extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int < ${currentYear}
          OR (
            extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int = ${currentYear}
            AND s.played_at < make_timestamptz(${currentYear}, 7, 1, 0, 0, 0, ${set.timezone})
          )
        )
    ), artist_totals AS (
      SELECT s.year, a.id, a.name, count(*)::int AS plays, a.default_image_asset_id
      FROM scrobbles_by_year s JOIN track t ON t.id = s.track_id JOIN artist a ON a.id = t.primary_artist_id
      GROUP BY s.year, a.id, a.name, a.default_image_asset_id
    ), ranked_artists AS (
      SELECT artist_totals.*, row_number() OVER (PARTITION BY year ORDER BY plays DESC, name ASC, id ASC) AS position
      FROM artist_totals
    )
    SELECT artists.year, artists.id AS item_id, artists.name, artists.plays,
      coalesce(year_image.image_url, artist_image.image_url, default_image.image_url) AS image_url,
      year_image.image_url AS year_image_url
    FROM ranked_artists artists
    LEFT JOIN year_end_image_override year_override
      ON year_override.profile_id = ${profile.id} AND year_override.year = artists.year
    LEFT JOIN image_asset year_image ON year_image.id = year_override.image_asset_id
    LEFT JOIN image_override artist_override
      ON artist_override.profile_id = ${profile.id} AND artist_override.artist_id = artists.id
    LEFT JOIN image_asset artist_image ON artist_image.id = artist_override.image_asset_id
    LEFT JOIN image_asset default_image ON default_image.id = artists.default_image_asset_id
    WHERE artists.position = 1 ORDER BY artists.year DESC
  `);
  const yearBannerOverrides = await database.execute<{ year: number; image_url: string }>(sql`
    SELECT year, image.image_url
    FROM year_end_image_override yec_override
    JOIN image_asset image ON image.id = yec_override.image_asset_id
    WHERE yec_override.profile_id = ${profile.id}
  `);
  const availableYears = [...new Set([
    currentYear,
    ...annualLeaders.rows.map((row) => Number(row.year)),
    ...yearBannerOverrides.rows.map((row) => Number(row.year)),
  ])]
    .filter((year) => year > 0).sort((a, b) => b - a);
  if (rawYear === null) return NextResponse.json({
    currentYear, availableYears,
    bannerImages: yearBannerOverrides.rows.map((row) => ({ year: Number(row.year), imageUrl: row.image_url })),
    topArtists: annualLeaders.rows.map((row) => ({
      year: Number(row.year), name: row.name, plays: Number(row.plays), imageUrl: row.image_url,
      itemId: Number(row.item_id), yearImageUrl: row.year_image_url,
    })),
  });
  if (!/^\d{4}$/.test(rawYear)) return NextResponse.json({ error: "year deve ser um ano válido." }, { status: 400 });
  const year = Number(rawYear);
  if (year < 1900 || year > currentYear) return NextResponse.json({ error: "Ano fora do intervalo disponível." }, { status: 400 });

  const result = await database.execute<{
    kind: "artist" | "album" | "track";
    item_id: number;
    name: string;
    artist_name: string | null;
    plays: number;
    sales: number;
    peak: number | null;
    weeks_on_chart: number;
    position: number;
    image_url: string | null;
  }>(sql`
    WITH bounds AS (
      SELECT make_timestamptz(${year}, 1, 1, 0, 0, 0, ${set.timezone}) AS starts_at,
        CASE WHEN ${year} = ${currentYear}
          THEN make_timestamptz(${year}, 7, 1, 0, 0, 0, ${set.timezone})
          ELSE make_timestamptz(${year + 1}, 1, 1, 0, 0, 0, ${set.timezone})
        END AS ends_at
    ), chart_metrics AS (
      SELECT 'track'::text AS kind, entry.track_id AS item_id, min(entry.position)::int AS peak,
        count(DISTINCT period.id)::int AS weeks_on_chart,
        sum(GREATEST(0, 100 - 2 * (entry.position - 1)) * ${SALES_WEIGHTS.track.points})::bigint AS bonus
      FROM chart_entry entry JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      CROSS JOIN bounds b
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'track' AND edition.status <> 'superseded'
        AND entry.track_id IS NOT NULL AND extract(year FROM period.starts_at AT TIME ZONE ${set.timezone})::int = ${year}
        AND period.ends_at <= b.ends_at
      GROUP BY entry.track_id
      UNION ALL
      SELECT 'album', entry.album_id, min(entry.position)::int, count(DISTINCT period.id)::int,
        sum(GREATEST(0, 100 - 2 * (entry.position - 1)) * ${SALES_WEIGHTS.album.points})::bigint
      FROM chart_entry entry JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      CROSS JOIN bounds b
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'album' AND edition.status <> 'superseded'
        AND entry.album_id IS NOT NULL AND extract(year FROM period.starts_at AT TIME ZONE ${set.timezone})::int = ${year}
        AND period.ends_at <= b.ends_at
      GROUP BY entry.album_id
    ), chart_artist_metrics AS (
      SELECT entry.artist_id AS item_id, min(entry.position)::int AS peak, count(DISTINCT period.id)::int AS weeks_on_chart
      FROM chart_entry entry JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      CROSS JOIN bounds b
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'artist' AND edition.status <> 'superseded'
        AND entry.artist_id IS NOT NULL AND extract(year FROM period.starts_at AT TIME ZONE ${set.timezone})::int = ${year}
        AND period.ends_at <= b.ends_at
      GROUP BY entry.artist_id
    ), artist_bonuses AS (
      SELECT artist_id, sum(bonus)::bigint AS bonus FROM (
        SELECT t.primary_artist_id AS artist_id,
          GREATEST(0, 100 - 2 * (entry.position - 1)) * ${SALES_WEIGHTS.track.points} AS bonus
        FROM chart_entry entry JOIN chart_edition edition ON edition.id = entry.edition_id
        JOIN chart_period period ON period.id = edition.period_id JOIN track t ON t.id = entry.track_id
        CROSS JOIN bounds b
        WHERE period.chart_set_id = ${set.id} AND edition.kind = 'track' AND edition.status <> 'superseded'
          AND extract(year FROM period.starts_at AT TIME ZONE ${set.timezone})::int = ${year}
          AND period.ends_at <= b.ends_at
        UNION ALL
        SELECT al.primary_artist_id,
          GREATEST(0, 100 - 2 * (entry.position - 1)) * ${SALES_WEIGHTS.album.points}
        FROM chart_entry entry JOIN chart_edition edition ON edition.id = entry.edition_id
        JOIN chart_period period ON period.id = edition.period_id JOIN album al ON al.id = entry.album_id
        CROSS JOIN bounds b
        WHERE period.chart_set_id = ${set.id} AND edition.kind = 'album' AND edition.status <> 'superseded'
          AND extract(year FROM period.starts_at AT TIME ZONE ${set.timezone})::int = ${year}
          AND period.ends_at <= b.ends_at
      ) bonuses GROUP BY artist_id
    ), totals AS (
      SELECT 'track'::text AS kind, t.id AS item_id, t.title AS name, a.name AS artist_name,
        count(*)::int AS plays,
        (count(*) * ${SALES_WEIGHTS.track.plays} + coalesce(cm.bonus, 0))::bigint AS sales,
        cm.peak, coalesce(cm.weeks_on_chart, 0)::int AS weeks_on_chart,
        t.default_image_asset_id AS image_asset_id
      FROM scrobble s JOIN track t ON t.id = s.track_id JOIN artist a ON a.id = t.primary_artist_id CROSS JOIN bounds b
      LEFT JOIN chart_metrics cm ON cm.kind = 'track' AND cm.item_id = t.id
      WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL AND s.played_at >= b.starts_at AND s.played_at < b.ends_at
      GROUP BY t.id, t.title, a.name, cm.bonus, cm.peak, cm.weeks_on_chart, t.default_image_asset_id
      UNION ALL
      SELECT 'album', al.id, al.title, a.name, count(*)::int,
        (count(*) * ${SALES_WEIGHTS.album.plays} + coalesce(cm.bonus, 0))::bigint,
        cm.peak, coalesce(cm.weeks_on_chart, 0)::int, al.default_image_asset_id
      FROM scrobble s JOIN album al ON al.id = s.album_id JOIN artist a ON a.id = al.primary_artist_id CROSS JOIN bounds b
      LEFT JOIN chart_metrics cm ON cm.kind = 'album' AND cm.item_id = al.id
      WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL AND s.played_at >= b.starts_at AND s.played_at < b.ends_at
      GROUP BY al.id, al.title, a.name, cm.bonus, cm.peak, cm.weeks_on_chart, al.default_image_asset_id
      UNION ALL
      SELECT 'artist', a.id, a.name, null, count(*)::int,
        (count(*) * ${SALES_WEIGHTS.track.plays} + count(s.album_id) * ${SALES_WEIGHTS.album.plays} + coalesce(ab.bonus, 0))::bigint,
        cam.peak, coalesce(cam.weeks_on_chart, 0)::int, a.default_image_asset_id
      FROM scrobble s JOIN track t ON t.id = s.track_id JOIN artist a ON a.id = t.primary_artist_id CROSS JOIN bounds b
      LEFT JOIN artist_bonuses ab ON ab.artist_id = a.id
      LEFT JOIN chart_artist_metrics cam ON cam.item_id = a.id
      WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL AND s.played_at >= b.starts_at AND s.played_at < b.ends_at
      GROUP BY a.id, a.name, ab.bonus, cam.peak, cam.weeks_on_chart, a.default_image_asset_id
    ), ranked AS (
      SELECT totals.*, row_number() OVER (PARTITION BY kind ORDER BY plays DESC, name ASC, item_id ASC)::int AS position
      FROM totals
    )
    SELECT r.kind, r.item_id, r.name, r.artist_name, r.plays, r.sales, r.peak, r.weeks_on_chart, r.position,
      coalesce(item_override_image.image_url, ia.image_url) AS image_url
    FROM ranked r
    LEFT JOIN image_asset ia ON ia.id = r.image_asset_id
    LEFT JOIN image_override item_override
      ON item_override.profile_id = ${profile.id}
      AND ((r.kind = 'artist' AND item_override.artist_id = r.item_id)
        OR (r.kind = 'album' AND item_override.album_id = r.item_id)
        OR (r.kind = 'track' AND item_override.track_id = r.item_id))
    LEFT JOIN image_asset item_override_image ON item_override_image.id = item_override.image_asset_id
    WHERE r.position <= 100 ORDER BY r.kind, r.position
  `);
  const entries = result.rows.map((row) => ({
    kind: row.kind,
    itemId: Number(row.item_id),
    name: row.name,
    artist: row.artist_name,
    plays: Number(row.plays),
    sales: Number(row.sales),
    peak: row.peak === null ? null : Number(row.peak),
    weeksOnChart: Number(row.weeks_on_chart),
    position: Number(row.position),
    imageUrl: row.image_url,
  }));
  const totalPlays = entries.reduce((total, entry) => total + (entry.position === 1 ? entry.plays : 0), 0);
  const byKind = {
    artist: entries.filter((entry) => entry.kind === "artist"),
    album: entries.filter((entry) => entry.kind === "album"),
    track: entries.filter((entry) => entry.kind === "track"),
  };
  const scrobbleTotal = await database.execute<{ total: number }>(sql`
    SELECT count(*)::int AS total FROM scrobble s CROSS JOIN (
      SELECT make_timestamptz(${year}, 1, 1, 0, 0, 0, ${set.timezone}) AS starts_at,
        CASE WHEN ${year} = ${currentYear}
          THEN make_timestamptz(${year}, 7, 1, 0, 0, 0, ${set.timezone})
          ELSE make_timestamptz(${year + 1}, 1, 1, 0, 0, 0, ${set.timezone})
        END AS ends_at
    ) b
    WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL AND s.played_at >= b.starts_at AND s.played_at < b.ends_at
  `);
  const annual = year < currentYear;
  const start = new Date(`${year}-01-01T00:00:00Z`);
  const now = new Date();
  const weeks = annual
    ? (isLeapYear(year) ? 53 : 52)
    : Math.min(26, Math.max(1, Math.ceil((now.getTime() - start.getTime()) / (7 * 86400000))));
  const selectedYearBannerRows = await database.execute<{ image_url: string }>(sql`
    SELECT image.image_url
    FROM year_end_image_override yec_override
    JOIN image_asset image ON image.id = yec_override.image_asset_id
    WHERE yec_override.profile_id = ${profile.id} AND yec_override.year = ${year}
  `);
  const selectedYearBanner = selectedYearBannerRows.rows[0];

  return NextResponse.json({
    year, currentYear, availableYears, finalized: annual, partial: !annual, weeks,
    yearImageUrl: selectedYearBanner?.image_url ?? null,
    bannerImageUrl: selectedYearBanner?.image_url ?? byKind.artist[0]?.imageUrl ?? null,
    totalPlays: Number(scrobbleTotal.rows[0]?.total ?? 0),
    categories: byKind,
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request) {
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const url = new URL(request.url);
  const yearValue = url.searchParams.get("year") ?? "";
  if (!/^\d{4}$/.test(yearValue)) {
    return NextResponse.json({ error: "year deve ser um ano válido." }, { status: 400 });
  }
  const year = Number(yearValue);
  const [set] = await database.select({ timezone: chartSet.timezone })
    .from(chartSet)
    .where(and(eq(chartSet.profileId, profileId), eq(chartSet.name, "Sonora")));
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });
  const currentYearRows = await database.execute<{ current_year: number }>(sql`
    SELECT extract(year FROM now() AT TIME ZONE ${set.timezone})::int AS current_year
  `);
  const currentYear = Number(currentYearRows.rows[0]?.current_year);
  if (year < 1900 || year > currentYear) {
    return NextResponse.json({ error: "Ano fora do intervalo disponível." }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo da requisição inválido." }, { status: 400 });
    }
    throw cause;
  }
  if (typeof payload !== "object" || payload === null || !("imageUrl" in payload)
    || (payload.imageUrl !== null && typeof payload.imageUrl !== "string")) {
    return NextResponse.json({ error: "Informe uma URL ou null para remover a imagem personalizada." }, { status: 400 });
  }

  let imageUrl: string | null = null;
  if (typeof payload.imageUrl === "string") {
    if (payload.imageUrl.length > 2048) return NextResponse.json({ error: "A URL deve ter até 2048 caracteres." }, { status: 400 });
    try {
      const parsedUrl = new URL(payload.imageUrl);
      if ((parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:")
        || parsedUrl.username || parsedUrl.password) {
        return NextResponse.json({ error: "A URL deve usar HTTP ou HTTPS e não pode conter credenciais." }, { status: 400 });
      }
      imageUrl = parsedUrl.toString();
    } catch {
      return NextResponse.json({ error: "Informe uma URL de imagem válida." }, { status: 400 });
    }
  }

  await saveYearEndBannerImage(profileId, year, imageUrl);
  const fallbackImage = await database.execute<{ image_url: string | null }>(sql`
    WITH artist_leader AS (
      SELECT a.id, a.default_image_asset_id
      FROM scrobble s
      JOIN track t ON t.id = s.track_id
      JOIN artist a ON a.id = t.primary_artist_id
      WHERE s.profile_id = ${profileId}
        AND s.removed_at IS NULL
        AND extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int = ${year}
      GROUP BY a.id, a.default_image_asset_id, a.name
      ORDER BY count(*) DESC, a.name ASC, a.id ASC
      LIMIT 1
    )
    SELECT coalesce(artist_image.image_url, default_image.image_url) AS image_url
    FROM artist_leader leader
    LEFT JOIN image_override artist_override
      ON artist_override.profile_id = ${profileId} AND artist_override.artist_id = leader.id
    LEFT JOIN image_asset artist_image ON artist_image.id = artist_override.image_asset_id
    LEFT JOIN image_asset default_image ON default_image.id = leader.default_image_asset_id
  `);
  return NextResponse.json({
    year,
    yearImageUrl: imageUrl,
    imageUrl: imageUrl ?? fallbackImage.rows[0]?.image_url ?? null,
  });
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
