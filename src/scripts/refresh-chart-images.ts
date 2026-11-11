import "dotenv/config";
import { refreshLatestChartImages } from "@/infrastructure/database/refresh-chart-images";
import { database } from "@/infrastructure/database/client";

async function main() {
  const username = process.env.SONORA_LASTFM_USERNAME;
  const apiKey = process.env.SONORA_LASTFM_API_KEY;
  const spotifyClientId = process.env.SONORA_SPOTIFY_CLIENT_ID;
  const spotifyClientSecret = process.env.SONORA_SPOTIFY_CLIENT_SECRET;
  if (!username || !apiKey || !spotifyClientId || !spotifyClientSecret) {
    throw new Error("Defina as credenciais do Last.fm e do Spotify no arquivo .env.");
  }

  const scope = process.argv.includes("--all") ? "all" : "latest";
  const summary = await refreshLatestChartImages(username, apiKey, spotifyClientId, spotifyClientSecret, scope);
  console.log(`Imagens encontradas (${scope === "all" ? "todo o histórico" : "chart mais recente"}): ${summary.artistsFound} artistas e ${summary.albumsFound} álbuns.`);
  console.log(`Faixas associadas a capas de álbum: ${summary.tracksWithArtwork}. Consultas ignoradas pelo cache: ${summary.lookupsSkippedFromCache}.`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.$client.end();
  });
