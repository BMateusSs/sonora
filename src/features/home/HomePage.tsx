"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type { ChartKind } from "@/domain/charts/types";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

interface DashboardData {
  week: { number: number; startsAt: string; endsAt: string; timezone: string };
  plays: number;
  sales: number;
  playsChange: number | null;
  salesChange: number | null;
  sync: { updatedAt: string | null; importedScrobbles: number; backfillDone: boolean };
}

interface Leader {
  itemId: number;
  name: string;
  artists: string[];
  position: number;
  plays: number;
  sales: number;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  previousPosition: number | null;
  status: "NEW" | "RE" | null;
  weeksOnChart: number;
}

const leaders: Array<{ kind: ChartKind; label: string; tone: string }> = [
  { kind: "artist", label: "Artistas", tone: "green" },
  { kind: "album", label: "Álbuns", tone: "gold" },
  { kind: "track", label: "Músicas", tone: "purple" },
];

export default function HomePage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [top, setTop] = useState<Partial<Record<ChartKind, Leader>>>({});
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [error, setError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  useLayoutEffect(() => {
    if (document.cookie.includes("sonora-theme=")) return;
    const savedTheme = window.localStorage.getItem("sonora-home-theme");
    if (isAppTheme(savedTheme)) {
      setTheme(savedTheme);
      document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHomeData(controller.signal).then(({ dashboard: summary, top: items }) => {
      setDashboard(summary);
      setTop(items);
    }).catch((cause: unknown) => {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a página inicial.");
    });
    return () => controller.abort();
  }, []);

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  async function synchronize() {
    setSyncing(true);
    setError(null);
    setSyncMessage(null);
    try {
      const result = await fetch("/api/sync", { method: "POST" })
        .then(readResponse<{ received: number; inserted: number; newWeeks: number }>);
      const refreshed = await loadHomeData();
      setDashboard(refreshed.dashboard);
      setTop(refreshed.top);
      setSyncMessage(result.newWeeks > 0
        ? `Sincronização concluída: ${result.inserted} novos scrobbles e ${result.newWeeks} ${result.newWeeks === 1 ? "nova semana calculada" : "novas semanas calculadas"}.`
        : result.inserted > 0
          ? `Sincronização concluída: ${result.inserted} novos scrobbles. Ainda não fechou uma nova semana.`
          : "Sincronização concluída: nenhum scrobble novo.");
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Não foi possível sincronizar os scrobbles.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <main className={`sonora-shell home-theme-${theme}`}>
      <SiteHeader active="home" theme={theme} onThemeChange={changeTheme} />
      <section className="sync-strip">
        <div className="sync-status">
          <span className={`status-light ${dashboard?.sync.backfillDone ? "ready" : "pending"}`} />
          <span aria-live="polite">{syncing ? "Sincronizando scrobbles do Last.fm…" : dashboard ? `Último sync: ${formatRelative(dashboard.sync.updatedAt)} · ${dashboard.sync.importedScrobbles.toLocaleString("pt-BR")} scrobbles importados` : "Carregando estado da sincronização…"}</span>
        </div>
        <button className="sync-button" disabled={syncing} onClick={synchronize}>
          <span aria-hidden="true">{syncing ? "…" : "↻"}</span> {syncing ? "Sincronizando…" : "Sincronizar agora"}
        </button>
      </section>

      {error ? <p className="home-error" role="alert">{error}</p> : null}
      {syncMessage ? <p className="home-sync-message" role="status">{syncMessage}</p> : null}
      <section className="home-overview">
        <div className="home-week">
          <span className="eyebrow">Semana atual</span>
          <h1>{dashboard ? <WeekHeading startsAt={dashboard.week.startsAt} endsAt={dashboard.week.endsAt} timezone={dashboard.week.timezone} /> : "Carregando…"}</h1>
          <p>Semana <strong>{dashboard?.week.number ?? "—"}</strong> do chart</p>
        </div>
        <div className="home-highlights">
          <SummaryCard title="Plays na semana" value={dashboard ? dashboard.plays.toLocaleString("pt-BR") : "—"} change={dashboard?.playsChange ?? null} />
          <SummaryCard title="Vendas na semana" value={dashboard ? formatSales(dashboard.sales) : "—"} change={dashboard?.salesChange ?? null} />
          <a className="recent-leaders" href="/charts/number-ones">
            <strong>Últimos #1</strong>
            <span className="recent-arrow" aria-hidden="true">→</span>
            <span>Veja artistas, álbuns e músicas que chegaram ao #1.</span>
          </a>
        </div>
      </section>

      <section className="home-leaders">
        <h2>Líderes da semana <span>Top 50 de cada chart</span></h2>
        <div className="leader-grid">
          {leaders.map((category) => <LeaderCard key={category.kind} category={category} entry={top[category.kind]} />)}
        </div>
      </section>
    </main>
  );
}

async function loadHomeData(signal?: AbortSignal): Promise<{
  dashboard: DashboardData;
  top: Partial<Record<ChartKind, Leader>>;
}> {
  const [dashboard, ...items] = await Promise.all([
    fetch("/api/dashboard", { signal }).then(readResponse<DashboardData>),
    ...leaders.map(async ({ kind }) => {
      const chart = await fetch(`/api/charts?kind=${kind}`, { signal }).then(readResponse<{ entries: Leader[] }>);
      return [kind, chart.entries[0]] as const;
    }),
  ]);
  return { dashboard, top: Object.fromEntries(items) };
}

function SummaryCard({ title, value, change }: { title: string; value: string; change: number | null }) {
  return <article className="summary-card"><strong>{value}</strong><span>{title}</span><small className={change === null ? "change-unknown" : change < 0 ? "change-down" : "change-up"}>{change === null ? "Sem semana anterior para comparar" : `${change >= 0 ? "↑" : "↓"} ${Math.abs(change)}% vs semana passada`}</small></article>;
}

function LeaderCard({ category, entry }: { category: (typeof leaders)[number]; entry?: Leader }) {
  const itemHref = entry ? `/${category.kind}/${entry.itemId}` : "/charts";
  const movement = entry?.status ?? (entry?.previousPosition
    ? entry.previousPosition === entry.position ? "=" : `↑ ${entry.previousPosition - entry.position}`
    : "NEW");
  return (
    <article className={`leader-card leader-${category.tone}`}>
      <div className="leader-artwork">
        {entry?.imageUrl ? <img src={entry.imageUrl} alt={`Capa de ${entry.name}`} /> : <span aria-hidden="true">♫</span>}
        {entry ? <span className="leader-badge">{movement}</span> : null}
      </div>
      <span className="leader-category">{category.label}</span>
      <strong className="leader-position">#{entry?.position ?? "—"}</strong>
      <a className="leader-name" href={itemHref}>{entry?.name ?? "Carregando…"}</a>
      {category.kind !== "artist" ? <span className="leader-artist">{entry?.artists.join(", ") ?? " "}</span> : <span className="leader-artist leader-spacer">&nbsp;</span>}
      <div className="leader-metrics">
        <Metric label="Plays" value={entry?.plays.toLocaleString("pt-BR") ?? "—"} />
        <Metric label="Semanas" value={entry?.weeksOnChart.toLocaleString("pt-BR") ?? "—"} />
        <Metric label="Vendas" value={entry ? formatSales(entry.sales) : "—"} />
      </div>
      <a className="leader-chart-link" href={`/charts/weekly?kind=${category.kind}`}>Ver chart completo →</a>
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

async function readResponse<T>(response: Response): Promise<T> {
  let result: unknown;
  try {
    result = JSON.parse(await response.text());
  } catch {
    throw new Error(response.ok
      ? "A API retornou uma resposta inválida."
      : `Falha ao carregar dados (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
      ? result.error
      : `Falha ao carregar dados (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return result as T;
}

function WeekHeading({ startsAt, endsAt, timezone }: { startsAt: string; endsAt: string; timezone: string }) {
  const start = new Date(startsAt);
  const end = new Date(new Date(endsAt).getTime() - 1);
  const sameMonth = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: timezone }).format(start) === new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: timezone }).format(end);
  const day = (date: Date) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", timeZone: timezone }).format(date);
  const month = (date: Date) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: timezone }).format(date).replace(".", "");
  const year = new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: timezone }).format(end);
  return (
    <>
      {sameMonth
        ? <>{day(start)} a {day(end)} <em>{month(end)}</em></>
        : <>{day(start)} <em>{month(start)}</em> a {day(end)} <em>{month(end)}</em></>}, {year}
    </>
  );
}

function formatRelative(value: string | null): string {
  if (!value) return "ainda não sincronizado";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} ${hours === 1 ? "hora" : "horas"}`;
  const days = Math.floor(hours / 24);
  return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}

function formatSales(value: number): string {
  if (value >= 1_000_000) return `${trimDecimal(value / 1_000_000)}M`;
  if (value >= 1_000) return `${trimDecimal(value / 1_000)}k`;
  return value.toLocaleString("pt-BR");
}

function trimDecimal(value: number): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}
