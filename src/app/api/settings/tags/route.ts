import { NextResponse } from "next/server";
import type { ChartKind } from "@/domain/charts/types";
import { findProfileId } from "@/infrastructure/database/catalog";
import {
  mergeCatalogTags,
  previewCatalogTagMerge,
  renameCatalogTag,
  searchCatalogTags,
} from "@/infrastructure/database/catalog-tags";

export const dynamic = "force-dynamic";

const chartKinds = new Set<ChartKind>(["artist", "album", "track"]);

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const kind = searchParams.get("kind") ?? "artist";
  const query = searchParams.get("q") ?? "";
  if (!chartKinds.has(kind as ChartKind)) {
    return NextResponse.json({ error: "Tipo de tag inválido." }, { status: 400 });
  }
  if (query.length > 100) {
    return NextResponse.json({ error: "A busca deve ter até 100 caracteres." }, { status: 400 });
  }

  try {
    const profileId = await getConfiguredProfileId();
    if (profileId instanceof NextResponse) return profileId;
    const items = await searchCatalogTags(profileId, kind as ChartKind, query);
    return NextResponse.json({ items });
  } catch (cause) {
    console.error("[settings/tags] Failed to search catalog tags.", cause);
    return NextResponse.json({ error: "Não foi possível carregar as tags." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo da requisição inválido." }, { status: 400 });
    }
    throw cause;
  }
  if (!isRecord(payload) || typeof payload.action !== "string"
    || typeof payload.kind !== "string" || !chartKinds.has(payload.kind as ChartKind)) {
    return NextResponse.json({ error: "Ação ou tipo de tag inválido." }, { status: 400 });
  }

  const kind = payload.kind as ChartKind;
  try {
    const profileId = await getConfiguredProfileId();
    if (profileId instanceof NextResponse) return profileId;

    if (payload.action === "rename") {
      const itemId = parsePositiveId(payload.itemId);
      const name = parseName(payload.name);
      if (itemId === null || name === null) {
        return NextResponse.json({ error: "Informe o item e um nome válido de até 200 caracteres." }, { status: 400 });
      }
      const updated = await renameCatalogTag(profileId, kind, itemId, name);
      if (!updated) return NextResponse.json({ error: "O item não existe mais ou já foi mesclado." }, { status: 404 });
      return NextResponse.json({ action: "rename", name });
    }

    if (payload.action === "preview" || payload.action === "merge") {
      const sourceIds = parseIds(payload.sourceIds);
      const targetId = parsePositiveId(payload.targetId);
      const name = payload.action === "merge" ? parseName(payload.name) : "";
      if (!sourceIds || targetId === null || name === null) {
        return NextResponse.json({ error: "Selecione os itens de origem, o destino e um nome canônico válido." }, { status: 400 });
      }
      const preview = payload.action === "preview"
        ? await previewCatalogTagMerge(profileId, kind, sourceIds, targetId)
        : await mergeCatalogTags(profileId, kind, sourceIds, targetId, name);
      return NextResponse.json({ action: payload.action, ...preview });
    }

    return NextResponse.json({ error: "Ação não suportada." }, { status: 400 });
  } catch (cause) {
    if (cause instanceof RangeError) {
      return NextResponse.json({ error: cause.message }, { status: 400 });
    }
    console.error(`[settings/tags] Failed to process ${kind} operation.`, cause);
    return NextResponse.json({ error: "Não foi possível concluir a operação. Nenhuma alteração foi salva." }, { status: 500 });
  }
}

async function getConfiguredProfileId(): Promise<number | NextResponse> {
  const username = process.env.SONORA_LASTFM_USERNAME?.trim();
  if (!username) return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  const profileId = await findProfileId(username);
  if (profileId === null) {
    return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  }
  return profileId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parsePositiveId(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) return null;
  return value;
}

function parseIds(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) return null;
  const ids = value.map(parsePositiveId);
  if (ids.some((id) => id === null)) return null;
  return ids.filter((id): id is number => id !== null);
}

function parseName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!name || name.length > 200 || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}
