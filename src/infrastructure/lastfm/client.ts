export interface LastFmScrobble {
  artistName: string;
  artistMbid: string | null;
  trackName: string;
  trackMbid: string | null;
  albumName: string | null;
  albumMbid: string | null;
  playedAt: Date;
}

export interface RecentTracksPage {
  username: string;
  page: number;
  totalPages: number;
  totalScrobbles: number;
  tracks: LastFmScrobble[];
}

interface LastFmTextValue {
  "#text"?: unknown;
  mbid?: unknown;
}

interface LastFmRecentTrack {
  artist?: LastFmTextValue | string;
  name?: unknown;
  mbid?: unknown;
  album?: LastFmTextValue | string;
  date?: { uts?: unknown };
  "@attr"?: { nowplaying?: unknown };
}

interface LastFmResponse {
  error?: number;
  message?: string;
  recenttracks?: {
    track?: LastFmRecentTrack | LastFmRecentTrack[];
    "@attr"?: {
      user?: string;
      page?: string;
      totalPages?: string;
      total?: string;
    };
  };
}

export class LastFmApiError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
    this.name = "LastFmApiError";
  }
}

export interface LastFmClientOptions {
  apiKey: string;
  username: string;
  fetchImplementation?: typeof fetch;
}

export interface LastFmTimeWindow {
  from?: Date;
  to?: Date;
}

/** Reads one page of public scrobbles from Last.fm. */
export async function fetchRecentTracks(
  options: LastFmClientOptions,
  page = 1,
  limit = 200,
  window: LastFmTimeWindow = {},
): Promise<RecentTracksPage> {
  if (!Number.isInteger(page) || page < 1) throw new Error("page precisa ser >= 1.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new Error("limit precisa estar entre 1 e 200.");
  }

  const url = new URL("https://ws.audioscrobbler.com/2.0/");
  const parameters = new URLSearchParams({
    method: "user.getRecentTracks",
    user: options.username,
    api_key: options.apiKey,
    format: "json",
    page: String(page),
    limit: String(limit),
  });
  if (window.from) parameters.set("from", String(Math.floor(window.from.getTime() / 1000)));
  if (window.to) parameters.set("to", String(Math.floor(window.to.getTime() / 1000)));
  url.search = parameters.toString();

  const response = await (options.fetchImplementation ?? fetch)(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new LastFmApiError(`Last.fm respondeu HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as LastFmResponse;
  if (typeof payload.error === "number") {
    throw new LastFmApiError(payload.message ?? "Erro retornado pela API Last.fm.", payload.error);
  }

  const recentTracks = payload.recenttracks;
  if (!recentTracks) throw new LastFmApiError("Resposta da API não contém recenttracks.");

  const attributes = recentTracks["@attr"];
  const rawTracks = recentTracks.track == null
    ? []
    : Array.isArray(recentTracks.track)
      ? recentTracks.track
      : [recentTracks.track];

  const tracks = rawTracks.flatMap((rawTrack) => {
    const scrobble = parseScrobble(rawTrack);
    return scrobble ? [scrobble] : [];
  });

  return {
    username: attributes?.user ?? options.username,
    page: Number(attributes?.page ?? page),
    totalPages: Number(attributes?.totalPages ?? 0),
    totalScrobbles: Number(attributes?.total ?? 0),
    tracks,
  };
}

function parseScrobble(rawTrack: LastFmRecentTrack): LastFmScrobble | null {
  if (rawTrack["@attr"]?.nowplaying === "true" || rawTrack["@attr"]?.nowplaying === true) {
    return null;
  }

  const seconds = Number(rawTrack.date?.uts);
  const artistName = getText(rawTrack.artist);
  const trackName = getText(rawTrack.name);
  if (!Number.isFinite(seconds) || !artistName || !trackName) return null;

  return {
    artistName,
    artistMbid: getMbid(rawTrack.artist),
    trackName,
    trackMbid: getText(rawTrack.mbid) || null,
    albumName: getText(rawTrack.album) || null,
    albumMbid: getMbid(rawTrack.album),
    playedAt: new Date(seconds * 1000),
  };
}

function getText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object" && "#text" in value) {
    const text = (value as LastFmTextValue)["#text"];
    return typeof text === "string" ? text.trim() : "";
  }
  return typeof value === "number" ? String(value) : "";
}

function getMbid(value: unknown): string | null {
  if (value && typeof value === "object" && "mbid" in value) {
    const mbid = (value as LastFmTextValue).mbid;
    return typeof mbid === "string" && mbid.trim() ? mbid.trim() : null;
  }
  return null;
}
