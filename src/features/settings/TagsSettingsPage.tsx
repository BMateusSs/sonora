"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { ChartKind } from "@/domain/charts/types";
import { formatNumber } from "@/features/catalog/format";
import SiteHeader from "@/features/shared/SiteHeader";
import { isAppTheme, type AppTheme } from "@/features/shared/theme";

type SettingsMode = "merge" | "rename";

interface TagItem {
  id: number;
  name: string;
  artistName: string | null;
  plays: number;
}

interface MergePreview {
  affectedWeeks: number[];
}

const kinds: Array<{ value: ChartKind; label: string }> = [
  { value: "artist", label: "Artistas" },
  { value: "album", label: "Álbuns" },
  { value: "track", label: "Músicas" },
];

export default function TagsSettingsPage({ initialTheme = "light" }: { initialTheme?: AppTheme }) {
  const [theme, setTheme] = useState<AppTheme>(initialTheme);
  const [kind, setKind] = useState<ChartKind>("artist");
  const [mode, setMode] = useState<SettingsMode>("merge");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<TagItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [targetId, setTargetId] = useState<number | null>(null);
  const [canonicalName, setCanonicalName] = useState("");
  const [mergePreview, setMergePreview] = useState<MergePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const selectedItems = useMemo(
    () => selectedIds.map((id) => items.find((item) => item.id === id)).filter((item): item is TagItem => item !== undefined),
    [items, selectedIds],
  );
  const targetItem = selectedItems.find((item) => item.id === targetId) ?? null;
  const sourceIds = useMemo(() => selectedIds.filter((id) => id !== targetId), [selectedIds, targetId]);
  const selectedKind = kinds.find((option) => option.value === kind)!;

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
    fetch(`/api/settings/tags?kind=${kind}&q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then((response) => readApiResponse<{ items: TagItem[] }>(response, "Não foi possível carregar as tags."))
      .then((payload) => setItems(payload.items))
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setError(cause instanceof Error ? cause.message : "Erro ao carregar as tags.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, query, refresh]);

  useEffect(() => {
    if (mode !== "merge" || selectedIds.length < 2 || targetId === null || sourceIds.length === 0) {
      setMergePreview(null);
      setPreviewError(null);
      setConfirmed(false);
      return;
    }

    const controller = new AbortController();
    setMergePreview(null);
    setPreviewError(null);
    setConfirmed(false);
    fetch("/api/settings/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", kind, sourceIds, targetId }),
      signal: controller.signal,
    })
      .then((response) => readApiResponse<MergePreview>(response, "Não foi possível calcular as semanas afetadas."))
      .then(setMergePreview)
      .catch((cause: unknown) => {
        if (cause instanceof Error && cause.name === "AbortError") return;
        setPreviewError(cause instanceof Error ? cause.message : "Não foi possível calcular as semanas afetadas.");
      });
    return () => controller.abort();
  }, [kind, mode, selectedIds, sourceIds, targetId]);

  function clearSelection() {
    setSelectedIds([]);
    setTargetId(null);
    setCanonicalName("");
    setConfirmed(false);
    setMergePreview(null);
    setPreviewError(null);
  }

  function toggleItem(item: TagItem) {
    setNotice(null);
    setError(null);
    if (selectedIds.includes(item.id)) {
      const next = selectedIds.filter((id) => id !== item.id);
      setSelectedIds(next);
      if (targetId === item.id) {
        const nextTarget = items.find((candidate) => next.includes(candidate.id));
        setTargetId(nextTarget?.id ?? null);
        setCanonicalName(nextTarget?.name ?? "");
      }
      setConfirmed(false);
      return;
    }
    if (mode === "rename") {
      setSelectedIds([item.id]);
      setTargetId(item.id);
      setCanonicalName(item.name);
      return;
    }
    setSelectedIds([...selectedIds, item.id]);
    if (selectedIds.length === 0) {
      setTargetId(item.id);
      setCanonicalName(item.name);
    }
    setConfirmed(false);
  }

  function chooseTarget(id: number) {
    const item = selectedItems.find((candidate) => candidate.id === id);
    setTargetId(id);
    setCanonicalName(item?.name ?? "");
    setConfirmed(false);
  }

  async function submitAction() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const isMerge = mode === "merge";
      const response = await fetch("/api/settings/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isMerge
          ? { action: "merge", kind, sourceIds, targetId, name: canonicalName }
          : { action: "rename", kind, itemId: selectedIds[0], name: canonicalName }),
      });
      const payload = await readApiResponse<{ affectedWeeks: number[] }>(response, "Não foi possível salvar as alterações.");
      setNotice(isMerge
        ? `Merge concluído. ${payload.affectedWeeks.length} ${payload.affectedWeeks.length === 1 ? "semana recalculada" : "semanas recalculadas"} no seu chart.`
        : "Nome atualizado com sucesso.");
      clearSelection();
      setRefresh((current) => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar as alterações.");
    } finally {
      setSaving(false);
    }
  }

  function changeKind(nextKind: ChartKind) {
    setKind(nextKind);
    setQuery("");
    clearSelection();
    setNotice(null);
  }

  function changeMode(nextMode: SettingsMode) {
    setMode(nextMode);
    clearSelection();
    setError(null);
    setNotice(null);
  }

  const canSubmit = mode === "merge"
    ? selectedIds.length >= 2 && targetId !== null && canonicalName.trim().length > 0
      && mergePreview !== null && previewError === null && confirmed
    : selectedIds.length === 1 && canonicalName.trim().length > 0;

  return (
    <main className={`sonora-shell settings-page home-theme-${theme}`}>
      <SiteHeader active="settings" theme={theme} onThemeChange={changeTheme} />
      <div className="settings-layout">
        <aside className="settings-sidebar" aria-label="Navegação de configurações">
          <span className="settings-sidebar-title">Administração</span>
          <a className="settings-sidebar-link active" href="/settings/tags" aria-current="page">
            <span aria-hidden="true">✦</span> Tags e merges
          </a>
          <a className="settings-sidebar-link" href="/settings/charts"><span aria-hidden="true">⚙</span> Configurações</a>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">♧</span> Feats</span>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">◉</span> Vínculos de álbuns</span>
          <span className="settings-sidebar-link disabled" aria-disabled="true"><span aria-hidden="true">⇧</span> Importação</span>
        </aside>

        <section className="settings-main">
          <header className="settings-heading">
            <span className="eyebrow">Administração do catálogo</span>
            <h1>Tags <em>&amp; Merges</em></h1>
            <p>Corrija nomes e una duplicatas do Last.fm. Apenas as semanas afetadas pelo merge serão recalculadas.</p>
          </header>

          <div className="settings-mode-tabs" role="tablist" aria-label="Ação de tags">
            <button type="button" className={mode === "merge" ? "selected" : ""} onClick={() => changeMode("merge")} role="tab" aria-selected={mode === "merge"}>Fazer merge</button>
            <button type="button" className={mode === "rename" ? "selected" : ""} onClick={() => changeMode("rename")} role="tab" aria-selected={mode === "rename"}>Apenas editar tags</button>
          </div>

          <section className="tag-action-panel" aria-live="polite">
            <span className="tag-action-kicker">{mode === "merge" ? "⇢  Merge selecionados → nome canônico" : "✎  Edição individual de tag"}</span>
            {mode === "rename" ? (
              <>
                <p className="tag-action-help">Altere o nome de uma tag sem mudar o histórico de plays.</p>
                <div className="tag-editor-fields">
                  <label>
                    <span>Tag selecionada</span>
                    <strong className="tag-selected-name">{selectedItems[0]?.name ?? "Selecione uma tag abaixo"}</strong>
                  </label>
                  <label>
                    <span>Novo nome</span>
                    <input maxLength={200} value={canonicalName} onChange={(event) => setCanonicalName(event.target.value)} placeholder="Digite o nome correto" />
                  </label>
                </div>
              </>
            ) : (
              <>
                <p className="tag-action-help">Selecione duas ou mais tags e defina qual será mantida como principal.</p>
                <div className="merge-editor-fields">
                  <div className="merge-selection-field">
                    <span>Itens a unificar</span>
                    <div className="selected-tag-list">
                      {selectedItems.length === 0
                        ? <span className="selection-placeholder">Selecione tags da lista abaixo</span>
                        : selectedItems.map((item) => (
                          <label className="merge-tag-choice" key={item.id}>
                            <input type="radio" name="canonical-tag" checked={targetId === item.id} onChange={() => chooseTarget(item.id)} />
                            <span>{item.name}</span>
                            {item.id === targetId && <small>principal</small>}
                          </label>
                        ))}
                    </div>
                  </div>
                  <label>
                    <span>Nome canônico final</span>
                    <input maxLength={200} value={canonicalName} onChange={(event) => { setCanonicalName(event.target.value); setConfirmed(false); }} placeholder="Nome final do item" />
                  </label>
                </div>
                {kind === "track" && <p className="tag-merge-note">Plays duplicados no mesmo instante serão consolidados para evitar duplicatas no histórico.</p>}
              </>
            )}

            {previewError && <p className="settings-inline-error">{previewError}</p>}
            {error && <p className="settings-inline-error" role="alert">{error}</p>}
            {notice && <p className="settings-success" role="status">{notice}</p>}

            <div className="tag-action-footer">
              <button
                type="button"
                className="tag-primary-action"
                disabled={!canSubmit || saving}
                onClick={() => void submitAction()}
              >
                {saving ? "Salvando…" : mode === "merge" ? "Confirmar merge e recalcular" : "Salvar nome"}
              </button>
              <button type="button" className="tag-secondary-action" disabled={saving || selectedIds.length === 0} onClick={clearSelection}>Cancelar</button>
              {mode === "merge" && selectedIds.length >= 2 && (
                <div className={`tag-affected-weeks${previewError ? " has-error" : ""}`}>
                  <span aria-hidden="true">ⓘ</span>
                  {mergePreview
                    ? `${mergePreview.affectedWeeks.length} ${mergePreview.affectedWeeks.length === 1 ? "semana afetada" : "semanas afetadas"}`
                    : previewError ? "Prévia indisponível" : "Calculando semanas…"}
                </div>
              )}
            </div>
            {mode === "merge" && selectedIds.length >= 2 && mergePreview && (
              <label className="tag-merge-confirm">
                <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>Confirmo que <strong>{sourceIds.length}</strong> {sourceIds.length === 1 ? "tag será redirecionada" : "tags serão redirecionadas"} para <strong>{targetItem?.name ?? "o item principal"}</strong>. Essa ação não pode ser desfeita pela tela.</span>
              </label>
            )}
          </section>

          <div className="tag-browser-toolbar">
            <div className="tag-kind-tabs" role="group" aria-label="Tipo de tag">
              {kinds.map((option) => (
                <button type="button" className={kind === option.value ? "selected" : ""} key={option.value} onClick={() => changeKind(option.value)} aria-pressed={kind === option.value}>
                  {option.label}
                </button>
              ))}
            </div>
            <label className="tag-search">
              <span aria-hidden="true">⌕</span>
              <input value={query} onChange={(event) => { setQuery(event.target.value); clearSelection(); setNotice(null); }} placeholder={`Buscar ${selectedKind.label.toLocaleLowerCase("pt-BR")}…`} maxLength={100} />
            </label>
          </div>

          {loading && <div className="message-panel">Carregando tags…</div>}
          {!loading && error && <div className="message-panel error-panel">{error}</div>}
          {!loading && !error && items.length === 0 && <div className="message-panel">Nenhuma tag encontrada.</div>}
          {!loading && !error && items.length > 0 && (
            <div className="tag-results" aria-label={`Tags de ${selectedKind.label.toLocaleLowerCase("pt-BR")}`}>
              {items.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label className={`tag-result${checked ? " selected" : ""}`} key={item.id}>
                    <input type="checkbox" checked={checked} onChange={() => toggleItem(item)} />
                    <span className="tag-result-check" aria-hidden="true">{checked ? "✓" : ""}</span>
                    <span className="tag-result-artwork" aria-hidden="true">{kind === "artist" ? "♫" : kind === "album" ? "▤" : "♪"}</span>
                    <span className="tag-result-copy">
                      <strong>{item.name}</strong>
                      {item.artistName && <small>{item.artistName}</small>}
                    </span>
                    <span className="tag-result-plays">{formatNumber(item.plays)} plays</span>
                  </label>
                );
              })}
            </div>
          )}
          {!loading && items.length === 50 && <p className="tag-result-limit">Exibindo até 50 resultados. Refine a busca para encontrar outros itens.</p>}
        </section>
      </div>
    </main>
  );
}

async function readApiResponse<T>(response: Response, fallbackMessage: string): Promise<T> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) {
      throw new Error(`${fallbackMessage} O servidor retornou uma resposta vazia ou inválida (HTTP ${response.status}).`);
    }
    throw new Error(`${fallbackMessage} O servidor retornou uma resposta inválida.`);
  }

  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null
      && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : fallbackMessage;
    throw new Error(message);
  }
  return payload as T;
}
