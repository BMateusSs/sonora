export interface FoundImage {
  provider: "lastfm" | "cover_art_archive" | "spotify";
  providerKey: string;
  imageUrl: string;
  thumbnailUrl: string | null;
  sourcePageUrl: string | null;
  credit: string;
}

interface SpotifyImage {
  url?: unknown;
  width?: unknown;
  height?: unknown;
}

interface SpotifyArtist {
  name?: unknown;
  images?: SpotifyImage[];
  external_urls?: { spotify?: unknown };
}

interface SpotifyAlbum {
  name?: unknown;
  artists?: Array<{ name?: unknown }>;
  images?: SpotifyImage[];
  external_urls?: { spotify?: unknown };
}

interface SpotifySearchResponse {
  artists?: { items?: SpotifyArtist[] };
  albums?: { items?: SpotifyAlbum[] };
}

interface SpotifyTokenResponse {
  access_token?: string;
  expires_in?: number;
}

let spotifyAccessToken: { value: string; expiresAt: number } | null = null;

export async function findSpotifyArtistImage(
  clientId: string,
  clientSecret: string,
  artistName: string,
): Promise<FoundImage | null> {
  const query = `artist:${escapeSpotifyQuery(artistName)}`;
  const response = await searchSpotify(clientId, clientSecret, query, "artist");
  const targetName = normalizeMusicName(artistName);
  const match = (response.artists?.items ?? []).find((item) =>
    typeof item.name === "string" && normalizeMusicName(item.name) === targetName,
  );
  if (!match) return null;

  return toSpotifyImage(match.images, match.external_urls?.spotify);
}

export async function findSpotifyAlbumImage(
  clientId: string,
  clientSecret: string,
  album: { title: string; artistName: string },
): Promise<FoundImage | null> {
  const query = `album:${escapeSpotifyQuery(album.title)} artist:${escapeSpotifyQuery(album.artistName)}`;
  const response = await searchSpotify(clientId, clientSecret, query, "album");
  const targetTitle = normalizeMusicName(album.title);
  const targetArtist = normalizeMusicName(album.artistName);
  const match = (response.albums?.items ?? []).find((item) =>
    typeof item.name === "string" && normalizeMusicName(item.name) === targetTitle &&
    (item.artists ?? []).some((artist) => typeof artist.name === "string" && normalizeMusicName(artist.name) === targetArtist),
  );
  if (!match) return null;

  return toSpotifyImage(match.images, match.external_urls?.spotify);
}

async function searchSpotify(
  clientId: string,
  clientSecret: string,
  query: string,
  type: "artist" | "album",
): Promise<SpotifySearchResponse> {
  const token = await getSpotifyAccessToken(clientId, clientSecret);
  const url = new URL("https://api.spotify.com/v1/search");
  url.search = new URLSearchParams({ q: query, type, limit: "10", market: "BR" }).toString();
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 429) throw new Error("Spotify HTTP 429: limite de consultas temporário.");
  if (!response.ok) throw new Error(`Spotify respondeu HTTP ${response.status}.`);
  return await response.json() as SpotifySearchResponse;
}

async function getSpotifyAccessToken(clientId: string, clientSecret: string): Promise<string> {
  if (spotifyAccessToken && spotifyAccessToken.expiresAt > Date.now() + 30_000) return spotifyAccessToken.value;

  const basicCredentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicCredentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Spotify OAuth respondeu HTTP ${response.status}.`);
  const payload = await response.json() as SpotifyTokenResponse;
  if (!payload.access_token || !payload.expires_in) throw new Error("Spotify não retornou um token de acesso válido.");

  spotifyAccessToken = {
    value: payload.access_token,
    expiresAt: Date.now() + payload.expires_in * 1000,
  };
  return spotifyAccessToken.value;
}

function toSpotifyImage(
  images: SpotifyImage[] | undefined,
  spotifyUrl: unknown,
): FoundImage | null {
  const usableImages = (images ?? []).flatMap((image) => {
    const url = typeof image.url === "string" ? image.url : "";
    if (!url.startsWith("https://")) return [];
    return [{ url, width: typeof image.width === "number" ? image.width : 0 }];
  }).sort((left, right) => right.width - left.width);
  const largestImage = usableImages[0];
  if (!largestImage) return null;

  const thumbnail = usableImages.find((image) => image.width <= 300) ?? largestImage;
  return {
    provider: "spotify",
    providerKey: largestImage.url,
    imageUrl: largestImage.url,
    thumbnailUrl: thumbnail.url,
    sourcePageUrl: typeof spotifyUrl === "string" ? spotifyUrl : null,
    credit: "Spotify",
  };
}

function escapeSpotifyQuery(value: string): string {
  return value.replace(/[\\:"']/g, " ").trim();
}

function normalizeMusicName(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("en-US").replace(/[^a-z0-9]+/g, " ").trim();
}

interface LastFmImage {
  "#text"?: unknown;
  size?: unknown;
}

interface LastFmInfoResponse {
  error?: number;
  message?: string;
  artist?: { url?: string; image?: LastFmImage | LastFmImage[] };
  album?: { url?: string; mbid?: string; image?: LastFmImage | LastFmImage[] };
}

export async function findLastFmArtistImage(
  apiKey: string,
  artist: { name: string; mbid: string | null },
): Promise<FoundImage | null> {
  const params: Record<string, string> = artist.mbid ? { mbid: artist.mbid } : { artist: artist.name };
  const response = await requestLastFmInfo(apiKey, "artist.getInfo", params);
  const image = chooseLargestImage(response.artist?.image);
  if (!image) return null;

  return {
    provider: "lastfm",
    providerKey: image.url,
    imageUrl: image.url,
    thumbnailUrl: image.thumbnailUrl,
    sourcePageUrl: response.artist?.url ?? null,
    credit: "Last.fm",
  };
}

export async function findLastFmAlbumImage(
  apiKey: string,
  album: { title: string; artistName: string; mbid: string | null },
): Promise<{ image: FoundImage | null; mbid: string | null }> {
  const params: Record<string, string> = album.mbid
    ? { mbid: album.mbid }
    : { artist: album.artistName, album: album.title };
  const response = await requestLastFmInfo(apiKey, "album.getInfo", params);
  const image = chooseLargestImage(response.album?.image);

  return {
    image: image ? {
      provider: "lastfm",
      providerKey: image.url,
      imageUrl: image.url,
      thumbnailUrl: image.thumbnailUrl,
      sourcePageUrl: response.album?.url ?? null,
      credit: "Last.fm",
    } : null,
    mbid: response.album?.mbid || album.mbid,
  };
}

/** Resolves a release front thumbnail without downloading the image. */
export async function findCoverArtArchiveImage(mbid: string): Promise<FoundImage | null> {
  if (!isMbid(mbid)) return null;

  const imageUrl = `https://coverartarchive.org/release/${mbid}/front-500`;
  const response = await fetch(imageUrl, {
    method: "HEAD",
    redirect: "follow",
    headers: { "User-Agent": "SonoraCharts/0.1 (local chart artwork lookup)" },
    signal: AbortSignal.timeout(20_000),
  });

  if (response.status === 404) return null;
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
    throw new Error(`Cover Art Archive respondeu HTTP ${response.status}.`);
  }

  return {
    provider: "cover_art_archive",
    providerKey: response.url || imageUrl,
    imageUrl: response.url || imageUrl,
    thumbnailUrl: response.url || imageUrl,
    sourcePageUrl: `https://musicbrainz.org/release-group/${mbid}`,
    credit: "Cover Art Archive / MusicBrainz",
  };
}

async function requestLastFmInfo(
  apiKey: string,
  method: "artist.getInfo" | "album.getInfo",
  params: Record<string, string>,
): Promise<LastFmInfoResponse> {
  const url = new URL("https://ws.audioscrobbler.com/2.0/");
  url.search = new URLSearchParams({ method, api_key: apiKey, format: "json", ...params }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Last.fm respondeu HTTP ${response.status}.`);

  const payload = (await response.json()) as LastFmInfoResponse;
  if (typeof payload.error === "number") {
    throw new Error(`Last.fm (${payload.error}): ${payload.message ?? "erro ao buscar imagem"}`);
  }
  return payload;
}

function chooseLargestImage(value: LastFmImage | LastFmImage[] | undefined): { url: string; thumbnailUrl: string | null } | null {
  if (!value) return null;
  const images = Array.isArray(value) ? value : [value];
  const usable = images.flatMap((image) => {
    const url = typeof image["#text"] === "string" ? image["#text"].trim() : "";
    if (!url.startsWith("https://") || isPlaceholderImage(url)) return [];
    const size = typeof image.size === "string" ? image.size.toLowerCase() : "";
    return [{ url, size }];
  });
  const priority = ["mega", "extralarge", "large", "medium", "small"];
  usable.sort((left, right) => priority.indexOf(left.size) - priority.indexOf(right.size));
  if (usable.length === 0) return null;

  const largest = usable[0];
  const thumbnail = usable.find((image) => image.size === "large" || image.size === "medium");
  return { url: largest.url, thumbnailUrl: thumbnail?.url ?? largest.url };
}

function isPlaceholderImage(url: string): boolean {
  return url.toLowerCase().includes("2a96cbd8b46e442fc41c2b86b821562f");
}

function isMbid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
