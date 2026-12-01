"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type { ChartKind } from "@/domain/charts/types";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

interface NumberOne {
  kind: ChartKind;
  itemId: number;
  name: string;
  artist: string | null;
  album: string | null;
  imageUrl: string | null;
  weeksAtNumberOne: number;
  weeks: number[];
  lastWeek: number;
}
const categories: Array<{ kind: ChartKind; label: string }> = [
  { kind: "artist", label: "Artistas" },
  { kind: "album", label: "Álbuns" },
  { kind: "track", label: "Músicas" },
];

export default function NumberOnesPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [items, setItems] = useState<NumberOne[]>([]);
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [kind, setKind] = useState<ChartKind>("track");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 12;
  const filteredItems = items.filter((item) => item.kind === kind);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));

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
    fetch("/api/number-ones", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Não foi possível carregar os últimos #1.");
        return result as { items: NumberOne[] };
      })
      .then((result) => setItems(result.items))
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Erro ao carregar os últimos #1.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const visibleItems = filteredItems.slice((page - 1) * pageSize, page * pageSize);

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  return <main className={`sonora-shell number-ones-shell home-theme-${theme}`}>
    <SiteHeader active="charts" theme={theme} onThemeChange={changeTheme} />
    <section className="number-ones-page">
      <div className="number-ones-breadcrumb"><a className="number-ones-back" href="/">‹ Início</a><span aria-hidden="true">·</span><span>Charts semanais</span></div>
      <h1>Últimos <em>#1</em></h1>
      <p className="number-ones-intro">Itens que chegaram ao topo, organizados pela aparição mais recente.</p>
      <div className="number-ones-tabs" role="tablist" aria-label="Categoria dos últimos #1">
        {categories.map((category) => <button key={category.kind} className={kind === category.kind ? "selected" : ""} role="tab" aria-selected={kind === category.kind} onClick={() => { setKind(category.kind); setPage(1); }}>{category.label}</button>)}
      </div>
      {loading && <div className="message-panel">Carregando os #1…</div>}
      {error && <div className="message-panel error-panel">{error}</div>}
      {!loading && !error && filteredItems.length === 0 && <div className="message-panel">Nenhum item desta categoria chegou ao #1 ainda.</div>}
      {!loading && !error && filteredItems.length > 0 && <>
        <div className="number-ones-grid">
          {[visibleItems.filter((_, index) => index % 2 === 0), visibleItems.filter((_, index) => index % 2 === 1)].map((column, columnIndex) => <div className="number-ones-column" key={columnIndex}>
          {column.map((item) => {
            const key = `${item.kind}-${item.itemId}`;
            const expanded = expandedKey === key;
            return <article className={`number-one-card ${expanded ? "expanded" : ""}`} key={key}>
              <button className="number-one-card-main" type="button" onClick={() => setExpandedKey(expanded ? null : key)} aria-expanded={expanded} aria-controls={`number-one-weeks-${key}`}>
                <div className="number-one-artwork">
                  {item.imageUrl ? <img src={item.imageUrl} alt={`Capa de ${item.name}`} loading="lazy" /> : <span aria-hidden="true">♫</span>}
                  <span className="number-one-badge"><strong>{item.weeksAtNumberOne}</strong><small>SEM #1</small></span>
                </div>
                <div className="number-one-copy">
                  <strong className="number-one-title">{item.name}</strong>
                  {item.artist && <span className="number-one-artist">{item.artist}</span>}
                  <em className="number-one-album">{item.kind === "track" ? item.album ?? "Álbum não identificado" : item.kind === "album" ? "Álbum" : "Artista"}</em>
                  <span className="number-one-expand-hint">{expanded ? "Ocultar semanas" : "Ver semanas em #1"}<span aria-hidden="true">{expanded ? "⌃" : "⌄"}</span></span>
                </div>
              </button>
              {expanded && <div className="number-one-weeks" id={`number-one-weeks-${key}`}>
                {item.weeks.map((week) => <a className="number-one-week-link" href={`/charts/weekly?kind=${item.kind}&week=${week}`} key={week} aria-label={`Abrir chart de ${item.kind === "artist" ? "artistas" : item.kind === "album" ? "álbuns" : "músicas"}, semana ${week}`}>
                  Semana {week}<span aria-hidden="true">↗</span>
                </a>)}
              </div>}
            </article>;
          })}
          </div>)}
        </div>
        {totalPages > 1 && <div className="number-ones-pagination">
          <button onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>‹ Anterior</button>
          <span>Página {page} de {totalPages} · {filteredItems.length.toLocaleString("pt-BR")} itens</span>
          <button onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages}>Próxima ›</button>
        </div>}
      </>}
    </section>
  </main>;
}
