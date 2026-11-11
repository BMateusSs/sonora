import "dotenv/config";
import { importScrobbles } from "@/infrastructure/database/import-scrobbles";
import { fetchRecentTracks } from "@/infrastructure/lastfm/client";

async function main() {
  const apiKey = process.env.SONORA_LASTFM_API_KEY;
  const username = process.env.SONORA_LASTFM_USERNAME;

  if (!apiKey || !username) {
    throw new Error("Defina SONORA_LASTFM_API_KEY e SONORA_LASTFM_USERNAME no arquivo .env.");
  }

  const page = await fetchRecentTracks({ apiKey, username }, 1, 10);
  const summary = await importScrobbles(page.username, page.tracks);
  console.log(`Importação de amostra concluída: ${summary.inserted} novos scrobbles; ${summary.duplicates} já existiam.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
