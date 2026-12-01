import { and, asc, eq, sql } from "drizzle-orm";
import type { CertificationThresholdsByKind, ChartPositionLimits, RankingTieBreaker, SalesWeights } from "@/domain/charts/settings";
import { database } from "./client";
import { recalculateChartEntries, rebuildChartHistory } from "./create-initial-chart";
import { albumDebutOverride, chartPeriod, chartSet, scrobble } from "./schema";

const CHART_NAME = "Sonora";
const chartKinds = ["artist", "album", "track"] as const;

export interface ChartSettings {
  timezone: string;
  weekStartsOn: number;
  firstPeriodStart: Date;
  positionLimits: ChartPositionLimits;
  rankingTieBreaker: RankingTieBreaker;
  salesWeights: SalesWeights;
  certificationThresholds: CertificationThresholdsByKind;
}

export interface ChartSettingsInput extends Omit<ChartSettings, "firstPeriodStart"> {
  firstPeriodStart: string;
}

export async function getChartSettings(profileId: number): Promise<ChartSettings | null> {
  const [settings] = await database.select({
    timezone: chartSet.timezone,
    weekStartsOn: chartSet.weekStartsOn,
    firstPeriodStart: chartSet.firstPeriodStart,
    positionLimits: chartSet.positionLimits,
    rankingTieBreaker: chartSet.rankingTieBreaker,
    salesWeights: chartSet.salesWeights,
    certificationThresholds: chartSet.certificationThresholds,
  }).from(chartSet)
    .where(and(eq(chartSet.profileId, profileId), eq(chartSet.name, CHART_NAME)))
    .limit(1);
  return settings ?? null;
}

export async function getSuggestedFirstPeriodStart(profileId: number, timezone: string, weekStartsOn: number): Promise<Date> {
  return database.transaction((transaction) => calculateFirstPeriodStart(transaction, profileId, timezone, weekStartsOn));
}

export async function saveChartSettings(
  profileId: number,
  settings: ChartSettingsInput,
): Promise<{ recalculated: boolean }> {
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`SELECT id FROM chart_set
      WHERE profile_id = ${profileId} AND name = ${CHART_NAME} FOR UPDATE`);
    const [current] = await transaction.select({
      id: chartSet.id,
      timezone: chartSet.timezone,
      weekStartsOn: chartSet.weekStartsOn,
      firstPeriodStart: chartSet.firstPeriodStart,
      positionLimits: chartSet.positionLimits,
      rankingTieBreaker: chartSet.rankingTieBreaker,
      salesWeights: chartSet.salesWeights,
      certificationThresholds: chartSet.certificationThresholds,
    }).from(chartSet)
      .where(and(eq(chartSet.profileId, profileId), eq(chartSet.name, CHART_NAME)))
      .limit(1);
    if (!current) throw new RangeError("Chart ainda não foi criado.");

    const requestedStart = await parseLocalStart(transaction, settings.firstPeriodStart, settings.timezone, settings.weekStartsOn);
    const calendarChanged = current.timezone !== settings.timezone || current.weekStartsOn !== settings.weekStartsOn
      || current.firstPeriodStart.getTime() !== requestedStart.getTime();
    const limitsChanged = current.positionLimits.artist !== settings.positionLimits.artist
      || current.positionLimits.album !== settings.positionLimits.album
      || current.positionLimits.track !== settings.positionLimits.track;
    const rankingChanged = limitsChanged
      || current.rankingTieBreaker !== settings.rankingTieBreaker;
    const firstPeriodStart = requestedStart;
    const earliestPeriodStart = await calculateFirstPeriodStart(transaction, profileId, settings.timezone, settings.weekStartsOn);
    if (firstPeriodStart > earliestPeriodStart) {
      throw new RangeError("A data inicial precisa incluir o primeiro scrobble da conta.");
    }
    const oldOverrides = calendarChanged
      ? await getOverrideStarts(transaction, profileId, current.id)
      : [];

    await transaction.update(chartSet).set({
      timezone: settings.timezone,
      weekStartsOn: settings.weekStartsOn,
      firstPeriodStart,
      positionLimits: settings.positionLimits,
      maxPositions: Math.max(settings.positionLimits.artist, settings.positionLimits.album, settings.positionLimits.track),
      rankingTieBreaker: settings.rankingTieBreaker,
      salesWeights: settings.salesWeights,
      certificationThresholds: settings.certificationThresholds,
    }).where(eq(chartSet.id, current.id));

    if (calendarChanged) {
      await rebuildChartHistory(
        transaction,
        current.id,
        profileId,
        settings.positionLimits,
        settings.rankingTieBreaker,
      );
      await remapAlbumDebutOverrides(transaction, profileId, current.id, oldOverrides);
    } else if (rankingChanged) {
      const periods = await transaction.select({ weekNumber: chartPeriod.weekNumber })
        .from(chartPeriod).where(eq(chartPeriod.chartSetId, current.id))
        .orderBy(asc(chartPeriod.weekNumber));
      await recalculateChartEntries(
        transaction,
        current.id,
        profileId,
        settings.positionLimits,
        periods.map((period) => period.weekNumber),
        [...chartKinds],
        settings.rankingTieBreaker,
      );
    }

    return { recalculated: calendarChanged || rankingChanged };
  });
}

async function parseLocalStart(
  transaction: Parameters<Parameters<typeof database.transaction>[0]>[0],
  value: string,
  timezone: string,
  weekStartsOn: number,
): Promise<Date> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError("Informe uma data inicial válida.");
  const [year, month, day] = value.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day
    || check.getUTCDay() !== weekStartsOn) {
    throw new RangeError("A data inicial deve ser um dia válido que corresponda ao início da semana.");
  }
  const result = await transaction.execute<{ starts_at: Date | string }>(sql`SELECT (${value}::date::timestamp AT TIME ZONE ${timezone}) AS starts_at`);
  const start = result.rows[0]?.starts_at;
  return start instanceof Date ? start : new Date(start);
}

export async function calculateFirstPeriodStart(
  transaction: Parameters<Parameters<typeof database.transaction>[0]>[0],
  profileId: number,
  timezone: string,
  weekStartsOn: number,
): Promise<Date> {
  const result = await transaction.execute<{ starts_at: Date | string | null }>(sql`
    SELECT (
      date_trunc('day', min(played_at) AT TIME ZONE ${timezone})
      - ((extract(dow FROM min(played_at) AT TIME ZONE ${timezone})::int - ${weekStartsOn} + 7) % 7) * interval '1 day'
    ) AT TIME ZONE ${timezone} AS starts_at
    FROM ${scrobble}
    WHERE profile_id = ${profileId} AND removed_at IS NULL
  `);
  const value = result.rows[0]?.starts_at;
  const start = value instanceof Date ? value : value ? new Date(value) : null;
  if (!start || !Number.isFinite(start.getTime())) {
    throw new RangeError("Não há scrobbles disponíveis para recalcular o início do chart.");
  }
  return start;
}

interface AlbumDebutOverrideStart {
  albumId: number;
  startsAt: Date;
}

async function getOverrideStarts(
  transaction: Parameters<Parameters<typeof database.transaction>[0]>[0],
  profileId: number,
  chartSetId: number,
): Promise<AlbumDebutOverrideStart[]> {
  const result = await transaction.execute<{ album_id: number | string; starts_at: Date | string }>(sql`
    SELECT override.album_id, period.starts_at
    FROM album_debut_override AS override
    JOIN chart_period AS period
      ON period.chart_set_id = ${chartSetId} AND period.week_number = override.week_number
    WHERE override.profile_id = ${profileId}
  `);
  return result.rows.map((row) => ({
    albumId: Number(row.album_id),
    startsAt: row.starts_at instanceof Date ? row.starts_at : new Date(row.starts_at),
  }));
}

async function remapAlbumDebutOverrides(
  transaction: Parameters<Parameters<typeof database.transaction>[0]>[0],
  profileId: number,
  chartSetId: number,
  overrides: AlbumDebutOverrideStart[],
): Promise<void> {
  if (overrides.length === 0) return;
  const periods = await transaction.select({
    weekNumber: chartPeriod.weekNumber,
    startsAt: chartPeriod.startsAt,
    endsAt: chartPeriod.endsAt,
  }).from(chartPeriod).where(eq(chartPeriod.chartSetId, chartSetId))
    .orderBy(asc(chartPeriod.weekNumber));
  if (periods.length === 0) return;

  for (const override of overrides) {
    const matchingPeriod = periods.find((period) => override.startsAt >= period.startsAt && override.startsAt < period.endsAt)
      ?? (override.startsAt < periods[0].startsAt ? periods[0] : periods[periods.length - 1]);
    await transaction.update(albumDebutOverride).set({ weekNumber: matchingPeriod.weekNumber })
      .where(and(eq(albumDebutOverride.profileId, profileId), eq(albumDebutOverride.albumId, override.albumId)));
  }
}
