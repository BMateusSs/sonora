import "dotenv/config";
import { getOrStartBackfill, saveBackfillProgress } from "@/infrastructure/database/backfill-state";
import { importScrobbles } from "@/infrastructure/database/import-scrobbles";
import { fetchRecentTracks, LastFmApiError } from "@/infrastructure/lastfm/client";

const PAGE_SIZE = 200;
const PAGE_DELAY_MS = 300;
const MAX_RETRIES = 5;

async function main() {
  const apiKey = process.env.SONORA_LASTFM_API_KEY;
  const username = process.env.SONORA_LASTFM_USERNAME;
  if (!apiKey || !username) {
    throw new Error("Defina SONORA_LASTFM_API_KEY e SONORA_LASTFM_USERNAME no arquivo .env.");
  }

  const state = await getOrStartBackfill(username);
  if (state.done) {
    console.log(`Backfill de ${username} já concluído (${state.totalPages} páginas).`);
    return;
  }

  console.log(`Backfill de ${username}: retomando na página ${state.nextPage}; limite fixo ${state.startedAt.toISOString()}.`);

  let pageNumber = state.nextPage;
  let totalPages = state.totalPages;
  let insertedTotal = 0;

  while (true) {
    const page = await fetchPageWithRetry(apiKey, username, pageNumber, state.startedAt);
    const summary = await importScrobbles(page.username, page.tracks);
    insertedTotal += summary.inserted;
    totalPages = page.totalPages || totalPages;

    const finished = page.tracks.length === 0
      || (totalPages > 0 && pageNumber >= totalPages)
      || (totalPages === 0 && page.tracks.length < PAGE_SIZE);

    await saveBackfillProgress(state.profileId, {
      nextPage: pageNumber + 1,
      totalPages,
      done: finished,
    });

    if (pageNumber === 1 || pageNumber % 10 === 0 || finished) {
      const totalLabel = totalPages > 0 ? totalPages : "?";
      console.log(`Página ${pageNumber}/${totalLabel}: ${summary.inserted} novos; ${summary.duplicates} já existentes.`);
    }

    if (finished) break;
    pageNumber += 1;
    await delay(PAGE_DELAY_MS);
  }

  console.log(`Backfill concluído. ${insertedTotal} scrobbles novos nesta execução.`);
}

async function fetchPageWithRetry(apiKey: string, username: string, page: number, to: Date) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      return await fetchRecentTracks({ apiKey, username }, page, PAGE_SIZE, { to });
    } catch (error) {
      const retryable = !(error instanceof LastFmApiError)
        || [8, 11, 16, 29].includes(error.code ?? -1);
      if (!retryable || attempt === MAX_RETRIES) throw error;

      const waitMs = Math.min(1_000 * 2 ** (attempt - 1), 16_000);
      console.warn(`Falha temporária na página ${page}; nova tentativa em ${waitMs / 1_000}s.`);
      await delay(waitMs);
    }
  }
  throw new Error("As tentativas de leitura do Last.fm se esgotaram.");
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Backfill interrompido. Rode novamente para retomar: ${message}`);
  process.exitCode = 1;
});
