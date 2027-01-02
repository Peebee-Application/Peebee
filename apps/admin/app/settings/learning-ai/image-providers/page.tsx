"use client";

import { Select } from "@peebee/shared/select";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SettingsPageShell } from "../../../../components/SettingsPageShell";
import { Switch } from "../../../../components/ui/Switch";
import { adminRequest, requestErrorMessage } from "../../../../lib/admin-request";

type Category = "stock" | "archival" | "ai_free" | "ai_paid";

type ProviderMeta = {
  id: string;
  label: string;
  category: Category;
  mode: "stock" | "archival" | "ai";
  defaultModel: string;
  models: string[];
  description: string;
  portalUrl: string | null;
  keyless: boolean;
  nativeBinding: boolean;
  hotlinkOnly: boolean;
  supportsAsync: boolean;
  note: string | null;
};

type AdminImagePayload = {
  config: {
    enabled: Record<string, boolean>;
    defaults: {
      stock: string;
      archival: string;
      ai_free: string;
      ai_paid: string;
    };
    caps: {
      freeUserDaily: number;
      paidUserDaily: number;
      globalDailyAi: number;
      cloudflareDailyNeuronsBudget: number;
    };
  };
  keys: Record<string, { configured: boolean; hint: string | null }>;
  encryptionConfigured: boolean;
  providers: ProviderMeta[];
};

const TABS: Array<{ id: Category; label: string; icon: typeof ImageIcon; hint: string }> = [
  {
    id: "stock",
    label: "Stock Media",
    icon: ImageIcon,
    hint: "Modern real photography for business, lifestyle, soft skills, and contemporary topics.",
  },
  {
    id: "archival",
    label: "Historical & Archival",
    icon: Archive,
    hint: "Public Domain & open-license portraits, historic newspapers, museum artifacts, and NASA imagery.",
  },
  {
    id: "ai_free",
    label: "Free / Open-Source AI",
    icon: Zap,
    hint: "Available to all accounts. Includes native Cloudflare FLUX.2 Klein 4B.",
  },
  {
    id: "ai_paid",
    label: "Paid / Pro AI",
    icon: Sparkles,
    hint: "Pro-tier custom illustrations, diagrams, and covers. Free users see these with a Pro badge.",
  },
];

export default function ImageProvidersSettingsPage() {
  const [data, setData] = useState<AdminImagePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Category>("stock");

  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [defaults, setDefaults] = useState<AdminImagePayload["config"]["defaults"]>({
    stock: "pixabay",
    archival: "openverse",
    ai_free: "cloudflare_ai",
    ai_paid: "gemini_nano_banana",
  });
  const [caps, setCaps] = useState<AdminImagePayload["config"]["caps"]>({
    freeUserDaily: 20,
    paidUserDaily: 120,
    globalDailyAi: 500,
    cloudflareDailyNeuronsBudget: 8000,
  });
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string }>>({});

  const applyPayload = useCallback((res: AdminImagePayload) => {
    setData(res);
    setEnabled(res.config.enabled);
    setDefaults(res.config.defaults);
    setCaps(res.config.caps);
  }, []);

  useEffect(() => {
    adminRequest<AdminImagePayload>("/admin/learn-studio/image-providers")
      .then(applyPayload)
      .catch((e) => setError(requestErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [applyPayload]);

  async function saveAll(extraKeys?: Record<string, string | null>) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const keysPayload: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(keyDrafts)) {
        if (v.trim()) keysPayload[k] = v.trim();
      }
      if (extraKeys) {
        Object.assign(keysPayload, extraKeys);
      }

      const res = await adminRequest<AdminImagePayload>("/admin/learn-studio/image-providers", {
        method: "PUT",
        body: {
          enabled,
          defaults,
          caps,
          ...(Object.keys(keysPayload).length > 0 ? { keys: keysPayload } : {}),
        },
      });
      applyPayload(res);
      setKeyDrafts({});
      setNotice("Image & Media provider settings saved.");
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(providerId: string) {
    setTestingId(providerId);
    setTestResults((prev) => {
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
    try {
      const res = await adminRequest<{ ok: boolean; detail: string }>(
        `/admin/learn-studio/image-providers/${encodeURIComponent(providerId)}/test`,
        {
          method: "POST",
          body: { key: keyDrafts[providerId]?.trim() || undefined },
        },
      );
      setTestResults((prev) => ({ ...prev, [providerId]: res }));
    } catch (e) {
      setTestResults((prev) => ({
        ...prev,
        [providerId]: { ok: false, detail: requestErrorMessage(e) },
      }));
    } finally {
      setTestingId(null);
    }
  }

  const providersInTab = (cat: Category) =>
    (data?.providers ?? []).filter((p) => p.category === cat);

  return (
    <SettingsPageShell
      title="Image & Media Providers"
      description="Configure Stock Media, Historical & Archival archives, Free AI, and Paid Pro AI providers for Peebee Course Studio."
      loading={loading}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/settings/learning-ai"
          className="text-xs font-bold text-ink-500 underline-offset-4 hover:text-ink hover:underline"
        >
          ← Back to Learning AIs
        </Link>
        {data && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveAll()}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>{saving ? "Saving…" : "Save changes"}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-ink">
          {error}
        </div>
      )}

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-ink">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Defaults & Daily Caps */}
          <section className="admin-card space-y-4 p-5">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <ShieldCheck className="h-4 w-4 text-gold" />
                Default Providers &amp; Daily Circuit-Breaker Caps
              </h2>
              <p className="text-xs text-ink-500">
                Choose the default provider for each visual tier and protect Cloudflare&apos;s shared 10,000-Neuron daily pool (shared with Whisper STT).
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-4">
              {(
                [
                  { key: "stock" as const, label: "Default Stock", cat: "stock" as const },
                  { key: "archival" as const, label: "Default Archival", cat: "archival" as const },
                  { key: "ai_free" as const, label: "Default Free AI", cat: "ai_free" as const },
                  { key: "ai_paid" as const, label: "Default Paid AI", cat: "ai_paid" as const },
                ] as const
              ).map((item) => (
                <label key={item.key} className="block space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                    {item.label}
                  </span>
                  <Select
                    sizing="stretch"
                    value={defaults[item.key]}
                    onValueChange={(val) =>
                      setDefaults((prev) => ({ ...prev, [item.key]: val }))
                    }
                    className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
                  >
                    {providersInTab(item.cat).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                </label>
              ))}
            </div>

            <div className="grid gap-3 border-t border-[var(--border-faint)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Free User Daily AI Cap</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={caps.freeUserDaily}
                  onChange={(e) =>
                    setCaps((prev) => ({ ...prev, freeUserDaily: Number(e.target.value) || 0 }))
                  }
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Paid User Daily AI Cap</span>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={caps.paidUserDaily}
                  onChange={(e) =>
                    setCaps((prev) => ({ ...prev, paidUserDaily: Number(e.target.value) || 0 }))
                  }
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Global Daily AI Cap</span>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={caps.globalDailyAi}
                  onChange={(e) =>
                    setCaps((prev) => ({ ...prev, globalDailyAi: Number(e.target.value) || 0 }))
                  }
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>CF Daily Neuron Budget</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={caps.cloudflareDailyNeuronsBudget}
                  onChange={(e) =>
                    setCaps((prev) => ({
                      ...prev,
                      cloudflareDailyNeuronsBudget: Math.min(10000, Number(e.target.value) || 0),
                    }))
                  }
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm"
                />
              </label>
            </div>
          </section>

          {/* 4-Tab Provider Management */}
          <div className="flex flex-wrap gap-2">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                    active
                      ? "bg-gold text-ink-gold shadow-sm"
                      : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px]">
                    {providersInTab(tab.id).filter((p) => enabled[p.id]).length}/
                    {providersInTab(tab.id).length}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-ink-500">
            {TABS.find((t) => t.id === activeTab)?.hint}
          </p>

          {!data.encryptionConfigured && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-ink">
              <code>CREDENTIALS_ENCRYPTION_KEY</code> is not configured on the API server; new encrypted API keys cannot be saved right now.
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {providersInTab(activeTab).map((provider) => {
              const isOn = Boolean(enabled[provider.id]);
              const keyStatus = data.keys[provider.id] ?? { configured: false, hint: null };
              const test = testResults[provider.id];
              const isDefault =
                (provider.category === "stock" && defaults.stock === provider.id) ||
                (provider.category === "archival" && defaults.archival === provider.id) ||
                (provider.category === "ai_free" && defaults.ai_free === provider.id) ||
                (provider.category === "ai_paid" && defaults.ai_paid === provider.id);

              return (
                <div
                  key={provider.id}
                  className={`admin-card flex flex-col justify-between gap-3 p-4 transition ${
                    isOn ? "border-gold/50" : "opacity-85"
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-sm font-extrabold text-ink">{provider.label}</h3>
                          {isDefault && (
                            <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-ink">
                              Default
                            </span>
                          )}
                          {provider.keyless && (
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              {provider.nativeBinding ? "Native env.AI" : "Keyless"}
                            </span>
                          )}
                          {provider.hotlinkOnly && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3" />
                              Hotlink Only
                            </span>
                          )}
                          {provider.supportsAsync && (
                            <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              Async Capable
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-ink-500">{provider.defaultModel}</p>
                      </div>
                      <Switch
                        checked={isOn}
                        onChange={(e) =>
                          setEnabled((prev) => ({ ...prev, [provider.id]: e.target.checked }))
                        }
                        aria-label={`Enable ${provider.label}`}
                      />
                    </div>

                    <p className="text-xs leading-relaxed text-ink-500">{provider.description}</p>
                    {provider.note && (
                      <p className="rounded-lg bg-[rgb(var(--surface-muted))] px-2.5 py-1.5 text-[11px] text-ink-500">
                        {provider.note}
                      </p>
                    )}

                    {/* API Key Input (shown for keyed providers and optional-key providers like Openverse) */}
                    {!provider.nativeBinding && (!provider.keyless || provider.portalUrl) && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-ink">
                            {provider.keyless ? "Optional API Token " : "API Key "}
                            <span className="font-normal text-ink-500">
                              {keyStatus.configured
                                ? `(Saved: ${keyStatus.hint})`
                                : provider.keyless
                                  ? "(Anonymous mode — add token to avoid 429)"
                                  : "(Missing key)"}
                            </span>
                          </span>
                          {provider.portalUrl && (
                            <a
                              href={provider.portalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-bold text-gold hover:underline"
                            >
                              {provider.keyless ? "Get Token" : "Get API Key"} <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <input
                          type="password"
                          value={keyDrafts[provider.id] ?? ""}
                          onChange={(e) =>
                            setKeyDrafts((prev) => ({ ...prev, [provider.id]: e.target.value }))
                          }
                          placeholder={
                            keyStatus.configured
                              ? "Paste new key to replace…"
                              : provider.keyless
                                ? "Optional Bearer token…"
                                : "Enter API key…"
                          }
                          autoComplete="off"
                          spellCheck={false}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 font-mono text-xs text-ink"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-faint)] pt-3">
                    <button
                      type="button"
                      disabled={testingId === provider.id}
                      onClick={() => void handleTest(provider.id)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink disabled:opacity-40"
                    >
                      {testingId === provider.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Zap className="h-3.5 w-3.5 text-gold" />
                      )}
                      <span>Test Connection</span>
                    </button>

                    {!provider.nativeBinding && !provider.keyless && keyStatus.configured && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void saveAll({ [provider.id]: null })}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-3 text-xs font-bold text-red-600 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear Key</span>
                      </button>
                    )}

                    {provider.keyless && provider.portalUrl && (
                      <a
                        href={provider.portalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-500 hover:text-gold"
                      >
                        Optional Key <ExternalLink className="h-3 w-3" />
                      </a>
                    )}

                    {test && (
                      <span
                        className={`text-xs font-semibold ${
                          test.ok
                            ? "text-emerald-700 dark:text-emerald-300"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {test.detail}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </SettingsPageShell>
  );
}
