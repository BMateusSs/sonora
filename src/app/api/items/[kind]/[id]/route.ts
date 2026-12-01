import { NextResponse } from "next/server";
import type { ChartKind } from "@/domain/charts/types";
import {
  findProfileId,
  clearAlbumDebutWeek,
  deleteCatalogItemFromArtist,
  getCatalogItem,
  getAlbumDebutWeek,
  getItemYearEndHistory,
  getChartLimits,
  getRelatedCatalogItems,
  saveAlbumDebutWeek,
  saveCatalogItemImage,
} from "@/infrastructure/database/catalog";

export const dynamic = "force-dynamic";

const chartKinds = new Set<ChartKind>(["artist", "album", "track"]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  const { kind: kindValue, id: idValue } = await context.params;
  if (!chartKinds.has(kindValue as ChartKind) || !/^\d+$/.test(idValue)) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }
  const kind = kindValue as ChartKind;
  const id = Number(idValue);
  if (!Number.isSafeInteger(id) || id < 1) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }

  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const [item, chartLimits, yearEndHistory, albumDebutWeek] = await Promise.all([
    getCatalogItem(profileId, kind, id),
    getChartLimits(profileId, kind),
    getItemYearEndHistory(profileId, kind, id),
    kind === "album" ? getAlbumDebutWeek(profileId, id) : Promise.resolve(null),
  ]);
  if (!item) return NextResponse.json({ error: "Item não encontrado." }, { status: 404 });

  const relatedKind: ChartKind | null = kind === "artist" ? null : kind === "album" ? "track" : "album";
  const related = kind === "artist"
    ? {
        albums: await getRelatedCatalogItems(profileId, "artist", id, "album"),
        tracks: await getRelatedCatalogItems(profileId, "artist", id, "track"),
      }
    : relatedKind
      ? { [relatedKind === "track" ? "tracks" : "albums"]: await getRelatedCatalogItems(profileId, kind, id, relatedKind) }
      : {};

  return NextResponse.json({ item, related, ...chartLimits, yearEndHistory, albumDebutWeek }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  const { kind: kindValue, id: idValue } = await context.params;
  const artistIdValue = new URL(request.url).searchParams.get("artistId") ?? "";
  if ((kindValue !== "album" && kindValue !== "track")
    || !/^\d+$/.test(idValue)
    || !/^\d+$/.test(artistIdValue)) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }

  const itemId = Number(idValue);
  const artistId = Number(artistIdValue);
  if (!Number.isSafeInteger(itemId) || itemId < 1 || !Number.isSafeInteger(artistId) || artistId < 1) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }

  const deleted = await deleteCatalogItemFromArtist(artistId, kindValue, itemId);
  if (!deleted) return NextResponse.json({ error: "Item não encontrado para este artista." }, { status: 404 });

  return NextResponse.json({ deleted: true });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ kind: string; id: string }> },
) {
  const { kind: kindValue, id: idValue } = await context.params;
  if (!chartKinds.has(kindValue as ChartKind) || !/^\d+$/.test(idValue)) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }
  const kind = kindValue as ChartKind;
  const itemId = Number(idValue);
  if (!Number.isSafeInteger(itemId) || itemId < 1) {
    return NextResponse.json({ error: "Item inválido." }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo da requisição inválido." }, { status: 400 });
    }
    throw cause;
  }
  if (typeof payload !== "object" || payload === null) {
    return NextResponse.json({ error: "Corpo da requisição inválido." }, { status: 400 });
  }
  if ("albumDebutWeek" in payload) {
    if (kind !== "album") {
      return NextResponse.json({ error: "A estreia manual só pode ser definida para álbuns." }, { status: 400 });
    }
    const weekNumber = payload.albumDebutWeek;
    if (weekNumber !== null && (typeof weekNumber !== "number" || !Number.isSafeInteger(weekNumber) || weekNumber < 1)) {
      return NextResponse.json({ error: "Informe uma semana válida para a estreia." }, { status: 400 });
    }

    const username = process.env.SONORA_LASTFM_USERNAME;
    if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
    const profileId = await findProfileId(username);
    if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

    if (weekNumber === null) {
      const cleared = await clearAlbumDebutWeek(profileId, itemId);
      if (!cleared) return NextResponse.json({ error: "Álbum não encontrado." }, { status: 404 });
      return NextResponse.json({ albumDebutWeek: null });
    }

    const saved = await saveAlbumDebutWeek(profileId, itemId, weekNumber);
    if (!saved) return NextResponse.json({ error: "A semana selecionada não é uma aparição válida deste álbum." }, { status: 400 });
    return NextResponse.json({ albumDebutWeek: weekNumber });
  }
  if (typeof payload !== "object" || payload === null || !("imageUrl" in payload)
    || typeof payload.imageUrl !== "string" || payload.imageUrl.length > 2048) {
    return NextResponse.json({ error: "Informe uma URL de imagem válida." }, { status: 400 });
  }

  let imageUrl: URL;
  try {
    imageUrl = new URL(payload.imageUrl);
  } catch {
    return NextResponse.json({ error: "Informe uma URL de imagem válida." }, { status: 400 });
  }
  if ((imageUrl.protocol !== "http:" && imageUrl.protocol !== "https:")
    || imageUrl.username || imageUrl.password) {
    return NextResponse.json({ error: "A URL deve usar HTTP ou HTTPS e não pode conter credenciais." }, { status: 400 });
  }

  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });

  const saved = await saveCatalogItemImage(profileId, kind, itemId, imageUrl.toString());
  if (!saved) return NextResponse.json({ error: "Item não encontrado." }, { status: 404 });
  return NextResponse.json({ imageUrl: imageUrl.toString() });
}
