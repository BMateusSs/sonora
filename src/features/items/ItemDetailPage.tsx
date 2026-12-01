"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { sortCatalogItems, type CatalogSort, type ChartKind } from "@/domain/charts/types";
import type { CertificationThresholds, CertificationThresholdsByKind } from "@/domain/charts/settings";
import { certificationForSales, certificationProgress, type CertificationTier } from "@/domain/charts/certification";
import CatalogArtwork from "@/features/catalog/CatalogArtwork";
import CatalogSortControl from "@/features/catalog/CatalogSortControl";
import { formatNumber, formatSales } from "@/features/catalog/format";
import type { CatalogHistoryPoint, CatalogItemView, ItemDetailView, YearEndHistoryPoint } from "@/features/catalog/types";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

const kindLabels: Record<ChartKind, string> = { artist: "Artista", album: "Álbum", track: "Música" };

interface ItemApiResponse extends ItemDetailView {
  latestWeekNumber: number;
  maxPositions: number;
  certificationThresholds: CertificationThresholdsByKind;
  albumDebutWeek: number | null;
}

export default function ItemDetailPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const params = useParams<{ kind: string; id: string }>();
  const kind = params.kind as ChartKind;
  const id = params.id;
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [result, setResult] = useState<ItemApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imageEditorOpen, setImageEditorOpen] = useState(false);
  const [savingImage, setSavingImage] = useState(false);
  const [imageSaveError, setImageSaveError] = useState<string | null>(null);
  const [savingAlbumDebut, setSavingAlbumDebut] = useState(false);
  const [albumDebutSaveError, setAlbumDebutSaveError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (document.cookie.includes("sonora-theme=")) return;
    const savedTheme = window.localStorage.getItem("sonora-home-theme");
    if (isAppTheme(savedTheme)) {
      setTheme(savedTheme);
      document.cookie = `sonora-theme=${savedTheme}; path=/; max-age=31536000; samesite=lax`;
    }
  }, []);

  const deleteRelatedItem = async (item: CatalogItemView) => {
    const response = await fetch(`/api/items/${item.kind}/${item.id}?artistId=${id}`, { method: "DELETE" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "Não foi possível excluir o item.");

    const relatedKey = item.kind === "album" ? "albums" : "tracks";
    setResult((current) => current ? {
      ...current,
      related: {
        ...current.related,
        [relatedKey]: (current.related[relatedKey] ?? []).filter((relatedItem) => relatedItem.id !== item.id),
      },
    } : current);
  };

  const saveItemImage = async (imageUrl: string) => {
    if (!result) return;
    setSavingImage(true);
    setImageSaveError(null);
    try {
      const response = await fetch(`/api/items/${kind}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível salvar a imagem.");
      setResult((current) => current ? {
        ...current,
        item: {
          ...current.item,
          imageUrl: payload.imageUrl,
          thumbnailUrl: payload.imageUrl,
          imageHref: null,
          imageCredit: "Personalizada",
        },
      } : current);
      setImageEditorOpen(false);
    } catch (cause) {
      setImageSaveError(cause instanceof Error ? cause.message : "Não foi possível salvar a imagem.");
    } finally {
      setSavingImage(false);
    }
  };

  const saveAlbumDebut = async (weekNumber: number | null) => {
    if (!result || kind !== "album") return;
    setSavingAlbumDebut(true);
    setAlbumDebutSaveError(null);
    try {
      const response = await fetch(`/api/items/${kind}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ albumDebutWeek: weekNumber }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível salvar a estreia.");
      setResult((current) => current ? { ...current, albumDebutWeek: payload.albumDebutWeek } : current);
    } catch (cause) {
      setAlbumDebutSaveError(cause instanceof Error ? cause.message : "Não foi possível salvar a estreia.");
    } finally {
      setSavingAlbumDebut(false);
    }
  };

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/items/${kind}/${id}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error ?? "Não foi possível carregar o item.");
        return payload as ItemApiResponse;
      })
      .then(setResult)
      .catch((requestError: unknown) => {
        if (requestError instanceof Error && requestError.name === "AbortError") return;
        setError(requestError instanceof Error ? requestError.message : "Erro ao carregar o item.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, id]);

  return (
    <main className={`sonora-shell item-page home-theme-${theme}`}>
      <SiteHeader active="library" theme={theme} onThemeChange={changeTheme} />
      <section className="item-detail-content" aria-live="polite">
        {loading && <div className="message-panel">Carregando item…</div>}
        {!loading && error && <div className="message-panel error-panel">{error}</div>}
        {!loading && !error && result && (
          <>
            <ItemOverview item={result.item} onEditImage={() => { setImageSaveError(null); setImageEditorOpen(true); }} />
            {kind !== "artist" && <CertificationStatus sales={result.item.sales} thresholds={result.certificationThresholds[kind]} />}
            {kind === "artist" && (
              <ArtistCertificationSummary
                albums={result.related.albums ?? []}
                tracks={result.related.tracks ?? []}
                thresholds={result.certificationThresholds}
              />
            )}
            <ArtistChartPositions history={result.item.history} maxPositions={result.maxPositions} />
            <ChartRun
              history={result.item.history}
              latestWeekNumber={result.latestWeekNumber}
              peak={result.item.peak}
              kind={kind}
              albumDebutWeek={result.albumDebutWeek}
              savingAlbumDebut={savingAlbumDebut}
              albumDebutSaveError={albumDebutSaveError}
              onSetAlbumDebutWeek={saveAlbumDebut}
            />
            {result.yearEndHistory.length > 0 && <YearEndChartRun history={result.yearEndHistory} />}
            {kind === "artist" && (
              <>
                <RelatedSection title="Álbuns" items={result.related.albums ?? []} showArtistName={false} onDeleteItem={deleteRelatedItem} />
                <RelatedSection title="Músicas" items={result.related.tracks ?? []} showArtistName={false} onDeleteItem={deleteRelatedItem} />
              </>
            )}
            {kind === "album" && (
              <RelatedSection title="Músicas deste álbum" items={result.related.tracks ?? []} parentLabel="Neste álbum" />
            )}
            {kind === "track" && (
              <RelatedSection title="Álbuns em que foi ouvida" items={result.related.albums ?? []} parentLabel="Plays desta música no álbum" />
            )}
          </>
        )}
      </section>
      {imageEditorOpen && result && (
        <ImageEditorModal
          item={result.item}
          saving={savingImage}
          error={imageSaveError}
          onClose={() => { if (!savingImage) setImageEditorOpen(false); }}
          onSave={saveItemImage}
        />
      )}
    </main>
  );
}

function ItemOverview({ item, onEditImage }: { item: CatalogItemView; onEditImage: () => void }) {
  const peakWeek = item.history.find((point) => point.position === item.peak)?.weekNumber ?? null;
  const lastAppearance = item.history.at(-1) ?? null;
  return (
    <section className="item-overview">
      <div className="item-artwork-editor">
        <CatalogArtwork item={item} large />
        <button className="item-artwork-edit" type="button" onClick={onEditImage} aria-label={`Alterar imagem de ${item.name}`} title="Alterar imagem">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 16.5V20h3.5L18.8 8.7l-3.5-3.5L4 16.5Z" />
            <path d="m13.9 6.1 3.5 3.5M4 20h16" />
          </svg>
        </button>
      </div>
      <div className="item-overview-copy">
        <span className="eyebrow">{kindLabels[item.kind]}</span>
        <h1>{item.name}</h1>
        {item.artistName && item.kind !== "artist" && (
          item.artistId === null
            ? <p className="item-primary-artist">{item.artistName}</p>
            : <a className="item-primary-artist chart-item-link" href={`/artist/${item.artistId}`}>{item.artistName}</a>
        )}
        <div className="item-total-metrics">
          <OverviewMetric label="Plays" value={formatNumber(item.plays)} />
          <OverviewMetric label="Pontos" value={formatNumber(item.points)} />
          <OverviewMetric label="Vendas" value={formatSales(item.sales)} />
          <OverviewMetric label="Semanas" value={formatNumber(item.weeksOnChart)} />
          <OverviewMetric label="Ranking geral" value={`#${item.overallRank}`} />
        </div>
        <div className="item-achievements">
          <div className="item-achievement peak-achievement">
            <span className="item-achievement-icon" aria-hidden="true">♛</span>
            <span className="item-achievement-copy"><small>Pico</small><strong>{item.peak === null ? "—" : `#${item.peak}`}{peakWeek === null ? "" : ` · S${peakWeek}`}</strong></span>
          </div>
          <div className="item-achievement current-achievement">
            <span className="item-achievement-icon" aria-hidden="true">{item.currentPosition === null ? "◷" : "↗"}</span>
            <span className="item-achievement-copy">
              <small>{item.currentPosition === null ? "Última aparição" : "Chart atual"}</small>
              <strong>{item.currentPosition !== null ? `#${item.currentPosition}` : lastAppearance ? `S${lastAppearance.weekNumber} · #${lastAppearance.position}` : "Ainda não entrou"}</strong>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

function ImageEditorModal({
  item,
  saving,
  error,
  onClose,
  onSave,
}: {
  item: CatalogItemView;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (imageUrl: string) => Promise<void>;
}) {
  const [imageUrl, setImageUrl] = useState(item.imageUrl ?? item.thumbnailUrl ?? "");
  const [previewError, setPreviewError] = useState(false);
  const previewUrl = imageUrl.trim();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  return (
    <div className="image-editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <section className="image-editor-modal" role="dialog" aria-modal="true" aria-labelledby="image-editor-title">
        <button className="image-editor-close" type="button" onClick={onClose} disabled={saving} aria-label="Fechar">×</button>
        <span className="eyebrow">Imagem do item</span>
        <h2 id="image-editor-title">Alterar imagem</h2>
        <label className="image-editor-label" htmlFor="item-image-url">URL da imagem</label>
        <input
          id="item-image-url"
          type="url"
          value={imageUrl}
          onChange={(event) => { setImageUrl(event.target.value); setPreviewError(false); }}
          placeholder="https://exemplo.com/imagem.jpg"
          autoFocus
        />
        <div className={`image-editor-preview ${!previewUrl || previewError ? "empty" : ""}`}>
          {previewUrl && !previewError
            ? <img src={previewUrl} alt={`Prévia da imagem de ${item.name}`} onError={() => setPreviewError(true)} />
            : <span>{previewError ? "Não foi possível carregar esta imagem." : "A prévia aparecerá aqui."}</span>}
        </div>
        {error && <p className="image-editor-error" role="alert">{error}</p>}
        <div className="image-editor-actions">
          <button type="button" className="image-editor-cancel" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="button" className="image-editor-save" onClick={() => void onSave(previewUrl)} disabled={saving || !previewUrl}>
            {saving ? "Salvando…" : "Salvar imagem"}
          </button>
        </div>
      </section>
    </div>
  );
}

function CertificationStatus({ sales, thresholds }: { sales: number; thresholds: CertificationThresholds }) {
  const status = certificationProgress(sales, thresholds);
  const discImages = {
    gold: "/certifications/gold-disc.png",
    platinum: "/certifications/platinum-disc.png",
    diamond: "/certifications/diamond-disc.png",
  };
  return <section className="item-section item-certification-section" aria-label="Certificação">
    <SectionHeading title="Certificação" />
    <div className={`item-certification ${status.next.tier}`}>
      <div className={`certification-medal current ${status.current?.tier ?? "unearned"}`}>
        {status.current
          ? <img src={discImages[status.current.tier]} alt="" />
          : <span className="certification-unearned-icon" aria-hidden="true">♫</span>}
        <span className="certification-medal-caption">ATUAL</span>
        <strong>{status.current?.label ?? "Ainda não conquistada"}</strong>
      </div>
      <div className="certification-progress-copy">
        <div className="certification-progress-head">
          <span>Progresso para <strong>{status.next.label}</strong></span>
          <span>Faltam <strong>{formatNumber(status.remaining)}</strong> vendas</span>
        </div>
        <div className="item-certification-progress" role="progressbar" aria-label={`Progresso para ${status.next.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(status.progress)}>
          <span className={status.next.tier} style={{ width: `${status.progress}%` }} />
        </div>
        <div className="certification-progress-foot">
          <span>{formatNumber(sales)} vendas acumuladas</span>
          <span>Meta: {formatNumber(status.next.threshold)}</span>
        </div>
      </div>
      <div className={`certification-medal next ${status.next.tier}`}>
        <img src={discImages[status.next.tier]} alt="" />
        <span className="certification-medal-caption">PRÓXIMA</span>
        <strong>{status.next.label}</strong>
      </div>
    </div>
  </section>;
}

function ArtistCertificationSummary({ albums, tracks, thresholds }: {
  albums: CatalogItemView[];
  tracks: CatalogItemView[];
  thresholds: CertificationThresholdsByKind;
}) {
  const counts: Record<CertificationTier, number> = { gold: 0, platinum: 0, diamond: 0 };
  for (const item of [...albums, ...tracks]) {
    const certificate = certificationForSales(item.sales, thresholds[item.kind === "album" ? "album" : "track"]);
    if (certificate) counts[certificate.tier] += 1;
  }
  const total = counts.gold + counts.platinum + counts.diamond;
  const tiers: Array<{ tier: CertificationTier; label: string; image: string }> = [
    { tier: "gold", label: "Ouro", image: "/certifications/gold-disc.png" },
    { tier: "platinum", label: "Platina", image: "/certifications/platinum-disc.png" },
    { tier: "diamond", label: "Diamante", image: "/certifications/diamond-disc.png" },
  ];

  return (
    <section className="artist-certifications item-section" aria-label="Certificações do artista">
      <div className="artist-certifications-heading">
        <div>
          <span className="artist-certifications-eyebrow">Reconhecimento</span>
          <h2>Discos certificados</h2>
        </div>
        <span className="artist-certifications-total">
          <strong>{formatNumber(total)}</strong>
          <span>no total</span>
        </span>
      </div>
      <div className="artist-certifications-grid">
        {tiers.map(({ tier, label, image }) => (
          <article className={`artist-certification-card ${tier}`} key={tier}>
            <img src={image} alt="" />
            <div className="artist-certification-copy">
              <strong>{formatNumber(counts[tier])}</strong>
              <span>{label}</span>
            </div>
          </article>
        ))}
      </div>
      <p className="artist-certifications-note">Álbuns e músicas, classificados pelo certificado mais alto.</p>
    </section>
  );
}

function ArtistChartPositions({ history, maxPositions }: { history: CatalogHistoryPoint[]; maxPositions: number }) {
  const thresholds = [
    { position: 1, label: "#1" },
    { position: 3, label: "Top 3" },
    { position: 5, label: "Top 5" },
    { position: 10, label: "Top 10" },
    { position: 15, label: "Top 15" },
    { position: 20, label: "Top 20" },
    { position: 50, label: "Top 50" },
    { position: 75, label: "Top 75" },
    { position: 100, label: "Top 100" },
  ].filter(({ position }) => position <= maxPositions);

  return (
    <section className="artist-position-summary item-section" aria-label="Semanas por posição no chart">
      <div className="artist-position-heading">
        <span className="artist-position-eyebrow">Desempenho semanal</span>
        <h2>Semanas por posição</h2>
      </div>
      <div className="artist-position-grid">
        {thresholds.map(({ position, label }) => {
          const weeks = history.filter((point) => point.position <= position).length;
          return (
            <div className={`artist-position-card${position === 1 ? " number-one" : ""}`} key={position}>
              <strong>{formatNumber(weeks)}</strong>
              <span>{label === "#1" ? "Semanas em #1" : `Semanas no ${label}`}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function OverviewMetric({ label, value }: { label: string; value: string }) {
  return <div className="overview-metric"><strong>{value}</strong><span>{label}</span></div>;
}

function YearEndChartRun({ history }: { history: YearEndHistoryPoint[] }) {
  return (
    <section className="item-section yec-run-section">
      <div className="yec-run-heading">
        <div>
          <span className="yec-run-kicker"><span aria-hidden="true">✦</span> YEAR-END CHART</span>
          <h2>YEC Chart Run</h2>
        </div>
        {history.length > 0 && <span className="yec-run-count">{history.length} {history.length === 1 ? "ano" : "anos"}</span>}
      </div>
      <p className="yec-run-intro">A posição deste item em cada retrospectiva anual.</p>
      {history.length === 0
        ? <p className="empty-related">Este item ainda não entrou em um Year-End Chart.</p>
        : <div className="yec-run-grid">
          {history.map((point) => (
            <a
              className={`yec-run-card${point.position <= 3 ? ` top-${point.position}` : ""}`}
              href={`/charts/year-end?year=${point.year}`}
              key={point.year}
              aria-label={`Year-End Chart de ${point.year}, posição ${point.position}, ${formatNumber(point.plays)} plays`}
            >
              <span className="yec-run-card-year">{point.year}<span aria-hidden="true">↗</span></span>
              <strong className="yec-run-rank">#{point.position}</strong>
              <span className="yec-run-card-meta">POSIÇÃO NO ANO</span>
              <span className="yec-run-plays">{formatNumber(point.plays)} plays</span>
            </a>
          ))}
        </div>}
    </section>
  );
}

function ChartRun({
  history,
  latestWeekNumber,
  peak,
  kind,
  albumDebutWeek,
  savingAlbumDebut,
  albumDebutSaveError,
  onSetAlbumDebutWeek,
}: {
  history: CatalogHistoryPoint[];
  latestWeekNumber: number;
  peak: number | null;
  kind: ChartKind;
  albumDebutWeek: number | null;
  savingAlbumDebut: boolean;
  albumDebutSaveError: string | null;
  onSetAlbumDebutWeek: (weekNumber: number | null) => void;
}) {
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [popoverPosition, setPopoverPosition] = useState<{
    left: number;
    top: number;
    arrowLeft: number;
    below: boolean;
  } | null>(null);

  const rootRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const cellRefs = useRef(new Map<number, HTMLButtonElement>());

  const run = useMemo(() => {
    const byWeek = new Map(
      history.map((point) => [point.weekNumber, point]),
    );

    const firstWeek =
      history.length === 0
        ? latestWeekNumber
        : Math.min(...history.map((point) => point.weekNumber));

    const cells: Array<
      | {
          type: "charted";
          weekNumber: number;
          point: CatalogHistoryPoint;
        }
      | {
          type: "absence";
          firstWeek: number;
          lastWeek: number;
        }
    > = [];

    let weekNumber = firstWeek;

    while (weekNumber <= latestWeekNumber) {
      const point = byWeek.get(weekNumber);

      if (point) {
        cells.push({
          type: "charted",
          weekNumber,
          point,
        });

        weekNumber += 1;
        continue;
      }

      const absenceStart = weekNumber;

      while (
        weekNumber <= latestWeekNumber &&
        !byWeek.has(weekNumber)
      ) {
        weekNumber += 1;
      }

      cells.push({
        type: "absence",
        firstWeek: absenceStart,
        lastWeek: weekNumber - 1,
      });
    }

    return cells;
  }, [history, latestWeekNumber]);

  const selectedPoint =
    selectedWeek === null
      ? null
      : history.find(
          (point) => point.weekNumber === selectedWeek,
        ) ?? null;

  const updatePopoverPosition = (week: number) => {
    const root = rootRef.current;
    const button = cellRefs.current.get(week);

    if (!root || !button) return;

    const rootRect = root.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();

    const width = Math.min(320, root.clientWidth - 16);
    const height = popoverRef.current?.offsetHeight ?? 125;

    let left =
      buttonRect.left +
      buttonRect.width / 2 -
      rootRect.left -
      width / 2;

    left = Math.max(
      8,
      Math.min(left, root.clientWidth - width - 8),
    );

    const spaceAbove = buttonRect.top - rootRect.top;
    const below = spaceAbove < height + 18;

    const top = below
      ? buttonRect.bottom - rootRect.top + 10
      : buttonRect.top - rootRect.top - height - 10;

    const arrowLeft = Math.max(
      18,
      Math.min(
        buttonRect.left +
          buttonRect.width / 2 -
          rootRect.left -
          left,
        width - 18,
      ),
    );

    setPopoverPosition({
      left,
      top,
      arrowLeft,
      below,
    });
  };

  // Mantém o popover junto do card durante rolagem e redimensionamento.
  useEffect(() => {
    if (selectedWeek === null) {
      setPopoverPosition(null);
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      updatePopoverPosition(selectedWeek);
    });

    const handlePositionUpdate = () => {
      updatePopoverPosition(selectedWeek);
    };

    const scrollElement = scrollRef.current;

    window.addEventListener("resize", handlePositionUpdate);
    window.addEventListener("scroll", handlePositionUpdate, true);

    scrollElement?.addEventListener(
      "scroll",
      handlePositionUpdate,
      { passive: true },
    );

    return () => {
      window.cancelAnimationFrame(frame);

      window.removeEventListener("resize", handlePositionUpdate);
      window.removeEventListener("scroll", handlePositionUpdate, true);

      scrollElement?.removeEventListener(
        "scroll",
        handlePositionUpdate,
      );
    };
  }, [selectedWeek, albumDebutWeek, savingAlbumDebut, albumDebutSaveError]);

  // Fecha ao clicar fora ou pressionar Esc.
  useEffect(() => {
    if (selectedWeek === null) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;

      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target)) return;

      if (
        cellRefs.current.get(selectedWeek)?.contains(target)
      ) {
        return;
      }

      setSelectedWeek(null);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedWeek(null);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener(
        "pointerdown",
        handlePointerDown,
      );
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedWeek]);

  return (
    <section
      className="item-section chart-run-section"
      ref={rootRef}
    >
      <div className="chart-run-heading">
        <SectionHeading title="Chart run" />
        <p className="chart-run-subtitle">Posição semana a semana</p>
      </div>

      {history.length === 0 ? (
        <p className="empty-related">
          Este item ainda não entrou no chart.
        </p>
      ) : (
        <>
          <div
            className="chart-run-scroll"
            ref={scrollRef}
            role="region"
            aria-label="Histórico semanal de posições"
            tabIndex={0}
            onKeyDown={(event) => {
              const scroll = event.currentTarget;
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                scroll.scrollBy({ top: event.key === "ArrowUp" ? -72 : 72, behavior: "smooth" });
              } else if (event.key === "Home" || event.key === "End") {
                event.preventDefault();
                scroll.scrollTo({ top: event.key === "Home" ? 0 : scroll.scrollHeight, behavior: "smooth" });
              }
            }}
          >
            <div className="chart-run-legend" aria-label="Legenda">
              <span><i className="peak-position" aria-hidden="true" />Pico</span>
              <span><i className="charted" aria-hidden="true" />No chart</span>
              <span><i className="uncharted" aria-hidden="true" />Fora do chart</span>
            </div>
            <div className="chart-run-grid">
              {run.map((cell) =>
                cell.type === "charted" ? (
                  <button
                    className={[
                      "chart-run-cell",
                      "charted",
                      cell.point.position === peak
                        ? "peak-position"
                        : "",
                      selectedWeek === cell.weekNumber
                        ? "selected-week"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    key={`week-${cell.weekNumber}`}
                    ref={(element) => {
                      if (element) {
                        cellRefs.current.set(
                          cell.weekNumber,
                          element,
                        );
                      } else {
                        cellRefs.current.delete(
                          cell.weekNumber,
                        );
                      }
                    }}
                    type="button"
                    aria-expanded={
                      selectedWeek === cell.weekNumber
                    }
                    aria-label={`Semana ${cell.weekNumber}, posição ${cell.point.position}, ${formatNumber(cell.point.plays)} plays`}
                    onClick={() =>
                      setSelectedWeek((current) =>
                        current === cell.weekNumber
                          ? null
                          : cell.weekNumber,
                      )
                    }
                  >
                    <span>S{cell.weekNumber}</span>
                    <strong>#{cell.point.position}</strong>
                  </button>
                ) : (
                  <div
                    className={[
                      "chart-run-cell",
                      "uncharted",
                      cell.firstWeek !== cell.lastWeek
                        ? "absence-range"
                        : "no-chart",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    key={`gap-${cell.firstWeek}-${cell.lastWeek}`}
                    title={
                      cell.firstWeek === cell.lastWeek
                        ? `Semana ${cell.firstWeek} sem entrada`
                        : `Sem entradas nas semanas ${cell.firstWeek} a ${cell.lastWeek}`
                    }
                  >
                    <span>
                      {formatWeekRange(
                        cell.firstWeek,
                        cell.lastWeek,
                      )}
                    </span>
                    <strong>—</strong>
                  </div>
                ),
              )}
            </div>
          </div>

          {selectedPoint && popoverPosition && (
            <div
              ref={popoverRef}
              className={`chart-run-popover${
                popoverPosition.below ? " below" : ""
              }`}
              data-placement={
                popoverPosition.below ? "below" : "above"
              }
              role="dialog"
              aria-label={`Detalhes da semana ${selectedPoint.weekNumber}`}
              style={
                {
                  left: popoverPosition.left,
                  top: popoverPosition.top,
                  "--arrow-left":
                    `${popoverPosition.arrowLeft}px`,
                } as React.CSSProperties
              }
            >
              <small className="chart-run-popover-kicker">
                CHART RUN
              </small>

              <div className="chart-run-popover-header">
                <strong>
                  Semana {selectedPoint.weekNumber}
                </strong>

                <span className="chart-run-popover-rank">
                  #{selectedPoint.position}
                </span>
              </div>

              <p className="chart-run-popover-date">
                {formatChartRunDates(selectedPoint)}
              </p>

              <div className="chart-run-popover-footer">
                <span className="chart-run-popover-plays">
                  <span
                    className="chart-run-play-dot"
                    aria-hidden="true"
                  />
                  {formatNumber(selectedPoint.plays)} plays
                </span>

                <a
                  className="chart-run-popover-link"
                  href={`/charts/weekly?kind=${kind}&week=${selectedPoint.weekNumber}`}
                  aria-label={`Abrir chart de ${
                    kind === "artist"
                      ? "artistas"
                      : kind === "album"
                        ? "álbuns"
                        : "músicas"
                  } da semana ${selectedPoint.weekNumber}`}
                >
                  Abrir chart <span aria-hidden="true">↗</span>
                </a>
              </div>

              {kind === "album" && (
                <div className="chart-run-debut-controls" aria-busy={savingAlbumDebut}>
                  <button
                    className="chart-run-debut-action"
                    type="button"
                    disabled={savingAlbumDebut || albumDebutWeek === selectedPoint.weekNumber}
                    onClick={() => onSetAlbumDebutWeek(selectedPoint.weekNumber)}
                  >
                    {savingAlbumDebut
                      ? "Salvando estreia…"
                      : albumDebutWeek === selectedPoint.weekNumber
                        ? "Estreia definida nesta semana"
                        : "Definir como estreia"}
                  </button>
                  {albumDebutWeek !== null && (
                    <button
                      className="chart-run-debut-action secondary"
                      type="button"
                      disabled={savingAlbumDebut}
                      onClick={() => onSetAlbumDebutWeek(null)}
                    >
                      Usar estreia automática
                    </button>
                  )}
                  {albumDebutWeek !== null && (
                    <span className="chart-run-debut-status">
                      Estreia manual: semana {albumDebutWeek}.
                    </span>
                  )}
                  {albumDebutSaveError && (
                    <span className="chart-run-debut-error" role="alert">
                      {albumDebutSaveError}
                    </span>
                  )}
                </div>
              )}

              <span
                className="chart-run-popover-arrow"
                aria-hidden="true"
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function formatChartRunDates(point: CatalogHistoryPoint): string {
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: point.timezone,
  });
  const lastIncludedInstant = new Date(new Date(point.endsAt).getTime() - 1);
  return `${formatter.format(new Date(point.startsAt))} – ${formatter.format(lastIncludedInstant)}`;
}

function formatWeekRange(firstWeek: number, lastWeek: number): string {
  return firstWeek === lastWeek ? `S${firstWeek}` : `S${firstWeek}–S${lastWeek}`;
}

function RelatedSection({
  title,
  items,
  parentLabel,
  showArtistName = true,
  onDeleteItem,
}: {
  title: string;
  items: CatalogItemView[];
  parentLabel?: string;
  showArtistName?: boolean;
  onDeleteItem?: (item: CatalogItemView) => Promise<void>;
}) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<CatalogSort>("plays");
  const pageSize = 10;
  const sortedItems = useMemo(() => {
    const sorted = sortCatalogItems(items, sort);
    if (sort !== "peak" || showArtistName) return sorted;

    const originalOrder = new Map(sorted.map((item, index) => [item.id, index]));
    const numberOneCounts = new Map(items.map((item) => [item.id, numberOneWeeks(item)]));
    return sorted.sort((left, right) => {
      const peakOrder = left.peak === null
        ? right.peak === null ? 0 : 1
        : right.peak === null ? -1 : left.peak - right.peak;
      return peakOrder
        || (numberOneCounts.get(right.id) ?? 0) - (numberOneCounts.get(left.id) ?? 0)
        || (originalOrder.get(left.id) ?? 0) - (originalOrder.get(right.id) ?? 0);
    });
  }, [items, showArtistName, sort]);
  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const currentItems = sortedItems.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => { setPage(1); }, [items, sort]);

  return (
    <section className="item-section">
      <div className="related-section-heading">
        <h2>{title}</h2>
        <span>{formatNumber(items.length)} {items.length === 1 ? "item" : "itens"}</span>
        <CatalogSortControl
          value={sort}
          onChange={(nextSort) => { setSort(nextSort); setPage(1); }}
          className="related-sort-control"
        />
      </div>
      {items.length === 0
        ? <p className="empty-related">Nenhum item relacionado encontrado.</p>
        : <>
          <div className={`related-panel${onDeleteItem ? " has-actions" : ""}`}>
            <div className={`related-column-headings${onDeleteItem ? " has-actions" : ""}`} aria-hidden="true">
              <span>{items[0]?.kind === "album" ? "Álbum" : "Música"}</span>
              <span>Plays</span>
              <span>Pico</span>
              <span>Pontos</span>
              <span>Vendas</span>
              <span>Semanas</span>
            </div>
            <div className="related-list">
              {currentItems.map((item) => <RelatedRow item={item} parentLabel={parentLabel} showArtistName={showArtistName} onDeleteItem={onDeleteItem} key={item.id} />)}
            </div>
          </div>
          {totalPages > 1 && <div className="pagination-controls related-pagination">
            <button className="round-button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1} aria-label="Página anterior">‹</button>
            <span>Página {page} de {totalPages} · {formatNumber(items.length)} itens</span>
            <button className="round-button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages} aria-label="Próxima página">›</button>
          </div>}
        </>}
    </section>
  );
}

function RelatedRow({
  item,
  parentLabel,
  showArtistName,
  onDeleteItem,
}: {
  item: CatalogItemView;
  parentLabel?: string;
  showArtistName: boolean;
  onDeleteItem?: (item: CatalogItemView) => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const numberOneCount = numberOneWeeks(item);
  const highlightPeak = !showArtistName && item.peak === 1;

  const deleteItem = async () => {
    if (!onDeleteItem) return;
    const itemType = item.kind === "track" ? "música" : "álbum";
    const impact = item.kind === "track"
      ? "Isso também excluirá os scrobbles e o histórico de charts desta música."
      : "O histórico de charts do álbum será excluído. Os scrobbles serão mantidos, mas deixarão de ser associados a este álbum.";
    if (!window.confirm(`Excluir “${item.name}” (${itemType}) do sistema?\n\n${impact}\n\nEsta ação não pode ser desfeita.`)) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteItem(item);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Não foi possível excluir o item.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <article className={`related-row${onDeleteItem ? " has-actions" : ""}`}>
      <CatalogArtwork item={item} />
      {onDeleteItem && <details className="related-actions">
        <summary aria-label={`Ações para ${item.name}`} title="Ações">⋯</summary>
        <div className="related-actions-menu">
          <button type="button" onClick={() => void deleteItem()} disabled={deleting}>
            {deleting ? "Excluindo…" : "Excluir do sistema"}
          </button>
        </div>
      </details>}
      <div className="related-description">
        <a href={`/${item.kind}/${item.id}`} className="related-item-link">{item.name}</a>
        {deleteError && <span className="related-delete-error" role="alert">{deleteError}</span>}
        {showArtistName && item.artistName && item.kind !== "artist" && (
          item.artistId === null
            ? <span>{item.artistName}</span>
            : <a className="related-artist-link" href={`/artist/${item.artistId}`}>{item.artistName}</a>
        )}
        {parentLabel && <small>{parentLabel}: {formatNumber(item.playsOnParent ?? 0)}</small>}
      </div>
      <div className="related-achievement"><span>Plays</span><strong>{formatNumber(item.plays)}</strong></div>
      <div className={`related-achievement${highlightPeak ? " peak-number-one" : ""}`}>
        <span>Pico</span>
        <strong>{item.peak === null ? "—" : `#${item.peak}`}</strong>
        {highlightPeak && numberOneCount >= 2 && <small className="related-peak-count">{numberOneCount}x #1</small>}
      </div>
      <div className="related-achievement"><span>Pontos</span><strong>{formatNumber(item.points)}</strong></div>
      <div className="related-achievement"><span>Vendas</span><strong>{formatSales(item.sales)}</strong></div>
      <div className="related-achievement"><span>Semanas</span><strong>{formatNumber(item.weeksOnChart)}</strong></div>
    </article>
  );
}

function numberOneWeeks(item: Pick<CatalogItemView, "history">): number {
  return item.history.filter((point) => point.position === 1).length;
}

function SectionHeading({ title }: { title: string }) {
  return <h2 className="item-section-title"><span aria-hidden="true">◈</span>{title}</h2>;
}
