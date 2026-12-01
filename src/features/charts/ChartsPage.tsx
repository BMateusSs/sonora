"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { pointsForPosition } from "@/domain/charts/sales";
import type { ChartKind } from "@/domain/charts/types";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

interface ChartEntry {
  itemId: number;
  artistId: number | null;
  name: string;
  artists: string[];
  position: number;
  plays: number;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  imageHref: string | null;
  imageCredit: string | null;
  sales: number;
  previousPosition: number | null;
  status: "NEW" | "RE" | null;
  peak: number;
  weeksOnChart: number;
}

interface ChartResponse {
  kind: ChartKind;
  latestWeekNumber: number;
  week: {
    number: number;
    startsAt: string;
    endsAt: string;
    timezone: string;
    complete: boolean;
    finalized: boolean;
  };
  entries: ChartEntry[];
}

const tabs: Array<{ kind: ChartKind; label: string }> = [
  { kind: "artist", label: "Artistas" },
  { kind: "album", label: "Álbuns" },
  { kind: "track", label: "Músicas" },
];

export default function ChartsPage({
  initialKind = "track",
  initialWeek = null,
  initialTheme = "light",
}: {
  initialKind?: ChartKind;
  initialWeek?: number | null;
  initialTheme?: AppTheme;
}) {
  const [kind, setKind] = useState<ChartKind>(initialKind);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(initialWeek);
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [chart, setChart] = useState<ChartResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (document.cookie.includes("sonora-theme=")) return;
    const savedTheme = window.localStorage.getItem("sonora-home-theme");
    if (isAppTheme(savedTheme)) {
      setTheme(savedTheme);
      document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  useEffect(() => {
    const abortController = new AbortController();
    const week = selectedWeek ?? "latest";

    setLoading(true);
    setError(null);
    fetch(`/api/charts?kind=${kind}&week=${week}`, { signal: abortController.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar o chart.");
        return result as ChartResponse;
      })
      .then(setChart)
      .catch((requestError: unknown) => {
        if (requestError instanceof Error && requestError.name === "AbortError") return;
        setError(requestError instanceof Error ? requestError.message : "Erro ao carregar o chart.");
      })
      .finally(() => {
        if (!abortController.signal.aborted) setLoading(false);
      });

    return () => abortController.abort();
  }, [kind, selectedWeek]);

  const previousWeek = () => {
    const currentWeek = chart?.week.number ?? selectedWeek ?? 1;
    if (currentWeek > 1) setSelectedWeek(currentWeek - 1);
  };

  const nextWeek = () => {
    const currentWeek = chart?.week.number ?? selectedWeek ?? 1;
    if (chart && currentWeek < chart.latestWeekNumber) setSelectedWeek(currentWeek + 1);
  };

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <main className={`sonora-shell weekly-chart home-theme-${theme}`}>
      <SiteHeader active="charts" theme={theme} onThemeChange={changeTheme} />

      <section className="week-toolbar" aria-label="Semana do chart">
        <div className="week-heading">
          <span className="eyebrow">Semana do chart</span>
          <strong>{chart ? formatWeek(chart.week.startsAt, chart.week.endsAt, chart.week.timezone) : "Carregando…"}</strong>
        </div>
        <div className="week-controls">
          <button className="round-button" onClick={previousWeek} disabled={!chart || chart.week.number <= 1} aria-label="Semana anterior">‹</button>
          <span>Semana {chart?.week.number ?? "—"}</span>
          <button className="round-button" onClick={nextWeek} disabled={!chart || chart.week.number >= chart.latestWeekNumber} aria-label="Próxima semana">›</button>
        </div>
      </section>

      <div className="chart-tabs" role="tablist" aria-label="Tipo de chart">
        {tabs.map((tab) => (
          <button
            className={`chart-tab ${kind === tab.kind ? "selected" : ""}`}
            key={tab.kind}
            onClick={() => setKind(tab.kind)}
            role="tab"
            aria-selected={kind === tab.kind}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section className="chart-content" aria-live="polite">
        {loading && <div className="message-panel">Carregando chart…</div>}
        {!loading && error && <div className="message-panel error-panel">{error}</div>}
        {!loading && !error && chart?.entries.length === 0 && <div className="message-panel">Sem entradas nesta semana.</div>}
        {!loading && !error && chart && chart.entries.length > 0 && (
          <>
            {!chart.week.finalized && <p className="finalization-note">Semana completa · período de conferência de scrobbles atrasados</p>}
            <FeaturedEntry entry={chart.entries[0]} kind={kind} />
            <div className="entry-list">
              <ChartListHeader />
              {chart.entries.slice(1).map((entry) => (
                <ChartEntryRow entry={entry} kind={kind} key={entry.itemId} />
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function ChartListHeader() {
  return (
    <div className="chart-list-header" aria-hidden="true">
      <span>Pos.</span>
      <span />
      <span>Artista</span>
      <div>
        {["Plays", "Pontos", "Vendas", "LW", "Pico", "Semanas"].map((label) => <span key={label}>{label}</span>)}
      </div>
    </div>
  );
}

function FeaturedEntry({ entry, kind }: { entry: ChartEntry; kind: ChartKind }) {
  return (
    <article className="featured-entry">
      <Artwork entry={entry} large />
      <div className="featured-copy">
        <div className="rank-line">
          <span className="featured-rank">#{entry.position}</span>
          <EntryBadge entry={entry} />
        </div>
        <h1><a className="chart-item-link" href={itemHref(kind, entry.itemId)}>{entry.name}</a></h1>
        <ArtistLine entry={entry} kind={kind} featured />
        <SpotifyAttribution entry={entry} />
        <Metrics entry={entry} featured />
      </div>
      <span className="ghost-rank" aria-hidden="true">#{entry.position}</span>
    </article>
  );
}

function ChartEntryRow({ entry, kind }: { entry: ChartEntry; kind: ChartKind }) {
  return (
    <article className="entry-row">
      <div className="row-rank">
        <span>{entry.position}</span>
        <Movement entry={entry} />
      </div>
      <Artwork entry={entry} />
      <div className="entry-description">
        <h2><a className="chart-item-link" href={itemHref(kind, entry.itemId)}>{entry.name}</a></h2>
        <ArtistLine entry={entry} kind={kind} />
        <SpotifyAttribution entry={entry} />
      </div>
      <Metrics entry={entry} />
    </article>
  );
}

function ArtistLine({ entry, kind, featured = false }: { entry: ChartEntry; kind: ChartKind; featured?: boolean }) {
  if (kind === "artist" || entry.artists.length === 0) return null;
  const artistName = entry.artists.join(", ");
  const className = `artist-line ${featured ? "featured-artist" : ""}`;
  return entry.artistId === null
    ? <span className={className}>{artistName}</span>
    : <a className={`${className} chart-item-link`} href={itemHref("artist", entry.artistId)}>{artistName}</a>;
}

function SpotifyAttribution({ entry }: { entry: ChartEntry }) {
  if (entry.imageCredit !== "Spotify" || !entry.imageHref) return null;
  return (
    <a className="spotify-attribution" href={entry.imageHref} target="_blank" rel="noreferrer">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="currentColor" />
        <path d="M5.2 9.1c4.7-1.4 9.8-.9 13.6 1.4M6.1 12.2c3.9-1.1 8.2-.7 11.4 1.2M7 15.1c3.1-.8 6.4-.5 8.9.9" fill="none" stroke="#111117" strokeLinecap="round" strokeWidth="1.6" />
      </svg>
      Spotify
    </a>
  );
}

function Artwork({ entry, large = false }: { entry: ChartEntry; large?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = entry.thumbnailUrl ?? entry.imageUrl;
  const artwork = imageUrl && !imageFailed
    ? <img src={imageUrl} alt={`Capa de ${entry.name}`} loading="lazy" onError={() => setImageFailed(true)} />
    : <span aria-label="Capa não disponível">♫</span>;

  return (
    <div className={`artwork ${large ? "artwork-large" : ""} ${!imageUrl || imageFailed ? "artwork-placeholder" : ""}`}>
      {entry.imageHref && imageUrl && !imageFailed
        ? <a className="artwork-image-link" href={entry.imageHref} target="_blank" rel="noreferrer" aria-label={`Abrir ${entry.name} no serviço de origem`}>{artwork}</a>
        : artwork}
    </div>
  );
}

function EntryBadge({ entry }: { entry: ChartEntry }) {
  if (!entry.status) return null;
  return <span className={`entry-badge ${entry.status === "RE" ? "return-badge" : "new-badge"}`}>
    {entry.status === "RE" ? "RE-ENTRY" : "NEW"}
  </span>;
}

function Movement({ entry }: { entry: ChartEntry }) {
  if (entry.status === "NEW") return <span className="movement new-movement">NEW</span>;
  if (entry.status === "RE") return <span className="movement return-movement">↶ RE</span>;
  if (entry.previousPosition === null) return <span className="movement steady-movement">—</span>;

  const change = entry.previousPosition - entry.position;
  if (change > 0) return <span className="movement up-movement">▲ +{change}</span>;
  if (change < 0) return <span className="movement down-movement">▼ {change}</span>;
  return <span className="movement steady-movement">•</span>;
}

function Metrics({ entry, featured = false }: { entry: ChartEntry; featured?: boolean }) {
  const metrics = featured
    ? [
        { label: "Plays", value: formatNumber(entry.plays) },
        { label: "Pontos", value: String(pointsForPosition(entry.position)) },
        { label: "Vendas", value: formatSales(entry.sales) },
        { label: "LW", value: entry.previousPosition === null ? "—" : String(entry.previousPosition) },
        { label: "Semanas", value: String(entry.weeksOnChart) },
      ]
    : [
        { label: "Plays", value: formatNumber(entry.plays) },
        { label: "Pontos", value: String(pointsForPosition(entry.position)) },
        { label: "Vendas", value: formatSales(entry.sales) },
        { label: "LW", value: entry.previousPosition === null ? "—" : String(entry.previousPosition) },
        { label: "Pico", value: String(entry.peak) },
        { label: "Semanas", value: String(entry.weeksOnChart) },
      ];

  return <div className={`metrics ${featured ? "featured-metrics" : ""}`}>
    {metrics.map((metric) => (
      <div className="metric" key={metric.label}>
        <span>{metric.label}</span>
        <strong>{metric.value}</strong>
      </div>
    ))}
  </div>;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("pt-BR").format(value);
}

function formatSales(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return formatNumber(value);
}

function itemHref(kind: ChartKind, itemId: number): string {
  return `/${kind}/${itemId}`;
}

function formatWeek(startsAt: string, endsAt: string, timezone: string): string {
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: timezone,
  });
  const lastIncludedInstant = new Date(new Date(endsAt).getTime() - 1);
  return `${formatter.format(new Date(startsAt))} a ${formatter.format(lastIncludedInstant)}`;
}
