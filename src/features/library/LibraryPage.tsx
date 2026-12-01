"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type { CatalogSort, ChartKind } from "@/domain/charts/types";
import CatalogArtwork from "@/features/catalog/CatalogArtwork";
import CatalogSortControl from "@/features/catalog/CatalogSortControl";
import { formatNumber, formatSales } from "@/features/catalog/format";
import type { CatalogPageView, CatalogItemView } from "@/features/catalog/types";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

const tabs: Array<{ kind: ChartKind; label: string }> = [
  { kind: "artist", label: "Artistas" },
  { kind: "album", label: "Álbuns" },
  { kind: "track", label: "Músicas" },
];

export default function LibraryPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [kind, setKind] = useState<ChartKind>("artist");
  const [sort, setSort] = useState<CatalogSort>("points");
  const [pageNumber, setPageNumber] = useState(1);
  const [result, setResult] = useState<CatalogPageView | null>(null);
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

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/library?kind=${kind}&page=${pageNumber}&sort=${sort}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Não foi possível carregar a biblioteca.");
        return payload as CatalogPageView;
      })
      .then(setResult)
      .catch((requestError: unknown) => {
        if (requestError instanceof Error && requestError.name === "AbortError") return;
        setError(requestError instanceof Error ? requestError.message : "Erro ao carregar a biblioteca.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, pageNumber, sort]);

  const selectKind = (nextKind: ChartKind) => { setKind(nextKind); setPageNumber(1); };
  const selectSort = (nextSort: CatalogSort) => { setSort(nextSort); setPageNumber(1); };

  return (
    <main className={`sonora-shell library-page home-theme-${theme}`}>
      <SiteHeader active="library" theme={theme} onThemeChange={changeTheme} />
      <section className="library-heading">
        <div>
          <span className="eyebrow">Sonora</span>
          <h1>Biblio<em>teca</em></h1>
          <p>Ranking por pontos acumulados ao longo das semanas completas.</p>
        </div>
        {result && (
          <span className="library-item-count">
            <strong>{formatNumber(result.totalItems)}</strong>
            <span>itens</span>
          </span>
        )}
      </section>

      <div className="chart-tabs library-tabs" role="tablist" aria-label="Tipo de item">
        {tabs.map((tab) => (
          <button className={`chart-tab ${kind === tab.kind ? "selected" : ""}`} key={tab.kind}
            onClick={() => selectKind(tab.kind)} role="tab" aria-selected={kind === tab.kind}>{tab.label}</button>
        ))}
      </div>

      <section className="library-content" aria-live="polite">
        <CatalogSortControl value={sort} onChange={selectSort} />
        {loading && <div className="message-panel">Carregando biblioteca…</div>}
        {!loading && error && <div className="message-panel error-panel">{error}</div>}
        {!loading && !error && result?.items.length === 0 && <div className="message-panel">Nenhum item encontrado.</div>}
        {!loading && !error && result && result.items.length > 0 && (
          <>
            <div className="library-table">
              <div className="library-column-headings">
                <span>Item</span>
                <div className="library-metrics library-metric-headings">
                  <span className={sort === "plays" ? "is-sorted" : ""}>Plays</span>
                  <span className={sort === "points" ? "is-sorted" : ""}>Pontos</span>
                  <span className={sort === "sales" ? "is-sorted" : ""}>Vendas</span>
                  <span className={sort === "peak" ? "is-sorted" : ""}>Pico</span>
                  <span className={sort === "weeks" ? "is-sorted" : ""}>Semanas</span>
                </div>
              </div>
              <div className="library-list">
                {result.items.map((item, index) => (
                  <LibraryRow
                    item={item}
                    rank={(result.page - 1) * result.pageSize + index + 1}
                    key={item.id}
                  />
                ))}
              </div>
            </div>
            <div className="pagination-controls">
              <button className="round-button" onClick={() => setPageNumber((page) => Math.max(1, page - 1))}
                disabled={pageNumber <= 1} aria-label="Página anterior">‹</button>
              <span>Página {result.page} de {result.totalPages}</span>
              <button className="round-button" onClick={() => setPageNumber((page) => Math.min(result.totalPages, page + 1))}
                disabled={pageNumber >= result.totalPages} aria-label="Próxima página">›</button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function LibraryRow({ item, rank }: { item: CatalogItemView; rank: number }) {
  return (
    <article className="library-row">
      <div className="library-item-cell">
        <span className="library-rank">#{rank}</span>
        <CatalogArtwork item={item} />
        <div className="library-description">
          <a href={`/${item.kind}/${item.id}`} className="library-item-link">{item.name}</a>
          {item.artistName && item.kind !== "artist" && (
            item.artistId === null
              ? <span className="library-artist-name">{item.artistName}</span>
              : <a className="library-artist-name" href={`/artist/${item.artistId}`}>{item.artistName}</a>
          )}
        </div>
      </div>
      <div className="library-metrics">
        <LibraryMetric label="Plays" value={formatNumber(item.plays)} />
        <LibraryMetric label="Pontos" value={formatNumber(item.points)} />
        <LibraryMetric label="Vendas" value={formatSales(item.sales)} />
        <LibraryMetric label="Pico" value={item.peak === null ? "—" : `#${item.peak}`} />
        <LibraryMetric label="Semanas" value={formatNumber(item.weeksOnChart)} />
      </div>
    </article>
  );
}

function LibraryMetric({ label, value }: { label: string; value: string }) {
  return <div className="library-metric"><span>{label}</span><strong>{value}</strong></div>;
}
