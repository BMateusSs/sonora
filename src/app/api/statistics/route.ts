import { NextResponse } from "next/server";
import type { ChartKind } from "@/domain/charts/types";
import { findProfileId, getStatisticsPage, type StatisticsMetric } from "@/infrastructure/database/catalog";

export const dynamic = "force-dynamic";

const kinds = new Set<ChartKind>(["artist", "album", "track"]);
const metrics = new Set<StatisticsMetric>([
  "sales", "number-one-weeks", "chart-weeks", "consecutive-weeks", "weekly-plays",
  "weekly-plays-growth", "weekly-position-gains", "best-debuts", "artist-weekly-dominance", "album-track-peaks",
  "artist-track-peaks", "artist-album-peaks",
  "album-certifications", "track-certifications", "artist-certifications",
]);

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kindValue = params.get("kind") ?? "track";
  const metricValue = params.get("metric");
  const pageValue = params.get("page") ?? "1";
  const topValue = params.get("top") ?? "1";

  if (!kinds.has(kindValue as ChartKind)) {
    return NextResponse.json({ error: "kind deve ser artist, album ou track." }, { status: 400 });
  }
  if (metricValue !== null && !metrics.has(metricValue as StatisticsMetric)) {
    return NextResponse.json({ error: "metric inválida." }, { status: 400 });
  }
  if (!/^\d+$/.test(pageValue) || Number(pageValue) < 1) {
    return NextResponse.json({ error: "page precisa ser um inteiro maior que zero." }, { status: 400 });
  }
  if (!/^\d+$/.test(topValue) || Number(topValue) < 1) {
    return NextResponse.json({ error: "top precisa ser um inteiro maior que zero." }, { status: 400 });
  }

  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  let result;
  try {
    result = await getStatisticsPage(
      profileId,
      kindValue as ChartKind,
      metricValue as StatisticsMetric | null,
      Number(pageValue),
      Number(topValue),
    );
  } catch (error) {
    if (error instanceof RangeError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
