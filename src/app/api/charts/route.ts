import { aliasedTable, and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { database } from "@/infrastructure/database/client";
import { pointsForPosition, weeklySales } from "@/domain/charts/sales";
import type { SalesWeights } from "@/domain/charts/settings";
import {
  album,
  artist,
  chartEdition,
  chartEntry,
  chartPeriod,
  chartSet,
  imageAsset,
  imageOverride,
  lastfmProfile,
  scrobble,
  track,
} from "@/infrastructure/database/schema";
import type { ChartKind } from "@/domain/charts/types";

export const dynamic = "force-dynamic";

const chartKinds = new Set<ChartKind>(["artist", "album", "track"]);

interface CurrentEntry {
  itemId: number;
  artistId: number | null;
  name: string;
  artists: string[];
  position: number;
  plays: number;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  imageHref: string | null;
  imageCredit: string | null;
  sales: number;
}

interface HistoryEntry {
  itemId: number;
  position: number;
  weekNumber: number;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const kindValue = url.searchParams.get("kind") ?? "track";
  const requestedWeek = url.searchParams.get("week") ?? "latest";

  if (!chartKinds.has(kindValue as ChartKind)) {
    return NextResponse.json({ error: "kind deve ser artist, album ou track." }, { status: 400 });
  }
  if (requestedWeek !== "latest" && !/^\d+$/.test(requestedWeek)) {
    return NextResponse.json({ error: "week deve ser latest ou um número de semana." }, { status: 400 });
  }

  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });

  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database
    .select({ id: lastfmProfile.id })
    .from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername));
  if (!profile) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const [set] = await database
    .select({ id: chartSet.id, name: chartSet.name, timezone: chartSet.timezone, salesWeights: chartSet.salesWeights })
    .from(chartSet)
    .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora")));
  if (!set) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });

  const completePeriodConditions = [
    eq(chartPeriod.chartSetId, set.id),
    lte(chartPeriod.endsAt, new Date()),
  ];
  if (requestedWeek !== "latest") {
    const weekNumber = Number(requestedWeek);
    if (!Number.isSafeInteger(weekNumber) || weekNumber < 1) {
      return NextResponse.json({ error: "week precisa ser um inteiro maior que zero." }, { status: 400 });
    }
    completePeriodConditions.push(eq(chartPeriod.weekNumber, weekNumber));
  }

  const [period] = await database
    .select({
      id: chartPeriod.id,
      weekNumber: chartPeriod.weekNumber,
      startsAt: chartPeriod.startsAt,
      endsAt: chartPeriod.endsAt,
    })
    .from(chartPeriod)
    .where(and(...completePeriodConditions))
    .orderBy(desc(chartPeriod.weekNumber))
    .limit(1);
  if (!period) return NextResponse.json({ error: "Não há semana completa disponível para esse número." }, { status: 404 });

  const [latestPeriod] = await database
    .select({ weekNumber: chartPeriod.weekNumber })
    .from(chartPeriod)
    .where(and(eq(chartPeriod.chartSetId, set.id), lte(chartPeriod.endsAt, new Date())))
    .orderBy(desc(chartPeriod.weekNumber))
    .limit(1);

  const kind = kindValue as ChartKind;
  const [defaultImage] = [aliasedTable(imageAsset, "default_image")];
  const [overrideImage] = [aliasedTable(imageAsset, "override_image")];
  const [edition] = await database
    .select({ id: chartEdition.id, status: chartEdition.status })
    .from(chartEdition)
    .where(and(
      eq(chartEdition.periodId, period.id),
      eq(chartEdition.kind, kind),
      ne(chartEdition.status, "superseded"),
    ));
  if (!edition) return NextResponse.json({ error: "Edição de chart não encontrada." }, { status: 404 });

  const entriesWithoutSales = await getCurrentEntries(kind, edition.id, profile.id, defaultImage, overrideImage);
  const artistSales = kind === "artist"
    ? await getArtistWeeklySales(profile.id, period.id, period.startsAt, period.endsAt, set.salesWeights)
    : null;
  const entries = entriesWithoutSales.map((entry) => ({
    ...entry,
    sales: kind === "artist"
      ? artistSales?.get(entry.itemId) ?? 0
      : weeklySales(kind, entry.position, entry.plays, set.salesWeights),
  }));
  const itemIds = entries.map((entry) => entry.itemId);
  const history = await getHistory(kind, set.id, period.weekNumber, itemIds);
  const historyByItem = new Map<number, HistoryEntry[]>();
  for (const row of history) {
    const rows = historyByItem.get(row.itemId) ?? [];
    rows.push(row);
    historyByItem.set(row.itemId, rows);
  }

  return NextResponse.json({
    chart: set.name,
    kind,
    latestWeekNumber: latestPeriod?.weekNumber ?? period.weekNumber,
    week: {
      number: period.weekNumber,
      startsAt: period.startsAt.toISOString(),
      endsAt: period.endsAt.toISOString(),
      timezone: set.timezone,
      complete: true,
      finalized: edition.status === "final",
    },
    entries: entries.map((entry) => {
      const itemHistory = historyByItem.get(entry.itemId) ?? [];
      const previous = itemHistory.at(-2);
      const previousPosition = previous?.weekNumber === period.weekNumber - 1 ? previous.position : null;
      return {
        ...entry,
        previousPosition,
        status: previousPosition === null ? (itemHistory.length === 1 ? "NEW" : "RE") : null,
        peak: Math.min(...itemHistory.map((row) => row.position)),
        weeksOnChart: itemHistory.length,
      };
    }),
  }, { headers: { "Cache-Control": "no-store" } });
}

async function getCurrentEntries(
  kind: ChartKind,
  editionId: number,
  profileId: number,
  defaultImage: typeof imageAsset,
  overrideImage: typeof imageAsset,
): Promise<CurrentEntry[]> {
  const imageFields = {
    defaultUrl: defaultImage.imageUrl,
    defaultThumbnail: defaultImage.thumbnailUrl,
    defaultHref: defaultImage.sourcePageUrl,
    defaultCredit: defaultImage.credit,
    overrideUrl: overrideImage.imageUrl,
    overrideThumbnail: overrideImage.thumbnailUrl,
    overrideHref: overrideImage.sourcePageUrl,
    overrideCredit: overrideImage.credit,
  };
  if (kind === "artist") {
    const rows = await database.select({
      itemId: chartEntry.artistId,
      artistId: artist.id,
      name: chartEntry.displayName,
      position: chartEntry.position,
      plays: chartEntry.plays,
      ...imageFields,
    }).from(chartEntry)
      .innerJoin(artist, eq(chartEntry.artistId, artist.id))
      .leftJoin(imageOverride, and(eq(imageOverride.artistId, artist.id), eq(imageOverride.profileId, profileId)))
      .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
      .leftJoin(defaultImage, eq(artist.defaultImageAssetId, defaultImage.id))
      .where(and(eq(chartEntry.editionId, editionId), isNotNull(chartEntry.artistId)))
      .orderBy(asc(chartEntry.position));
    return rows.flatMap(({ defaultUrl, defaultThumbnail, defaultHref, defaultCredit, overrideUrl, overrideThumbnail, overrideHref, overrideCredit, ...row }) => row.itemId === null ? [] : [{ ...row, artists: [], itemId: row.itemId, imageUrl: overrideUrl ?? defaultUrl ?? null, thumbnailUrl: overrideThumbnail ?? defaultThumbnail ?? null, imageHref: overrideHref ?? defaultHref ?? null, imageCredit: overrideCredit ?? defaultCredit ?? null, sales: 0 }]);
  }

  if (kind === "album") {
    const rows = await database.select({
      itemId: chartEntry.albumId,
      artistId: artist.id,
      name: chartEntry.displayName,
      artistName: artist.name,
      position: chartEntry.position,
      plays: chartEntry.plays,
      ...imageFields,
    }).from(chartEntry)
      .innerJoin(album, eq(chartEntry.albumId, album.id))
      .innerJoin(artist, eq(album.primaryArtistId, artist.id))
      .leftJoin(imageOverride, and(eq(imageOverride.albumId, album.id), eq(imageOverride.profileId, profileId)))
      .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
      .leftJoin(defaultImage, eq(album.defaultImageAssetId, defaultImage.id))
      .where(and(eq(chartEntry.editionId, editionId), isNotNull(chartEntry.albumId)))
      .orderBy(asc(chartEntry.position));
    return rows.flatMap(({ artistName, defaultUrl, defaultThumbnail, defaultHref, defaultCredit, overrideUrl, overrideThumbnail, overrideHref, overrideCredit, ...row }) => row.itemId === null ? [] : [{ ...row, artists: [artistName], itemId: row.itemId, imageUrl: overrideUrl ?? defaultUrl ?? null, thumbnailUrl: overrideThumbnail ?? defaultThumbnail ?? null, imageHref: overrideHref ?? defaultHref ?? null, imageCredit: overrideCredit ?? defaultCredit ?? null, sales: 0 }]);
  }

  const rows = await database.select({
    itemId: chartEntry.trackId,
    artistId: artist.id,
    name: chartEntry.displayName,
    artistName: artist.name,
    position: chartEntry.position,
    plays: chartEntry.plays,
    ...imageFields,
  }).from(chartEntry)
    .innerJoin(track, eq(chartEntry.trackId, track.id))
    .innerJoin(artist, eq(track.primaryArtistId, artist.id))
    .leftJoin(imageOverride, and(eq(imageOverride.trackId, track.id), eq(imageOverride.profileId, profileId)))
    .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
    .leftJoin(defaultImage, eq(track.defaultImageAssetId, defaultImage.id))
    .where(and(eq(chartEntry.editionId, editionId), isNotNull(chartEntry.trackId)))
    .orderBy(asc(chartEntry.position));
  return rows.flatMap(({ artistName, defaultUrl, defaultThumbnail, defaultHref, defaultCredit, overrideUrl, overrideThumbnail, overrideHref, overrideCredit, ...row }) => row.itemId === null ? [] : [{ ...row, artists: [artistName], itemId: row.itemId, imageUrl: overrideUrl ?? defaultUrl ?? null, thumbnailUrl: overrideThumbnail ?? defaultThumbnail ?? null, imageHref: overrideHref ?? defaultHref ?? null, imageCredit: overrideCredit ?? defaultCredit ?? null, sales: 0 }]);
}

async function getArtistWeeklySales(
  profileId: number,
  periodId: number,
  startsAt: Date,
  endsAt: Date,
  salesWeights: SalesWeights,
): Promise<Map<number, number>> {
  const [trackPlays, albumPlays, editions] = await Promise.all([
    database.select({ artistId: track.primaryArtistId, plays: count() })
      .from(scrobble).innerJoin(track, eq(scrobble.trackId, track.id))
      .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt),
        gte(scrobble.playedAt, startsAt), lt(scrobble.playedAt, endsAt)))
      .groupBy(track.primaryArtistId),
    database.select({ artistId: album.primaryArtistId, plays: count() })
      .from(scrobble).innerJoin(album, eq(scrobble.albumId, album.id))
      .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt),
        gte(scrobble.playedAt, startsAt), lt(scrobble.playedAt, endsAt)))
      .groupBy(album.primaryArtistId),
    database.select({ id: chartEdition.id, kind: chartEdition.kind })
      .from(chartEdition)
      .where(and(eq(chartEdition.periodId, periodId), inArray(chartEdition.kind, ["album", "track"]))),
  ]);

  const salesByArtist = new Map<number, number>();
  for (const row of trackPlays) {
    addSales(salesByArtist, row.artistId, row.plays * salesWeights.track.plays);
  }
  for (const row of albumPlays) {
    addSales(salesByArtist, row.artistId, row.plays * salesWeights.album.plays);
  }

  const albumEditionId = editions.find((item) => item.kind === "album")?.id;
  const trackEditionId = editions.find((item) => item.kind === "track")?.id;
  if (albumEditionId) {
    const rows = await database.select({ artistId: album.primaryArtistId, position: chartEntry.position })
      .from(chartEntry).innerJoin(album, eq(chartEntry.albumId, album.id))
      .where(and(eq(chartEntry.editionId, albumEditionId), isNotNull(chartEntry.albumId)));
    for (const row of rows) addSales(salesByArtist, row.artistId, pointsForPosition(row.position) * salesWeights.album.points);
  }
  if (trackEditionId) {
    const rows = await database.select({ artistId: track.primaryArtistId, position: chartEntry.position })
      .from(chartEntry).innerJoin(track, eq(chartEntry.trackId, track.id))
      .where(and(eq(chartEntry.editionId, trackEditionId), isNotNull(chartEntry.trackId)));
    for (const row of rows) addSales(salesByArtist, row.artistId, pointsForPosition(row.position) * salesWeights.track.points);
  }
  return salesByArtist;
}

function addSales(salesByArtist: Map<number, number>, artistId: number, sales: number): void {
  salesByArtist.set(artistId, (salesByArtist.get(artistId) ?? 0) + sales);
}

async function getHistory(kind: ChartKind, chartSetId: number, weekNumber: number, itemIds: number[]): Promise<HistoryEntry[]> {
  if (itemIds.length === 0) return [];
  const baseSelect = {
    position: chartEntry.position,
    weekNumber: chartPeriod.weekNumber,
  };
  const query = kind === "artist"
    ? database.select({ itemId: chartEntry.artistId, ...baseSelect }).from(chartEntry)
      .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
      .where(and(eq(chartPeriod.chartSetId, chartSetId), eq(chartEdition.kind, kind),
        ne(chartEdition.status, "superseded"), lte(chartPeriod.weekNumber, weekNumber), inArray(chartEntry.artistId, itemIds)))
    : kind === "album"
      ? database.select({ itemId: chartEntry.albumId, ...baseSelect }).from(chartEntry)
        .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
        .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
        .where(and(eq(chartPeriod.chartSetId, chartSetId), eq(chartEdition.kind, kind),
          ne(chartEdition.status, "superseded"), lte(chartPeriod.weekNumber, weekNumber), inArray(chartEntry.albumId, itemIds)))
      : database.select({ itemId: chartEntry.trackId, ...baseSelect }).from(chartEntry)
        .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
        .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
        .where(and(eq(chartPeriod.chartSetId, chartSetId), eq(chartEdition.kind, kind),
          ne(chartEdition.status, "superseded"), lte(chartPeriod.weekNumber, weekNumber), inArray(chartEntry.trackId, itemIds)));

  const rows = await query.orderBy(asc(chartPeriod.weekNumber));
  return rows.flatMap((row) => row.itemId === null ? [] : [{ ...row, itemId: row.itemId }]);
}
