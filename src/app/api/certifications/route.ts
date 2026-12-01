import { and, desc, eq, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { database } from "@/infrastructure/database/client";
import { chartPeriod, chartSet, lastfmProfile } from "@/infrastructure/database/schema";
import { certificationForSales } from "@/domain/charts/certification";

export const dynamic = "force-dynamic";

type CertificationKind = "album" | "track";
interface AnnualItemRow extends Record<string, unknown> {
  kind: CertificationKind;
  year: number;
  item_id: number;
  name: string;
  artist_name: string;
  plays: number;
  image_url: string | null;
}
interface AnnualBonusRow extends Record<string, unknown> {
  kind: CertificationKind;
  year: number;
  item_id: number;
  bonus: number;
}

export async function GET() {
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id }).from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername));
  if (!profile) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  const [set] = await database.select({
    id: chartSet.id,
    timezone: chartSet.timezone,
    firstPeriodStart: chartSet.firstPeriodStart,
    salesWeights: chartSet.salesWeights,
    certificationThresholds: chartSet.certificationThresholds,
  }).from(chartSet)
    .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora")));
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });
  const [latestPeriod] = await database.select({ endsAt: chartPeriod.endsAt }).from(chartPeriod)
    .where(and(eq(chartPeriod.chartSetId, set.id), lte(chartPeriod.endsAt, new Date())))
    .orderBy(desc(chartPeriod.weekNumber)).limit(1);
  if (!latestPeriod) return NextResponse.json({ thresholds: set.certificationThresholds, recent: [], most: [] });
  const throughAt = latestPeriod.endsAt;

  const annualRows = await database.execute<AnnualItemRow>(sql`
    WITH scrobbles_by_year AS (
      SELECT extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int AS year,
        s.track_id, s.album_id
      FROM scrobble s
      WHERE s.profile_id = ${profile.id} AND s.removed_at IS NULL
        AND s.played_at >= ${set.firstPeriodStart} AND s.played_at < ${throughAt}
    ), annual_items AS (
      SELECT 'track'::text AS kind, s.year, t.id AS item_id, t.title AS name, a.name AS artist_name,
        count(*)::int AS plays, image.image_url
      FROM scrobbles_by_year s
      JOIN track t ON t.id = s.track_id
      JOIN artist a ON a.id = t.primary_artist_id
      LEFT JOIN image_asset image ON image.id = t.default_image_asset_id
      GROUP BY s.year, t.id, t.title, a.name, image.image_url
      UNION ALL
      SELECT 'album', s.year, al.id, al.title, a.name, count(*)::int, image.image_url
      FROM scrobbles_by_year s
      JOIN album al ON al.id = s.album_id
      JOIN artist a ON a.id = al.primary_artist_id
      LEFT JOIN image_asset image ON image.id = al.default_image_asset_id
      GROUP BY s.year, al.id, al.title, a.name, image.image_url
    )
    SELECT kind, year, item_id, name, artist_name, plays, image_url
    FROM annual_items ORDER BY kind, item_id, year
  `);

  const bonusRows = await database.execute<AnnualBonusRow>(sql`
    WITH chart_entries AS (
      SELECT period.starts_at, 'album'::text AS kind, entry.album_id AS item_id,
        GREATEST(0, 100 - 2 * (entry.position - 1)) * ${set.salesWeights.album.points} AS bonus
      FROM chart_entry entry
      JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'album' AND edition.status <> 'superseded'
        AND entry.album_id IS NOT NULL AND period.ends_at <= ${throughAt}
      UNION ALL
      SELECT period.starts_at, 'track', entry.track_id,
        GREATEST(0, 100 - 2 * (entry.position - 1)) * ${set.salesWeights.track.points}
      FROM chart_entry entry
      JOIN chart_edition edition ON edition.id = entry.edition_id
      JOIN chart_period period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${set.id} AND edition.kind = 'track' AND edition.status <> 'superseded'
        AND entry.track_id IS NOT NULL AND period.ends_at <= ${throughAt}
    )
    SELECT kind, extract(year FROM starts_at AT TIME ZONE ${set.timezone})::int AS year,
      item_id, sum(bonus)::int AS bonus
    FROM chart_entries GROUP BY kind, year, item_id
  `);

  const bonuses = new Map<string, number>();
  for (const row of bonusRows.rows) {
    bonuses.set(`${row.kind}:${row.item_id}:${row.year}`, Number(row.bonus));
  }

  const grouped = new Map<string, {
    kind: CertificationKind; itemId: number; name: string; artist: string;
    imageUrl: string | null; years: Array<{ year: number; sales: number }>;
  }>();
  for (const row of annualRows.rows) {
    const key = `${row.kind}:${row.item_id}`;
    const item = grouped.get(key) ?? {
      kind: row.kind, itemId: Number(row.item_id), name: row.name, artist: row.artist_name,
      imageUrl: row.image_url, years: [],
    };
    const year = Number(row.year);
    const plays = Number(row.plays);
    const pointsSales = bonuses.get(`${row.kind}:${row.item_id}:${year}`) ?? 0;
    item.years.push({ year, sales: plays * set.salesWeights[row.kind].plays + pointsSales });
    grouped.set(key, item);
  }

  const certified = [...grouped.values()].flatMap((item) => {
    const totalSales = item.years.reduce((sum, entry) => sum + entry.sales, 0);
    const certificate = certificationForSales(totalSales, set.certificationThresholds[item.kind]);
    if (!certificate) return [];
    let cumulative = 0;
    const yearReached = item.years.find((entry) => {
      cumulative += entry.sales;
      return cumulative >= certificate.threshold;
    })?.year ?? item.years.at(-1)?.year ?? new Date().getFullYear();
    return [{
      kind: item.kind, itemId: item.itemId, name: item.name, artist: item.artist,
      imageUrl: item.imageUrl, sales: totalSales, year: yearReached,
      tier: certificate.tier, tierLabel: certificate.label,
    }];
  });

  const sortRecent = (a: (typeof certified)[number], b: (typeof certified)[number]) => b.year - a.year || b.sales - a.sales || a.name.localeCompare(b.name);
  const sortMost = (a: (typeof certified)[number], b: (typeof certified)[number]) => b.sales - a.sales || a.name.localeCompare(b.name);
  return NextResponse.json({
    thresholds: set.certificationThresholds,
    recent: [...certified].sort(sortRecent),
    most: [...certified].sort(sortMost),
  }, { headers: { "Cache-Control": "no-store" } });
}

