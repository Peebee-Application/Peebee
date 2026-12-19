"use client";

import { BookOpen, CheckCircle2, Globe, KeyRound, Languages, Loader2, Play, Save, ShieldCheck, Sparkles, Square, Trash2, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { Switch } from "../../../components/ui/Switch";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

type ObjectiveKind = "llm" | "image" | "tts" | "stt";
type KeyKind = "gemini" | "groq" | "openai" | "anthropic";

type ObjectiveDef = {
  id: string;
  label: string;
  description: string;
  kind: ObjectiveKind;
};

type ProviderOption = {
  value: string;
  label: string;
  openSource: boolean;
  keyKind?: KeyKind | null;
};

type LearnAiPayload = {
  config: {
    objectives: Record<string, { provider: string; language: string }>;
    activeLanguages: string[];
    allowOpenSourceFallback: boolean;
  };
  keys: Record<KeyKind, { configured: boolean; hint: string | null }>;
  encryptionConfigured: boolean;
  catalog: {
    objectives: ObjectiveDef[];
    llmProviders: ProviderOption[];
    imageProviders: ProviderOption[];
    ttsProviders: ProviderOption[];
    sttProviders: ProviderOption[];
    allLanguages: string[];
  };
};

type GlobalSeedItem = {
  index: number;
  slug: string;
  topic: string;
  category: string;
  difficulty: string;
  depth: "short" | "standard" | "deep";
  courseId: string | null;
  published: boolean;
};

type GlobalSeedsPayload = {
  total: number;
  publishedCount: number;
  seeds: GlobalSeedItem[];
};

const KEY_LABELS: Array<{ kind: KeyKind; name: string; placeholder: string; hint: string }> = [
  {
    kind: "gemini",
    name: "Learn Gemini API Key",
    placeholder: "AIza…",
    hint: "Used ONLY by Learning AIs when a stage is set to Gemini 2.5 Flash / Pro. Separate from general Peebee AI rotation.",
  },
  {
    kind: "groq",
    name: "Learn Groq API Key",
    placeholder: "gsk_…",
    hint: "Used ONLY when a stage is set to Groq Llama 3.3 70B.",
  },
  {
    kind: "openai",
    name: "Learn OpenAI API Key",
    placeholder: "sk-…",
    hint: "Used ONLY when a stage is set to GPT-4o.",
  },
  {
    kind: "anthropic",
    name: "Learn Anthropic API Key",
    placeholder: "sk-ant-…",
    hint: "Used ONLY when a stage is set to Claude 3.7 Sonnet.",
  },
];

export default function LearningAiSettingsPage() {
  const [data, setData] = useState<LearnAiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [objectives, setObjectives] = useState<Record<string, { provider: string; language: string }>>({});
  const [activeLanguages, setActiveLanguages] = useState<string[]>([]);
  const [allowOpenSourceFallback, setAllowOpenSourceFallback] = useState(true);

  const [keyDrafts, setKeyDrafts] = useState<Record<KeyKind, string>>({
    gemini: "",
    groq: "",
    openai: "",
    anthropic: "",
  });
  const [testingKey, setTestingKey] = useState<KeyKind | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<KeyKind, { ok: boolean; detail: string }>>>({});

  // Global AI Library 20-course seeder state
  const [seedsData, setSeedsData] = useState<GlobalSeedsPayload | null>(null);
  const [seedingAll, setSeedingAll] = useState(false);
  const [activeSeedSlug, setActiveSeedSlug] = useState<string | null>(null);
  const [seedErrors, setSeedErrors] = useState<Record<string, string>>({});
  const stopSeedingRef = useRef(false);

  const loadSeeds = useCallback(async () => {
    try {
      const res = await adminRequest<GlobalSeedsPayload>("/admin/learning-ai/global-seeds");
      setSeedsData(res);
    } catch {
      /* ignore if migration pending */
    }
  }, []);

  const applyPayload = useCallback((res: LearnAiPayload) => {
    setData(res);
    setObjectives(res.config.objectives);
    setActiveLanguages(res.config.activeLanguages);
    setAllowOpenSourceFallback(res.config.allowOpenSourceFallback);
  }, []);

  useEffect(() => {
    adminRequest<LearnAiPayload>("/admin/learning-ai")
      .then(applyPayload)
      .catch((e) => setError(requestErrorMessage(e)))
      .finally(() => setLoading(false));
    void loadSeeds();
  }, [applyPayload, loadSeeds]);

  async function generateOneSeed(slug: string, force = false): Promise<boolean> {
    setActiveSeedSlug(slug);
    setSeedErrors((prev) => {
      const next = { ...prev };
      delete next[slug];
      return next;
    });
    try {
      await adminRequest("/admin/learning-ai/global-seeds/generate", {
        method: "POST",
        body: JSON.stringify({ slug, force }),
      });
      await loadSeeds();
      return true;
    } catch (e) {
      setSeedErrors((prev) => ({ ...prev, [slug]: requestErrorMessage(e) }));
      return false;
    } finally {
      setActiveSeedSlug(null);
    }
  }

  async function generateAllMissingSeeds() {
    if (!seedsData || seedingAll) return;
    stopSeedingRef.current = false;
    setSeedingAll(true);
    setNotice(null);
    const missing = seedsData.seeds.filter((s) => !s.published);
    let created = 0;
    for (const item of missing) {
      if (stopSeedingRef.current) break;
      const ok = await generateOneSeed(item.slug, false);
      if (ok) created += 1;
    }
    setSeedingAll(false);
    if (created > 0) {
      setNotice(`Published ${created} new free AI ${created === 1 ? "course" : "courses"} to the Global AI Library.`);
    }
  }

  function providersFor(kind: ObjectiveKind): ProviderOption[] {
    if (!data) return [];
    switch (kind) {
      case "llm":
        return data.catalog.llmProviders;
      case "image":
        return data.catalog.imageProviders;
      case "tts":
        return data.catalog.ttsProviders;
      case "stt":
        return data.catalog.sttProviders;
    }
  }

  function updateObjective(id: string, patch: Partial<{ provider: string; language: string }>) {
    setObjectives((prev) => ({
      ...prev,
      [id]: {
        provider: prev[id]?.provider ?? "cf-llama-3.3-70b",
        language: prev[id]?.language ?? "auto",
        ...patch,
      },
    }));
  }

  function toggleLanguage(lang: string) {
    setActiveLanguages((prev) => {
      if (prev.includes(lang)) {
        if (prev.length <= 1) return prev; // always keep at least 1 active language
        return prev.filter((l) => l !== lang);
      }
      return [...prev, lang];
    });
  }

  async function saveAll(extraKeys?: Partial<Record<KeyKind, string | null>>) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const keysPayload: Partial<Record<KeyKind, string | null>> = {};
      for (const k of ["gemini", "groq", "openai", "anthropic"] as KeyKind[]) {
        if (extraKeys && k in extraKeys) {
          keysPayload[k] = extraKeys[k];
        } else if (keyDrafts[k].trim()) {
          keysPayload[k] = keyDrafts[k].trim();
        }
      }

      const res = await adminRequest<LearnAiPayload>("/admin/learning-ai", {
        method: "PUT",
        body: JSON.stringify({
          objectives,
          activeLanguages,
          allowOpenSourceFallback,
          ...(Object.keys(keysPayload).length > 0 ? { keys: keysPayload } : {}),
        }),
      });
      applyPayload(res);
      setKeyDrafts({ gemini: "", groq: "", openai: "", anthropic: "" });
      setNotice("Learning AI settings saved.");
    } catch (e) {
      setError(requestErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestKey(kind: KeyKind) {
    setTestingKey(kind);
    setTestResults((prev) => ({ ...prev, [kind]: undefined }));
    try {
      const res = await adminRequest<{ ok: boolean; detail: string }>("/admin/learning-ai/test-key", {
        method: "POST",
        body: JSON.stringify({ kind, key: keyDrafts[kind].trim() || undefined }),
      });
      setTestResults((prev) => ({ ...prev, [kind]: res }));
    } catch (e) {
      setTestResults((prev) => ({ ...prev, [kind]: { ok: false, detail: requestErrorMessage(e) } }));
    } finally {
      setTestingKey(null);
    }
  }

  return (
    <SettingsPageShell
      title="Learning AIs"
      description="Dedicated AI models, per-objective languages, and isolated API keys for Peebee Learn course creation."
      loading={loading}
    >
      {loading && (
        <div className="admin-card flex items-center gap-2 p-5 text-sm text-ink-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading Learning AI settings…
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-ink">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-ink">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {data && (
        <div className="space-y-6">
          {/* Isolation notice */}
          <div className="admin-card flex flex-wrap items-start justify-between gap-4 border-l-4 border-l-gold p-4">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
                <ShieldCheck className="h-4 w-4 text-gold" />
                Isolated from General Peebee AI Rotation
              </p>
              <p className="max-w-2xl text-xs leading-relaxed text-ink-500">
                Peebee Learn uses its own dedicated keys, open-source Cloudflare Workers AI models, and per-stage language routing. Changes here never affect general Peebee translation, support chat, or shared Google AI key rotation.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveAll()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{saving ? "Saving…" : "Save all changes"}</span>
            </button>
          </div>

          {/* Per-Objective AI Model & Active Language */}
          <section className="admin-card space-y-4 p-5">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <Sparkles className="h-4 w-4 text-gold" />
                Course Creation Objectives &amp; Languages
              </h2>
              <p className="text-xs text-ink-500">
                Choose the active AI model and language for each objective in the course generation pipeline. Open-source Cloudflare Workers AI models remain intact and selectable on every stage.
              </p>
            </div>

            <div className="divide-y divide-[var(--border-faint)]">
              {data.catalog.objectives.map((obj) => {
                const current = objectives[obj.id] ?? { provider: "", language: "auto" };
                const options = providersFor(obj.kind);
                return (
                  <div key={obj.id} className="grid gap-3 py-4 md:grid-cols-12 md:items-center">
                    <div className="md:col-span-5">
                      <p className="text-sm font-bold text-ink">{obj.label}</p>
                      <p className="mt-0.5 text-xs text-ink-500">{obj.description}</p>
                    </div>

                    <div className="md:col-span-4">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                          Active AI Model
                        </span>
                        <select
                          value={current.provider}
                          onChange={(e) => updateObjective(obj.id, { provider: e.target.value })}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
                        >
                          {options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="md:col-span-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                          Active Language
                        </span>
                        <select
                          value={current.language}
                          onChange={(e) => updateObjective(obj.id, { language: e.target.value })}
                          className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
                        >
                          <option value="auto">Auto (Match learner)</option>
                          {data.catalog.allLanguages.map((lang) => (
                            <option key={lang} value={lang}>
                              {lang}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--border-faint)] pt-4">
              <div>
                <p className="text-sm font-bold text-ink">Open-source safety fallback</p>
                <p className="text-xs text-ink-500">
                  If a dedicated commercial key (Gemini / Groq / OpenAI / Claude) hits quota or fails, automatically fall back to Cloudflare open-source Llama 3.3 70B instead of failing the course.
                </p>
              </div>
              <Switch
                checked={allowOpenSourceFallback}
                onChange={(e) => setAllowOpenSourceFallback(e.target.checked)}
                aria-label="Open-source safety fallback"
              />
            </div>
          </section>

          {/* Active Course Languages */}
          <section className="admin-card space-y-3 p-5">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <Languages className="h-4 w-4 text-gold" />
                Active Course Languages
              </h2>
              <p className="text-xs text-ink-500">
                Select which languages learners can pick when creating courses in Peebee Learn.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {data.catalog.allLanguages.map((lang) => {
                const on = activeLanguages.includes(lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => toggleLanguage(lang)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      on
                        ? "bg-gold text-ink-gold shadow-sm"
                        : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink"
                    }`}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Dedicated Learn AI API Keys */}
          <section className="admin-card space-y-4 p-5">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <KeyRound className="h-4 w-4 text-gold" />
                Dedicated Learn AI API Keys
              </h2>
              <p className="text-xs text-ink-500">
                Stored encrypted exclusively for Peebee Learn. Open-source Cloudflare Workers AI models require no key here.
              </p>
            </div>

            {!data.encryptionConfigured && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-ink">
                <code>CREDENTIALS_ENCRYPTION_KEY</code> is not configured on the API server, so new keys cannot be saved right now.
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {KEY_LABELS.map((item) => {
                const status = data.keys[item.kind];
                const test = testResults[item.kind];
                return (
                  <div
                    key={item.kind}
                    className="space-y-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/50 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-ink">{item.name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          status.configured
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-[rgb(var(--surface-muted))] text-ink-500"
                        }`}
                      >
                        {status.configured ? `Saved (${status.hint})` : "Not set"}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-500">{item.hint}</p>
                    <input
                      type="password"
                      value={keyDrafts[item.kind]}
                      onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [item.kind]: e.target.value }))}
                      placeholder={status.configured ? "Paste new key to replace…" : item.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 font-mono text-xs text-ink"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={testingKey === item.kind || (!keyDrafts[item.kind].trim() && !status.configured)}
                        onClick={() => void handleTestKey(item.kind)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink disabled:opacity-40"
                      >
                        {testingKey === item.kind ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5 text-gold" />
                        )}
                        <span>Test key</span>
                      </button>
                      {status.configured && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void saveAll({ [item.kind]: null })}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-3 text-xs font-bold text-red-600 dark:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                    {test && (
                      <p
                        className={`text-xs font-semibold ${
                          test.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {test.detail}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 20 Free High-Demand Self-Taught Courses — Global AI Library Seeder */}
          {seedsData && (
            <section className="admin-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                    <Globe className="h-4 w-4 text-gold" />
                    Global AI Course Library ({seedsData.publishedCount}/{seedsData.total} Published)
                  </h2>
                  <p className="text-xs text-ink-500">
                    20 curated, high-demand free courses for self-taught learners (mix of Quick ~15m, Standard ~45m, and Deep 90m+ across 10 categories). Generated live with your active Learning AIs and published free for all Peebee users.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {seedingAll ? (
                    <button
                      type="button"
                      onClick={() => {
                        stopSeedingRef.current = true;
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 text-xs font-extrabold text-red-600 dark:text-red-400"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      <span>Stop after current</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={seedsData.publishedCount >= seedsData.total || Boolean(activeSeedSlug)}
                      onClick={() => void generateAllMissingSeeds()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>
                        {seedsData.publishedCount >= seedsData.total
                          ? "All 20 published"
                          : `Generate all missing (${seedsData.total - seedsData.publishedCount})`}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                <div
                  className="h-full rounded-full bg-gold transition-all duration-300"
                  style={{ width: `${Math.round((seedsData.publishedCount / Math.max(1, seedsData.total)) * 100)}%` }}
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {seedsData.seeds.map((item) => {
                  const isRunning = activeSeedSlug === item.slug;
                  const errMsg = seedErrors[item.slug];
                  return (
                    <div
                      key={item.slug}
                      className="flex flex-col justify-between gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 p-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-ink">
                            {item.category}
                          </span>
                          <span className="text-[11px] font-semibold text-ink-500 capitalize">
                            {item.depth === "short" ? "Quick · 15m" : item.depth === "deep" ? "Deep · 90m+" : "Standard · 45m"} · Free
                          </span>
                        </div>
                        <p className="text-sm font-bold leading-snug text-ink">
                          {item.index + 1}. {item.topic}
                        </p>
                        {errMsg && <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">{errMsg}</p>}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        {item.published ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Published in Global Library</span>
                          </span>
                        ) : isRunning ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gold">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Generating with AI…</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-ink-500">
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Not generated yet</span>
                          </span>
                        )}

                        <button
                          type="button"
                          disabled={seedingAll || Boolean(activeSeedSlug)}
                          onClick={() => void generateOneSeed(item.slug, item.published)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-[11px] font-bold text-ink disabled:opacity-40"
                        >
                          <span>{item.published ? "Regenerate" : "Generate"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </SettingsPageShell>
  );
}
