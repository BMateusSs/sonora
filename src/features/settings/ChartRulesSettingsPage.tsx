"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import type { CertificationThresholds, CertificationThresholdsByKind, ChartPositionLimits, RankingTieBreaker, SalesWeights } from "@/domain/charts/settings";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

interface ChartSettingsInput {
  firstPeriodStart: string;
  timezone: string;
  weekStartsOn: number;
  positionLimits: ChartPositionLimits;
  rankingTieBreaker: RankingTieBreaker;
  salesWeights: SalesWeights;
  certificationThresholds: CertificationThresholdsByKind;
}

interface ChartSettingsResponse extends ChartSettingsInput {
  suggestedFirstPeriodStart?: string;
  recalculated?: boolean;
}

const weekDays = [
  { value: 0, label: "Domingo" },
  { value: 1, label: "Segunda-feira" },
  { value: 2, label: "Terça-feira" },
  { value: 3, label: "Quarta-feira" },
  { value: 4, label: "Quinta-feira" },
  { value: 5, label: "Sexta-feira" },
  { value: 6, label: "Sábado" },
];

const timeZones: string[] = typeof Intl.supportedValuesOf === "function"
  ? [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])].sort((left, right) => left.localeCompare(right))
  : ["UTC", "America/Sao_Paulo", "America/New_York", "Europe/Lisbon", "Europe/London", "Asia/Tokyo"];

export default function ChartRulesSettingsPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [settings, setSettings] = useState<ChartSettingsInput | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    fetch("/api/settings/charts", { signal: controller.signal })
      .then((response) => readApiResponse<ChartSettingsResponse>(response))
      .then((data) => setSettings({ ...data, firstPeriodStart: toDateInput(data.firstPeriodStart) }))
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Não foi possível carregar as configurações.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  function changeTheme(nextTheme: AppTheme) {
    setTheme(nextTheme);
    window.localStorage.setItem("sonora-home-theme", nextTheme);
    document.cookie = `sonora-theme=${nextTheme}; path=/; max-age=31536000; samesite=lax`;
  }

  function updateSettings(update: Partial<ChartSettingsInput>) {
    setSettings((current) => current ? { ...current, ...update } : current);
    setNotice(null);
  }

  function updateWeights(kind: keyof SalesWeights, field: "plays" | "points", value: number) {
    if (!settings) return;
    updateSettings({ salesWeights: { ...settings.salesWeights, [kind]: { ...settings.salesWeights[kind], [field]: value } } });
  }

  function updateThreshold(kind: keyof CertificationThresholdsByKind, tier: keyof CertificationThresholds, value: number) {
    if (!settings) return;
    updateSettings({ certificationThresholds: {
      ...settings.certificationThresholds,
      [kind]: { ...settings.certificationThresholds[kind], [tier]: value },
    } });
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/settings/charts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const payload = await readApiResponse<ChartSettingsResponse>(response);
      const { recalculated, suggestedFirstPeriodStart: _suggested, ...savedSettings } = payload;
      setSettings({ ...savedSettings, firstPeriodStart: toDateInput(savedSettings.firstPeriodStart) });
      setNotice(recalculated
        ? "Regras salvas e histórico dos charts recalculado."
        : "Regras salvas. Os charts existentes não foram recalculados.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar as configurações.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className={`sonora-shell settings-page home-theme-${theme}`}>
      <SiteHeader active="settings" theme={theme} onThemeChange={changeTheme} />
      <div className="settings-layout">
        <aside className="settings-sidebar" aria-label="Navegação de configurações">
          <span className="settings-sidebar-title">Administração</span>
          <a className="settings-sidebar-link" href="/settings/tags"><span aria-hidden="true">✦</span> Tags e merges</a>
          <a className="settings-sidebar-link active" href="/settings/charts" aria-current="page"><span aria-hidden="true">⚙</span> Configurações</a>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">♧</span> Feats</span>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">◉</span> Vínculos de álbuns</span>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">⇧</span> Importação</span>
        </aside>

        <section className="settings-main">
          <header className="settings-heading">
            <span className="eyebrow">Administração do catálogo</span>
            <h1>Regras dos <em>charts</em></h1>
            <p>Defina o calendário, a classificação, os pesos de vendas e as metas de certificação.</p>
          </header>

          {loading && <div className="message-panel">Carregando configurações…</div>}
          {!loading && error && !settings && <div className="message-panel error-panel" role="alert">{error}</div>}
          {!loading && settings && (
            <div className="chart-rules-form">
              <section className="chart-rules-section">
                <h2>Calendário dos charts</h2>
                <p>A semana inicial precisa incluir o primeiro scrobble. Use o cálculo automático ou informe uma data anterior que caia no dia escolhido.</p>
                <div className="chart-rules-fields">
                  <label><span>Fuso horário IANA</span>
                    <select value={settings.timezone} onChange={(event) => updateSettings({ timezone: event.target.value })}>
                      {!timeZones.includes(settings.timezone) && <option value={settings.timezone}>{settings.timezone}</option>}
                      {timeZones.map((timezone) => <option value={timezone} key={timezone}>{timezone}</option>)}
                    </select>
                  </label>
                  <label><span>Semana começa em</span>
                    <select value={settings.weekStartsOn} onChange={(event) => updateSettings({ weekStartsOn: Number(event.target.value) })}>
                      {weekDays.map((day) => <option value={day.value} key={day.value}>{day.label}</option>)}
                    </select>
                  </label>
                  <label><span>Data inicial do chart</span>
                    <input type="date" value={settings.firstPeriodStart} onChange={(event) => updateSettings({ firstPeriodStart: event.target.value })} />
                  </label>
                </div>
                <button type="button" className="tag-secondary-action" disabled={saving || loading} onClick={() => {
                  fetch(`/api/settings/charts?timezone=${encodeURIComponent(settings.timezone)}&weekStartsOn=${settings.weekStartsOn}`).then((response) => readApiResponse<ChartSettingsResponse>(response))
                    .then((data) => { if (data.suggestedFirstPeriodStart) updateSettings({ firstPeriodStart: toDateInput(data.suggestedFirstPeriodStart) }); })
                    .catch((cause) => setError(cause instanceof Error ? cause.message : "Não foi possível calcular a data inicial."));
                }}>Calcular automaticamente</button>
              </section>

              <section className="chart-rules-section">
                <h2>Classificação</h2>
                <p>Defina o limite de posições de cada categoria e o desempate entre itens com a mesma pontuação.</p>
                <div className="chart-rules-fields">
                  {(["artist", "album", "track"] as const).map((kind) => <label key={kind}><span>{kind === "artist" ? "Posições de artistas" : kind === "album" ? "Posições de álbuns" : "Posições de músicas"}</span>
                    <input type="number" min={1} max={100} step={1} value={settings.positionLimits[kind]}
                      onChange={(event) => updateSettings({ positionLimits: { ...settings.positionLimits, [kind]: event.currentTarget.valueAsNumber } })} />
                  </label>)}
                  <label><span>Critério de desempate</span>
                    <select value={settings.rankingTieBreaker} onChange={(event) => updateSettings({ rankingTieBreaker: event.target.value as RankingTieBreaker })}>
                      <option value="oldest-scrobble">Scrobble mais antigo primeiro</option>
                      <option value="newest-scrobble">Scrobble mais recente primeiro</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="chart-rules-section">
                <h2>Pesos de vendas</h2>
                <p>Vendas = plays multiplicados pelo peso, mais pontos do chart multiplicados pelo peso. Alterar estes valores não recalcula as edições dos charts.</p>
                <div className="chart-rules-weight-grid">
                  {(["album", "track"] as const).map((kind) => (
                    <fieldset key={kind}>
                      <legend>{kind === "album" ? "Álbuns" : "Músicas"}</legend>
                      <label><span>Peso por play</span>
                        <input type="number" min={0} step={1} value={settings.salesWeights[kind].plays}
                          onChange={(event) => updateWeights(kind, "plays", event.currentTarget.valueAsNumber)} />
                      </label>
                      <label><span>Peso por ponto</span>
                        <input type="number" min={0} step={1} value={settings.salesWeights[kind].points}
                          onChange={(event) => updateWeights(kind, "points", event.currentTarget.valueAsNumber)} />
                      </label>
                    </fieldset>
                  ))}
                </div>
              </section>

              <section className="chart-rules-section">
                <h2>Certificações</h2>
                <p>Defina metas independentes por categoria. Em cada uma, os valores de Ouro, Platina e Diamante devem crescer nessa ordem.</p>
                <div className="chart-rules-weight-grid">
                  {(["album", "track"] as const).map((kind) => <fieldset key={kind}>
                    <legend>{kind === "album" ? "Álbuns" : "Músicas"}</legend>
                    {(["gold", "platinum", "diamond"] as const).map((tier) => (
                      <label key={tier}><span>{tier === "gold" ? "Ouro" : tier === "platinum" ? "Platina" : "Diamante"}</span>
                        <input type="number" min={1} step={1} value={settings.certificationThresholds[kind][tier]}
                          onChange={(event) => updateThreshold(kind, tier, event.currentTarget.valueAsNumber)} />
                      </label>
                    ))}
                  </fieldset>)}
                </div>
              </section>

              {error && <p className="settings-inline-error" role="alert">{error}</p>}
              {notice && <p className="settings-success" role="status">{notice}</p>}
              <div className="chart-rules-actions">
                <button type="button" className="tag-primary-action" disabled={saving} onClick={() => void save()}>
                  {saving ? "Salvando…" : "Salvar regras"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

async function readApiResponse<T>(response: Response): Promise<T> {
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Não foi possível concluir a operação.");
  return payload as T;
}

function toDateInput(value: string): string {
  return value.slice(0, 10);
}
