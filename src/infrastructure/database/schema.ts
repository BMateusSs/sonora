import {
  bigint,
  boolean,
  check,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  uniqueIndex,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { CertificationThresholdsByKind, ChartPositionLimits, RankingTieBreaker, SalesWeights } from "@/domain/charts/settings";

export const chartKind = pgEnum("chart_kind", ["artist", "album", "track"]);
export const editionStatus = pgEnum("edition_status", ["open", "final", "superseded"]);
export const imageProvider = pgEnum("image_provider", ["lastfm", "cover_art_archive", "spotify", "user_upload"]);
export const imageLookupStatus = pgEnum("image_lookup_status", ["found", "not_found", "failed"]);

export const imageAsset = pgTable("image_asset", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  provider: imageProvider("provider").notNull(),
  providerKey: text("provider_key").notNull(),
  imageUrl: text("image_url").notNull(),
  thumbnailUrl: text("thumbnail_url"),
  sourcePageUrl: text("source_page_url"),
  credit: text("credit"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("ux_image_asset_provider_key").on(table.provider, table.providerKey)]);

export const lastfmProfile = pgTable("lastfm_profile", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  username: text("username").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("ux_lastfm_profile_username").on(table.username)]);

export const syncState = pgTable("sync_state", {
  profileId: bigint("profile_id", { mode: "number" }).primaryKey().references(() => lastfmProfile.id),
  backfillStartedAt: timestamp("backfill_started_at", { withTimezone: true }),
  backfillNextPage: integer("backfill_next_page").notNull().default(1),
  backfillTotalPages: integer("backfill_total_pages").notNull().default(0),
  backfillDone: boolean("backfill_done").notNull().default(false),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const artist = pgTable("artist", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull().unique(),
  mbid: text("mbid"),
  mergedIntoId: bigint("merged_into_id", { mode: "number" }),
  defaultImageAssetId: bigint("default_image_asset_id", { mode: "number" }).references(() => imageAsset.id),
});

export const album = pgTable("album", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  primaryArtistId: bigint("primary_artist_id", { mode: "number" }).notNull().references(() => artist.id),
  title: text("title").notNull(),
  identityKey: text("identity_key").notNull().unique(),
  mbid: text("mbid"),
  mergedIntoId: bigint("merged_into_id", { mode: "number" }),
  defaultImageAssetId: bigint("default_image_asset_id", { mode: "number" }).references(() => imageAsset.id),
});

export const track = pgTable("track", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  primaryArtistId: bigint("primary_artist_id", { mode: "number" }).notNull().references(() => artist.id),
  title: text("title").notNull(),
  identityKey: text("identity_key").notNull().unique(),
  mbid: text("mbid"),
  mergedIntoId: bigint("merged_into_id", { mode: "number" }),
  defaultImageAssetId: bigint("default_image_asset_id", { mode: "number" }).references(() => imageAsset.id),
});

export const imageLookup = pgTable("image_lookup", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  artistId: bigint("artist_id", { mode: "number" }).references(() => artist.id),
  albumId: bigint("album_id", { mode: "number" }).references(() => album.id),
  trackId: bigint("track_id", { mode: "number" }).references(() => track.id),
  provider: imageProvider("provider").notNull(),
  status: imageLookupStatus("status").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  retryAfter: timestamp("retry_after", { withTimezone: true }),
  lastError: text("last_error"),
}, (table) => [
  check("ck_image_lookup_single_entity", sql`num_nonnulls(artist_id, album_id, track_id) = 1`),
  uniqueIndex("ux_image_lookup_artist_provider").on(table.artistId, table.provider).where(sql.raw("artist_id IS NOT NULL")),
  uniqueIndex("ux_image_lookup_album_provider").on(table.albumId, table.provider).where(sql.raw("album_id IS NOT NULL")),
  uniqueIndex("ux_image_lookup_track_provider").on(table.trackId, table.provider).where(sql.raw("track_id IS NOT NULL")),
]);

export const imageOverride = pgTable("image_override", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  profileId: bigint("profile_id", { mode: "number" }).notNull().references(() => lastfmProfile.id),
  artistId: bigint("artist_id", { mode: "number" }).references(() => artist.id),
  albumId: bigint("album_id", { mode: "number" }).references(() => album.id),
  trackId: bigint("track_id", { mode: "number" }).references(() => track.id),
  imageAssetId: bigint("image_asset_id", { mode: "number" }).notNull().references(() => imageAsset.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("ck_image_override_single_entity", sql`num_nonnulls(artist_id, album_id, track_id) = 1`),
  uniqueIndex("ux_image_override_artist_profile").on(table.profileId, table.artistId).where(sql.raw("artist_id IS NOT NULL")),
  uniqueIndex("ux_image_override_album_profile").on(table.profileId, table.albumId).where(sql.raw("album_id IS NOT NULL")),
  uniqueIndex("ux_image_override_track_profile").on(table.profileId, table.trackId).where(sql.raw("track_id IS NOT NULL")),
]);

export const yearEndImageOverride = pgTable("year_end_image_override", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  profileId: bigint("profile_id", { mode: "number" }).notNull().references(() => lastfmProfile.id),
  year: integer("year").notNull(),
  imageAssetId: bigint("image_asset_id", { mode: "number" }).notNull().references(() => imageAsset.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("ux_year_end_image_override_profile_year").on(table.profileId, table.year),
  check("ck_year_end_image_override_year", sql.raw('"year" BETWEEN 1900 AND 9999')),
]);

export const albumDebutOverride = pgTable("album_debut_override", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  profileId: bigint("profile_id", { mode: "number" }).notNull().references(() => lastfmProfile.id),
  albumId: bigint("album_id", { mode: "number" }).notNull().references(() => album.id),
  weekNumber: integer("week_number").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("ux_album_debut_override_profile_album").on(table.profileId, table.albumId),
  check("ck_album_debut_override_week_number", sql`week_number > 0`),
]);

export const scrobble = pgTable("scrobble", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  profileId: bigint("profile_id", { mode: "number" }).notNull().references(() => lastfmProfile.id),
  trackId: bigint("track_id", { mode: "number" }).notNull().references(() => track.id),
  albumId: bigint("album_id", { mode: "number" }).references(() => album.id),
  playedAt: timestamp("played_at", { withTimezone: true }).notNull(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
}, (table) => [uniqueIndex("ux_scrobble_identity").on(table.profileId, table.playedAt, table.trackId)]);

export const chartSet = pgTable("chart_set", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  profileId: bigint("profile_id", { mode: "number" }).notNull().references(() => lastfmProfile.id),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  weekStartsOn: integer("week_starts_on").notNull(),
  firstPeriodStart: timestamp("first_period_start", { withTimezone: true }).notNull(),
  maxPositions: integer("max_positions").notNull().default(50),
  positionLimits: jsonb("position_limits").$type<ChartPositionLimits>().notNull()
    .default(sql`'{"artist":50,"album":50,"track":50}'::jsonb`),
  rankingTieBreaker: text("ranking_tie_breaker").$type<RankingTieBreaker>().notNull().default("oldest-scrobble"),
  salesWeights: jsonb("sales_weights").$type<SalesWeights>().notNull()
    .default(sql`'{"album":{"plays":1000,"points":800},"track":{"plays":10000,"points":1500}}'::jsonb`),
  certificationThresholds: jsonb("certification_thresholds").$type<CertificationThresholdsByKind>().notNull()
    .default(sql`'{"album":{"gold":500000,"platinum":1000000,"diamond":10000000},"track":{"gold":500000,"platinum":1000000,"diamond":10000000}}'::jsonb`),
});

export const chartPeriod = pgTable("chart_period", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  chartSetId: bigint("chart_set_id", { mode: "number" }).notNull().references(() => chartSet.id),
  weekNumber: integer("week_number").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
}, (table) => [uniqueIndex("ux_chart_period_number").on(table.chartSetId, table.weekNumber)]);

export const chartEdition = pgTable("chart_edition", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  periodId: bigint("period_id", { mode: "number" }).notNull().references(() => chartPeriod.id),
  kind: chartKind("kind").notNull(),
  status: editionStatus("status").notNull().default("open"),
  revision: integer("revision").notNull().default(1),
}, (table) => [uniqueIndex("ux_chart_edition_kind").on(table.periodId, table.kind)]);

export const chartEntry = pgTable("chart_entry", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  editionId: bigint("edition_id", { mode: "number" }).notNull().references(() => chartEdition.id),
  artistId: bigint("artist_id", { mode: "number" }).references(() => artist.id),
  albumId: bigint("album_id", { mode: "number" }).references(() => album.id),
  trackId: bigint("track_id", { mode: "number" }).references(() => track.id),
  position: integer("position").notNull(),
  plays: integer("plays").notNull(),
  displayName: text("display_name").notNull(),
}, (table) => [
  check("ck_chart_entry_single_item", sql`num_nonnulls(artist_id, album_id, track_id) = 1`),
  uniqueIndex("ux_chart_entry_artist").on(table.editionId, table.artistId).where(sql.raw("artist_id IS NOT NULL")),
  uniqueIndex("ux_chart_entry_album").on(table.editionId, table.albumId).where(sql.raw("album_id IS NOT NULL")),
  uniqueIndex("ux_chart_entry_track").on(table.editionId, table.trackId).where(sql.raw("track_id IS NOT NULL")),
  uniqueIndex("ux_chart_entry_position").on(table.editionId, table.position),
]);
