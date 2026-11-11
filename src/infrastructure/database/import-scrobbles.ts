import { inArray, sql } from "drizzle-orm";
import type { LastFmScrobble } from "@/infrastructure/lastfm/client";
import { database } from "./client";
import { album, artist, lastfmProfile, scrobble, track } from "./schema";

export interface ImportSummary {
  profileId: number;
  received: number;
  inserted: number;
  duplicates: number;
}

/** Saves a fetched sample as source data; repeated imports are safe. */
export async function importScrobbles(username: string, items: readonly LastFmScrobble[]): Promise<ImportSummary> {
  return database.transaction(async (transaction) => {
    const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
    const [profile] = await transaction
      .insert(lastfmProfile)
      .values({ username: normalizedUsername })
      .onConflictDoUpdate({
        target: lastfmProfile.username,
        set: { username: normalizedUsername },
      })
      .returning({ id: lastfmProfile.id });

    const preparedItems = items.map((item) => ({
      item,
      artistKey: normalizeName(item.artistName),
      albumKey: item.albumName ? `${normalizeName(item.artistName)}|${normalizeName(item.albumName)}` : null,
      trackKey: `${normalizeName(item.artistName)}|${normalizeName(item.trackName)}`,
    }));

    const artistRows = uniqueBy(preparedItems, (entry) => entry.artistKey).map(({ item, artistKey }) => ({
      name: item.artistName,
      nameKey: artistKey,
      mbid: item.artistMbid,
    }));
    const artistIds = new Map<string, number>();
    if (artistRows.length > 0) {
      const savedArtists = await transaction
        .insert(artist)
        .values(artistRows)
        .onConflictDoUpdate({
          target: artist.nameKey,
          set: { mbid: sql`coalesce(excluded.mbid, artist.mbid)` },
        })
        .returning({ id: artist.id, nameKey: artist.nameKey });
      const savedArtistKeys = savedArtists.map((savedArtist) => savedArtist.nameKey);
      const canonicalArtists = await transaction.select({
        id: artist.id,
        nameKey: artist.nameKey,
        mergedIntoId: artist.mergedIntoId,
      }).from(artist).where(inArray(artist.nameKey, savedArtistKeys));
      for (const savedArtist of canonicalArtists) {
        artistIds.set(savedArtist.nameKey, savedArtist.mergedIntoId ?? savedArtist.id);
      }
    }

    const albumRows = uniqueBy(preparedItems.filter((entry) => entry.albumKey !== null), (entry) => entry.albumKey!).map((entry) => ({
      primaryArtistId: artistIds.get(entry.artistKey)!,
      title: entry.item.albumName!,
      identityKey: entry.albumKey!,
      mbid: entry.item.albumMbid,
    }));
    const albumIds = new Map<string, number>();
    if (albumRows.length > 0) {
      const savedAlbums = await transaction
        .insert(album)
        .values(albumRows)
        .onConflictDoUpdate({
          target: album.identityKey,
          set: { mbid: sql`coalesce(excluded.mbid, album.mbid)` },
        })
        .returning({ id: album.id, identityKey: album.identityKey });
      const savedAlbumKeys = savedAlbums.map((savedAlbum) => savedAlbum.identityKey);
      const canonicalAlbums = await transaction.select({
        id: album.id,
        identityKey: album.identityKey,
        mergedIntoId: album.mergedIntoId,
      }).from(album).where(inArray(album.identityKey, savedAlbumKeys));
      for (const savedAlbum of canonicalAlbums) {
        albumIds.set(savedAlbum.identityKey, savedAlbum.mergedIntoId ?? savedAlbum.id);
      }
    }

    const trackRows = uniqueBy(preparedItems, (entry) => entry.trackKey).map((entry) => ({
      primaryArtistId: artistIds.get(entry.artistKey)!,
      title: entry.item.trackName,
      identityKey: entry.trackKey,
      mbid: entry.item.trackMbid,
    }));
    const trackIds = new Map<string, number>();
    if (trackRows.length > 0) {
      const savedTracks = await transaction
        .insert(track)
        .values(trackRows)
        .onConflictDoUpdate({
          target: track.identityKey,
          set: { mbid: sql`coalesce(excluded.mbid, track.mbid)` },
        })
        .returning({ id: track.id, identityKey: track.identityKey });
      const savedTrackKeys = savedTracks.map((savedTrack) => savedTrack.identityKey);
      const canonicalTracks = await transaction.select({
        id: track.id,
        identityKey: track.identityKey,
        mergedIntoId: track.mergedIntoId,
      }).from(track).where(inArray(track.identityKey, savedTrackKeys));
      for (const savedTrack of canonicalTracks) {
        trackIds.set(savedTrack.identityKey, savedTrack.mergedIntoId ?? savedTrack.id);
      }
    }

    const scrobbleRows = uniqueBy(preparedItems, (entry) => `${entry.item.playedAt.getTime()}|${trackIds.get(entry.trackKey)!}`).map((entry) => ({
      profileId: profile.id,
      trackId: trackIds.get(entry.trackKey)!,
      albumId: entry.albumKey ? albumIds.get(entry.albumKey) ?? null : null,
      playedAt: entry.item.playedAt,
    }));
    const insertedRows = scrobbleRows.length > 0
      ? await transaction.insert(scrobble).values(scrobbleRows).onConflictDoNothing().returning({ id: scrobble.id })
      : [];
    const inserted = insertedRows.length;

    return {
      profileId: profile.id,
      received: items.length,
      inserted,
      duplicates: items.length - inserted,
    };
  });
}

function uniqueBy<T>(values: readonly T[], keyOf: (value: T) => string): T[] {
  const uniqueValues = new Map<string, T>();
  for (const value of values) {
    const key = keyOf(value);
    if (!uniqueValues.has(key)) uniqueValues.set(key, value);
  }
  return [...uniqueValues.values()];
}

/** NFKC normalization makes equivalent Unicode spellings share one identity. */
export function normalizeName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-US").replace(/\s+/g, " ");
}
