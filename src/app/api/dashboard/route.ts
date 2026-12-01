import { and, count, desc, eq, gte, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { database } from "@/infrastructure/database/client";
import { pointsForPosition } from "@/domain/charts/sales";
import { chartEdition, chartEntry, chartPeriod, chartSet, lastfmProfile, scrobble, syncState } from "@/infrastructure/database/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const username = process.env.SONORA_LASTFM_USERNAME?.trim().toLocaleLowerCase("en-US");
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });

  const [profile] = await database.select({ id: lastfmProfile.id }).from(lastfmProfile).where(eq(lastfmProfile.username, username));
  if (!profile) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const [[set], [sync], [scrobbleTotal]] = await Promise.all([
    database.select({ id: chartSet.id, timezone: chartSet.timezone, salesWeights: chartSet.salesWeights }).from(chartSet)
      .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora"))).limit(1),
    database.select({
      updatedAt: syncState.updatedAt,
      lastSyncedAt: syncState.lastSyncedAt,
      backfillDone: syncState.backfillDone,
    }).from(syncState)
      .where(eq(syncState.profileId, profile.id)).limit(1),
    database.select({ total: count() }).from(scrobble).where(and(eq(scrobble.profileId, profile.id), isNull(scrobble.removedAt))),
  ]);
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });

  const periods = await database.select({ id: chartPeriod.id, weekNumber: chartPeriod.weekNumber, startsAt: chartPeriod.startsAt, endsAt: chartPeriod.endsAt })
    .from(chartPeriod).where(and(eq(chartPeriod.chartSetId, set.id), lte(chartPeriod.endsAt, new Date())))
    .orderBy(desc(chartPeriod.weekNumber)).limit(2);
  if (periods.length === 0) return NextResponse.json({ error: "Ainda não há uma semana completa." }, { status: 404 });

  const [currentStats, previousStats, currentPoints, previousPoints] = await Promise.all([
    getPeriodStats(profile.id, periods[0].startsAt, periods[0].endsAt),
    periods[1] ? getPeriodStats(profile.id, periods[1].startsAt, periods[1].endsAt) : Promise.resolve({ plays: 0, albumPlays: 0, trackPlays: 0 }),
    getChartPoints(periods[0].id),
    periods[1] ? getChartPoints(periods[1].id) : Promise.resolve({ album: 0, track: 0 }),
  ]);

  const sales = currentStats.albumPlays * set.salesWeights.album.plays
    + currentStats.trackPlays * set.salesWeights.track.plays
    + currentPoints.album * set.salesWeights.album.points
    + currentPoints.track * set.salesWeights.track.points;
  const previousSales = previousStats.albumPlays * set.salesWeights.album.plays
    + previousStats.trackPlays * set.salesWeights.track.plays
    + previousPoints.album * set.salesWeights.album.points
    + previousPoints.track * set.salesWeights.track.points;

  return NextResponse.json({
    week: { number: periods[0].weekNumber, startsAt: periods[0].startsAt, endsAt: periods[0].endsAt, timezone: set.timezone },
    previousWeek: periods[1] ? { number: periods[1].weekNumber } : null,
    plays: currentStats.plays,
    sales,
    playsChange: percentChange(currentStats.plays, previousStats.plays),
    salesChange: percentChange(sales, previousSales),
    sync: {
      updatedAt: sync?.lastSyncedAt ?? sync?.updatedAt ?? null,
      importedScrobbles: scrobbleTotal.total,
      backfillDone: sync?.backfillDone ?? false,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

async function getPeriodStats(profileId: number, startsAt: Date, endsAt: Date) {
  const [plays] = await database.select({ plays: count() }).from(scrobble)
    .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt), gte(scrobble.playedAt, startsAt), lt(scrobble.playedAt, endsAt)));
  const [albumPlays] = await database.select({ plays: count() }).from(scrobble)
    .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt), isNotNull(scrobble.albumId), gte(scrobble.playedAt, startsAt), lt(scrobble.playedAt, endsAt)));
  const [trackPlays] = await database.select({ plays: count() }).from(scrobble)
    .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt), gte(scrobble.playedAt, startsAt), lt(scrobble.playedAt, endsAt)));
  return { plays: plays.plays, albumPlays: albumPlays.plays, trackPlays: trackPlays.plays };
}

async function getChartPoints(periodId: number) {
  const editions = await database.select({ id: chartEdition.id, kind: chartEdition.kind }).from(chartEdition)
    .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.status, "final")));
  const totals = { album: 0, track: 0 };
  for (const edition of editions) {
    if (edition.kind === "artist") continue;
    const entries = await database.select({ position: chartEntry.position }).from(chartEntry).where(eq(chartEntry.editionId, edition.id));
    totals[edition.kind] = entries.reduce((total, entry) => total + pointsForPosition(entry.position), 0);
  }
  return totals;
}

function percentChange(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}
