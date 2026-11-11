import { NextResponse } from "next/server";
import type { CatalogSort, ChartKind } from "@/domain/charts/types";
import { findProfileId, getCatalogPage } from "@/infrastructure/database/catalog";

export const dynamic = "force-dynamic";

const chartKinds = new Set<ChartKind>(["artist", "album", "track"]);
const catalogSorts = new Set<CatalogSort>(["weeks", "peak", "plays", "points", "sales"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const kindValue = url.searchParams.get("kind") ?? "artist";
  const pageValue = url.searchParams.get("page") ?? "1";
  const sortValue = url.searchParams.get("sort") ?? "points";
  if (!chartKinds.has(kindValue as ChartKind)) {
    return NextResponse.json({ error: "kind deve ser artist, album ou track." }, { status: 400 });
  }
  if (!/^\d+$/.test(pageValue) || Number(pageValue) < 1) {
    return NextResponse.json({ error: "page precisa ser um inteiro maior que zero." }, { status: 400 });
  }
  if (!catalogSorts.has(sortValue as CatalogSort)) {
    return NextResponse.json({ error: "sort deve ser weeks, peak, plays, points ou sales." }, { status: 400 });
  }

  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const page = await getCatalogPage(profileId, kindValue as ChartKind, Number(pageValue), sortValue as CatalogSort);
  return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
}
