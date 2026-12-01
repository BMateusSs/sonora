"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

type CertificationKind = "album" | "track";
type Filter = "all" | CertificationKind;
interface Certificate {
  kind: CertificationKind;
  itemId: number;
  name: string;
  artist: string;
  imageUrl: string | null;
  plays: number;
  year: number;
  tier: "gold" | "platinum" | "diamond";
  tierLabel: string;
}
interface CertificationResponse { recent: Certificate[]; most: Certificate[] }

const filters: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "album", label: "Álbuns" },
  { id: "track", label: "Músicas" },
];

export default function CertificationsPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [data, setData] = useState<CertificationResponse | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [showAllMost, setShowAllMost] = useState(false);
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
    fetch("/api/certifications").then(readResponse<CertificationResponse>)
      .then(setData)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Não foi possível carregar as certificações."))
      .finally(() => setLoading(false));
  }, []);

  const filterItems = (items: Certificate[]) => filter === "all" ? items : items.filter((item) => item.kind === filter);
  const recent = data ? filterItems(data.recent) : [];
  const most = data ? filterItems(data.most) : [];

  return <main className={`sonora-shell home-theme-${theme}`}>
    <SiteHeader active="certifications" theme={theme} onThemeChange={changeTheme} />
    <section className="certifications-page">
      <h1 className="certifications-title">Certificações</h1>
      <div className="certification-filters" role="tablist" aria-label="Filtrar certificações">
        {filters.map((item) => <button key={item.id} className={filter === item.id ? "selected" : ""} onClick={() => setFilter(item.id)} role="tab" aria-selected={filter === item.id}>{item.label}</button>)}
      </div>

      {loading && <div className="message-panel">Carregando certificações…</div>}
      {error && <p className="certification-error" role="alert">{error}</p>}
      {!loading && !error && data && <>
        <CertificationSection
          title="Certificados recentes"
          icon="◷"
          items={recent}
          expanded={showAllRecent}
          onToggle={() => setShowAllRecent((value) => !value)}
        />
        <CertificationSection
          title="Mais certificados"
          icon="♜"
          items={most}
          expanded={showAllMost}
          onToggle={() => setShowAllMost((value) => !value)}
        />
      </>}
    </section>
  </main>;
}

function CertificationSection({ title, icon, items, expanded, onToggle }: {
  title: string; icon: string; items: Certificate[]; expanded: boolean; onToggle: () => void;
}) {
  const displayed = expanded ? items : items.slice(0, 6);
  return <section className="certification-section">
    <div className="certification-section-heading">
      <h2><span aria-hidden="true">{icon}</span>{title}</h2>
      {items.length > 6 && <button onClick={onToggle}>{expanded ? "Mostrar menos" : "Visualizar todos"}</button>}
    </div>
    {items.length === 0 ? <p className="certification-empty">Ainda não há certificações nesta categoria.</p> : <div className="certification-grid">
      {displayed.map((item) => <CertificationCard item={item} key={`${item.kind}-${item.itemId}`} />)}
    </div>}
  </section>;
}

function CertificationCard({ item }: { item: Certificate }) {
  const href = `/${item.kind}/${item.itemId}`;
  const discImage = {
    gold: "/certifications/gold-disc.png",
    platinum: "/certifications/platinum-disc.png",
    diamond: "/certifications/diamond-disc.png",
  }[item.tier];
  return <a className="certification-card" href={href}>
    <div className="certification-vinyl" aria-hidden="true"><img src={discImage} alt="" /></div>
    <div className="certification-cover">
      {item.imageUrl ? <img src={item.imageUrl} alt={`Capa de ${item.name}`} loading="lazy" /> : <span>♫</span>}
    </div>
    <div className="certification-card-copy">
      <strong className="certification-item-name" title={item.name}>{item.name}</strong>
      <span className="certification-artist" title={item.artist}>{item.artist}</span>
      <span className={`certification-tier ${item.tier}`}>{item.tierLabel}<span className="certification-year"> · {item.year}</span></span>
    </div>
  </a>;
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.text();
  let payload: { error?: string } & Record<string, unknown>;
  try { payload = body ? JSON.parse(body) as { error?: string } & Record<string, unknown> : {}; }
  catch { payload = {}; }
  if (!response.ok) throw new Error(payload.error ?? `Falha ao carregar certificações (HTTP ${response.status}).`);
  if (!body || Object.keys(payload).length === 0) throw new Error("A API retornou uma resposta vazia ou inválida.");
  return payload as T;
}
