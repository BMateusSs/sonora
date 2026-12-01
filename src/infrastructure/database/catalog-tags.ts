import { and, asc, eq, ilike, inArray, isNull, sql } from "drizzle-orm";
import type { ChartKind } from "@/domain/charts/types";
import type { RankingTieBreaker } from "@/domain/charts/settings";
import { database } from "./client";
import { recalculateChartEntries } from "./create-initial-chart";
import {
  album,
  artist,
  chartEntry,
  imageLookup,
  imageOverride,
  scrobble,
  track,
} from "./schema";

const CHART_NAME = "Sonora";
const SEARCH_LIMIT = 50;

type TagTransaction = Parameters<Parameters<typeof database.transaction>[0]>[0];

export interface CatalogTagSearchItem {
  id: number;
  name: string;
  artistName: string | null;
  plays: number;
}

export interface CatalogTagMergePreview {
  sourceIds: number[];
  targetId: number;
  affectedWeeks: number[];
}

export async function searchCatalogTags(
  profileId: number,
  kind: ChartKind,
  query: string,
): Promise<CatalogTagSearchItem[]> {
  const search = query.trim().replace(/[\\%_]/g, "\\$&");
  const searchPattern = `%${search}%`;

  if (kind === "artist") {
    const rows = await database.select({
      id: artist.id,
      name: artist.name,
      plays: sql<number>`count(${scrobble.id})::int`,
    })
      .from(artist)
      .leftJoin(track, eq(track.primaryArtistId, artist.id))
      .leftJoin(scrobble, and(
        eq(scrobble.trackId, track.id),
        eq(scrobble.profileId, profileId),
        isNull(scrobble.removedAt),
      ))
      .where(and(isNull(artist.mergedIntoId), search ? ilike(artist.name, searchPattern) : undefined))
      .groupBy(artist.id)
      .orderBy(asc(artist.name))
      .limit(SEARCH_LIMIT);
    return rows.map((row) => ({ ...row, artistName: null, plays: Number(row.plays) }));
  }

  if (kind === "album") {
    const rows = await database.select({
      id: album.id,
      name: album.title,
      artistName: artist.name,
      plays: sql<number>`count(${scrobble.id})::int`,
    })
      .from(album)
      .innerJoin(artist, eq(album.primaryArtistId, artist.id))
      .leftJoin(scrobble, and(
        eq(scrobble.albumId, album.id),
        eq(scrobble.profileId, profileId),
        isNull(scrobble.removedAt),
      ))
      .where(and(isNull(album.mergedIntoId), search ? ilike(album.title, searchPattern) : undefined))
      .groupBy(album.id, artist.name)
      .orderBy(asc(album.title), asc(album.id))
      .limit(SEARCH_LIMIT);
    return rows.map((row) => ({ ...row, plays: Number(row.plays) }));
  }

  const rows = await database.select({
    id: track.id,
    name: track.title,
    artistName: artist.name,
    plays: sql<number>`count(${scrobble.id})::int`,
  })
    .from(track)
    .innerJoin(artist, eq(track.primaryArtistId, artist.id))
    .leftJoin(scrobble, and(
      eq(scrobble.trackId, track.id),
      eq(scrobble.profileId, profileId),
      isNull(scrobble.removedAt),
    ))
    .where(and(isNull(track.mergedIntoId), search ? ilike(track.title, searchPattern) : undefined))
    .groupBy(track.id, artist.name)
    .orderBy(asc(track.title), asc(track.id))
    .limit(SEARCH_LIMIT);
  return rows.map((row) => ({ ...row, plays: Number(row.plays) }));
}

export async function renameCatalogTag(
  profileId: number,
  kind: ChartKind,
  itemId: number,
  name: string,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    await lockProfile(transaction, profileId);
    const updated = kind === "artist"
      ? await transaction.update(artist).set({ name }).where(and(eq(artist.id, itemId), isNull(artist.mergedIntoId))).returning({ id: artist.id })
      : kind === "album"
        ? await transaction.update(album).set({ title: name }).where(and(eq(album.id, itemId), isNull(album.mergedIntoId))).returning({ id: album.id })
        : await transaction.update(track).set({ title: name }).where(and(eq(track.id, itemId), isNull(track.mergedIntoId))).returning({ id: track.id });
    if (updated.length === 0) return false;

    await updateChartEntryDisplayName(transaction, kind, itemId, name);
    return true;
  });
}

export async function previewCatalogTagMerge(
  profileId: number,
  kind: ChartKind,
  sourceIds: number[],
  targetId: number,
): Promise<CatalogTagMergePreview> {
  return database.transaction(async (transaction) => {
    await lockProfile(transaction, profileId);
    return getMergePreview(transaction, profileId, kind, sourceIds, targetId);
  });
}

export async function mergeCatalogTags(
  profileId: number,
  kind: ChartKind,
  sourceIds: number[],
  targetId: number,
  canonicalName: string,
): Promise<CatalogTagMergePreview> {
  return database.transaction(async (transaction) => {
    await lockProfile(transaction, profileId);
    const preview = await getMergePreview(transaction, profileId, kind, sourceIds, targetId);
    sourceIds = preview.sourceIds;
    const chartPlans = await getChartPlans(transaction, kind, sourceIds);

    for (const sourceId of sourceIds) {
      await transferImageData(transaction, kind, sourceId, targetId);
      if (kind === "album") await transferAlbumDebutOverride(transaction, sourceId, targetId);
    }

    if (kind === "artist") {
      for (const sourceId of sourceIds) {
        await transaction.update(album).set({ primaryArtistId: targetId }).where(eq(album.primaryArtistId, sourceId));
        await transaction.update(track).set({ primaryArtistId: targetId }).where(eq(track.primaryArtistId, sourceId));
      }
    } else if (kind === "album") {
      await transaction.update(scrobble).set({ albumId: targetId }).where(inArray(scrobble.albumId, sourceIds));
    } else {
      await mergeTrackScrobbles(transaction, sourceIds, targetId);
    }

    await redirectExistingAliases(transaction, kind, sourceIds, targetId);
    const merged = kind === "artist"
      ? await transaction.update(artist).set({ mergedIntoId: targetId }).where(inArray(artist.id, sourceIds)).returning({ id: artist.id })
      : kind === "album"
        ? await transaction.update(album).set({ mergedIntoId: targetId }).where(inArray(album.id, sourceIds)).returning({ id: album.id })
        : await transaction.update(track).set({ mergedIntoId: targetId }).where(inArray(track.id, sourceIds)).returning({ id: track.id });
    if (merged.length !== sourceIds.length) throw new Error("Um ou mais itens de origem não puderam ser mesclados.");

    if (kind === "artist") {
      await transaction.update(artist).set({ name: canonicalName }).where(eq(artist.id, targetId));
    } else if (kind === "album") {
      await transaction.update(album).set({ title: canonicalName }).where(eq(album.id, targetId));
    } else {
      await transaction.update(track).set({ title: canonicalName }).where(eq(track.id, targetId));
    }

    await updateChartEntryDisplayName(transaction, kind, targetId, canonicalName);
    const recalculatedKinds: ChartKind[] = kind === "track" ? ["track", "album"] : [kind];
    for (const { chart, affectedWeeks } of chartPlans) {
      if (affectedWeeks.length === 0) continue;
      await recalculateChartEntries(
        transaction,
        chart.id,
        chart.profileId,
        chart.positionLimits,
        affectedWeeks,
        recalculatedKinds,
        chart.rankingTieBreaker,
      );
    }
    return preview;
  });
}

async function redirectExistingAliases(
  transaction: TagTransaction,
  kind: ChartKind,
  sourceIds: number[],
  targetId: number,
) {
  if (kind === "artist") {
    await transaction.update(artist).set({ mergedIntoId: targetId }).where(inArray(artist.mergedIntoId, sourceIds));
  } else if (kind === "album") {
    await transaction.update(album).set({ mergedIntoId: targetId }).where(inArray(album.mergedIntoId, sourceIds));
  } else {
    await transaction.update(track).set({ mergedIntoId: targetId }).where(inArray(track.mergedIntoId, sourceIds));
  }
}

async function getMergePreview(
  transaction: TagTransaction,
  profileId: number,
  kind: ChartKind,
  sourceIds: number[],
  targetId: number,
): Promise<CatalogTagMergePreview> {
  const uniqueSourceIds = [...new Set(sourceIds)].filter((id) => id !== targetId);
  if (uniqueSourceIds.length === 0 || !Number.isSafeInteger(targetId) || targetId < 1) {
    throw new RangeError("Selecione pelo menos uma origem e um destino diferentes.");
  }

  const allIds = [...uniqueSourceIds, targetId];
  const items = kind === "artist"
    ? await transaction.select({
        id: artist.id,
        mergedIntoId: artist.mergedIntoId,
        parentArtistId: artist.id,
      }).from(artist).where(inArray(artist.id, allIds))
    : kind === "album"
      ? await transaction.select({
          id: album.id,
          mergedIntoId: album.mergedIntoId,
          parentArtistId: album.primaryArtistId,
        }).from(album).where(inArray(album.id, allIds))
      : await transaction.select({
          id: track.id,
          mergedIntoId: track.mergedIntoId,
          parentArtistId: track.primaryArtistId,
        }).from(track).where(inArray(track.id, allIds));

  if (items.length !== allIds.length || items.some((item) => item.mergedIntoId !== null)) {
    throw new RangeError("Um item não existe mais ou já foi mesclado.");
  }
  if (kind !== "artist" && new Set(items.map((item) => item.parentArtistId)).size !== 1) {
    throw new RangeError("Só é possível mesclar álbuns ou músicas do mesmo artista. Mescle os artistas primeiro, se necessário.");
  }

  const chart = await getChartSet(transaction, profileId);
  const affectedWeeks = chart
    ? await getAffectedWeeks(transaction, profileId, chart.id, kind, uniqueSourceIds)
    : [];
  return { sourceIds: uniqueSourceIds, targetId, affectedWeeks };
}

async function getChartSet(transaction: TagTransaction, profileId: number) {
  const rows = await transaction.execute<{ id: number; position_limits: Record<ChartKind, number>; ranking_tie_breaker: RankingTieBreaker }>(sql`
    SELECT id, position_limits, ranking_tie_breaker FROM chart_set
    WHERE profile_id = ${profileId} AND name = ${CHART_NAME}
    LIMIT 1
  `);
  const row = rows.rows[0];
  return row ? {
    id: Number(row.id),
    positionLimits: row.position_limits,
    rankingTieBreaker: row.ranking_tie_breaker,
  } : null;
}

async function getChartPlans(transaction: TagTransaction, kind: ChartKind, sourceIds: number[]) {
  const rows = await transaction.execute<{
    id: number;
    profile_id: number;
    position_limits: Record<ChartKind, number>;
    ranking_tie_breaker: RankingTieBreaker;
  }>(sql`
    SELECT id, profile_id, position_limits, ranking_tie_breaker FROM chart_set
    WHERE name = ${CHART_NAME}
    ORDER BY id
    FOR UPDATE
  `);
  const plans = [];
  for (const row of rows.rows) {
    const chart = {
      id: Number(row.id),
      profileId: Number(row.profile_id),
      positionLimits: row.position_limits,
      rankingTieBreaker: row.ranking_tie_breaker,
    };
    const affectedWeeks = await getAffectedWeeks(transaction, chart.profileId, chart.id, kind, sourceIds);
    plans.push({ chart, affectedWeeks });
  }
  return plans;
}

async function getAffectedWeeks(
  transaction: TagTransaction,
  profileId: number,
  chartSetId: number,
  kind: ChartKind,
  sourceIds: number[],
): Promise<number[]> {
  const ids = sql.join(sourceIds.map((id) => sql`${id}`), sql`, `);
  const itemCondition = kind === "artist"
    ? sql`played_track.primary_artist_id IN (${ids})`
    : kind === "album"
      ? sql`play.album_id IN (${ids})`
      : sql`play.track_id IN (${ids})`;
  const artistJoin = kind === "artist" ? sql`LEFT JOIN track AS played_track ON played_track.id = play.track_id` : sql``;
  const entryColumn = kind === "artist" ? sql`entry.artist_id`
    : kind === "album" ? sql`entry.album_id` : sql`entry.track_id`;
  const rows = await transaction.execute<{ week_number: number }>(sql`
    SELECT DISTINCT period.week_number
    FROM chart_period AS period
    LEFT JOIN scrobble AS play
      ON play.profile_id = ${profileId}
      AND play.removed_at IS NULL
      AND play.played_at >= period.starts_at
      AND play.played_at < period.ends_at
    ${artistJoin}
    LEFT JOIN chart_edition AS edition ON edition.period_id = period.id AND edition.kind = ${kind}::chart_kind
    LEFT JOIN chart_entry AS entry ON entry.edition_id = edition.id AND ${entryColumn} IN (${ids})
    WHERE period.chart_set_id = ${chartSetId}
      AND (${itemCondition} OR entry.id IS NOT NULL)
    ORDER BY period.week_number
  `);
  return rows.rows.map((row) => Number(row.week_number));
}

async function mergeTrackScrobbles(transaction: TagTransaction, sourceIds: number[], targetId: number) {
  const sourceIdFilter = sql.join(sourceIds.map((id) => sql`${id}`), sql`, `);
  const allTrackIds = sql.join([targetId, ...sourceIds].map((id) => sql`${id}`), sql`, `);
  await transaction.execute(sql`
    WITH merge_plays AS (
      SELECT profile_id, played_at,
        bool_or(removed_at IS NULL) AS has_active_play,
        (array_agg(album_id ORDER BY (removed_at IS NULL) DESC, id) FILTER (WHERE album_id IS NOT NULL))[1] AS album_id
      FROM scrobble
      WHERE track_id IN (${allTrackIds})
      GROUP BY profile_id, played_at
    )
    UPDATE scrobble AS play
    SET removed_at = CASE WHEN merge_plays.has_active_play THEN NULL ELSE play.removed_at END,
        album_id = coalesce(play.album_id, merge_plays.album_id)
    FROM merge_plays
    WHERE play.track_id IN (${allTrackIds})
      AND play.profile_id = merge_plays.profile_id
      AND play.played_at = merge_plays.played_at
  `);
  await transaction.execute(sql`
    WITH ranked_plays AS (
      SELECT id, row_number() OVER (
        PARTITION BY profile_id, played_at
        ORDER BY (track_id = ${targetId}) DESC, id
      ) AS duplicate_number
      FROM scrobble
      WHERE track_id IN (${allTrackIds})
    )
    DELETE FROM scrobble AS play
    USING ranked_plays
    WHERE play.id = ranked_plays.id
      AND ranked_plays.duplicate_number > 1
  `);
  await transaction.execute(sql`
    UPDATE scrobble SET track_id = ${targetId}
    WHERE track_id IN (${sourceIdFilter})
  `);
}

async function transferImageData(
  transaction: TagTransaction,
  kind: ChartKind,
  sourceId: number,
  targetId: number,
) {
  const sourceField = kind === "artist" ? "artist_id" : kind === "album" ? "album_id" : "track_id";
  const table = kind === "artist" ? "artist" : kind === "album" ? "album" : "track";
  const field = sql.raw(sourceField);
  const tableName = sql.raw(table);
  await transaction.execute(sql`
    UPDATE ${tableName} AS target
    SET default_image_asset_id = coalesce(target.default_image_asset_id, source.default_image_asset_id)
    FROM ${tableName} AS source
    WHERE target.id = ${targetId} AND source.id = ${sourceId}
  `);
  await transaction.execute(sql`
    INSERT INTO image_override (profile_id, ${field}, image_asset_id, updated_at)
    SELECT profile_id, ${targetId}, image_asset_id, updated_at
    FROM image_override
    WHERE ${field} = ${sourceId}
    ON CONFLICT (profile_id, ${field}) WHERE ${field} IS NOT NULL DO NOTHING
  `);
  await transaction.execute(sql`DELETE FROM image_override WHERE ${field} = ${sourceId}`);
  await transaction.execute(sql`
    INSERT INTO image_lookup (${field}, provider, status, checked_at, retry_after, last_error)
    SELECT ${targetId}, provider, status, checked_at, retry_after, last_error
    FROM image_lookup WHERE ${field} = ${sourceId}
    ON CONFLICT (${field}, provider) WHERE ${field} IS NOT NULL DO NOTHING
  `);
  await transaction.execute(sql`DELETE FROM image_lookup WHERE ${field} = ${sourceId}`);
}

async function transferAlbumDebutOverride(transaction: TagTransaction, sourceId: number, targetId: number) {
  await transaction.execute(sql`
    INSERT INTO album_debut_override (profile_id, album_id, week_number, updated_at)
    SELECT profile_id, ${targetId}, week_number, updated_at
    FROM album_debut_override
    WHERE album_id = ${sourceId}
    ON CONFLICT (profile_id, album_id) DO NOTHING
  `);
  await transaction.execute(sql`DELETE FROM album_debut_override WHERE album_id = ${sourceId}`);
}

async function updateChartEntryDisplayName(
  transaction: TagTransaction,
  kind: ChartKind,
  itemId: number,
  name: string,
) {
  if (kind === "artist") {
    await transaction.update(chartEntry).set({ displayName: name }).where(eq(chartEntry.artistId, itemId));
  } else if (kind === "album") {
    await transaction.update(chartEntry).set({ displayName: name }).where(eq(chartEntry.albumId, itemId));
  } else {
    await transaction.update(chartEntry).set({ displayName: name }).where(eq(chartEntry.trackId, itemId));
  }
}

async function lockProfile(transaction: TagTransaction, profileId: number) {
  const rows = await transaction.execute<{ id: number }>(sql`
    SELECT id FROM lastfm_profile WHERE id = ${profileId} FOR UPDATE
  `);
  if (!rows.rows[0]) throw new RangeError("Perfil Last.fm não encontrado.");
}
