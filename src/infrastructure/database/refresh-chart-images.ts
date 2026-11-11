import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { database } from "./client";
import {
  album,
  artist,
  chartEdition,
  chartEntry,
  chartPeriod,
  chartSet,
  imageAsset,
  imageLookup,
  lastfmProfile,
  scrobble,
  track,
} from "./schema";
import {
  findCoverArtArchiveImage,
  findLastFmAlbumImage,
  findLastFmArtistImage,
  findSpotifyAlbumImage,
  findSpotifyArtistImage,
  type FoundImage,
} from "@/infrastructure/images/providers";

const LOOKUP_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FAILED_LOOKUP_RETRY_MS = 6 * 60 * 60 * 1000;
const REQUEST_DELAY_MS = 300;

interface ArtistTarget {
  id: number;
  name: string;
  mbid: string | null;
  defaultImageAssetId: number | null;
}

interface AlbumTarget {
  id: number;
  title: string;
  artistName: string;
  mbid: string | null;
  defaultImageAssetId: number | null;
}

export interface ImageRefreshSummary {
  artistsFound: number;
  albumsFound: number;
  tracksWithArtwork: number;
  lookupsSkippedFromCache: number;
}

/** Caches artwork for the latest complete chart, without querying providers on page views. */
export async function refreshLatestChartImages(
  username: string,
  apiKey: string,
  spotifyClientId: string,
  spotifyClientSecret: string,
  scope: "latest" | "all" = "latest",
): Promise<ImageRefreshSummary> {
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id })
    .from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername));
  if (!profile) throw new Error(`O perfil Last.fm ${username} não foi importado.`);

  const [set] = await database.select({ id: chartSet.id })
    .from(chartSet)
    .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, "Sonora")));
  if (!set) throw new Error("O chart Sonora ainda não foi criado.");

  const [period] = await database.select({ id: chartPeriod.id })
    .from(chartPeriod)
    .where(and(eq(chartPeriod.chartSetId, set.id), lte(chartPeriod.endsAt, new Date())))
    .orderBy(desc(chartPeriod.weekNumber))
    .limit(1);
  if (!period) throw new Error("Não há uma semana completa para buscar imagens.");

  const artists = scope === "all" ? await getAllMissingArtists() : await getLatestChartArtists(period.id);
  const topTrackIds = scope === "all" ? await getAllMissingTrackIds() : await getLatestTrackIds(period.id);
  const representativeAlbumIds = await getRepresentativeAlbumIds(profile.id, topTrackIds);
  const albums = scope === "all"
    ? await getAllMissingAlbums([...representativeAlbumIds.values()])
    : await getLatestChartAlbums(period.id, [...representativeAlbumIds.values()]);

  let artistsFound = 0;
  let albumsFound = 0;
  let lookupsSkippedFromCache = 0;
  let spotifyUnavailable = false;

  for (const target of artists) {
    if (target.defaultImageAssetId) continue;
    let imageAssetId: number | null = null;

    if (await lookupIsFresh("artist", target.id, "lastfm")) {
      lookupsSkippedFromCache += 1;
    } else {
      try {
        const found = await findLastFmArtistImage(apiKey, target);
        await saveLookup("artist", target.id, "lastfm", found ? "found" : "not_found");
        if (found) imageAssetId = await saveImageAsset(found);
      } catch (error) {
        await saveLookup("artist", target.id, "lastfm", "failed", errorMessage(error));
      }
      await delay(REQUEST_DELAY_MS);
    }

    if (!imageAssetId && !spotifyUnavailable && await lookupIsFresh("artist", target.id, "spotify")) {
      lookupsSkippedFromCache += 1;
    } else if (!imageAssetId && !spotifyUnavailable) {
      try {
        const found = await findSpotifyArtistImage(spotifyClientId, spotifyClientSecret, target.name);
        await saveLookup("artist", target.id, "spotify", found ? "found" : "not_found");
        if (found) imageAssetId = await saveImageAsset(found);
      } catch (error) {
        await saveLookup("artist", target.id, "spotify", "failed", errorMessage(error));
        spotifyUnavailable = isSpotifyUnavailableError(error);
      }
      await delay(REQUEST_DELAY_MS);
    }

    if (imageAssetId) {
      await database.update(artist).set({ defaultImageAssetId: imageAssetId }).where(eq(artist.id, target.id));
      artistsFound += 1;
    }
  }

  for (const target of albums) {
    let assetId = target.defaultImageAssetId;

    if (!assetId && !(await lookupIsFresh("album", target.id, "lastfm"))) {
      try {
        const result = await findLastFmAlbumImage(apiKey, target);
        if (result.mbid && result.mbid !== target.mbid) {
          target.mbid = result.mbid;
          await database.update(album).set({ mbid: result.mbid }).where(eq(album.id, target.id));
        }
        await saveLookup("album", target.id, "lastfm", result.image ? "found" : "not_found");
        if (result.image) {
          assetId = await saveImageAsset(result.image);
          await database.update(album).set({ defaultImageAssetId: assetId }).where(eq(album.id, target.id));
          albumsFound += 1;
        }
      } catch (error) {
        await saveLookup("album", target.id, "lastfm", "failed", errorMessage(error));
        if (isRateLimitError(error)) break;
      }
      await delay(REQUEST_DELAY_MS);
    } else if (!assetId) {
      lookupsSkippedFromCache += 1;
    }

    if (!assetId && target.mbid && !(await lookupIsFresh("album", target.id, "cover_art_archive"))) {
      try {
        const found = await findCoverArtArchiveImage(target.mbid);
        await saveLookup("album", target.id, "cover_art_archive", found ? "found" : "not_found");
        if (found) {
          assetId = await saveImageAsset(found);
          await database.update(album).set({ defaultImageAssetId: assetId }).where(eq(album.id, target.id));
          albumsFound += 1;
        }
      } catch (error) {
        await saveLookup("album", target.id, "cover_art_archive", "failed", errorMessage(error));
      }
      await delay(REQUEST_DELAY_MS);
    }

    if (!assetId && !spotifyUnavailable && await lookupIsFresh("album", target.id, "spotify")) {
      lookupsSkippedFromCache += 1;
    } else if (!assetId && !spotifyUnavailable) {
      try {
        const found = await findSpotifyAlbumImage(spotifyClientId, spotifyClientSecret, target);
        await saveLookup("album", target.id, "spotify", found ? "found" : "not_found");
        if (found) {
          assetId = await saveImageAsset(found);
          await database.update(album).set({ defaultImageAssetId: assetId }).where(eq(album.id, target.id));
          albumsFound += 1;
        }
      } catch (error) {
        await saveLookup("album", target.id, "spotify", "failed", errorMessage(error));
        spotifyUnavailable = isSpotifyUnavailableError(error);
      }
      await delay(REQUEST_DELAY_MS);
    }
  }

  const tracksWithArtwork = await attachRepresentativeAlbumImages(topTrackIds, representativeAlbumIds);
  return { artistsFound, albumsFound, tracksWithArtwork, lookupsSkippedFromCache };
}

async function getLatestChartArtists(periodId: number): Promise<ArtistTarget[]> {
  const [artistChart, albumChart, trackChart] = await Promise.all([
    database.select({ id: artist.id, name: artist.name, mbid: artist.mbid, defaultImageAssetId: artist.defaultImageAssetId })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(artist, eq(chartEntry.artistId, artist.id))
      .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.kind, "artist"), isNotNull(chartEntry.artistId))),
    database.select({ id: artist.id, name: artist.name, mbid: artist.mbid, defaultImageAssetId: artist.defaultImageAssetId })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(album, eq(chartEntry.albumId, album.id)).innerJoin(artist, eq(album.primaryArtistId, artist.id))
      .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.kind, "album"), isNotNull(chartEntry.albumId))),
    database.select({ id: artist.id, name: artist.name, mbid: artist.mbid, defaultImageAssetId: artist.defaultImageAssetId })
      .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(track, eq(chartEntry.trackId, track.id)).innerJoin(artist, eq(track.primaryArtistId, artist.id))
      .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.kind, "track"), isNotNull(chartEntry.trackId))),
  ]);
  const uniqueArtists = new Map<number, ArtistTarget>();
  for (const row of [...artistChart, ...albumChart, ...trackChart]) uniqueArtists.set(row.id, row);
  return [...uniqueArtists.values()];
}

async function getAllMissingArtists(): Promise<ArtistTarget[]> {
  return database.select({ id: artist.id, name: artist.name, mbid: artist.mbid, defaultImageAssetId: artist.defaultImageAssetId })
    .from(artist)
    .where(and(isNull(artist.defaultImageAssetId), isNull(artist.mergedIntoId)));
}

async function getLatestTrackIds(periodId: number): Promise<number[]> {
  const rows = await database.select({ id: chartEntry.trackId })
    .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
    .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.kind, "track"), isNotNull(chartEntry.trackId)));
  return rows.flatMap((row) => row.id === null ? [] : [row.id]);
}

async function getAllMissingTrackIds(): Promise<number[]> {
  const rows = await database.select({ id: track.id })
    .from(track)
    .where(and(isNull(track.defaultImageAssetId), isNull(track.mergedIntoId)));
  return rows.map((row) => row.id);
}

async function getRepresentativeAlbumIds(profileId: number, trackIds: number[]): Promise<Map<number, number>> {
  if (trackIds.length === 0) return new Map();
  const plays = count();
  const rows = await database.select({ trackId: scrobble.trackId, albumId: scrobble.albumId, plays })
    .from(scrobble)
    .where(and(eq(scrobble.profileId, profileId), inArray(scrobble.trackId, trackIds), isNotNull(scrobble.albumId)))
    .groupBy(scrobble.trackId, scrobble.albumId)
    .orderBy(desc(plays), asc(scrobble.albumId));
  const representativeAlbums = new Map<number, number>();
  for (const row of rows) {
    if (row.albumId !== null && !representativeAlbums.has(row.trackId)) {
      representativeAlbums.set(row.trackId, row.albumId);
    }
  }
  return representativeAlbums;
}

async function getLatestChartAlbums(periodId: number, trackAlbumIds: number[]): Promise<AlbumTarget[]> {
  const chartAlbums = await database.select({ id: album.id })
    .from(chartEntry).innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
    .innerJoin(album, eq(chartEntry.albumId, album.id))
    .where(and(eq(chartEdition.periodId, periodId), eq(chartEdition.kind, "album"), isNotNull(chartEntry.albumId)));
  const ids = [...new Set([...chartAlbums.map((row) => row.id), ...trackAlbumIds])];
  if (ids.length === 0) return [];

  return database.select({
    id: album.id,
    title: album.title,
    artistName: artist.name,
    mbid: album.mbid,
    defaultImageAssetId: album.defaultImageAssetId,
  }).from(album)
    .innerJoin(artist, eq(album.primaryArtistId, artist.id))
    .where(inArray(album.id, ids));
}

async function getAllMissingAlbums(trackAlbumIds: number[]): Promise<AlbumTarget[]> {
  const missingAlbums = await database.select({ id: album.id })
    .from(album)
    .where(and(isNull(album.defaultImageAssetId), isNull(album.mergedIntoId)));
  const ids = [...new Set([...missingAlbums.map((row) => row.id), ...trackAlbumIds])];
  if (ids.length === 0) return [];

  return database.select({
    id: album.id,
    title: album.title,
    artistName: artist.name,
    mbid: album.mbid,
    defaultImageAssetId: album.defaultImageAssetId,
  }).from(album)
    .innerJoin(artist, eq(album.primaryArtistId, artist.id))
    .where(inArray(album.id, ids));
}

async function attachRepresentativeAlbumImages(trackIds: number[], representativeAlbums: Map<number, number>): Promise<number> {
  let updated = 0;
  for (const [trackId, albumId] of representativeAlbums) {
    const [albumRow] = await database.select({ imageAssetId: album.defaultImageAssetId })
      .from(album).where(eq(album.id, albumId));
    if (!albumRow?.imageAssetId) continue;
    const result = await database.update(track)
      .set({ defaultImageAssetId: albumRow.imageAssetId })
      .where(and(eq(track.id, trackId), isNull(track.defaultImageAssetId)))
      .returning({ id: track.id });
    updated += result.length;
  }
  void trackIds;
  return updated;
}

async function lookupIsFresh(kind: "artist" | "album" | "track", entityId: number, provider: "lastfm" | "cover_art_archive" | "spotify"): Promise<boolean> {
  const conditions = entityConditions(kind, entityId);
  const [row] = await database.select({ retryAfter: imageLookup.retryAfter })
    .from(imageLookup).where(and(...conditions, eq(imageLookup.provider, provider)));
  return Boolean(row?.retryAfter && row.retryAfter.getTime() > Date.now());
}

async function saveLookup(
  kind: "artist" | "album" | "track",
  entityId: number,
  provider: "lastfm" | "cover_art_archive" | "spotify",
  status: "found" | "not_found" | "failed",
  lastError: string | null = null,
): Promise<void> {
  const conditions = entityConditions(kind, entityId);
  const [existing] = await database.select({ id: imageLookup.id })
    .from(imageLookup).where(and(...conditions, eq(imageLookup.provider, provider)));
  const retryAfter = new Date(Date.now() + (status === "failed" ? FAILED_LOOKUP_RETRY_MS : LOOKUP_TTL_MS));
  const values = {
    artistId: kind === "artist" ? entityId : null,
    albumId: kind === "album" ? entityId : null,
    trackId: kind === "track" ? entityId : null,
    provider,
    status,
    checkedAt: new Date(),
    retryAfter,
    lastError,
  } as const;

  if (existing) {
    await database.update(imageLookup).set({ status, checkedAt: values.checkedAt, retryAfter, lastError }).where(eq(imageLookup.id, existing.id));
  } else {
    await database.insert(imageLookup).values(values);
  }
}

async function saveImageAsset(image: FoundImage): Promise<number> {
  const [saved] = await database.insert(imageAsset)
    .values({
      provider: image.provider,
      providerKey: image.providerKey,
      imageUrl: image.imageUrl,
      thumbnailUrl: image.thumbnailUrl,
      sourcePageUrl: image.sourcePageUrl,
      credit: image.credit,
    })
    .onConflictDoUpdate({
      target: [imageAsset.provider, imageAsset.providerKey],
      set: {
        imageUrl: image.imageUrl,
        thumbnailUrl: image.thumbnailUrl,
        sourcePageUrl: image.sourcePageUrl,
        credit: image.credit,
      },
    })
    .returning({ id: imageAsset.id });
  return saved.id;
}

function entityConditions(kind: "artist" | "album" | "track", id: number) {
  if (kind === "artist") return [eq(imageLookup.artistId, id)];
  if (kind === "album") return [eq(imageLookup.albumId, id)];
  return [eq(imageLookup.trackId, id)];
}

function isRateLimitError(error: unknown): boolean {
  return error instanceof Error && (error.message.includes("(29)") || error.message.includes("HTTP 429"));
}

function isSpotifyUnavailableError(error: unknown): boolean {
  return error instanceof Error && (
    error.message.includes("Spotify HTTP 429") ||
    error.message.includes("Spotify OAuth respondeu HTTP 401") ||
    error.message.includes("Spotify OAuth respondeu HTTP 403") ||
    error.message.includes("Spotify respondeu HTTP 401") ||
    error.message.includes("Spotify respondeu HTTP 403")
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
