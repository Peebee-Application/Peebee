"use client";

import {
  DEFAULT_UI_TOOLKIT_BUNDLE,
  PROVIDER_APP_KEYS,
  PROVIDER_APP_LABELS,
  resolveEffectiveUiToolkit,
  resolveUiToolkitBundle,
  type ButtonShadowMode,
  type LabelQuickToken,
  type ProviderAppKey,
  type ShadowPreset,
  type TextTransformMode,
  type ThemePalette,
  type TypeToken,
  type UiCustomFont,
  type UiCustomIcon,
  type UiToolkitBundle,
  type UiToolkitConfig,
  type UiToolkitScope,
} from "@peebee/shared";
import { Link2, RotateCcw, Save, Unlink2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "../../../components/SettingsPageShell";
import { FontManagerPanel } from "../../../components/ui-toolkit/FontManagerPanel";
import { IconManagerPanel } from "../../../components/ui-toolkit/IconManagerPanel";
import { UiToolkitPreview } from "../../../components/ui-toolkit/UiToolkitPreview";
import { getStoredToken } from "../../../lib/api";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/+$/, "");

type EditorTab = "fonts" | "typography" | "icons" | "buttons" | "surfaces" | "colours";
type TopSection = "customer" | "provider" | "admin";

const HEADING_KEYS: Array<{ key: "h1" | "h2" | "h3" | "h4" | "h5" | "p"; label: string; hint: string }> = [
  { key: "h1", label: "H1 — Page Title", hint: "Main screen headers (.page-title)" },
  { key: "h2", label: "H2 — Section Heading", hint: "Explore Peebee, Your lists, Billers" },
  { key: "h3", label: "H3 — Card Heading", hint: "Modal & card group titles" },
  { key: "h4", label: "H4 — Row / Item Title", hint: "Primary list item names" },
  { key: "h5", label: "H5 — Small Heading", hint: "Sub-sections & form groups" },
  { key: "p", label: "P — Body Text", hint: "Default descriptions & paragraphs" },
];

const LABEL_KEYS: Array<{ key: keyof UiToolkitConfig["typography"]["labels"]; label: string }> = [
  { key: "button", label: "Button labels" },
  { key: "tab", label: "Tab / Filter labels" },
  { key: "tileLabel", label: "Home tile labels" },
  { key: "listTitle", label: "List row titles" },
  { key: "listMeta", label: "List subtitles / meta" },
  { key: "chip", label: "Status chips & badges" },
  { key: "inputLabel", label: "Form field labels" },
];

const PALETTE_KEYS: Array<{ key: keyof ThemePalette; label: string }> = [
  { key: "pageBg", label: "Page background" },
  { key: "cardBg", label: "Card surface" },
  { key: "mutedBg", label: "Muted track / chip" },
  { key: "inputBg", label: "Input fill" },
  { key: "ink", label: "Primary text / ink" },
  { key: "inkMuted", label: "Muted text" },
  { key: "gold", label: "Brand gold accent" },
  { key: "green", label: "Success green" },
  { key: "danger", label: "Danger / error" },
];

export default function UiToolkitPage() {
  const [bundle, setBundle] = useState<UiToolkitBundle>(DEFAULT_UI_TOOLKIT_BUNDLE);
  const [customFonts, setCustomFonts] = useState<UiCustomFont[]>([]);
  const [customIcons, setCustomIcons] = useState<UiCustomIcon[]>([]);
  const [section, setSection] = useState<TopSection>("customer");
  const [selectedProviderApp, setSelectedProviderApp] = useState<ProviderAppKey | "all">("all");
  const [tab, setTab] = useState<EditorTab>("fonts");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/v1/ui-toolkit?t=${Date.now()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            bundle?: unknown;
            config?: unknown;
            customFonts?: UiCustomFont[];
            customIcons?: UiCustomIcon[];
          } | null,
        ) => {
          if (!alive || !data) return;
          setBundle(resolveUiToolkitBundle(data.bundle ?? data.config));
          setCustomFonts(Array.isArray(data.customFonts) ? data.customFonts : []);
          setCustomIcons(Array.isArray(data.customIcons) ? data.customIcons : []);
        },
      )
      .catch(() => {
        if (alive) setFeedback({ kind: "err", text: "Could not load saved UI toolkit settings — showing Home defaults." });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const activeScope: UiToolkitScope =
    section === "customer"
      ? "customer"
      : section === "admin"
        ? "admin"
        : selectedProviderApp === "all"
          ? "provider"
          : `provider:${selectedProviderApp}`;

  const config = resolveEffectiveUiToolkit(bundle, activeScope);

  const isIndividualProvider = section === "provider" && selectedProviderApp !== "all";
  const providerOverrideEntry = isIndividualProvider
    ? bundle.providerApps[selectedProviderApp]
    : undefined;
  const isInheriting =
    (section === "admin" && bundle.unifyAdminWithCustomer) ||
    (section === "provider" && selectedProviderApp === "all" && bundle.unifyProviderWithCustomer) ||
    (isIndividualProvider && !providerOverrideEntry?.customEnabled);

  const scopeLabel =
    section === "customer"
      ? "Customer"
      : section === "admin"
        ? "Admin"
        : selectedProviderApp === "all"
          ? "Provider"
          : PROVIDER_APP_LABELS[selectedProviderApp];

  function updateConfig(nextCfg: UiToolkitConfig) {
    setDirty(true);
    setFeedback(null);
    setBundle((prev) => {
      if (section === "customer") {
        return { ...prev, customer: nextCfg };
      }
      if (section === "admin") {
        return { ...prev, unifyAdminWithCustomer: false, admin: nextCfg };
      }
      if (selectedProviderApp === "all") {
        // Editing base Provider unlocks custom Provider look automatically if still unified
        return {
          ...prev,
          unifyProviderWithCustomer: false,
          provider: nextCfg,
        };
      }
      return {
        ...prev,
        providerApps: {
          ...prev.providerApps,
          [selectedProviderApp]: {
            customEnabled: true,
            config: nextCfg,
          },
        },
      };
    });
  }

  function toggleUnify(unify: boolean) {
    setDirty(true);
    setFeedback(null);
    setBundle((prev) => ({
      ...prev,
      unifyProviderWithCustomer: unify,
      // Seed provider from customer the first time unification is switched off
      provider: !unify ? prev.provider ?? structuredClone(prev.customer) : prev.provider,
    }));
  }

  function toggleUnifyAdmin(unify: boolean) {
    setDirty(true);
    setFeedback(null);
    setBundle((prev) => ({
      ...prev,
      unifyAdminWithCustomer: unify,
      admin: !unify ? prev.admin ?? structuredClone(prev.customer) : prev.admin,
    }));
  }

  function toggleProviderAppCustom(key: ProviderAppKey, enabled: boolean) {
    setDirty(true);
    setFeedback(null);
    setBundle((prev) => {
      const base = prev.unifyProviderWithCustomer ? prev.customer : prev.provider;
      const existing = prev.providerApps[key];
      return {
        ...prev,
        providerApps: {
          ...prev.providerApps,
          [key]: {
            customEnabled: enabled,
            config: existing?.config ?? structuredClone(base),
          },
        },
      };
    });
  }

  function updateType(key: "h1" | "h2" | "h3" | "h4" | "h5" | "p", patch: Partial<TypeToken>) {
    updateConfig({
      ...config,
      typography: {
        ...config.typography,
        [key]: { ...config.typography[key], ...patch },
      },
    });
  }

  function updateLabel(key: keyof UiToolkitConfig["typography"]["labels"], patch: Partial<LabelQuickToken>) {
    updateConfig({
      ...config,
      typography: {
        ...config.typography,
        labels: {
          ...config.typography.labels,
          [key]: { ...config.typography.labels[key], ...patch },
        },
      },
    });
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-toolkit`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ bundle }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save changes");
      setBundle(resolveUiToolkitBundle(data.bundle ?? data.config));
      setDirty(false);
      window.dispatchEvent(new CustomEvent("peebee-ui-toolkit-updated"));
      setFeedback({
        kind: "ok",
        text: `Published! ${scopeLabel} App (and any apps inheriting from it) updated live.`,
      });
    } catch (e) {
      setFeedback({ kind: "err", text: e instanceof Error ? e.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    setFeedback(null);
    try {
      const token = getStoredToken();
      const res = await fetch(`${API_BASE}/v1/admin/ui-toolkit/reset`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ scope: activeScope }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Reset failed");
      setBundle(resolveUiToolkitBundle(data.bundle ?? data.config));
      setDirty(false);
      window.dispatchEvent(new CustomEvent("peebee-ui-toolkit-updated"));
      setFeedback({ kind: "ok", text: `Reset ${scopeLabel} App to Peebee Home defaults.` });
    } catch (e) {
      setFeedback({ kind: "err", text: e instanceof Error ? e.message : "Reset failed" });
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-5 px-4 pb-12 pt-4 lg:px-8 lg:pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader eyebrow="Design System" title="UI Toolkit Control Center" />

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 py-2 text-xs font-bold text-ink">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => updateConfig({ ...config, enabled: e.target.checked })}
              className="h-4 w-4 accent-[#C9A227]"
            />
            Overrides {config.enabled ? "ON" : "OFF"}
          </label>

          <button
            type="button"
            disabled={resetting}
            onClick={handleReset}
            className="admin-btn-secondary inline-flex h-10 items-center gap-1.5 px-4 text-xs font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {resetting ? "Resetting…" : `Reset ${scopeLabel}`}
          </button>

          <button
            type="button"
            disabled={saving || loading}
            onClick={handleSave}
            className="admin-btn-dark inline-flex h-10 items-center gap-1.5 px-5 text-xs font-bold"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Publishing…" : dirty ? "Save & Publish *" : "Save & Publish"}
          </button>
        </div>
      </div>

      {/* App Scope Selector: Customer App vs Provider App + Unify Switch */}
      <div className="admin-card space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="filter-bar !p-1" role="tablist" aria-label="App section">
            <button
              type="button"
              role="tab"
              aria-selected={section === "customer"}
              onClick={() => setSection("customer")}
              className="whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              Customer App
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === "provider"}
              onClick={() => setSection("provider")}
              className="whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              Provider App
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === "admin"}
              onClick={() => setSection("admin")}
              className="whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              Admin App
            </button>
          </div>

          {section === "admin" ? (
            <button
              type="button"
              onClick={() => toggleUnifyAdmin(!bundle.unifyAdminWithCustomer)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition ${
                bundle.unifyAdminWithCustomer
                  ? "border-gold bg-gold/15 text-ink"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500"
              }`}
            >
              {bundle.unifyAdminWithCustomer ? (
                <>
                  <Link2 className="h-3.5 w-3.5 text-gold" />
                  Unified: Admin &amp; Customer share one look
                </>
              ) : (
                <>
                  <Unlink2 className="h-3.5 w-3.5" />
                  Separate look: Custom Admin style enabled
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => toggleUnify(!bundle.unifyProviderWithCustomer)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition ${
                bundle.unifyProviderWithCustomer
                  ? "border-gold bg-gold/15 text-ink"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500"
              }`}
            >
              {bundle.unifyProviderWithCustomer ? (
                <>
                  <Link2 className="h-3.5 w-3.5 text-gold" />
                  Unified: Customer &amp; Provider share one look
                </>
              ) : (
                <>
                  <Unlink2 className="h-3.5 w-3.5" />
                  Separate looks: Custom Provider style enabled
                </>
              )}
            </button>
          )}
        </div>

        {/* Individual Provider App Switcher */}
        {section === "provider" && (
          <div className="space-y-2.5 border-t border-[var(--border-faint)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink-500">
                Choose Provider App (Hub) or override an individual provider app:
              </span>
              {isIndividualProvider && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-ink">
                  <input
                    type="checkbox"
                    checked={Boolean(providerOverrideEntry?.customEnabled)}
                    onChange={(e) => toggleProviderAppCustom(selectedProviderApp, e.target.checked)}
                    className="h-4 w-4 accent-[#C9A227]"
                  />
                  Use custom look for {PROVIDER_APP_LABELS[selectedProviderApp]}
                </label>
              )}
            </div>

            <div className="filter-bar !p-1" role="tablist" aria-label="Individual provider apps">
              <button
                type="button"
                role="tab"
                aria-selected={selectedProviderApp === "all"}
                onClick={() => setSelectedProviderApp("all")}
                className="whitespace-nowrap px-3 py-1.5 text-[11px] font-bold"
              >
                All Providers (Base)
              </button>
              {PROVIDER_APP_KEYS.map((key) => {
                const hasCustom = Boolean(bundle.providerApps[key]?.customEnabled);
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={selectedProviderApp === key}
                    onClick={() => setSelectedProviderApp(key)}
                    className="whitespace-nowrap px-3 py-1.5 text-[11px] font-bold"
                  >
                    {PROVIDER_APP_LABELS[key]}
                    {hasCustom ? " •" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isInheriting && (
          <div className="rounded-xl bg-gold/10 px-3.5 py-2 text-xs font-medium text-ink">
            {isIndividualProvider
              ? `${scopeLabel} currently inherits from the ${bundle.unifyProviderWithCustomer ? "Customer App (unified)" : "Provider App (base)"}. Editing any control below will automatically turn on a custom look for ${scopeLabel}.`
              : "Provider App is currently unified with the Customer App. Editing any control below will unlink them so Provider App gets its own custom look."}
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
            feedback.kind === "ok"
              ? "border-green/30 bg-green/10 text-green"
              : "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="filter-bar" role="tablist" aria-label="UI Toolkit sections">
        {(
          [
            { id: "fonts", label: "Fonts & Upload" },
            { id: "typography", label: "Typography & Labels" },
            { id: "icons", label: "Icons & Libraries" },
            { id: "buttons", label: "Buttons & Tabs" },
            { id: "surfaces", label: "Lists & Surfaces" },
            { id: "colours", label: "Colours & Shades" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className="whitespace-nowrap px-4 py-2 text-xs font-bold"
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main 2-column layout: Controls left, Sticky Live Preview right */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_390px]">
        <div className="min-w-0 space-y-5">
          {tab === "fonts" && (
            <FontManagerPanel
              config={config}
              customFonts={customFonts}
              onChange={updateConfig}
              onFontsChange={setCustomFonts}
            />
          )}

          {tab === "typography" && (
            <div className="space-y-5">
              {/* H1 - H5 & P */}
              <div className="admin-card space-y-4 p-5">
                <div>
                  <h3 className="text-sm font-extrabold text-ink">Headings (H1–H5) &amp; Body (P)</h3>
                  <p className="text-xs text-ink-500">
                    Overrides heading sizes, weights, line heights, tracking, and capitalization. Editing <strong>{scopeLabel}</strong>.
                  </p>
                </div>
                <div className="space-y-3">
                  {HEADING_KEYS.map(({ key, label, hint }) => {
                    const tok = config.typography[key];
                    return (
                      <div key={key} className="rounded-2xl border border-[var(--border-faint)] p-4">
                        <div className="mb-3 flex items-baseline justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-ink">{label}</div>
                            <div className="text-[11px] text-ink-500">{hint}</div>
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-ink-500">
                            {tok.sizePx}px · {tok.weight}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                          <label className="space-y-1">
                            <span className="text-[11px] font-bold text-ink-500">Size (px)</span>
                            <input
                              type="number"
                              min={10}
                              max={56}
                              value={tok.sizePx}
                              onChange={(e) => updateType(key, { sizePx: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-bold text-ink-500">Weight</span>
                            <input
                              type="number"
                              min={100}
                              max={900}
                              step={50}
                              value={tok.weight}
                              onChange={(e) => updateType(key, { weight: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-bold text-ink-500">Line height</span>
                            <input
                              type="number"
                              min={0.9}
                              max={2.2}
                              step={0.05}
                              value={tok.lineHeight}
                              onChange={(e) => updateType(key, { lineHeight: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-bold text-ink-500">Tracking (em)</span>
                            <input
                              type="number"
                              min={-0.08}
                              max={0.2}
                              step={0.005}
                              value={tok.letterSpacingEm}
                              onChange={(e) => updateType(key, { letterSpacingEm: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-bold text-ink-500">Case</span>
                            <select
                              value={tok.textTransform ?? "none"}
                              onChange={(e) => updateType(key, { textTransform: e.target.value as TextTransformMode })}
                              className="w-full rounded-xl border border-[var(--border-faint)] px-2 py-2 text-xs"
                            >
                              <option value="none">Normal</option>
                              <option value="capitalize">Title Case</option>
                              <option value="uppercase">UPPER</option>
                            </select>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Simplified Quick Label Controls */}
              <div className="admin-card space-y-4 p-5">
                <div>
                  <h3 className="text-sm font-extrabold text-ink">Quick Label Settings</h3>
                  <p className="text-xs text-ink-500">
                    Fast size and weight controls for UI labels, buttons, tabs, tiles, and list items.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {LABEL_KEYS.map(({ key, label }) => {
                    const tok = config.typography.labels[key];
                    return (
                      <div key={key} className="rounded-2xl border border-[var(--border-faint)] p-3.5">
                        <div className="mb-2 flex items-center justify-between text-xs font-bold text-ink">
                          <span>{label}</span>
                          <span className="tabular-nums text-ink-500">
                            {tok.sizePx}px · {tok.weight}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-0.5">
                            <span className="text-[10px] font-semibold text-ink-500">Size (px)</span>
                            <input
                              type="number"
                              min={10}
                              max={28}
                              value={tok.sizePx}
                              onChange={(e) => updateLabel(key, { sizePx: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] font-semibold text-ink-500">Weight</span>
                            <input
                              type="number"
                              min={300}
                              max={900}
                              step={50}
                              value={tok.weight}
                              onChange={(e) => updateLabel(key, { weight: Number(e.target.value) })}
                              className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === "icons" && (
            <IconManagerPanel
              config={config}
              customIcons={customIcons}
              onChange={updateConfig}
              onCustomIconsChange={setCustomIcons}
            />
          )}

          {tab === "buttons" && (
            <div className="space-y-5">
              {/* Buttons */}
              <div className="admin-card space-y-4 p-5">
                <h3 className="text-sm font-extrabold text-ink">Buttons</h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Corner radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={config.buttons.radiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, buttons: { ...config.buttons, radiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Min height (px)</span>
                    <input
                      type="number"
                      min={36}
                      max={72}
                      value={config.buttons.minHeightPx}
                      onChange={(e) =>
                        updateConfig({ ...config, buttons: { ...config.buttons, minHeightPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Border width (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={3}
                      value={config.buttons.borderWidthPx}
                      onChange={(e) =>
                        updateConfig({ ...config, buttons: { ...config.buttons, borderWidthPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Shadow</span>
                    <select
                      value={config.buttons.shadowMode}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          buttons: { ...config.buttons, shadowMode: e.target.value as ButtonShadowMode },
                        })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] px-2 py-2 text-xs"
                    >
                      <option value="none">None (Home)</option>
                      <option value="soft">Soft</option>
                      <option value="medium">Medium</option>
                      <option value="glow">Gold Glow</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {(
                    [
                      { key: "primaryBg", label: "Primary Fill" },
                      { key: "primaryText", label: "Primary Text" },
                      { key: "secondaryBg", label: "Secondary Fill" },
                      { key: "secondaryText", label: "Secondary Text" },
                    ] as const
                  ).map((c) => (
                    <label key={c.key} className="space-y-1">
                      <span className="text-[11px] font-bold text-ink-500">{c.label}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.buttons[c.key]}
                          onChange={(e) =>
                            updateConfig({ ...config, buttons: { ...config.buttons, [c.key]: e.target.value } })
                          }
                          className="h-8 w-10 cursor-pointer rounded border border-[var(--border-faint)]"
                        />
                        <input
                          type="text"
                          value={config.buttons[c.key]}
                          onChange={(e) =>
                            updateConfig({ ...config, buttons: { ...config.buttons, [c.key]: e.target.value } })
                          }
                          className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                        />
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Tabs / Filter Bars */}
              <div className="admin-card space-y-4 p-5">
                <h3 className="text-sm font-extrabold text-ink">Tabs &amp; Filter Bars</h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Track radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={config.tabs.radiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, tabs: { ...config.tabs, radiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Active radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={config.tabs.itemRadiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, tabs: { ...config.tabs, itemRadiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Track padding (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={config.tabs.paddingPx}
                      onChange={(e) =>
                        updateConfig({ ...config, tabs: { ...config.tabs, paddingPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="flex items-end gap-2 pb-2 text-xs font-bold text-ink">
                    <input
                      type="checkbox"
                      checked={config.tabs.activeShadow}
                      onChange={(e) =>
                        updateConfig({ ...config, tabs: { ...config.tabs, activeShadow: e.target.checked } })
                      }
                      className="h-4 w-4 accent-[#C9A227]"
                    />
                    Active tab shadow
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {(
                    [
                      { key: "trackBg", label: "Track Background" },
                      { key: "activeBg", label: "Active Surface" },
                      { key: "activeText", label: "Active Text" },
                      { key: "inactiveText", label: "Inactive Text" },
                    ] as const
                  ).map((c) => (
                    <label key={c.key} className="space-y-1">
                      <span className="text-[11px] font-bold text-ink-500">{c.label}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.tabs[c.key]}
                          onChange={(e) =>
                            updateConfig({ ...config, tabs: { ...config.tabs, [c.key]: e.target.value } })
                          }
                          className="h-8 w-10 cursor-pointer rounded border border-[var(--border-faint)]"
                        />
                        <input
                          type="text"
                          value={config.tabs[c.key]}
                          onChange={(e) =>
                            updateConfig({ ...config, tabs: { ...config.tabs, [c.key]: e.target.value } })
                          }
                          className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                        />
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "surfaces" && (
            <div className="space-y-5">
              <div className="admin-card space-y-4 p-5">
                <h3 className="text-sm font-extrabold text-ink">Cards, Borders &amp; Shadows</h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Card radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={config.surfaces.cardRadiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, surfaces: { ...config.surfaces, cardRadiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Sheet / drawer radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={48}
                      value={config.surfaces.drawerRadiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, surfaces: { ...config.surfaces, drawerRadiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Shadow preset</span>
                    <select
                      value={config.surfaces.shadowPreset}
                      onChange={(e) =>
                        updateConfig({
                          ...config,
                          surfaces: { ...config.surfaces, shadowPreset: e.target.value as ShadowPreset },
                        })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] px-2 py-2 text-xs"
                    >
                      <option value="none">Flat (no shadow)</option>
                      <option value="subtle">Subtle hairline</option>
                      <option value="home">Home (Default)</option>
                      <option value="elevated">Elevated float</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Border width (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={3}
                      value={config.surfaces.borderWidthPx}
                      onChange={(e) =>
                        updateConfig({ ...config, surfaces: { ...config.surfaces, borderWidthPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-ink-500">
                      <span>Border shade</span>
                      <span className="tabular-nums">{Math.round(config.surfaces.borderOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.35}
                      step={0.01}
                      value={config.surfaces.borderOpacity}
                      onChange={(e) =>
                        updateConfig({ ...config, surfaces: { ...config.surfaces, borderOpacity: Number(e.target.value) } })
                      }
                      className="w-full accent-[#C9A227]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Card padding (px)</span>
                    <input
                      type="number"
                      min={8}
                      max={40}
                      value={config.surfaces.cardPaddingPx}
                      onChange={(e) =>
                        updateConfig({ ...config, surfaces: { ...config.surfaces, cardPaddingPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                </div>
              </div>

              <div className="admin-card space-y-4 p-5">
                <h3 className="text-sm font-extrabold text-ink">Lists &amp; Dividers</h3>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">List radius (px)</span>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      value={config.lists.radiusPx}
                      onChange={(e) =>
                        updateConfig({ ...config, lists: { ...config.lists, radiusPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Row min height (px)</span>
                    <input
                      type="number"
                      min={44}
                      max={112}
                      value={config.lists.rowMinHeightPx}
                      onChange={(e) =>
                        updateConfig({ ...config, lists: { ...config.lists, rowMinHeightPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-bold text-ink-500">Row gap (px)</span>
                    <input
                      type="number"
                      min={4}
                      max={24}
                      value={config.lists.gapPx}
                      onChange={(e) =>
                        updateConfig({ ...config, lists: { ...config.lists, gapPx: Number(e.target.value) } })
                      }
                      className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold text-ink">
                    <input
                      type="checkbox"
                      checked={config.lists.dividerEnabled}
                      onChange={(e) =>
                        updateConfig({ ...config, lists: { ...config.lists, dividerEnabled: e.target.checked } })
                      }
                      className="h-4 w-4 accent-[#C9A227]"
                    />
                    Show row dividers
                  </label>
                  <label className="flex items-center gap-2 text-xs font-bold text-ink">
                    <input
                      type="checkbox"
                      checked={config.lists.showChevrons}
                      onChange={(e) =>
                        updateConfig({ ...config, lists: { ...config.lists, showChevrons: e.target.checked } })
                      }
                      className="h-4 w-4 accent-[#C9A227]"
                    />
                    Show chevrons
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === "colours" && (
            <div className="space-y-5">
              {(["light", "dark"] as const).map((mode) => (
                <div key={mode} className="admin-card space-y-4 p-5">
                  <div>
                    <h3 className="text-sm font-extrabold capitalize text-ink">{mode} Mode Palette &amp; Shades</h3>
                    <p className="text-xs text-ink-500">
                      Overrides the {scopeLabel} App&apos;s {mode} theme CSS tokens globally.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {PALETTE_KEYS.map(({ key, label }) => (
                      <label key={key} className="space-y-1">
                        <span className="text-[11px] font-bold text-ink-500">{label}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={config.surfaces[mode][key]}
                            onChange={(e) =>
                              updateConfig({
                                ...config,
                                surfaces: {
                                  ...config.surfaces,
                                  [mode]: { ...config.surfaces[mode], [key]: e.target.value },
                                },
                              })
                            }
                            className="h-8 w-10 cursor-pointer rounded border border-[var(--border-faint)]"
                          />
                          <input
                            type="text"
                            value={config.surfaces[mode][key]}
                            onChange={(e) =>
                              updateConfig({
                                ...config,
                                surfaces: {
                                  ...config.surfaces,
                                  [mode]: { ...config.surfaces[mode], [key]: e.target.value },
                                },
                              })
                            }
                            className="w-full rounded-xl border border-[var(--border-faint)] text-xs"
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sticky live mobile preview pane */}
        <div className="xl:sticky xl:top-6 xl:self-start">
          <div className="admin-card p-4">
            <UiToolkitPreview
              config={config}
              customFonts={customFonts}
              customIcons={customIcons}
              scopeLabel={scopeLabel}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
