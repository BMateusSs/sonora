import { NextResponse } from "next/server";
import type { ChartSettingsInput } from "@/infrastructure/database/chart-settings";
import type { CertificationThresholds, CertificationThresholdsByKind, ChartPositionLimits, RankingTieBreaker, SalesWeights } from "@/domain/charts/settings";
import { findProfileId } from "@/infrastructure/database/catalog";
import { getChartSettings, getSuggestedFirstPeriodStart, saveChartSettings } from "@/infrastructure/database/chart-settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const profileId = await getConfiguredProfileId();
    if (profileId instanceof NextResponse) return profileId;
    const settings = await getChartSettings(profileId);
    if (!settings) return NextResponse.json({ error: "Chart ainda não foi criado." }, { status: 404 });
    const query = new URL(request.url).searchParams;
    const timezone = query.get("timezone") ?? settings.timezone;
    const weekStartsOnValue = query.get("weekStartsOn");
    const weekStartsOn = weekStartsOnValue === null ? settings.weekStartsOn : Number(weekStartsOnValue);
    if (!isValidTimezone(timezone) || !isIntegerInRange(weekStartsOn, 0, 6)) {
      return NextResponse.json({ error: "Calendário inválido para o cálculo automático." }, { status: 400 });
    }
    const suggestedFirstPeriodStart = await getSuggestedFirstPeriodStart(profileId, timezone, weekStartsOn);
    return NextResponse.json({
      ...settings,
      firstPeriodStart: formatLocalDate(settings.firstPeriodStart, settings.timezone),
      suggestedFirstPeriodStart: formatLocalDate(suggestedFirstPeriodStart, timezone),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    console.error("[settings/charts] Failed to load chart settings.", cause);
    return NextResponse.json({ error: "Não foi possível carregar as configurações do chart." }, { status: 500 });
  }
}

function formatLocalDate(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export async function PUT(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo da requisição inválido." }, { status: 400 });
    }
    throw cause;
  }

  const settings = parseSettings(payload);
  if (!settings) return NextResponse.json({ error: "Uma ou mais configurações são inválidas." }, { status: 400 });

  try {
    const profileId = await getConfiguredProfileId();
    if (profileId instanceof NextResponse) return profileId;
    const result = await saveChartSettings(profileId, settings);
    return NextResponse.json({ ...settings, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    if (cause instanceof RangeError) return NextResponse.json({ error: cause.message }, { status: 400 });
    console.error("[settings/charts] Failed to save chart settings.", cause);
    return NextResponse.json({ error: "Não foi possível salvar as configurações do chart." }, { status: 500 });
  }
}

async function getConfiguredProfileId(): Promise<number | NextResponse> {
  const username = process.env.SONORA_LASTFM_USERNAME?.trim();
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  return profileId;
}

function parseSettings(value: unknown): ChartSettingsInput | null {
  if (!isRecord(value)
    || typeof value.timezone !== "string"
    || value.timezone.length > 100
    || !isValidTimezone(value.timezone)
    || typeof value.firstPeriodStart !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(value.firstPeriodStart)
    || !isIntegerInRange(value.weekStartsOn, 0, 6)
    || !isPositionLimits(value.positionLimits)
    || (value.rankingTieBreaker !== "oldest-scrobble" && value.rankingTieBreaker !== "newest-scrobble")
    || !isSalesWeights(value.salesWeights)
    || !isCertificationThresholdsByKind(value.certificationThresholds)) {
    return null;
  }
  return {
    timezone: value.timezone,
    firstPeriodStart: value.firstPeriodStart,
    weekStartsOn: value.weekStartsOn,
    positionLimits: value.positionLimits as ChartPositionLimits,
    rankingTieBreaker: value.rankingTieBreaker as RankingTieBreaker,
    salesWeights: value.salesWeights as SalesWeights,
    certificationThresholds: value.certificationThresholds as CertificationThresholdsByKind,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isPositionLimits(value: unknown): value is ChartPositionLimits {
  return isRecord(value)
    && isIntegerInRange(value.artist, 1, 100)
    && isIntegerInRange(value.album, 1, 100)
    && isIntegerInRange(value.track, 1, 100);
}

function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function isSalesWeights(value: unknown): value is SalesWeights {
  if (!isRecord(value) || !isRecord(value.album) || !isRecord(value.track)) return false;
  return [value.album.plays, value.album.points, value.track.plays, value.track.points]
    .every((weight) => isIntegerInRange(weight, 0, 1_000_000_000));
}

function isCertificationThresholds(value: unknown): value is CertificationThresholds {
  if (!isRecord(value)
    || !isIntegerInRange(value.gold, 1, Number.MAX_SAFE_INTEGER)
    || !isIntegerInRange(value.platinum, 1, Number.MAX_SAFE_INTEGER)
    || !isIntegerInRange(value.diamond, 1, Number.MAX_SAFE_INTEGER)) return false;
  return value.gold < value.platinum && value.platinum < value.diamond;
}

function isCertificationThresholdsByKind(value: unknown): value is CertificationThresholdsByKind {
  return isRecord(value)
    && isCertificationThresholds(value.album)
    && isCertificationThresholds(value.track);
}
