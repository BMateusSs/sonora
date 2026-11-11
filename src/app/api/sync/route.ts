import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { createInitialChart } from "@/infrastructure/database/create-initial-chart";
import { database } from "@/infrastructure/database/client";
import { importScrobbles } from "@/infrastructure/database/import-scrobbles";
import { fetchRecentTracks, type RecentTracksPage } from "@/infrastructure/lastfm/client";
import { lastfmProfile, syncState } from "@/infrastructure/database/schema";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 200;
const PAGE_DELAY_MS = 300;

export async function POST() {
  const username = process.env.SONORA_LASTFM_USERNAME?.trim();
  const apiKey = process.env.SONORA_LASTFM_API_KEY;
  if (!username || !apiKey) {
    return NextResponse.json({ error: "Perfil Last.fm não configurado." }, { status: 500 });
  }

  const normalizedUsername = username.toLocaleLowerCase("en-US");
  const [profile] = await database.select({ id: lastfmProfile.id })
    .from(lastfmProfile)
    .where(eq(lastfmProfile.username, normalizedUsername))
    .limit(1);
  if (!profile) {
    return NextResponse.json({ error: "Perfil Last.fm ainda não foi importado." }, { status: 404 });
  }

  const [state] = await database.select({
    lastSyncedAt: syncState.lastSyncedAt,
    backfillStartedAt: syncState.backfillStartedAt,
    updatedAt: syncState.updatedAt,
  })
    .from(syncState)
    .where(eq(syncState.profileId, profile.id))
    .limit(1);
  if (!state) {
    return NextResponse.json({ error: "Estado da sincronização não encontrado." }, { status: 404 });
  }

  const syncedThrough = new Date();
  const cursor = state.lastSyncedAt ?? state.backfillStartedAt ?? state.updatedAt;
  const from = new Date(cursor.getTime() - 1_000);
  let pageNumber = 1;
  let received = 0;
  let inserted = 0;

  while (true) {
    let page: RecentTracksPage;
    try {
      page = await fetchRecentTracks(
        { apiKey, username: normalizedUsername },
        pageNumber,
        PAGE_SIZE,
        { from, to: syncedThrough },
      );
    } catch (error) {
      return NextResponse.json({
        error: error instanceof Error ? `Falha ao consultar o Last.fm: ${error.message}` : "Falha ao consultar o Last.fm.",
      }, { status: 502 });
    }
    const summary = await importScrobbles(page.username, page.tracks);
    received += summary.received;
    inserted += summary.inserted;

    const finished = page.tracks.length === 0
      || (page.totalPages > 0 && pageNumber >= page.totalPages)
      || (page.totalPages === 0 && page.tracks.length < PAGE_SIZE);
    if (finished) break;

    pageNumber += 1;
    await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS));
  }

  const chart = await createInitialChart(normalizedUsername);
  await database.update(syncState)
    .set({ lastSyncedAt: syncedThrough, updatedAt: syncedThrough })
    .where(eq(syncState.profileId, profile.id));

  return NextResponse.json({
    received,
    inserted,
    newWeeks: chart.newWeeks,
    updatedAt: syncedThrough.toISOString(),
  });
}
