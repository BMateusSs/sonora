"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type { ChartKind } from "@/domain/charts/types";
import type { StatisticsMetric } from "@/infrastructure/database/catalog";
import SiteHeader from "@/features/shared/SiteHeader";

interface StatisticItem {
  id: number;
  kind: ChartKind;
  name: string;
  artistName: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  plays: number;
  sales: number;
  peak: number | null;
  weeksOnChart: number;
  currentPosition: number | null;
}

interface StatisticRecord {
  item: StatisticItem;
  weeksAtNumberOne: number;
  firstWeek: number | null;
  albumName: string | null;
  longestStreak: number;
  streakStartWeek: number | null;
  streakEndWeek: number | null;
  qualifyingTracks: number;
  qualifyingAlbums: number;
  goldCertifications: number;
  platinumCertifications: number;
  diamondCertifications: number;
  totalCertifications: number;
}

interface StatisticsResponse {
  kind: ChartKind;
  metric: StatisticsMetric | null;
  page: number;
  topThreshold: number;
  maxPositions: number;
  totalItems: number;
  totalPages: number;
  leaders: Record<StatisticsMetric, StatisticRecord | null>;
  items: StatisticRecord[];
}

type AppTheme = "light" | "dark";

const kinds: Array<{ id: ChartKind; label: string }> = [
  { id: "artist", label: "Artistas" },
  { id: "album", label: "Álbuns" },
  { id: "track", label: "Músicas" },
];

const metrics: Array<{ id: StatisticsMetric; title: string; icon: string; caption: string }> = [
  { id: "sales", title: "Mais vendidos", icon: "$", caption: "vendas totais" },
  { id: "number-one-weeks", title: "Mais semanas em #1", icon: "♕", caption: "semanas em #1" },
  { id: "chart-weeks", title: "Mais semanas acumuladas", icon: "♕", caption: "semanas" },
  { id: "consecutive-weeks", title: "Mais semanas consecutivas", icon: "↗", caption: "semanas consecutivas" },
  { id: "album-track-peaks", title: "Álbuns com mais faixas no Top 1", icon: "♫", caption: "faixas no Top 1" },
  { id: "artist-track-peaks", title: "Artistas com mais músicas no Top 1", icon: "♫", caption: "músicas no Top 1" },
  { id: "artist-album-peaks", title: "Artistas com mais álbuns no Top 1", icon: "♕", caption: "álbuns no Top 1" },
  { id: "album-certifications", title: "Álbuns mais certificados", icon: "♜", caption: "vendas certificadas" },
  { id: "track-certifications", title: "Músicas mais certificadas", icon: "♜", caption: "vendas certificadas" },
  { id: "artist-certifications", title: "Artistas com mais certificados", icon: "♜", caption: "certificações" },
];

export default function StatisticsPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [kind, setKind] = useState<ChartKind>("track");
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [selectedMetric, setSelectedMetric] = useState<StatisticsMetric | null>(null);
  const [page, setPage] = useState(1);
  const [topThreshold, setTopThreshold] = useState(1);
  const [data, setData] = useState<StatisticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (document.cookie.includes("sonora-theme=")) return;
    const savedTheme = window.localStorage.getItem("sonora-home-theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      setTheme(savedTheme);
      document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ kind, page: String(page) });
    if (selectedMetric) params.set("metric", selectedMetric);
    params.set("top", String(topThreshold));
    setLoading(true);
    setError(null);
    fetch(`/api/statistics?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar as estatísticas.");
        return result as StatisticsResponse;
      })
      .then(setData)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Erro ao carregar estatísticas.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, selectedMetric, page, topThreshold]);

  const chosenMetric = metrics.find((metric) => metric.id === selectedMetric);
  const featuredRecord = selectedMetric ? data?.leaders[selectedMetric] : null;
  const selectedCaption = selectedMetric === "album-track-peaks"
    ? `faixas que chegaram ao Top ${data?.topThreshold ?? topThreshold}`
    : selectedMetric === "artist-track-peaks" ? `músicas que chegaram ao Top ${data?.topThreshold ?? topThreshold}`
      : selectedMetric === "artist-album-peaks" ? `álbuns que chegaram ao Top ${data?.topThreshold ?? topThreshold}`
        : chosenMetric?.caption ?? "";
  const visibleMetrics = kind === "album" ? metrics.filter((metric) => metric.id !== "artist-track-peaks" && metric.id !== "artist-album-peaks" && metric.id !== "track-certifications" && metric.id !== "artist-certifications")
    : kind === "artist" ? metrics.filter((metric) => metric.id !== "album-track-peaks" && metric.id !== "album-certifications" && metric.id !== "track-certifications")
      : metrics.filter((metric) => metric.id !== "album-track-peaks" && metric.id !== "artist-track-peaks" && metric.id !== "artist-album-peaks" && metric.id !== "album-certifications" && metric.id !== "artist-certifications");
  const hasArtistPeakMetric = selectedMetric === "artist-track-peaks" || selectedMetric === "artist-album-peaks";
  const isCertificationMetric = selectedMetric === "album-certifications" || selectedMetric === "track-certifications";
  const chooseKind = (nextKind: ChartKind) => {
    setKind(nextKind);
    setPage(1);
    if (nextKind !== "album" && selectedMetric === "album-track-peaks") setSelectedMetric(null);
    if (nextKind !== "artist" && hasArtistPeakMetric) setSelectedMetric(null);
    if (nextKind !== "album" && selectedMetric === "album-certifications") setSelectedMetric(null);
    if (nextKind !== "track" && selectedMetric === "track-certifications") setSelectedMetric(null);
  };

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <main className={`sonora-shell statistics-shell home-theme-${theme}`}>
      <SiteHeader active="statistics" theme={theme} onThemeChange={changeTheme} />
      <section className="statistics-page">
        {selectedMetric ? (
          <>
            <button className="statistics-back" onClick={() => { setSelectedMetric(null); setPage(1); }}>← Recordes &amp; Estatísticas</button>
            <h1 className="statistics-title">{getSelectedTitle(selectedMetric, data?.topThreshold ?? topThreshold) ?? chosenMetric?.title}</h1>
            <FeaturedRecord record={featuredRecord} metric={selectedMetric} caption={selectedCaption} />
            {selectedMetric === "album-track-peaks" || hasArtistPeakMetric ? <label className="top-threshold-control">Posição máxima no chart
              <select value={topThreshold} onChange={(event) => { setTopThreshold(Number(event.target.value)); setPage(1); }}>
                {Array.from({ length: data?.maxPositions ?? 50 }, (_, index) => index + 1).map((position) => <option key={position} value={position}>Top {position}</option>)}
              </select>
            </label> : null}
            {isCertificationMetric ? <div className="statistics-tabs certification-ranking-tabs" role="tablist" aria-label="Categoria de certificações">
              {(["album", "track"] as const).map((certKind) => <button key={certKind}
                className={(certKind === "album" ? selectedMetric === "album-certifications" : selectedMetric === "track-certifications") ? "selected" : ""}
                role="tab" aria-selected={certKind === "album" ? selectedMetric === "album-certifications" : selectedMetric === "track-certifications"}
                onClick={() => { setKind(certKind); setSelectedMetric(certKind === "album" ? "album-certifications" : "track-certifications"); setPage(1); }}>
                {certKind === "album" ? "Álbuns" : "Músicas"}
              </button>)}
            </div> : hasArtistPeakMetric || selectedMetric === "artist-certifications" ? <>
              <h2 className="statistics-ranking-title">Ranking de artistas</h2>
              <StatisticsTable kind={kind} metric={selectedMetric} records={data?.items ?? []} page={data?.page ?? page} topThreshold={data?.topThreshold ?? topThreshold} loading={loading} />
            </> : <>
              <StatisticsCategoryTabs kind={kind} onSelect={chooseKind} />
              <StatisticsTable kind={kind} metric={selectedMetric} records={data?.items ?? []} page={data?.page ?? page} topThreshold={data?.topThreshold ?? topThreshold} loading={loading} />
            </>}
            {isCertificationMetric ? <StatisticsTable kind={kind} metric={selectedMetric} records={data?.items ?? []} page={data?.page ?? page} topThreshold={data?.topThreshold ?? topThreshold} loading={loading} /> : null}
            {data && data.totalPages > 1 ? <div className="statistics-pagination">
              <button disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Anterior</button>
              <span>Página {data.page} de {data.totalPages} · {data.totalItems.toLocaleString("pt-BR")} itens</span>
              <button disabled={page >= data.totalPages || loading} onClick={() => setPage((current) => current + 1)}>Próxima</button>
            </div> : null}
          </>
        ) : (
          <>
            <p className="statistics-eyebrow">Os maiores números da história do chart</p>
            <h1 className="statistics-title">Recordes &amp; <em>Estatísticas</em></h1>
            <StatisticsCategoryTabs kind={kind} onSelect={chooseKind} />
            {error ? <p className="statistics-error" role="alert">{error}</p> : null}
            <div className="statistics-cards">
              {visibleMetrics.map((metric) => <StatisticCard
                key={metric.id}
                metric={metric}
                record={data?.leaders[metric.id] ?? null}
                loading={loading}
                onClick={() => {
                  setSelectedMetric(metric.id); setPage(1); setTopThreshold(1);
                }}
              />)}
            </div>
          </>
        )}
        {selectedMetric && error ? <p className="statistics-error" role="alert">{error}</p> : null}
      </section>
    </main>
  );
}

function StatisticsCategoryTabs({ kind, onSelect }: { kind: ChartKind; onSelect: (kind: ChartKind) => void }) {
  return <div className="statistics-tabs" role="tablist" aria-label="Categoria de estatísticas">
    {kinds.map((item) => <button key={item.id} className={item.id === kind ? "selected" : ""} role="tab" aria-selected={item.id === kind} onClick={() => onSelect(item.id)}>{item.label}</button>)}
  </div>;
}

function StatisticCard({ metric, record, loading, onClick }: {
  metric: (typeof metrics)[number]; record: StatisticRecord | null; loading: boolean; onClick: () => void;
}) {
  const value = record ? metricValue(record, metric.id) : null;
  return <button className={`statistic-card ${isItemCertificationMetric(metric.id) ? "certification-statistic-card" : ""}`} onClick={onClick}>
    <span className="statistic-card-title"><span>{metric.icon}</span>{metric.title}</span>
    <div className="statistic-card-artwork">{record?.item.imageUrl ? <img src={record.item.imageUrl} alt="" /> : <span>♫</span>}
      <b>{isItemCertificationMetric(metric.id) && value !== null
        ? <img src={certificationDisc(value)} alt={certificationTier(value)} /> : "#1"}</b></div>
    <strong className="statistic-card-name">{loading ? "Carregando…" : record?.item.name ?? "Sem dados"}</strong>
    <span className="statistic-card-artist">{record?.item.kind === "artist" ? " " : record?.item.artistName ?? " "}</span>
    <strong className="statistic-card-value">{value === null ? "—" : isItemCertificationMetric(metric.id)
      ? <img className="statistic-certification-disc small" src={certificationDisc(value)} alt={certificationTier(value)} />
      : formatMetricValue(value, metric.id)}</strong>
    <span className="statistic-card-caption">{metric.caption}</span>
    <span className="statistic-card-link">ver categoria completa</span>
  </button>;
}

function FeaturedRecord({ record, metric, caption }: { record: StatisticRecord | null | undefined; metric: StatisticsMetric; caption: string }) {
  if (!record) return <div className="statistics-featured empty">Nenhum item encontrado nesta categoria.</div>;
  const { item } = record;
  const value = metricValue(record, metric);
  return <section className="statistics-featured">
    <a className="statistics-featured-artwork" href={`/${item.kind}/${item.id}`}>
      {item.imageUrl ? <img src={item.imageUrl} alt={`Imagem de ${item.name}`} /> : <span>♫</span>}
    </a>
    <div className="statistics-featured-main">
      <a className="statistics-featured-name" href={`/${item.kind}/${item.id}`}>{item.name}</a>
      <span className="statistics-featured-artist">{item.artistName}</span>
      {isItemCertificationMetric(metric)
        ? <img className="statistic-certification-disc featured" src={certificationDisc(value)} alt={certificationTier(value)} />
        : <strong className="statistics-featured-value">{formatMetricValue(value, metric)}</strong>}
      <span className="statistics-featured-caption">{caption}</span>
    </div>
    <div className="statistics-detail-metrics">
      {metric === "album-track-peaks" ? <>
        <DetailMetric icon="♫" label="Faixas no Top selecionado" value={record.qualifyingTracks.toLocaleString("pt-BR")} />
        <DetailMetric icon="♕" label="Pico do álbum" value={item.peak ? `#${item.peak}` : "—"} />
        <DetailMetric icon="▦" label="Total de semanas" value={item.weeksOnChart.toLocaleString("pt-BR")} />
        <DetailMetric icon="▷" label="Plays" value={item.plays.toLocaleString("pt-BR")} />
      </> : metric === "artist-track-peaks" || metric === "artist-album-peaks" ? <>
        <DetailMetric icon="♫" label={metric === "artist-track-peaks" ? "Músicas no Top selecionado" : "Álbuns no Top selecionado"}
          value={metric === "artist-track-peaks" ? record.qualifyingTracks.toLocaleString("pt-BR") : record.qualifyingAlbums.toLocaleString("pt-BR")} />
        <DetailMetric icon="♕" label="Pico do artista" value={item.peak ? `#${item.peak}` : "—"} />
        <DetailMetric icon="▦" label="Total de semanas" value={item.weeksOnChart.toLocaleString("pt-BR")} />
        <DetailMetric icon="▷" label="Plays" value={item.plays.toLocaleString("pt-BR")} />
      </> : metric === "consecutive-weeks" ? <>
        <DetailMetric icon="↗" label="Semanas consecutivas" value={record.longestStreak.toLocaleString("pt-BR")} />
        <DetailMetric icon="▣" label="Semana inicial" value={record.streakStartWeek ? `Semana ${record.streakStartWeek}` : "—"} />
        <DetailMetric icon="▣" label="Semana final" value={record.streakEndWeek ? `Semana ${record.streakEndWeek}` : "—"} />
        <DetailMetric icon="▦" label="Total de semanas" value={item.weeksOnChart.toLocaleString("pt-BR")} />
      </> : <>
        <DetailMetric icon="♕" label="Pico" value={item.peak ? `#${item.peak}` : "—"} />
        <DetailMetric icon="▣" label="Estreia" value={record.firstWeek ? `Semana ${record.firstWeek}` : "—"} />
        <DetailMetric icon="▦" label="Semanas" value={item.weeksOnChart.toLocaleString("pt-BR")} />
        <DetailMetric icon="▷" label="Plays" value={item.plays.toLocaleString("pt-BR")} />
      </>}
    </div>
  </section>;
}

function DetailMetric({ icon, label, value }: { icon: string; label: string; value: string }) {
  return <div><span><b>{icon}</b>{label}</span><strong>{value}</strong></div>;
}

function StatisticsTable({ kind, metric, records, page, topThreshold, loading }: { kind: ChartKind; metric: StatisticsMetric; records: StatisticRecord[]; page: number; topThreshold: number; loading: boolean }) {
  const itemLabel = kind === "artist" ? "Artista" : kind === "album" ? "Álbum" : "Música";
  const artistCertifications = metric === "artist-certifications";
  const detailLabel = metric === "consecutive-weeks" ? "Intervalo" : kind === "track" ? "Álbum" : "Plays";
  const valueLabel = metric === "sales" ? "Vendas" : metric === "number-one-weeks" ? "Semanas em #1"
    : metric === "consecutive-weeks" ? "Semanas consecutivas"
      : metric === "album-track-peaks" ? `Faixas no Top ${topThreshold}`
        : metric === "artist-track-peaks" ? `Músicas no Top ${topThreshold}`
          : metric === "artist-album-peaks" ? `Álbuns no Top ${topThreshold}`
            : isItemCertificationMetric(metric) ? "Certificação" : artistCertifications ? "Ouro" : "Semanas";
  return <section className="statistics-list">
    <div className="statistics-table-scroll"><table className="statistics-table">
      <thead><tr><th>#</th><th>{itemLabel}</th>{artistCertifications
        ? <><th>Ouro</th><th>Platina</th><th>Diamante</th><th>Total</th></>
        : <><th>Artista</th><th>{detailLabel}</th><th>{valueLabel}</th></>}</tr></thead>
      <tbody>{loading && records.length === 0 ? <tr><td colSpan={artistCertifications ? 6 : 5}>Carregando…</td></tr> : records.map((record, index) => {
        const { item } = record;
        return <tr key={item.id}>
          <td>{(page - 1) * 50 + index + 1}</td>
          <td><a className="statistics-table-item" href={`/${item.kind}/${item.id}`}>
            <span className="statistics-table-artwork">{item.imageUrl ? <img src={item.thumbnailUrl ?? item.imageUrl} alt="" /> : "♫"}</span><strong>{item.name}</strong>
          </a></td>
          {artistCertifications ? <>
            <td>{record.goldCertifications}</td><td>{record.platinumCertifications}</td><td>{record.diamondCertifications}</td>
            <td className="statistics-table-value">{record.totalCertifications}</td>
          </> : <>
          <td>{item.artistName ?? "—"}</td>
          <td>{metric === "consecutive-weeks" && record.streakStartWeek && record.streakEndWeek
            ? `S${record.streakStartWeek} – S${record.streakEndWeek}`
            : kind === "track" ? record.albumName ?? "—" : item.plays.toLocaleString("pt-BR")}</td>
          <td className="statistics-table-value">{isItemCertificationMetric(metric)
            ? <span className="statistics-certification-value">
              <img className="statistic-certification-disc table" src={certificationDisc(item.sales)} alt="" />
              <span>{certificationQuantity(item.sales)}</span>
            </span>
            : formatMetricValue(metricValue(record, metric), metric)}</td></>}
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}

function metricValue(record: StatisticRecord, metric: StatisticsMetric): number {
  if (metric === "sales") return record.item.sales;
  if (metric === "number-one-weeks") return record.weeksAtNumberOne;
  if (metric === "chart-weeks") return record.item.weeksOnChart;
  if (metric === "album-track-peaks") return record.qualifyingTracks;
  if (metric === "artist-track-peaks") return record.qualifyingTracks;
  if (metric === "artist-album-peaks") return record.qualifyingAlbums;
  if (metric === "album-certifications" || metric === "track-certifications") return record.item.sales;
  if (metric === "artist-certifications") return record.totalCertifications;
  return record.longestStreak;
}

function getSelectedTitle(metric: StatisticsMetric, top: number): string | null {
  if (metric === "album-track-peaks") return `Álbuns com mais faixas no Top ${top}`;
  if (metric === "artist-track-peaks") return `Artistas com mais músicas no Top ${top}`;
  if (metric === "artist-album-peaks") return `Artistas com mais álbuns no Top ${top}`;
  if (metric === "album-certifications") return "Álbuns mais certificados";
  if (metric === "track-certifications") return "Músicas mais certificadas";
  if (metric === "artist-certifications") return "Artistas com mais certificados";
  return null;
}

function formatMetricValue(value: number, metric: StatisticsMetric): string {
  if (isItemCertificationMetric(metric)) return certificationTier(value);
  if (metric !== "sales") return value.toLocaleString("pt-BR");
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}M`;
  if (value >= 1_000) return `${(value / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`;
  return value.toLocaleString("pt-BR");
}

function isItemCertificationMetric(metric: StatisticsMetric): metric is "album-certifications" | "track-certifications" {
  return metric === "album-certifications" || metric === "track-certifications";
}

function certificationTier(sales: number): string {
  return sales >= 10_000_000 ? "Diamante" : sales >= 1_000_000 ? "Platina" : "Ouro";
}

function certificationQuantity(sales: number): string {
  if (sales >= 10_000_000) return `${Math.floor(sales / 10_000_000)}x Diamante`;
  if (sales >= 1_000_000) return `${Math.floor(sales / 1_000_000)}x Platina`;
  return "Ouro";
}

function certificationDisc(sales: number): string {
  const tier = sales >= 10_000_000 ? "diamond" : sales >= 1_000_000 ? "platinum" : "gold";
  return `/certifications/${tier}-disc.png`;
}
