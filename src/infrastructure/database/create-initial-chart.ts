import { asc, count, eq, and, sql } from "drizzle-orm";
import type { ChartKind } from "@/domain/charts/types";
import { DEFAULT_CHART_RULES, type ChartPositionLimits, type RankingTieBreaker } from "@/domain/charts/settings";
import { database } from "./client";
import { chartEdition, chartEntry, chartPeriod, chartSet, lastfmProfile, scrobble } from "./schema";

const CHART_NAME = "Sonora";

export interface InitialChartSummary {
  created: boolean;
  firstPeriodStart: Date;
  weekCount: number;
  entryCount: number;
  newWeeks: number;
}

export type ChartTransaction = Parameters<Parameters<typeof database.transaction>[0]>[0];

/** Creates weekly snapshots from the first scrobble through the latest complete week. */
export async function createInitialChart(username: string): Promise<InitialChartSummary> {
  return database.transaction(async (transaction) => {
    const normalizedUsername = username.trim().toLocaleLowerCase("en-US");
    const [profile] = await transaction
      .select({ id: lastfmProfile.id })
      .from(lastfmProfile)
      .where(eq(lastfmProfile.username, normalizedUsername));
    if (!profile) throw new Error(`O perfil Last.fm ${username} não foi importado.`);
    await transaction.execute(sql`SELECT id FROM lastfm_profile WHERE id = ${profile.id} FOR UPDATE`);

    const [existingChartSet] = await transaction
      .select({
        id: chartSet.id,
        firstPeriodStart: chartSet.firstPeriodStart,
        positionLimits: chartSet.positionLimits,
        rankingTieBreaker: chartSet.rankingTieBreaker,
      })
      .from(chartSet)
      .where(and(eq(chartSet.profileId, profile.id), eq(chartSet.name, CHART_NAME)));

    if (existingChartSet) {
      await removeIncompletePeriods(transaction, existingChartSet.id);
      const [latestPeriod] = await transaction
        .select({ weekNumber: chartPeriod.weekNumber })
        .from(chartPeriod)
        .where(eq(chartPeriod.chartSetId, existingChartSet.id))
        .orderBy(sql`${chartPeriod.weekNumber} DESC`)
        .limit(1);
      const previousWeekNumber = latestPeriod?.weekNumber ?? 0;
      await createPeriods(transaction, existingChartSet.id);
      await createEditions(transaction, existingChartSet.id);
      await createEntries(
        transaction,
        existingChartSet.id,
        profile.id,
        existingChartSet.positionLimits,
        previousWeekNumber,
        undefined,
        undefined,
        existingChartSet.rankingTieBreaker,
      );

      const [weeks] = await transaction
        .select({ value: count() })
        .from(chartPeriod)
        .where(eq(chartPeriod.chartSetId, existingChartSet.id));
      const [entries] = await transaction
        .select({ value: count() })
        .from(chartEntry)
        .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
        .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
        .where(eq(chartPeriod.chartSetId, existingChartSet.id));
      return {
        created: false,
        firstPeriodStart: existingChartSet.firstPeriodStart,
        weekCount: weeks.value,
        entryCount: entries.value,
        newWeeks: weeks.value - previousWeekNumber,
      };
    }

    const [firstWeek] = await transaction
      .select({
        start: sql<Date | string | null>`(
          date_trunc('day', min(${scrobble.playedAt}) AT TIME ZONE ${DEFAULT_CHART_RULES.timezone})
          - ((extract(dow from min(${scrobble.playedAt}) AT TIME ZONE ${DEFAULT_CHART_RULES.timezone})::int - ${DEFAULT_CHART_RULES.weekStartsOn} + 7) % 7) * interval '1 day'
        ) AT TIME ZONE ${DEFAULT_CHART_RULES.timezone}`,
      })
      .from(scrobble)
      .where(and(eq(scrobble.profileId, profile.id), sql`${scrobble.removedAt} IS NULL`));

    if (!firstWeek?.start) throw new Error("Não há scrobbles para montar o primeiro chart.");
    const firstPeriodStart = firstWeek.start instanceof Date ? firstWeek.start : new Date(firstWeek.start);
    if (!Number.isFinite(firstPeriodStart.getTime())) throw new Error("O início da primeira semana retornou uma data inválida.");

    const [createdChartSet] = await transaction
      .insert(chartSet)
      .values({
        profileId: profile.id,
        name: CHART_NAME,
        timezone: DEFAULT_CHART_RULES.timezone,
        weekStartsOn: DEFAULT_CHART_RULES.weekStartsOn,
        firstPeriodStart,
        maxPositions: Math.max(...Object.values(DEFAULT_CHART_RULES.positionLimits)),
        positionLimits: DEFAULT_CHART_RULES.positionLimits,
      })
      .returning({ id: chartSet.id });

    await createPeriods(transaction, createdChartSet.id);
    await createEditions(transaction, createdChartSet.id);
    await createEntries(
      transaction,
      createdChartSet.id,
      profile.id,
      DEFAULT_CHART_RULES.positionLimits,
      0,
      undefined,
      undefined,
      DEFAULT_CHART_RULES.rankingTieBreaker,
    );

    const [weeks] = await transaction
      .select({ value: count() })
      .from(chartPeriod)
      .where(eq(chartPeriod.chartSetId, createdChartSet.id));
    const [entries] = await transaction
      .select({ value: count() })
      .from(chartEntry)
      .innerJoin(chartEdition, eq(chartEntry.editionId, chartEdition.id))
      .innerJoin(chartPeriod, eq(chartEdition.periodId, chartPeriod.id))
      .where(eq(chartPeriod.chartSetId, createdChartSet.id));

    return {
      created: true,
      firstPeriodStart,
      weekCount: weeks.value,
      entryCount: entries.value,
      newWeeks: weeks.value,
    };
  });
}

async function createPeriods(transaction: Parameters<Parameters<typeof database.transaction>[0]>[0], chartSetId: number) {
  await transaction.execute(sql`
    WITH settings AS (
      SELECT id, first_period_start, timezone, week_starts_on,
        date_trunc('day', now() AT TIME ZONE timezone)
        - ((extract(dow FROM now() AT TIME ZONE timezone)::int - week_starts_on + 7) % 7) * interval '1 day' AS current_start_local
      FROM chart_set
      WHERE id = ${chartSetId}
    ), periods AS (
      SELECT id AS chart_set_id,
        week_offset + 1 AS week_number,
        ((first_period_start AT TIME ZONE timezone) + week_offset * interval '7 days') AT TIME ZONE timezone AS starts_at,
        ((first_period_start AT TIME ZONE timezone) + (week_offset + 1) * interval '7 days') AT TIME ZONE timezone AS ends_at
      FROM settings
      CROSS JOIN LATERAL generate_series(
        0,
        (((current_start_local - interval '7 days')::date - (first_period_start AT TIME ZONE timezone)::date) / 7)
      ) AS offsets(week_offset)
    )
    INSERT INTO chart_period (chart_set_id, week_number, starts_at, ends_at)
    SELECT chart_set_id, week_number, starts_at, ends_at FROM periods
    ON CONFLICT (chart_set_id, week_number) DO NOTHING
  `);
}

async function removeIncompletePeriods(transaction: Parameters<Parameters<typeof database.transaction>[0]>[0], chartSetId: number) {
  await transaction.execute(sql`
    DELETE FROM chart_entry
    WHERE edition_id IN (
      SELECT edition.id FROM chart_edition AS edition
      JOIN chart_period AS period ON period.id = edition.period_id
      WHERE period.chart_set_id = ${chartSetId} AND period.ends_at > now()
    )
  `);
  await transaction.execute(sql`
    DELETE FROM chart_edition
    WHERE period_id IN (
      SELECT id FROM chart_period WHERE chart_set_id = ${chartSetId} AND ends_at > now()
    )
  `);
  await transaction.execute(sql`
    DELETE FROM chart_period WHERE chart_set_id = ${chartSetId} AND ends_at > now()
  `);
}

async function createEditions(transaction: Parameters<Parameters<typeof database.transaction>[0]>[0], chartSetId: number) {
  await transaction.execute(sql`
    INSERT INTO chart_edition (period_id, kind, status)
    SELECT period.id, kinds.kind,
      CASE WHEN period.ends_at + interval '48 hours' <= now()
        THEN 'final'::edition_status ELSE 'open'::edition_status END
    FROM chart_period AS period
    CROSS JOIN (VALUES
      ('artist'::chart_kind), ('album'::chart_kind), ('track'::chart_kind)
    ) AS kinds(kind)
    WHERE period.chart_set_id = ${chartSetId}
    ON CONFLICT (period_id, kind) DO NOTHING
  `);
}

async function createEntries(
  transaction: ChartTransaction,
  chartSetId: number,
  profileId: number,
  positionLimits: ChartPositionLimits,
  afterWeekNumber = 0,
  selectedWeekNumbers?: number[],
  kinds: ChartKind[] = ["artist", "album", "track"],
  rankingTieBreaker: RankingTieBreaker = DEFAULT_CHART_RULES.rankingTieBreaker,
) {
  const periodFilter = selectedWeekNumbers
    ? sql`AND week_number IN (${sql.join(selectedWeekNumbers.map((weekNumber) => sql`${weekNumber}`), sql`, `)})`
    : sql`AND week_number > ${afterWeekNumber}`;
  const kindFilter = sql.join(kinds.map((kind) => sql`${kind}::chart_kind`), sql`, `);
  const lastPlayOrder = rankingTieBreaker === "newest-scrobble" ? sql`last_play DESC` : sql`last_play ASC`;
  await transaction.execute(sql`
    WITH periods AS (
      SELECT id, starts_at, ends_at FROM chart_period
      WHERE chart_set_id = ${chartSetId} ${periodFilter}
    ), item_totals AS (
      SELECT period.id AS period_id, 'track'::chart_kind AS kind,
        item.id AS item_id, item.title AS display_name,
        count(*)::integer AS plays, max(play.played_at) AS last_play
      FROM periods AS period
      JOIN scrobble AS play ON play.played_at >= period.starts_at AND play.played_at < period.ends_at
        AND play.profile_id = ${profileId} AND play.removed_at IS NULL
      JOIN track AS item ON item.id = play.track_id
      GROUP BY period.id, item.id, item.title

      UNION ALL

      SELECT period.id, 'artist'::chart_kind,
        item.id, item.name, count(*)::integer, max(play.played_at)
      FROM periods AS period
      JOIN scrobble AS play ON play.played_at >= period.starts_at AND play.played_at < period.ends_at
        AND play.profile_id = ${profileId} AND play.removed_at IS NULL
      JOIN track AS played_track ON played_track.id = play.track_id
      JOIN artist AS item ON item.id = played_track.primary_artist_id
      GROUP BY period.id, item.id, item.name

      UNION ALL

      SELECT period.id, 'album'::chart_kind,
        item.id, item.title, count(*)::integer, max(play.played_at)
      FROM periods AS period
      JOIN scrobble AS play ON play.played_at >= period.starts_at AND play.played_at < period.ends_at
        AND play.profile_id = ${profileId} AND play.removed_at IS NULL
      JOIN album AS item ON item.id = play.album_id
      GROUP BY period.id, item.id, item.title
    ), ranked AS (
      SELECT *, row_number() OVER (
        PARTITION BY period_id, kind
        ORDER BY plays DESC, ${lastPlayOrder}, item_id ASC
      ) AS position
      FROM item_totals
    )
    INSERT INTO chart_entry (edition_id, artist_id, album_id, track_id, position, plays, display_name)
    SELECT edition.id,
      CASE WHEN ranked.kind = 'artist' THEN ranked.item_id END,
      CASE WHEN ranked.kind = 'album' THEN ranked.item_id END,
      CASE WHEN ranked.kind = 'track' THEN ranked.item_id END,
      ranked.position::integer, ranked.plays, ranked.display_name
    FROM ranked
    JOIN chart_edition AS edition ON edition.period_id = ranked.period_id AND edition.kind = ranked.kind
    WHERE ranked.position <= CASE ranked.kind
        WHEN 'artist'::chart_kind THEN ${positionLimits.artist}
        WHEN 'album'::chart_kind THEN ${positionLimits.album}
        ELSE ${positionLimits.track}
      END
      AND ranked.kind IN (${kindFilter})
  `);
}

export async function recalculateChartEntries(
  transaction: ChartTransaction,
  chartSetId: number,
  profileId: number,
  positionLimits: ChartPositionLimits,
  weekNumbers: number[],
  kinds: ChartKind[],
  rankingTieBreaker: RankingTieBreaker = DEFAULT_CHART_RULES.rankingTieBreaker,
): Promise<void> {
  if (weekNumbers.length === 0 || kinds.length === 0) return;

  const weekFilter = sql.join(weekNumbers.map((weekNumber) => sql`${weekNumber}`), sql`, `);
  const kindFilter = sql.join(kinds.map((kind) => sql`${kind}::chart_kind`), sql`, `);
  await transaction.execute(sql`
    DELETE FROM chart_entry AS entry
    USING chart_edition AS edition, chart_period AS period
    WHERE entry.edition_id = edition.id
      AND edition.period_id = period.id
      AND period.chart_set_id = ${chartSetId}
      AND period.week_number IN (${weekFilter})
      AND edition.kind IN (${kindFilter})
  `);

  await createEntries(transaction, chartSetId, profileId, positionLimits, 0, weekNumbers, kinds, rankingTieBreaker);

  await transaction.execute(sql`
    UPDATE chart_edition AS edition
    SET revision = edition.revision + 1
    FROM chart_period AS period
    WHERE edition.period_id = period.id
      AND period.chart_set_id = ${chartSetId}
      AND period.week_number IN (${weekFilter})
      AND edition.kind IN (${kindFilter})
  `);
}

export async function rebuildChartHistory(
  transaction: ChartTransaction,
  chartSetId: number,
  profileId: number,
  positionLimits: ChartPositionLimits,
  rankingTieBreaker: RankingTieBreaker,
): Promise<number[]> {
  await transaction.execute(sql`
    DELETE FROM chart_entry AS entry
    USING chart_edition AS edition, chart_period AS period
    WHERE entry.edition_id = edition.id
      AND edition.period_id = period.id
      AND period.chart_set_id = ${chartSetId}
  `);
  await transaction.execute(sql`
    DELETE FROM chart_edition
    WHERE period_id IN (
      SELECT id FROM chart_period WHERE chart_set_id = ${chartSetId}
    )
  `);
  await transaction.delete(chartPeriod).where(eq(chartPeriod.chartSetId, chartSetId));

  await createPeriods(transaction, chartSetId);
  await createEditions(transaction, chartSetId);
  const periods = await transaction.select({ weekNumber: chartPeriod.weekNumber })
    .from(chartPeriod).where(eq(chartPeriod.chartSetId, chartSetId))
    .orderBy(asc(chartPeriod.weekNumber));
  const weekNumbers = periods.map((period) => period.weekNumber);
  if (weekNumbers.length > 0) {
    await createEntries(transaction, chartSetId, profileId, positionLimits, 0, weekNumbers, undefined, rankingTieBreaker);
  }
  return weekNumbers;
}
