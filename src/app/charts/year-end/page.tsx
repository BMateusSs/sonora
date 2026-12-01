"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

type Kind = "artist" | "album" | "track";
interface Entry { kind: Kind; itemId: number; name: string; artist: string | null; plays: number; sales: number; peak: number | null; weeksOnChart: number; position: number; imageUrl: string | null }
interface YearResponse { year: number; currentYear: number; availableYears: number[]; finalized: boolean; partial: boolean; weeks: number; totalPlays: number; yearImageUrl: string | null; bannerImageUrl: string | null; categories: Record<Kind, Entry[]> }
interface YearHighlight { year: number; itemId: number; name: string; plays: number; imageUrl: string | null; yearImageUrl: string | null }
interface YearsResponse { currentYear: number; availableYears: number[]; bannerImages: Array<{ year: number; imageUrl: string }>; topArtists: YearHighlight[] }
interface BannerImageResponse { year: number; yearImageUrl: string | null; imageUrl: string | null }
const categoryLabels: Record<Kind, string> = { artist: "Artistas", album: "Álbuns", track: "Músicas" };

export default function YearEndPage() {
  const [theme, setTheme] = useState<AppTheme>("light");
  const [years, setYears] = useState<YearsResponse | null>(null);
  const [data, setData] = useState<YearResponse | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [kind, setKind] = useState<Kind>("artist");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingBanner, setEditingBanner] = useState<{ year: number; imageUrl: string | null } | null>(null);
  const [savingBanner, setSavingBanner] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useLayoutEffect(() => {
    const cookieTheme = document.cookie.split("; ").find((cookie) => cookie.startsWith("sonora-theme="))?.split("=")[1];
    const savedTheme = isAppTheme(cookieTheme)
      ? cookieTheme
      : window.localStorage.getItem("sonora-home-theme");
    if (!isAppTheme(savedTheme)) return;
    setTheme(savedTheme);
    document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  useEffect(() => {
    fetch("/api/year-end").then(readResponse<YearsResponse>).then((result) => {
      setYears(result);
      const queryYear = Number(new URLSearchParams(window.location.search).get("year"));
      setYear(result.availableYears.includes(queryYear) ? queryYear : null);
    }).catch((cause: unknown) => setError(message(cause))).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (year === null) { setData(null); return; }
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/year-end?year=${year}`, { signal: controller.signal }).then(readResponse<YearResponse>)
      .then(setData).catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(message(cause));
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    window.history.replaceState(null, "", `/charts/year-end?year=${year}`);
    return () => controller.abort();
  }, [year]);

  const selectYear = (selected: number | null) => { setError(null); setYear(selected); };

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  const saveBannerImage = async (imageUrl: string | null) => {
    if (!editingBanner) return;
    setSavingBanner(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/year-end?year=${editingBanner.year}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl }),
      });
      const payload = await readResponse<BannerImageResponse>(response);
      setYears((current) => current ? {
        ...current,
        bannerImages: payload.yearImageUrl
          ? [...current.bannerImages.filter((banner) => banner.year !== payload.year), { year: payload.year, imageUrl: payload.yearImageUrl }]
          : current.bannerImages.filter((banner) => banner.year !== payload.year),
        topArtists: current.topArtists.map((artist) => artist.year === payload.year
          ? { ...artist, imageUrl: payload.imageUrl, yearImageUrl: payload.yearImageUrl }
          : artist),
      } : current);
      setData((current) => current && current.year === payload.year ? {
        ...current,
        yearImageUrl: payload.yearImageUrl,
        bannerImageUrl: payload.imageUrl,
      } : current);
      setEditingBanner(null);
    } catch (cause) {
      setBannerError(message(cause));
    } finally {
      setSavingBanner(false);
    }
  };

  return <main className={`sonora-shell year-end-page home-theme-${theme}`}>
    <SiteHeader active="charts" theme={theme} onThemeChange={changeTheme} />
    <section className="yec-page">
      {year === null ? <>
        <span className="eyebrow">Sua retrospectiva musical</span>
        <h1 className="yec-page-title">Year-End Charts</h1>
        <p className="yec-intro">Cada ano reúne seus 100 artistas, álbuns e músicas mais ouvidos.</p>
        {error && <p className="yec-error" role="alert">{error}</p>}
        {loading && !years ? <div className="message-panel">Carregando anos…</div> : null}
        {years && <div className="yec-year-grid">
          {years.availableYears.map((itemYear) => {
            const isCurrentYear = itemYear === years.currentYear;
            const artistLeader = years.topArtists.find((item) => item.year === itemYear);
            const bannerImageUrl = years.bannerImages.find((banner) => banner.year === itemYear)?.imageUrl ?? artistLeader?.imageUrl;
            return <div className="yec-year-card-wrapper" key={itemYear}>
              <button
                className={`yec-year-card ${isCurrentYear ? "current" : ""}`}
                onClick={() => selectYear(itemYear)}
              >
                {bannerImageUrl && <img className="yec-year-image" src={bannerImageUrl} alt="" loading="lazy" />}
                {isCurrentYear && <span className="yec-year-status">ANO EM ANDAMENTO · PARCIAL</span>}
                <strong>{itemYear}</strong>
                <span className="yec-year-action">{isCurrentYear ? "Ver prévia parcial" : "Ver retrospectiva"} <b>→</b></span>
              </button>
              <button
                className="yec-banner-edit"
                type="button"
                onClick={() => { setBannerError(null); setEditingBanner({ year: itemYear, imageUrl: years.bannerImages.find((banner) => banner.year === itemYear)?.imageUrl ?? null }); }}
                aria-label={`Alterar imagem do banner de ${itemYear}`}
                title={`Alterar imagem de ${itemYear}`}
              >✎</button>
            </div>;
          })}
        </div>}
      </> : <>
        <button className="yec-back" onClick={() => selectYear(null)}>‹ Todos os anos</button>
        {loading && !data ? <div className="message-panel">Carregando Year-End Chart…</div> : null}
        {data && <>
          <section className="yec-hero">
            <button
              className="yec-banner-edit"
              type="button"
              onClick={() => { setBannerError(null); setEditingBanner({ year: data.year, imageUrl: data.yearImageUrl }); }}
              aria-label={`Alterar imagem do banner de ${data.year}`}
              title={`Alterar imagem de ${data.year}`}
            >✎</button>
            <span className="yec-hero-year" aria-hidden="true">{data.year}</span>
            <div className="yec-artist-of-year">
              <div className="yec-artist-photo">{data.bannerImageUrl ? <img src={data.bannerImageUrl} alt={`Artista do ano: ${data.categories.artist[0]?.name ?? data.year}`} /> : <span aria-hidden="true">♫</span>}</div>
              <div><span>Artista do ano</span><strong>{data.categories.artist[0]?.name ?? "Ainda sem dados"}</strong></div>
            </div>
            <div className="yec-year-heading">
              <span className="eyebrow">{data.partial ? "Prévia parcial" : "Year-end chart"}</span>
              <h1>{data.year}</h1>
              <p>{data.partial ? `1 Jan – hoje · ${data.weeks} semanas contabilizadas` : `1 Jan – 31 Dez ${data.year} · ${data.weeks} semanas`}</p>
            </div>
            <div className="yec-summary">
              <div><strong>{formatNumber(data.totalPlays)}</strong><span>Plays no ano</span></div>
              <div><strong>{data.categories.artist.length + data.categories.album.length + data.categories.track.length}</strong><span>Itens no chart</span></div>
              <div><strong>{data.weeks}</strong><span>Semanas</span></div>
            </div>
            {data.partial && <p className="yec-partial-note">Este ranking ainda está em andamento e será atualizado conforme novos scrobbles forem importados.</p>}
          </section>
          <div className="yec-category-tabs" role="tablist" aria-label="Categoria do Year-End Chart">
            {(Object.keys(categoryLabels) as Kind[]).map((item) => <button key={item} role="tab" aria-selected={kind === item} className={kind === item ? "selected" : ""} onClick={() => setKind(item)}>{categoryLabels[item]}</button>)}
          </div>
          <div className="yec-entry-list" role="tabpanel">
            {data.categories[kind].length === 0 ? <div className="message-panel">Ainda não há scrobbles nesta categoria para {data.year}.</div> : <>
              <div className="yec-entry-table" role="table" aria-label={`Year-End Chart de ${categoryLabels[kind].toLowerCase()} de ${data.year}`}>
              <div className="yec-entry-head" role="row">
                <span className="yec-entry-heading" role="columnheader">{kind === "artist" ? "Artista" : kind === "album" ? "Álbum" : "Música"}</span>
                <span className="yec-entry-heading" role="columnheader">Plays</span>
                <span className="yec-entry-heading" role="columnheader">Vendas no ano</span>
                <span className="yec-entry-heading" role="columnheader">Pico no ano</span>
                <span className="yec-entry-heading" role="columnheader">Semanas no chart</span>
              </div>
              {data.categories[kind].map((entry) => <article className="yec-entry" key={entry.itemId} role="row">
                <span className="yec-rank" role="cell">#{entry.position}</span>
                <div className="yec-artwork" role="cell">{entry.imageUrl ? <img src={entry.imageUrl} alt="" loading="lazy" /> : <span aria-hidden="true">♫</span>}</div>
                <div className="yec-entry-name" role="cell"><strong>{entry.name}</strong>{entry.artist && <span>{entry.artist}</span>}{entry.position === 1 && <small>✦ {categoryLabels[kind].slice(0, -1)} do ano</small>}</div>
                <div className="yec-entry-metrics" role="presentation">
                  <div className="yec-entry-metric" role="cell"><strong>{formatNumber(entry.plays)}</strong><span>Plays</span></div>
                  <div className="yec-entry-metric" role="cell"><strong>{formatNumber(entry.sales)}</strong><span>Vendas no ano</span></div>
                  <div className="yec-entry-metric" role="cell"><strong>{entry.peak ? `#${entry.peak}` : "—"}</strong><span>Pico no ano</span></div>
                  <div className="yec-entry-metric" role="cell"><strong>{formatNumber(entry.weeksOnChart)}</strong><span>Semanas no chart</span></div>
                </div>
              </article>)}
              </div>
            </>}
          </div>
        </>}
        {error && <p className="yec-error" role="alert">{error}</p>}
      </>}
    </section>
    {editingBanner && <YearBannerImageModal
      year={editingBanner.year}
      initialUrl={editingBanner.imageUrl}
      saving={savingBanner}
      error={bannerError}
      onClose={() => { if (!savingBanner) setEditingBanner(null); }}
      onSave={saveBannerImage}
    />}
  </main>;
}

function YearBannerImageModal({
  year,
  initialUrl,
  saving,
  error,
  onClose,
  onSave,
}: {
  year: number;
  initialUrl: string | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (imageUrl: string | null) => Promise<void>;
}) {
  const [imageUrl, setImageUrl] = useState(initialUrl ?? "");
  const [previewError, setPreviewError] = useState(false);
  const previewUrl = imageUrl.trim();

  return <div className="yec-image-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="yec-image-modal" role="dialog" aria-modal="true" aria-labelledby="yec-image-modal-title">
      <button className="yec-image-modal-close" type="button" onClick={onClose} disabled={saving} aria-label="Fechar">×</button>
      <span className="eyebrow">Banner Year-End · {year}</span>
      <h2 id="yec-image-modal-title">Imagem específica do ano</h2>
      <label htmlFor="yec-banner-image-url">URL da imagem</label>
      <input
        id="yec-banner-image-url"
        type="url"
        value={imageUrl}
        onChange={(event) => { setImageUrl(event.target.value); setPreviewError(false); }}
        placeholder="https://exemplo.com/imagem.jpg"
        autoFocus
      />
      <div className={`yec-image-preview${!previewUrl || previewError ? " empty" : ""}`}>
        {previewUrl && !previewError
          ? <img src={previewUrl} alt={`Prévia do banner de ${year}`} onError={() => setPreviewError(true)} />
          : <span>{previewError ? "Não foi possível carregar esta imagem." : "A prévia aparecerá aqui."}</span>}
      </div>
      {initialUrl && <button className="yec-image-reset" type="button" onClick={() => void onSave(null)} disabled={saving}>Usar imagem do artista</button>}
      {error && <p className="yec-image-error" role="alert">{error}</p>}
      <div className="yec-image-modal-actions">
        <button type="button" onClick={onClose} disabled={saving}>Cancelar</button>
        <button type="button" onClick={() => void onSave(previewUrl)} disabled={saving || !previewUrl}>{saving ? "Salvando…" : "Salvar banner"}</button>
      </div>
    </section>
  </div>;
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.text();
  let payload: { error?: string } & Record<string, unknown>;
  try {
    payload = body ? JSON.parse(body) as { error?: string } & Record<string, unknown> : {};
  } catch {
    payload = {};
  }
  if (!response.ok) throw new Error(payload.error ?? `Falha ao carregar os Year-End Charts (HTTP ${response.status}).`);
  if (!body || Object.keys(payload).length === 0) throw new Error("A API retornou uma resposta vazia ou inválida.");
  return payload as T;
}
function message(cause: unknown): string { return cause instanceof Error ? cause.message : "Não foi possível carregar os Year-End Charts."; }
function formatNumber(value: number): string { return new Intl.NumberFormat("pt-BR").format(value); }
