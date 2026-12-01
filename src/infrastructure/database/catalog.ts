import { createHash } from "node:crypto";
import {
  aliasedTable,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  sql,
} from "drizzle-orm";
import { pointsForPosition, weeklySales } from "@/domain/charts/sales";
import { DEFAULT_CHART_RULES, type CertificationThresholds, type CertificationThresholdsByKind, type ChartPositionLimits, type SalesWeights } from "@/domain/charts/settings";
import { certificationForSales } from "@/domain/charts/certification";
import { sortCatalogItems, type CatalogSort, type ChartKind } from "@/domain/charts/types";
import { database } from "./client";
import {
  albumDebutOverride,
  album,
  artist,
  chartEdition,
  chartEntry,
  chartPeriod,
  chartSet,
  imageAsset,
  imageLookup,
  imageOverride,
  lastfmProfile,
  scrobble,
  track,
  yearEndImageOverride,
} from "./schema";

const PAGE_SIZE = 50;

export interface CatalogHistoryPoint {
  weekNumber: number;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  position: number;
  plays: number;
  points: number;
  sales: number;
}

export interface CatalogYearEndPoint {
  year: number;
  position: number;
  plays: number;
}

export interface CatalogItem {
  id: number;
  artistId: number | null;
  kind: ChartKind;
  name: string;
  artistName: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  imageHref: string | null;
  imageCredit: string | null;
  plays: number;
  points: number;
  sales: number;
  peak: number | null;
  weeksOnChart: number;
  currentPosition: number | null;
  overallRank: number;
  history: CatalogHistoryPoint[];
  playsOnParent?: number;
}

export interface CatalogPage {
  kind: ChartKind;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  items: CatalogItem[];
}

export type StatisticsMetric = "sales" | "number-one-weeks" | "chart-weeks" | "consecutive-weeks"
  | "weekly-plays" | "weekly-plays-growth" | "weekly-position-gains" | "best-debuts" | "artist-weekly-dominance"
  | "album-track-peaks" | "artist-track-peaks" | "artist-album-peaks"
  | "album-certifications" | "track-certifications" | "artist-certifications";

export interface StatisticsRecord {
  item: CatalogItem;
  weeksAtNumberOne: number;
  firstWeek: number | null;
  albumName: string | null;
  peakWeeklyPlays: number;
  peakWeeklySales: number;
  peakPlayWeek: number | null;
  previousWeeklyPlays: number | null;
  weeklyPlayChange: number;
  previousPosition: number | null;
  currentWeekPosition: number | null;
  weeklyPositionGain: number;
  debutPosition: number | null;
  debutPlays: number;
  debutWeek: number | null;
  weeklyAlbumCount: number;
  weeklyTrackCount: number;
  weeklyChartEntryCount: number;
  longestStreak: number;
  streakStartWeek: number | null;
  streakEndWeek: number | null;
  qualifyingTracks: number;
  qualifyingAlbums: number;
  goldCertifications: number;
  platinumCertifications: number;
  diamondCertifications: number;
  totalCertifications: number;
}

export interface StatisticsPage {
  kind: ChartKind;
  metric: StatisticsMetric | null;
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  topThreshold: number;
  maxPositions: number;
  certificationThresholds: CertificationThresholds;
  leaders: Record<StatisticsMetric, StatisticsRecord | null>;
  items: StatisticsRecord[];
}

export async function findProfileId(username: string): Promise<number | null> {
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id })
    .from(lastfmProfile).where(eq(lastfmProfile.username, normalizedUsername));
  return profile?.id ?? null;
}

export async function getChartLimits(profileId: number, kind: ChartKind): Promise<{
  latestWeekNumber: number;
  maxPositions: number;
  certificationThresholds: CertificationThresholdsByKind;
}> {
  const context = await getChartContext(profileId);
  return {
    latestWeekNumber: context?.latestWeekNumber ?? 0,
    maxPositions: (context?.positionLimits ?? DEFAULT_CHART_RULES.positionLimits)[kind],
    certificationThresholds: context?.certificationThresholds ?? DEFAULT_CHART_RULES.certificationThresholds,
  };
}

export async function getCatalogPage(profileId: number, kind: ChartKind, page: number, sort: CatalogSort = "points"): Promise<CatalogPage> {
  const items = sortCatalogItems(await getCatalogItems(profileId, kind), sort);
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const boundedPage = Math.min(page, totalPages);
  const start = (boundedPage - 1) * PAGE_SIZE;
  return {
    kind,
    page: boundedPage,
    pageSize: PAGE_SIZE,
    totalItems: items.length,
    totalPages,
    items: items.slice(start, start + PAGE_SIZE).map((item) => ({ ...item, history: [] })),
  };
}

export async function getCatalogItem(profileId: number, kind: ChartKind, itemId: number): Promise<CatalogItem | null> {
  const items = await getCatalogItems(profileId, kind);
  return items.find((item) => item.id === itemId) ?? null;
}

export async function getAlbumDebutWeek(profileId: number, albumId: number): Promise<number | null> {
  const [override] = await database.select({ weekNumber: albumDebutOverride.weekNumber })
    .from(albumDebutOverride)
    .where(and(eq(albumDebutOverride.profileId, profileId), eq(albumDebutOverride.albumId, albumId)));
  return override?.weekNumber ?? null;
}

export async function saveAlbumDebutWeek(profileId: number, albumId: number, weekNumber: number): Promise<boolean> {
  const [existingAlbum] = await database.select({ id: album.id }).from(album)
    .where(and(eq(album.id, albumId), isNull(album.mergedIntoId)));
  if (!existingAlbum) return false;

  const context = await getChartContext(profileId);
  if (!context) return false;
  const history = await getChartRows(context.chartSetId, context.throughAt, "album", albumId);
  if (!history.some((point) => point.weekNumber === weekNumber)) return false;

  await database.insert(albumDebutOverride).values({ profileId, albumId, weekNumber })
    .onConflictDoUpdate({
      target: [albumDebutOverride.profileId, albumDebutOverride.albumId],
      set: { weekNumber, updatedAt: new Date() },
    });
  return true;
}

export async function clearAlbumDebutWeek(profileId: number, albumId: number): Promise<boolean> {
  const [existingAlbum] = await database.select({ id: album.id }).from(album)
    .where(and(eq(album.id, albumId), isNull(album.mergedIntoId)));
  if (!existingAlbum) return false;
  await database.delete(albumDebutOverride)
    .where(and(eq(albumDebutOverride.profileId, profileId), eq(albumDebutOverride.albumId, albumId)));
  return true;
}

export async function getStatisticsPage(
  profileId: number,
  kind: ChartKind,
  metric: StatisticsMetric | null,
  page: number,
  topThreshold = 1,
): Promise<StatisticsPage> {
  const catalogItems = await getCatalogItems(profileId, kind);
  const context = await getChartContext(profileId);
  const limitKind: ChartKind = metric === "artist-album-peaks" ? "album"
    : metric === "album-track-peaks" || metric === "artist-track-peaks" ? "track" : kind;
  const maxPositions = context?.positionLimits[limitKind] ?? 0;
  const certificationRules = context?.certificationThresholds ?? DEFAULT_CHART_RULES.certificationThresholds;
  const certificationThresholds = kind === "track" ? certificationRules.track : certificationRules.album;
  const albumDebutOverrides = kind === "album"
    ? await database.select({ albumId: albumDebutOverride.albumId, weekNumber: albumDebutOverride.weekNumber })
      .from(albumDebutOverride).where(eq(albumDebutOverride.profileId, profileId))
    : [];
  const albumDebutWeeks = new Map(albumDebutOverrides.map((override) => [override.albumId, override.weekNumber]));
  if (metric === "album-track-peaks" && kind !== "album") {
    throw new RangeError("A estatística de faixas por posição só se aplica a álbuns.");
  }
  if ((metric === "artist-track-peaks" || metric === "artist-album-peaks") && kind !== "artist") {
    throw new RangeError("As estatísticas de posições por artista só se aplicam a artistas.");
  }
  if ((metric === "album-certifications" && kind !== "album") || (metric === "track-certifications" && kind !== "track")) {
    throw new RangeError("A estatística de certificações não se aplica a esta categoria.");
  }
  if (metric === "artist-certifications" && kind !== "artist") throw new RangeError("A estatística de certificados só se aplica a artistas.");
  if (metric === "artist-weekly-dominance" && kind !== "artist") {
    throw new RangeError("A estatística de artistas dominantes só se aplica a artistas.");
  }
  const needsTopThreshold = metric === "album-track-peaks" || metric === "artist-track-peaks" || metric === "artist-album-peaks";
  if (needsTopThreshold && (!Number.isInteger(topThreshold) || topThreshold < 1 || topThreshold > maxPositions)) {
    throw new RangeError(`top precisa estar entre 1 e ${maxPositions}.`);
  }
  const albumNameByTrack = new Map<number, string>();
  if (kind === "track") {
    if (context) {
      const albumRows = await database.select({ trackId: scrobble.trackId, name: album.title, plays: count() })
        .from(scrobble).innerJoin(album, eq(scrobble.albumId, album.id))
        .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt),
          gte(scrobble.playedAt, context.firstPeriodStart), lt(scrobble.playedAt, context.throughAt)))
        .groupBy(scrobble.trackId, album.id, album.title);
      albumRows.sort((left, right) => right.plays - left.plays || left.name.localeCompare(right.name));
      for (const row of albumRows) if (!albumNameByTrack.has(row.trackId)) albumNameByTrack.set(row.trackId, row.name);
    }
  }
  const qualifyingTracksByAlbum = kind === "album" && context
    ? await getAlbumTrackCounts(profileId, context, topThreshold)
    : new Map<number, number>();
  const artistTrackItems = kind === "artist" && context
    ? await getArtistPeakItems(context, "track", topThreshold)
    : new Map<number, Set<number>>();
  const artistAlbumItems = kind === "artist" && context
    ? await getArtistPeakItems(context, "album", topThreshold)
    : new Map<number, Set<number>>();
  const artistCertificationCounts = kind === "artist"
    ? await getArtistCertificationCounts(profileId, certificationRules)
    : new Map<number, { gold: number; platinum: number; diamond: number; total: number }>();
  const records: StatisticsRecord[] = catalogItems.map((item) => {
    const firstChartPoint = item.history[0] ?? null;
    const selectedDebutWeek = kind === "album" ? albumDebutWeeks.get(item.id) : undefined;
    const debutPoint = selectedDebutWeek === undefined
      ? firstChartPoint
      : item.history.find((point) => point.weekNumber === selectedDebutWeek) ?? firstChartPoint;
    return {
      item,
      weeksAtNumberOne: item.history.filter((point) => point.position === 1).length,
      firstWeek: debutPoint?.weekNumber ?? null,
      albumName: item.kind === "track" ? albumNameByTrack.get(item.id) ?? null : null,
      ...getPeakWeek(item.history),
      previousWeeklyPlays: null,
      weeklyPlayChange: 0,
      previousPosition: null,
      currentWeekPosition: null,
      weeklyPositionGain: 0,
      debutPosition: debutPoint?.position ?? null,
      debutPlays: debutPoint?.plays ?? 0,
      debutWeek: debutPoint?.weekNumber ?? null,
      weeklyAlbumCount: 0,
      weeklyTrackCount: 0,
      weeklyChartEntryCount: 0,
      ...getLongestStreak(item.history.map((point) => point.weekNumber)),
      qualifyingTracks: kind === "artist" ? artistTrackItems.get(item.id)?.size ?? 0 : qualifyingTracksByAlbum.get(item.id) ?? 0,
      qualifyingAlbums: artistAlbumItems.get(item.id)?.size ?? 0,
      goldCertifications: artistCertificationCounts.get(item.id)?.gold ?? 0,
      platinumCertifications: artistCertificationCounts.get(item.id)?.platinum ?? 0,
      diamondCertifications: artistCertificationCounts.get(item.id)?.diamond ?? 0,
      totalCertifications: artistCertificationCounts.get(item.id)?.total ?? 0,
    };
  });
  const weeklyPlayRecords = records.flatMap((record) => record.item.history
    .map((point, index, history) => {
      const previous = history[index - 1]?.weekNumber === point.weekNumber - 1 ? history[index - 1] : null;
      return {
        ...record,
        peakWeeklyPlays: point.plays,
        peakWeeklySales: point.sales,
        peakPlayWeek: point.weekNumber,
        previousWeeklyPlays: previous?.plays ?? null,
        weeklyPlayChange: previous ? point.plays - previous.plays : 0,
        previousPosition: previous?.position ?? null,
        currentWeekPosition: point.position,
        weeklyPositionGain: previous ? previous.position - point.position : 0,
      };
    }))
    .filter((record) => record.peakWeeklyPlays > 0);
  const weeklyPlayGrowthRecords = weeklyPlayRecords.filter((record) =>
    record.previousWeeklyPlays !== null && record.weeklyPlayChange > 0);
  const weeklyPositionGainRecords = weeklyPlayRecords.filter((record) =>
    record.previousPosition !== null && record.weeklyPositionGain > 0);
  const debutRecords = records.filter((record) => record.debutPosition !== null);
  const artistWeeklyDominanceRecords = kind === "artist" && context
    ? await getArtistWeeklyDominanceRecords(context, records)
    : [];
  const leaders = {
    sales: bestRecord(records, "sales"),
    "number-one-weeks": bestRecord(records, "number-one-weeks"),
    "chart-weeks": bestRecord(records, "chart-weeks"),
    "consecutive-weeks": bestRecord(records, "consecutive-weeks"),
    "weekly-plays": bestRecord(weeklyPlayRecords, "weekly-plays"),
    "weekly-plays-growth": bestRecord(weeklyPlayGrowthRecords, "weekly-plays-growth"),
    "weekly-position-gains": bestRecord(weeklyPositionGainRecords, "weekly-position-gains"),
    "best-debuts": bestRecord(debutRecords, "best-debuts"),
    "artist-weekly-dominance": kind === "artist" ? bestRecord(artistWeeklyDominanceRecords, "artist-weekly-dominance") : null,
    "album-track-peaks": kind === "album" ? bestRecord(records, "album-track-peaks") : null,
    "artist-track-peaks": kind === "artist" ? bestRecord(records, "artist-track-peaks") : null,
    "artist-album-peaks": kind === "artist" ? bestRecord(records, "artist-album-peaks") : null,
    "album-certifications": kind === "album" ? bestRecord(records.filter((record) => record.item.sales >= certificationThresholds.gold), "album-certifications") : null,
    "track-certifications": kind === "track" ? bestRecord(records.filter((record) => record.item.sales >= certificationThresholds.gold), "track-certifications") : null,
    "artist-certifications": kind === "artist" ? bestRecord(records, "artist-certifications") : null,
  };

  const certificationMetric = metric === "album-certifications" || metric === "track-certifications";
  const metricRecords = metric === "weekly-plays" ? weeklyPlayRecords
    : metric === "weekly-plays-growth" ? weeklyPlayGrowthRecords
      : metric === "weekly-position-gains" ? weeklyPositionGainRecords
        : metric === "best-debuts" ? debutRecords
          : metric === "artist-weekly-dominance" ? artistWeeklyDominanceRecords : records;
  const rankedItems = metric ? [...metricRecords]
    .filter((record) => !certificationMetric || record.item.sales >= certificationThresholds.gold)
    .sort((left, right) => compareByMetric(left, right, metric)) : [];
  const totalPages = Math.max(1, Math.ceil(rankedItems.length / PAGE_SIZE));
  const boundedPage = Math.min(page, totalPages);
  const start = (boundedPage - 1) * PAGE_SIZE;
  return {
    kind,
    metric,
    page: boundedPage,
    pageSize: PAGE_SIZE,
    totalItems: rankedItems.length,
    totalPages,
    topThreshold,
    maxPositions,
    certificationThresholds,
    leaders,
    items: rankedItems.slice(start, start + PAGE_SIZE).map((record) => ({ ...record, item: { ...record.item, history: [] } })),
  };
}

function bestRecord(records: StatisticsRecord[], metric: StatisticsMetric): StatisticsRecord | null {
  return [...records].sort((left, right) => compareByMetric(left, right, metric))[0] ?? null;
}

function compareByMetric(left: StatisticsRecord, right: StatisticsRecord, metric: StatisticsMetric): number {
  const value = (record: StatisticsRecord) => metric === "sales" ? record.item.sales
    : metric === "number-one-weeks" ? record.weeksAtNumberOne
      : metric === "chart-weeks" ? record.item.weeksOnChart
        : metric === "consecutive-weeks" ? record.longestStreak
          : metric === "weekly-plays" ? record.peakWeeklyPlays
            : metric === "weekly-plays-growth" ? record.weeklyPlayChange
              : metric === "weekly-position-gains" ? record.weeklyPositionGain
                : metric === "best-debuts" ? record.debutPosition ?? Number.MAX_SAFE_INTEGER
                  : metric === "artist-weekly-dominance" ? record.weeklyChartEntryCount
          : metric === "album-track-peaks" ? record.qualifyingTracks
            : metric === "artist-track-peaks" ? record.qualifyingTracks
          : metric === "artist-album-peaks" ? record.qualifyingAlbums
            : metric === "artist-certifications" ? record.totalCertifications : record.item.sales;
  if (metric === "best-debuts") {
    return value(left) - value(right) || right.debutPlays - left.debutPlays
      || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id;
  }
  if (metric === "weekly-plays-growth") {
    return value(right) - value(left) || right.peakWeeklyPlays - left.peakWeeklyPlays
      || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id
      || (left.peakPlayWeek ?? 0) - (right.peakPlayWeek ?? 0);
  }
  if (metric === "weekly-position-gains") {
    return value(right) - value(left) || (left.currentWeekPosition ?? 0) - (right.currentWeekPosition ?? 0)
      || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id
      || (left.peakPlayWeek ?? 0) - (right.peakPlayWeek ?? 0);
  }
  if (metric === "artist-weekly-dominance") {
    return value(right) - value(left) || right.weeklyTrackCount - left.weeklyTrackCount
      || right.weeklyAlbumCount - left.weeklyAlbumCount || left.item.name.localeCompare(right.item.name)
      || left.item.id - right.item.id || (left.peakPlayWeek ?? 0) - (right.peakPlayWeek ?? 0);
  }
  if (metric === "weekly-plays") {
    return value(right) - value(left) || right.peakWeeklySales - left.peakWeeklySales
      || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id
      || (left.peakPlayWeek ?? 0) - (right.peakPlayWeek ?? 0);
  }
  return value(right) - value(left) || right.item.sales - left.item.sales || right.item.plays - left.item.plays
    || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id;
}

function getPeakWeek(history: CatalogItem["history"]): Pick<StatisticsRecord, "peakWeeklyPlays" | "peakWeeklySales" | "peakPlayWeek"> {
  const peak = history.reduce<(typeof history)[number] | null>((current, point) =>
    current === null || point.plays > current.plays ? point : current, null);
  return {
    peakWeeklyPlays: peak?.plays ?? 0,
    peakWeeklySales: peak?.sales ?? 0,
    peakPlayWeek: peak?.weekNumber ?? null,
  };
}

async function getArtistWeeklyDominanceRecords(context: ChartContext, records: StatisticsRecord[]): Promise<StatisticsRecord[]> {
  const [albumRows, trackRows] = await Promise.all([
    getChartRows(context.chartSetId, context.throughAt, "album"),
    getChartRows(context.chartSetId, context.throughAt, "track"),
  ]);
  const countsByWeek = new Map<number, Map<number, { albums: number; tracks: number }>>();
  const addEntries = (rows: CatalogChartRow[], category: "albums" | "tracks") => {
    for (const row of rows) {
      const artists = countsByWeek.get(row.weekNumber) ?? new Map<number, { albums: number; tracks: number }>();
      const counts = artists.get(row.artistId) ?? { albums: 0, tracks: 0 };
      counts[category] += 1;
      artists.set(row.artistId, counts);
      countsByWeek.set(row.weekNumber, artists);
    }
  };
  addEntries(albumRows, "albums");
  addEntries(trackRows, "tracks");

  const recordsByArtist = new Map(records.map((record) => [record.item.id, record]));
  return [...countsByWeek].flatMap(([weekNumber, artists]) => [...artists].flatMap(([artistId, counts]) => {
    const record = recordsByArtist.get(artistId);
    if (!record) return [];
    const total = counts.albums + counts.tracks;
    return [{
      ...record,
      peakWeeklyPlays: total,
      peakWeeklySales: 0,
      peakPlayWeek: weekNumber,
      weeklyAlbumCount: counts.albums,
      weeklyTrackCount: counts.tracks,
      weeklyChartEntryCount: total,
    }];
  }));
}

async function getArtistCertificationCounts(profileId: number, thresholds: CertificationThresholdsByKind) {
  const [albums, tracks, albumArtists, trackArtists] = await Promise.all([
    getCatalogItems(profileId, "album"),
    getCatalogItems(profileId, "track"),
    database.select({ id: album.id, artistId: album.primaryArtistId }).from(album),
    database.select({ id: track.id, artistId: track.primaryArtistId }).from(track),
  ]);
  const counts = new Map<number, { gold: number; platinum: number; diamond: number; total: number }>();
  const add = (artistId: number, sales: number, kind: "album" | "track") => {
    const certificate = certificationForSales(sales, thresholds[kind]);
    if (!certificate) return;
    const count = counts.get(artistId) ?? { gold: 0, platinum: 0, diamond: 0, total: 0 };
    count[certificate.tier] += 1;
    count.total += 1;
    counts.set(artistId, count);
  };
  const albumSales = new Map(albums.map((item) => [item.id, item.sales]));
  const trackSales = new Map(tracks.map((item) => [item.id, item.sales]));
  for (const item of albumArtists) add(item.artistId, albumSales.get(item.id) ?? 0, "album");
  for (const item of trackArtists) add(item.artistId, trackSales.get(item.id) ?? 0, "track");
  return counts;
}

function getLongestStreak(weekNumbers: number[]): Pick<StatisticsRecord, "longestStreak" | "streakStartWeek" | "streakEndWeek"> {
  const weeks = [...new Set(weekNumbers)].sort((left, right) => left - right);
  let longestStreak = 0;
  let streakStartWeek: number | null = null;
  let streakEndWeek: number | null = null;
  let currentStart = 0;
  let currentLength = 0;
  let previousWeek: number | null = null;

  for (const week of weeks) {
    if (previousWeek !== null && week === previousWeek + 1) {
      currentLength += 1;
    } else {
      currentStart = week;
      currentLength = 1;
    }
    if (currentLength > longestStreak) {
      longestStreak = currentLength;
      streakStartWeek = currentStart;
      streakEndWeek = week;
    }
    previousWeek = week;
  }

  return { longestStreak, streakStartWeek, streakEndWeek };
}

async function getAlbumTrackCounts(
  profileId: number,
  context: ChartContext,
  topThreshold: number,
): Promise<Map<number, number>> {
  const qualifyingRows = await database.select({ trackId: chartEntry.trackId })
    .from(chartEntry)
    .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
    .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
    .where(and(eq(chartPeriod.chartSetId, context.chartSetId), eq(chartEdition.kind, "track"),
      ne(chartEdition.status, "superseded"), lte(chartPeriod.endsAt, context.throughAt),
      lte(chartEntry.position, topThreshold), isNotNull(chartEntry.trackId)));
  const qualifyingTrackIds = new Set(qualifyingRows.flatMap((row) => row.trackId === null ? [] : [row.trackId]));
  if (qualifyingTrackIds.size === 0) return new Map();

  const albumTracks = await database.select({ albumId: scrobble.albumId, trackId: scrobble.trackId })
    .from(scrobble)
    .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt), isNotNull(scrobble.albumId),
      gte(scrobble.playedAt, context.firstPeriodStart), lt(scrobble.playedAt, context.throughAt)));
  const tracksByAlbum = new Map<number, Set<number>>();
  for (const row of albumTracks) {
    if (row.albumId === null || !qualifyingTrackIds.has(row.trackId)) continue;
    const trackIds = tracksByAlbum.get(row.albumId) ?? new Set<number>();
    trackIds.add(row.trackId);
    tracksByAlbum.set(row.albumId, trackIds);
  }
  return new Map([...tracksByAlbum].map(([albumId, trackIds]) => [albumId, trackIds.size]));
}

async function getArtistPeakItems(
  context: ChartContext,
  kind: "album" | "track",
  topThreshold: number,
): Promise<Map<number, Set<number>>> {
  const conditions = and(eq(chartPeriod.chartSetId, context.chartSetId), eq(chartEdition.kind, kind),
    ne(chartEdition.status, "superseded"), lte(chartPeriod.endsAt, context.throughAt),
    lte(chartEntry.position, topThreshold));
  const rows = kind === "track"
    ? await database.select({ artistId: track.primaryArtistId, itemId: chartEntry.trackId })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
      .innerJoin(track, eq(chartEntry.trackId, track.id))
      .where(and(conditions, isNotNull(chartEntry.trackId)))
    : await database.select({ artistId: album.primaryArtistId, itemId: chartEntry.albumId })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
      .innerJoin(album, eq(chartEntry.albumId, album.id))
      .where(and(conditions, isNotNull(chartEntry.albumId)));

  const itemsByArtist = new Map<number, Set<number>>();
  for (const row of rows) {
    if (row.artistId === null || row.itemId === null) continue;
    const itemIds = itemsByArtist.get(row.artistId) ?? new Set<number>();
    itemIds.add(row.itemId);
    itemsByArtist.set(row.artistId, itemIds);
  }
  return itemsByArtist;
}

export async function getRelatedCatalogItems(
  profileId: number,
  parentKind: ChartKind,
  parentId: number,
  relatedKind: ChartKind,
): Promise<CatalogItem[]> {
  const items = await getCatalogItems(profileId, relatedKind);
  if (parentKind === "album" && relatedKind === "track") {
    const context = await getChartContext(profileId);
    if (!context) return [];
    const playsByTrack = await database.select({ itemId: scrobble.trackId, plays: count() })
      .from(scrobble)
      .where(and(eq(scrobble.profileId, profileId), eq(scrobble.albumId, parentId), isNull(scrobble.removedAt),
        gte(scrobble.playedAt, context.firstPeriodStart), lt(scrobble.playedAt, context.scrobbleThroughAt)))
      .groupBy(scrobble.trackId);
    const itemPlays = new Map(playsByTrack.flatMap((row) => row.itemId === null ? [] : [[row.itemId, row.plays] as const]));
    return items.filter((item) => itemPlays.has(item.id))
      .map((item) => ({ ...item, playsOnParent: itemPlays.get(item.id) ?? 0 }))
      .sort((left, right) => (right.playsOnParent ?? 0) - (left.playsOnParent ?? 0) || left.name.localeCompare(right.name));
  }

  if (parentKind === "track" && relatedKind === "album") {
    const context = await getChartContext(profileId);
    if (!context) return [];
    const playsByAlbum = await database.select({ itemId: scrobble.albumId, plays: count() })
      .from(scrobble)
      .where(and(eq(scrobble.profileId, profileId), eq(scrobble.trackId, parentId), isNull(scrobble.removedAt),
        isNotNull(scrobble.albumId), gte(scrobble.playedAt, context.firstPeriodStart), lt(scrobble.playedAt, context.scrobbleThroughAt)))
      .groupBy(scrobble.albumId);
    const itemPlays = new Map(playsByAlbum.flatMap((row) => row.itemId === null ? [] : [[row.itemId, row.plays] as const]));
    return items.filter((item) => itemPlays.has(item.id))
      .map((item) => ({ ...item, playsOnParent: itemPlays.get(item.id) ?? 0 }))
      .sort((left, right) => (right.playsOnParent ?? 0) - (left.playsOnParent ?? 0) || left.name.localeCompare(right.name));
  }

  if (parentKind === "artist" && (relatedKind === "album" || relatedKind === "track")) {
    const rows = relatedKind === "album"
      ? await database.select({ id: album.id }).from(album).where(eq(album.primaryArtistId, parentId))
      : await database.select({ id: track.id }).from(track).where(eq(track.primaryArtistId, parentId));
    const idSet = new Set(rows.map((row) => row.id));
    return items.filter((item) => idSet.has(item.id))
      .sort((left, right) => right.plays - left.plays || left.name.localeCompare(right.name));
  }

  return [];
}

export async function deleteCatalogItemFromArtist(
  artistId: number,
  kind: "album" | "track",
  itemId: number,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    if (kind === "track") {
      const [item] = await transaction.select({ id: track.id })
        .from(track)
        .where(and(eq(track.id, itemId), eq(track.primaryArtistId, artistId)))
        .limit(1);
      if (!item) return false;

      await transaction.delete(chartEntry).where(eq(chartEntry.trackId, itemId));
      await transaction.delete(scrobble).where(eq(scrobble.trackId, itemId));
      await transaction.delete(imageOverride).where(eq(imageOverride.trackId, itemId));
      await transaction.delete(imageLookup).where(eq(imageLookup.trackId, itemId));
      await transaction.delete(track).where(eq(track.id, itemId));
      return true;
    }

    const [item] = await transaction.select({ id: album.id })
      .from(album)
      .where(and(eq(album.id, itemId), eq(album.primaryArtistId, artistId)))
      .limit(1);
    if (!item) return false;

    await transaction.delete(chartEntry).where(eq(chartEntry.albumId, itemId));
    await transaction.update(scrobble).set({ albumId: null }).where(eq(scrobble.albumId, itemId));
    await transaction.delete(imageOverride).where(eq(imageOverride.albumId, itemId));
    await transaction.delete(imageLookup).where(eq(imageLookup.albumId, itemId));
    await transaction.delete(album).where(eq(album.id, itemId));
    return true;
  });
}

export async function saveCatalogItemImage(
  profileId: number,
  kind: ChartKind,
  itemId: number,
  imageUrl: string,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const item = kind === "artist"
      ? await transaction.select({ id: artist.id }).from(artist).where(eq(artist.id, itemId)).limit(1)
      : kind === "album"
        ? await transaction.select({ id: album.id }).from(album).where(eq(album.id, itemId)).limit(1)
        : await transaction.select({ id: track.id }).from(track).where(eq(track.id, itemId)).limit(1);
    if (!item[0]) return false;

    const providerKey = `custom:${kind}:${itemId}:${createHash("sha256").update(imageUrl).digest("hex")}`;
    const [image] = await transaction.insert(imageAsset)
      .values({
        provider: "user_upload",
        providerKey,
        imageUrl,
        thumbnailUrl: imageUrl,
        credit: "Personalizada",
      })
      .onConflictDoUpdate({
        target: [imageAsset.provider, imageAsset.providerKey],
        set: {
          imageUrl,
          thumbnailUrl: imageUrl,
          sourcePageUrl: null,
          credit: "Personalizada",
        },
      })
      .returning({ id: imageAsset.id });

    const overrideValues = {
      profileId,
      imageAssetId: image.id,
      updatedAt: new Date(),
    };

    if (kind === "artist") {
      await transaction.insert(imageOverride)
        .values({ ...overrideValues, artistId: itemId })
        .onConflictDoUpdate({
          target: [imageOverride.profileId, imageOverride.artistId],
          targetWhere: isNotNull(imageOverride.artistId),
          set: { imageAssetId: image.id, updatedAt: overrideValues.updatedAt },
        });
    } else if (kind === "album") {
      await transaction.insert(imageOverride)
        .values({ ...overrideValues, albumId: itemId })
        .onConflictDoUpdate({
          target: [imageOverride.profileId, imageOverride.albumId],
          targetWhere: isNotNull(imageOverride.albumId),
          set: { imageAssetId: image.id, updatedAt: overrideValues.updatedAt },
        });
    } else {
      await transaction.insert(imageOverride)
        .values({ ...overrideValues, trackId: itemId })
        .onConflictDoUpdate({
          target: [imageOverride.profileId, imageOverride.trackId],
          targetWhere: isNotNull(imageOverride.trackId),
          set: { imageAssetId: image.id, updatedAt: overrideValues.updatedAt },
        });
    }

    return true;
  });
}

export async function saveYearEndBannerImage(
  profileId: number,
  year: number,
  imageUrl: string | null,
): Promise<void> {
  await database.transaction(async (transaction) => {
    if (imageUrl === null) {
      await transaction.delete(yearEndImageOverride)
        .where(and(eq(yearEndImageOverride.profileId, profileId), eq(yearEndImageOverride.year, year)));
      return;
    }

    const providerKey = `custom:yec:${profileId}:${year}:${createHash("sha256").update(imageUrl).digest("hex")}`;
    const [image] = await transaction.insert(imageAsset)
      .values({
        provider: "user_upload",
        providerKey,
        imageUrl,
        thumbnailUrl: imageUrl,
        credit: "Banner Year-End personalizado",
      })
      .onConflictDoUpdate({
        target: [imageAsset.provider, imageAsset.providerKey],
        set: {
          imageUrl,
          thumbnailUrl: imageUrl,
          sourcePageUrl: null,
          credit: "Banner Year-End personalizado",
        },
      })
      .returning({ id: imageAsset.id });

    await transaction.insert(yearEndImageOverride)
      .values({ profileId, year, imageAssetId: image.id, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [yearEndImageOverride.profileId, yearEndImageOverride.year],
        set: { imageAssetId: image.id, updatedAt: new Date() },
      });
  });
}

export async function getItemHistory(
  profileId: number,
  kind: ChartKind,
  itemId: number,
): Promise<CatalogHistoryPoint[]> {
  const context = await getChartContext(profileId);
  if (!context) return [];
  const rows = await getChartRows(context.chartSetId, context.throughAt, kind, itemId);
  return rows.map((row) => {
    const points = kind === "artist" ? 0 : pointsForPosition(row.position);
    const sales = kind === "artist" ? 0 : weeklySales(kind, row.position, row.plays, context.salesWeights);
    return { ...row, points, sales };
  });
}

export async function getItemYearEndHistory(
  profileId: number,
  kind: ChartKind,
  itemId: number,
): Promise<CatalogYearEndPoint[]> {
  const [set] = await database.select({ timezone: chartSet.timezone })
    .from(chartSet)
    .where(and(eq(chartSet.profileId, profileId), eq(chartSet.name, "Sonora")));
  if (!set) return [];

  const rows = await database.execute<{ year: number; position: number; plays: number }>(sql`
    WITH yearly_totals AS (
      SELECT extract(year FROM s.played_at AT TIME ZONE ${set.timezone})::int AS year,
        CASE
          WHEN ${kind} = 'artist' THEN a.id
          WHEN ${kind} = 'album' THEN al.id
          ELSE t.id
        END AS item_id,
        CASE
          WHEN ${kind} = 'artist' THEN a.name
          WHEN ${kind} = 'album' THEN al.title
          ELSE t.title
        END AS name,
        count(*)::int AS plays
      FROM scrobble s
      JOIN track t ON t.id = s.track_id
      JOIN artist a ON a.id = t.primary_artist_id
      LEFT JOIN album al ON al.id = s.album_id
      WHERE s.profile_id = ${profileId} AND s.removed_at IS NULL
        AND (${kind} <> 'album' OR al.id IS NOT NULL)
      GROUP BY 1, 2, 3
    ), ranked AS (
      SELECT yearly_totals.*,
        row_number() OVER (PARTITION BY year ORDER BY plays DESC, name ASC, item_id ASC)::int AS position
      FROM yearly_totals
    )
    SELECT year, position, plays
    FROM ranked
    WHERE item_id = ${itemId} AND position <= 100
      AND year < extract(year FROM now() AT TIME ZONE ${set.timezone})::int
    ORDER BY year
  `);
  return rows.rows.map((row) => ({
    year: Number(row.year),
    position: Number(row.position),
    plays: Number(row.plays),
  }));
}

async function getCatalogItems(profileId: number, kind: ChartKind): Promise<CatalogItem[]> {
  const context = await getChartContext(profileId);
  if (!context) return [];

  const entities = await getEntities(profileId, kind);
  const playsByItem = await getPlayTotals(profileId, kind, context.firstPeriodStart, context.scrobbleThroughAt);
  const ownRows = await getChartRows(context.chartSetId, context.throughAt, kind);
  const historyByItem = groupHistory(ownRows, kind, context.salesWeights);

  let artistPoints = new Map<number, number>();
  let artistSales = new Map<number, number>();
  let artistWeeklySales = new Map<number, Map<number, number>>();
  if (kind === "artist") {
    const [albumRows, trackRows, albumPlayTotals] = await Promise.all([
      getChartRows(context.chartSetId, context.throughAt, "album"),
      getChartRows(context.chartSetId, context.throughAt, "track"),
      getArtistAlbumPlayTotals(profileId, context.firstPeriodStart, context.scrobbleThroughAt),
    ]);
    artistPoints = sumArtistPoints(albumRows, trackRows);
    artistSales = sumArtistSales(albumRows, trackRows, playsByItem, albumPlayTotals, context.salesWeights);
    artistWeeklySales = sumArtistWeeklySales(albumRows, trackRows, context.salesWeights);
  }

  const items = entities.map((entity) => {
    const history = historyByItem.get(entity.id) ?? [];
    const itemHistory = kind === "artist"
      ? history.map((point) => ({ ...point, sales: artistWeeklySales.get(entity.id)?.get(point.weekNumber) ?? 0 }))
      : history;
    const plays = playsByItem.get(entity.id) ?? 0;
    const points = kind === "artist" ? artistPoints.get(entity.id) ?? 0
      : history.reduce((sum, point) => sum + point.points, 0);
    const sales = kind === "artist" ? artistSales.get(entity.id) ?? 0
      : plays * context.salesWeights[kind].plays + points * context.salesWeights[kind].points;
    return {
      ...entity,
      kind,
      plays,
      points,
      sales,
      peak: itemHistory.length === 0 ? null : Math.min(...itemHistory.map((point) => point.position)),
      weeksOnChart: itemHistory.length,
      currentPosition: itemHistory.at(-1)?.weekNumber === context.latestWeekNumber ? itemHistory.at(-1)?.position ?? null : null,
      history: itemHistory,
      overallRank: 0,
    } satisfies CatalogItem;
  });

  const rankedItems = sortCatalogItems(items, "points");
  return rankedItems.map((item, index) => ({ ...item, overallRank: index + 1 }));
}

interface ChartContext {
  chartSetId: number;
  firstPeriodStart: Date;
  throughAt: Date;
  scrobbleThroughAt: Date;
  latestWeekNumber: number;
  positionLimits: ChartPositionLimits;
  salesWeights: SalesWeights;
  certificationThresholds: CertificationThresholdsByKind;
}

async function getChartContext(profileId: number): Promise<ChartContext | null> {
  const [set] = await database.select({
    id: chartSet.id,
    firstPeriodStart: chartSet.firstPeriodStart,
    positionLimits: chartSet.positionLimits,
    salesWeights: chartSet.salesWeights,
    certificationThresholds: chartSet.certificationThresholds,
  })
    .from(chartSet).where(eq(chartSet.profileId, profileId));
  if (!set) return null;

  const [period] = await database.select({ endsAt: chartPeriod.endsAt, weekNumber: chartPeriod.weekNumber })
    .from(chartPeriod)
    .where(and(eq(chartPeriod.chartSetId, set.id), lte(chartPeriod.endsAt, new Date())))
    .orderBy(desc(chartPeriod.weekNumber))
    .limit(1);
  if (!period) return null;

  return {
    chartSetId: set.id,
    firstPeriodStart: set.firstPeriodStart,
    throughAt: period.endsAt,
    scrobbleThroughAt: new Date(),
    latestWeekNumber: period.weekNumber,
    positionLimits: set.positionLimits,
    salesWeights: set.salesWeights,
    certificationThresholds: set.certificationThresholds,
  };
}

interface CatalogEntity {
  id: number;
  artistId: number | null;
  name: string;
  artistName: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  imageHref: string | null;
  imageCredit: string | null;
}

async function getEntities(profileId: number, kind: ChartKind): Promise<CatalogEntity[]> {
  const defaultImage = aliasedTable(imageAsset, "catalog_default_image");
  const overrideImage = aliasedTable(imageAsset, "catalog_override_image");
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
    const rows = await database.select({ id: artist.id, artistId: artist.id, name: artist.name, artistName: artist.name, ...imageFields })
      .from(artist)
      .leftJoin(imageOverride, and(eq(imageOverride.artistId, artist.id), eq(imageOverride.profileId, profileId)))
      .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
      .leftJoin(defaultImage, eq(artist.defaultImageAssetId, defaultImage.id))
      .where(isNull(artist.mergedIntoId));
    return rows.map((row) => normalizeEntityImages(row));
  }

  const rows = kind === "album"
    ? await database.select({ id: album.id, artistId: artist.id, name: album.title, artistName: artist.name, ...imageFields })
      .from(album).innerJoin(artist, eq(album.primaryArtistId, artist.id))
      .leftJoin(imageOverride, and(eq(imageOverride.albumId, album.id), eq(imageOverride.profileId, profileId)))
      .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
      .leftJoin(defaultImage, eq(album.defaultImageAssetId, defaultImage.id))
      .where(isNull(album.mergedIntoId))
    : await database.select({ id: track.id, artistId: artist.id, name: track.title, artistName: artist.name, ...imageFields })
      .from(track).innerJoin(artist, eq(track.primaryArtistId, artist.id))
      .leftJoin(imageOverride, and(eq(imageOverride.trackId, track.id), eq(imageOverride.profileId, profileId)))
      .leftJoin(overrideImage, eq(imageOverride.imageAssetId, overrideImage.id))
      .leftJoin(defaultImage, eq(track.defaultImageAssetId, defaultImage.id))
      .where(isNull(track.mergedIntoId));
  return rows.map((row) => normalizeEntityImages(row));
}

function normalizeEntityImages(row: {
  id: number;
  artistId: number;
  name: string;
  artistName: string | null;
  defaultUrl: string | null;
  defaultThumbnail: string | null;
  defaultHref: string | null;
  defaultCredit: string | null;
  overrideUrl: string | null;
  overrideThumbnail: string | null;
  overrideHref: string | null;
  overrideCredit: string | null;
}): CatalogEntity {
  return {
    id: row.id,
    artistId: row.artistId,
    name: row.name,
    artistName: row.artistName,
    imageUrl: row.overrideUrl ?? row.defaultUrl,
    thumbnailUrl: row.overrideThumbnail ?? row.defaultThumbnail,
    imageHref: row.overrideHref ?? row.defaultHref,
    imageCredit: row.overrideCredit ?? row.defaultCredit,
  };
}

async function getPlayTotals(
  profileId: number,
  kind: ChartKind,
  firstPeriodStart: Date,
  throughAt: Date,
): Promise<Map<number, number>> {
  const whereConditions = and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt),
    gte(scrobble.playedAt, firstPeriodStart), lt(scrobble.playedAt, throughAt));
  const rows = kind === "artist"
    ? await database.select({ itemId: track.primaryArtistId, plays: count() })
      .from(scrobble).innerJoin(track, eq(scrobble.trackId, track.id))
      .where(whereConditions).groupBy(track.primaryArtistId)
    : kind === "album"
      ? await database.select({ itemId: scrobble.albumId, plays: count() })
        .from(scrobble).where(and(whereConditions, isNotNull(scrobble.albumId))).groupBy(scrobble.albumId)
      : await database.select({ itemId: scrobble.trackId, plays: count() })
        .from(scrobble).where(whereConditions).groupBy(scrobble.trackId);
  return new Map(rows.flatMap((row) => row.itemId === null ? [] : [[row.itemId, row.plays] as const]));
}

async function getArtistAlbumPlayTotals(profileId: number, firstPeriodStart: Date, throughAt: Date): Promise<Map<number, number>> {
  const rows = await database.select({ artistId: album.primaryArtistId, plays: count() })
    .from(scrobble).innerJoin(album, eq(scrobble.albumId, album.id))
    .where(and(eq(scrobble.profileId, profileId), isNull(scrobble.removedAt),
      gte(scrobble.playedAt, firstPeriodStart), lt(scrobble.playedAt, throughAt)))
    .groupBy(album.primaryArtistId);
  return new Map(rows.map((row) => [row.artistId, row.plays]));
}

interface CatalogChartRow {
  itemId: number;
  artistId: number;
  weekNumber: number;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  position: number;
  plays: number;
}

async function getChartRows(
  chartSetId: number,
  throughAt: Date,
  kind: ChartKind,
  onlyItemId?: number,
): Promise<CatalogChartRow[]> {
  const conditions = [eq(chartPeriod.chartSetId, chartSetId), eq(chartEdition.kind, kind),
    ne(chartEdition.status, "superseded"), lte(chartPeriod.endsAt, throughAt)];
  if (onlyItemId !== undefined) {
    conditions.push(kind === "artist" ? eq(chartEntry.artistId, onlyItemId)
      : kind === "album" ? eq(chartEntry.albumId, onlyItemId) : eq(chartEntry.trackId, onlyItemId));
  }

  const rows = kind === "artist"
    ? await database.select({
        itemId: chartEntry.artistId,
        artistId: chartEntry.artistId,
        position: chartEntry.position,
        plays: chartEntry.plays,
        weekNumber: chartPeriod.weekNumber,
        startsAt: chartPeriod.startsAt,
        endsAt: chartPeriod.endsAt,
        timezone: chartSet.timezone,
      })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
      .innerJoin(chartSet, eq(chartPeriod.chartSetId, chartSet.id))
      .where(and(...conditions, isNotNull(chartEntry.artistId)))
      .orderBy(asc(chartPeriod.weekNumber))
    : kind === "album"
      ? await database.select({
          itemId: chartEntry.albumId,
          artistId: album.primaryArtistId,
          position: chartEntry.position,
          plays: chartEntry.plays,
          weekNumber: chartPeriod.weekNumber,
          startsAt: chartPeriod.startsAt,
          endsAt: chartPeriod.endsAt,
          timezone: chartSet.timezone,
        })
        .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
        .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
        .innerJoin(chartSet, eq(chartPeriod.chartSetId, chartSet.id))
        .innerJoin(album, eq(chartEntry.albumId, album.id))
        .where(and(...conditions, isNotNull(chartEntry.albumId)))
        .orderBy(asc(chartPeriod.weekNumber))
      : await database.select({
          itemId: chartEntry.trackId,
          artistId: track.primaryArtistId,
          position: chartEntry.position,
          plays: chartEntry.plays,
          weekNumber: chartPeriod.weekNumber,
          startsAt: chartPeriod.startsAt,
          endsAt: chartPeriod.endsAt,
          timezone: chartSet.timezone,
        })
        .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
        .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
        .innerJoin(chartSet, eq(chartPeriod.chartSetId, chartSet.id))
        .innerJoin(track, eq(chartEntry.trackId, track.id))
        .where(and(...conditions, isNotNull(chartEntry.trackId)))
        .orderBy(asc(chartPeriod.weekNumber));

  return rows.flatMap((row) => row.itemId === null || row.artistId === null
    ? []
    : [{ ...row, itemId: row.itemId, artistId: row.artistId }]);
}

function groupHistory(rows: CatalogChartRow[], kind: ChartKind, salesWeights: SalesWeights): Map<number, CatalogHistoryPoint[]> {
  const historyByItem = new Map<number, CatalogHistoryPoint[]>();
  for (const row of rows) {
    const points = kind === "artist" ? 0 : pointsForPosition(row.position);
    const sales = kind === "artist" ? 0 : weeklySales(kind, row.position, row.plays, salesWeights);
    const history = historyByItem.get(row.itemId) ?? [];
    history.push({
      weekNumber: row.weekNumber,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      timezone: row.timezone,
      position: row.position,
      plays: row.plays,
      points,
      sales,
    });
    historyByItem.set(row.itemId, history);
  }
  return historyByItem;
}

function sumArtistPoints(albumRows: CatalogChartRow[], trackRows: CatalogChartRow[]): Map<number, number> {
  const totals = new Map<number, number>();
  for (const row of albumRows) addToMap(totals, row.artistId, pointsForPosition(row.position));
  for (const row of trackRows) addToMap(totals, row.artistId, pointsForPosition(row.position));
  return totals;
}

function sumArtistSales(
  albumRows: CatalogChartRow[],
  trackRows: CatalogChartRow[],
  trackPlaysByArtist: Map<number, number>,
  albumPlaysByArtist: Map<number, number>,
  salesWeights: SalesWeights,
): Map<number, number> {
  const totals = new Map<number, number>();
  for (const [artistId, plays] of trackPlaysByArtist) addToMap(totals, artistId, plays * salesWeights.track.plays);
  for (const [artistId, plays] of albumPlaysByArtist) addToMap(totals, artistId, plays * salesWeights.album.plays);
  for (const row of albumRows) addToMap(totals, row.artistId, pointsForPosition(row.position) * salesWeights.album.points);
  for (const row of trackRows) addToMap(totals, row.artistId, pointsForPosition(row.position) * salesWeights.track.points);
  return totals;
}

function sumArtistWeeklySales(
  albumRows: CatalogChartRow[],
  trackRows: CatalogChartRow[],
  salesWeights: SalesWeights,
): Map<number, Map<number, number>> {
  const totals = new Map<number, Map<number, number>>();
  for (const row of albumRows) addWeeklyArtistSales(totals, row, weeklySales("album", row.position, row.plays, salesWeights));
  for (const row of trackRows) addWeeklyArtistSales(totals, row, weeklySales("track", row.position, row.plays, salesWeights));
  return totals;
}

function addWeeklyArtistSales(totals: Map<number, Map<number, number>>, row: CatalogChartRow, sales: number): void {
  const weeklyTotals = totals.get(row.artistId) ?? new Map<number, number>();
  addToMap(weeklyTotals, row.weekNumber, sales);
  totals.set(row.artistId, weeklyTotals);
}

function addToMap(target: Map<number, number>, key: number, value: number): void {
  target.set(key, (target.get(key) ?? 0) + value);
}
