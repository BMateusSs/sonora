import "dotenv/config";
import { fetchRecentTracks } from "@/infrastructure/lastfm/client";

async function main() {
  const apiKey = process.env.SONORA_LASTFM_API_KEY;
  const username = process.env.SONORA_LASTFM_USERNAME;

  if (!apiKey || !username) {
    throw new Error("Defina SONORA_LASTFM_API_KEY e SONORA_LASTFM_USERNAME no arquivo .env.");
  }

  const page = await fetchRecentTracks({ apiKey, username }, 1, 10);
  console.log(`Perfil: ${page.username}`);
  console.log(`Total informado pela API: ${page.totalScrobbles}`);
  console.log(`Páginas: ${page.totalPages}; reproduções válidas nesta amostra: ${page.tracks.length}`);
  console.table(page.tracks.map((track) => ({
    artist: track.artistName,
    album: track.albumName ?? "(sem álbum)",
    track: track.trackName,
    playedAt: track.playedAt.toISOString(),
  })));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
