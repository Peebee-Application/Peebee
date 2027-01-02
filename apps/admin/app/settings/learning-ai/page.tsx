"use client";

import { Select } from "@peebee/shared/select";
import LearnQualityPanel from "./LearnQualityPanel";
import { ArrowRight, BookOpen, CheckCircle2, ExternalLink, KeyRound, Languages, Loader2, LockOpen, Rocket, Save, ShieldCheck, Sparkles, Trash2, Trophy, Zap } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { Switch } from "../../../components/ui/Switch";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

type ObjectiveKind = "llm" | "image" | "tts" | "stt";
type KeyKind = "gemini" | "groq" | "openai" | "anthropic" | "elevenlabs";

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

type RouteHistoryEntry={recordedAt:string;objectives:Record<string,{provider:string;language:string}>;activeLanguages:string[];allowOpenSourceFallback:boolean|null};

type KokoroBackend = "railway" | "cloudflare" | "auto";

type LearnAiPayload = {
  configVersion?:string;
  config: {
    objectives: Record<string, { provider: string; language: string }>;
    activeLanguages: string[];
    allowOpenSourceFallback: boolean;
    kokoroBackend?: KokoroBackend;
    kokoroRailwayUrl?: string;
    kokoroCloudflareUrl?: string;
  };
  keys: Record<KeyKind, { configured: boolean; hint: string | null }>;
  encryptionConfigured: boolean;
  providerStudioSubscription?: {
    required: boolean;
    priceUgx: number;
    durationDays: number;
  };
  proUpsellCta?: {
    label: string;
    icon: "sparkles" | "lock_open" | "trophy" | "rocket";
  };
  premiumImageProviders?: {
    enabled: boolean;
    creditCost: number;
    supportedProviders: string[];
    ready?:boolean;
    readinessMessage?:string;
  };
  catalog: {
    objectives: ObjectiveDef[];
    llmProviders: ProviderOption[];
    imageProviders: ProviderOption[];
    ttsProviders: ProviderOption[];
    sttProviders: ProviderOption[];
    allLanguages: string[];
  };
};

const KEY_LABELS: Array<{
  kind: KeyKind;
  name: string;
  placeholder: string;
  hint: string;
  setupUrl: string;
  setupLabel: string;
}> = [
  {
    kind: "gemini",
    name: "Learn Gemini API Key",
    placeholder: "AIza…",
    hint: "Used by Learning AIs when a stage is set to Gemini 2.5 Flash / Pro, and by Gemini TTS narration.",
    setupUrl: "https://aistudio.google.com/apikey",
    setupLabel: "Get Gemini API key",
  },
  {
    kind: "groq",
    name: "Learn Groq API Key",
    placeholder: "gsk_…",
    hint: "Used ONLY when a stage is set to Groq Llama 3.3 70B.",
    setupUrl: "https://console.groq.com/keys",
    setupLabel: "Get Groq API key",
  },
  {
    kind: "openai",
    name: "Learn OpenAI API Key",
    placeholder: "sk-…",
    hint: "Used ONLY when a stage is set to GPT-4o.",
    setupUrl: "https://platform.openai.com/api-keys",
    setupLabel: "Get OpenAI API key",
  },
  {
    kind: "anthropic",
    name: "Learn Anthropic API Key",
    placeholder: "sk-ant-…",
    hint: "Used ONLY when a stage is set to Claude 3.7 Sonnet.",
    setupUrl: "https://console.anthropic.com/settings/keys",
    setupLabel: "Get Anthropic API key",
  },
  {
    kind: "elevenlabs",
    name: "Learn ElevenLabs API Key",
    placeholder: "sk_…",
    hint: "Used for ElevenLabs voice narration in Peebee Learn.",
    setupUrl: "https://elevenlabs.io/app/settings/api-keys",
    setupLabel: "Get ElevenLabs API key",
  },
];

export default function LearningAiSettingsPage() {
  const [data, setData] = useState<LearnAiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [routeHistory,setRouteHistory]=useState<RouteHistoryEntry[]|null>(null);
  const [historyBusy,setHistoryBusy]=useState(false);

  const [objectives, setObjectives] = useState<Record<string, { provider: string; language: string }>>({});
  const [activeLanguages, setActiveLanguages] = useState<string[]>([]);
  const [allowOpenSourceFallback, setAllowOpenSourceFallback] = useState(true);
  const [kokoroBackend, setKokoroBackend] = useState<KokoroBackend>("railway");
  const [kokoroRailwayUrl, setKokoroRailwayUrl] = useState("");
  const [kokoroCloudflareUrl, setKokoroCloudflareUrl] = useState("");
  const [testingKokoro, setTestingKokoro] = useState<"railway" | "cloudflare" | null>(null);
  const [kokoroTestResults, setKokoroTestResults] = useState<Partial<Record<"railway" | "cloudflare", { ok: boolean; detail: string }>>>({});
  const [studioSubRequired, setStudioSubRequired] = useState(false);
  const [studioSubPriceUgx, setStudioSubPriceUgx] = useState(50000);
  const [studioSubDays, setStudioSubDays] = useState(30);
  const [proCtaLabel, setProCtaLabel] = useState("Dive deeper");
  const [proCtaIcon, setProCtaIcon] = useState<"sparkles" | "lock_open" | "trophy" | "rocket">("sparkles");
  const [premiumImagesEnabled, setPremiumImagesEnabled] = useState(false);
  const [premiumImageCreditCost, setPremiumImageCreditCost] = useState(1);

  const [keyDrafts, setKeyDrafts] = useState<Record<KeyKind, string>>({
    gemini: "",
    groq: "",
    openai: "",
    anthropic: "",
    elevenlabs: "",
  });
  const [testingKey, setTestingKey] = useState<KeyKind | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<KeyKind, { ok: boolean; detail: string }>>>({});

  const applyPayload = useCallback((res: LearnAiPayload) => {
    setData(res);
    setObjectives(res.config.objectives);
    setActiveLanguages(res.config.activeLanguages);
    setAllowOpenSourceFallback(res.config.allowOpenSourceFallback);
    if (res.config.kokoroBackend) setKokoroBackend(res.config.kokoroBackend);
    setKokoroRailwayUrl(res.config.kokoroRailwayUrl ?? "");
    setKokoroCloudflareUrl(res.config.kokoroCloudflareUrl ?? "");
    if (res.providerStudioSubscription) {
      setStudioSubRequired(res.providerStudioSubscription.required);
      setStudioSubPriceUgx(res.providerStudioSubscription.priceUgx);
      setStudioSubDays(res.providerStudioSubscription.durationDays);
    }
    if (res.proUpsellCta) {
      setProCtaLabel(res.proUpsellCta.label || "Dive deeper");
      setProCtaIcon(res.proUpsellCta.icon || "sparkles");
    }
    if (res.premiumImageProviders) {
      setPremiumImagesEnabled(res.premiumImageProviders.enabled);
      setPremiumImageCreditCost(res.premiumImageProviders.creditCost);
    }
  }, []);

  useEffect(() => {
    adminRequest<LearnAiPayload>("/admin/learning-ai")
      .then(applyPayload)
      .catch((e) => setError(requestErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [applyPayload]);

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

  async function loadRouteHistory(){
    setHistoryBusy(true);setError(null);
    try{setRouteHistory((await adminRequest<{history:RouteHistoryEntry[]}>("/admin/learning-ai/route-history")).history);}
    catch(e){setError(requestErrorMessage(e));}finally{setHistoryBusy(false);}
  }
  function restoreRouteDraft(entry:RouteHistoryEntry){
    setObjectives(entry.objectives);setActiveLanguages(entry.activeLanguages);
    if(entry.allowOpenSourceFallback!==null)setAllowOpenSourceFallback(entry.allowOpenSourceFallback);
    setNotice("Previous route assignments loaded into the draft only. Review and benchmark them before saving. No keys, subscriptions, payments or live model routes have changed.");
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
        body: {
          ...(data?.configVersion?{expectedConfigVersion:data.configVersion}:{}),
          objectives,
          activeLanguages,
          allowOpenSourceFallback,
          kokoroBackend,
          kokoroRailwayUrl,
          kokoroCloudflareUrl,
          providerStudioSubscription: {
            required: studioSubRequired,
            priceUgx: studioSubPriceUgx,
            durationDays: studioSubDays,
          },
          proUpsellCta: {
            label: proCtaLabel.trim() || "Dive deeper",
            icon: proCtaIcon,
          },
          premiumImageProviders: {
            enabled: premiumImagesEnabled,
            creditCost: premiumImageCreditCost,
          },
          ...(Object.keys(keysPayload).length > 0 ? { keys: keysPayload } : {}),
        },
      });
      applyPayload(res);
      setKeyDrafts({ gemini: "", groq: "", openai: "", anthropic: "", elevenlabs: "" });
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
        body: { kind, key: keyDrafts[kind].trim() || undefined },
      });
      setTestResults((prev) => ({ ...prev, [kind]: res }));
    } catch (e) {
      setTestResults((prev) => ({ ...prev, [kind]: { ok: false, detail: requestErrorMessage(e) } }));
    } finally {
      setTestingKey(null);
    }
  }

  async function handleTestKokoro(backend: "railway" | "cloudflare") {
    setTestingKokoro(backend);
    setKokoroTestResults((prev) => ({ ...prev, [backend]: undefined }));
    try {
      const url = backend === "railway" ? kokoroRailwayUrl.trim() : kokoroCloudflareUrl.trim();
      const res = await adminRequest<{ ok: boolean; detail: string }>("/admin/learning-ai/test-kokoro", {
        method: "POST",
        body: { backend, url: url || undefined },
      });
      setKokoroTestResults((prev) => ({ ...prev, [backend]: res }));
    } catch (e) {
      setKokoroTestResults((prev) => ({ ...prev, [backend]: { ok: false, detail: requestErrorMessage(e) } }));
    } finally {
      setTestingKokoro(null);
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

          <LearnQualityPanel />
          <section className="admin-card space-y-3 p-4">
            <h2 className="text-sm font-extrabold">Review earlier route configurations</h2>
            <p className="text-xs text-ink-500">Recover approved catalogue assignments from the existing audit history. Loading a prior configuration does not activate it. New API keys and subscription settings are never restored from history.</p>
            <button type="button" disabled={historyBusy||saving} onClick={()=>void loadRouteHistory()} className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold">{historyBusy?"Loading…":"Load route history"}</button>
            {routeHistory&&routeHistory.length===0&&<p className="text-xs text-ink-500">No compatible previous route assignments recorded.</p>}
            {routeHistory?.map((entry,i)=><div key={entry.recordedAt+"-"+i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-faint)] p-3">
              <div><p className="text-xs font-bold">{entry.recordedAt} UTC</p><p className="text-xs text-ink-500">Lesson writing: {entry.objectives.lesson_writing?.provider} · {entry.activeLanguages.length} languages</p></div>
              <button type="button" disabled={saving} onClick={()=>restoreRouteDraft(entry)} className="rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs font-bold">Load into draft</button>
            </div>)}
          </section>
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
                        <Select sizing="stretch" value={current.provider} onValueChange={(__val) => updateObjective(obj.id, { provider: __val })} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                          {options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </div>

                    <div className="md:col-span-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">
                          Active Language
                        </span>
                        <Select sizing="stretch" value={current.language} onValueChange={(__val) => updateObjective(obj.id, { language: __val })} className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink">
                          <option value="auto">Auto (Match learner)</option>
                          {data.catalog.allLanguages.map((lang) => (
                            <option key={lang} value={lang}>
                              {lang}
                            </option>
                          ))}
                        </Select>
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

          {/* Kokoro Self-Host Backends (Railway & Cloudflare Containers) */}
          <section className="admin-card space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                  <Zap className="h-4 w-4 text-gold" />
                  Kokoro Self-Host Backends
                </h2>
                <p className="text-xs text-ink-500">
                  Switch live between Railway (default, always-on) and Cloudflare Containers (scale-to-zero, same billing pool) whenever Voice Narration is set to <code>kokoro-onnx</code>.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-1">
                {(
                  [
                    { id: "railway", label: "Railway" },
                    { id: "cloudflare", label: "Cloudflare" },
                    { id: "auto", label: "Auto (Fallback)" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKokoroBackend(opt.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      kokoroBackend === opt.id
                        ? "bg-gold text-ink-gold shadow-sm"
                        : "text-ink-500 hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {(
                [
                  {
                    id: "railway" as const,
                    title: "Railway Kokoro URL",
                    placeholder: "https://kokoro-tts-production-c4f8e64f.up.railway.app",
                    value: kokoroRailwayUrl,
                    onChange: setKokoroRailwayUrl,
                    hint: "Active by default. Always-on option with no cold start.",
                  },
                  {
                    id: "cloudflare" as const,
                    title: "Cloudflare Containers Kokoro URL",
                    placeholder: "https://peebee-kokoro-cf.peebeeapp.workers.dev",
                    value: kokoroCloudflareUrl,
                    onChange: setKokoroCloudflareUrl,
                    hint: "Included in Workers Paid ($5/mo). 6 GiB RAM, scales to zero after 5m idle.",
                  },
                ]
              ).map((item) => {
                const test = kokoroTestResults[item.id];
                const isLive = kokoroBackend === item.id || (kokoroBackend === "auto" && item.id === "railway");
                return (
                  <div
                    key={item.id}
                    className="space-y-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/50 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-ink">{item.title}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isLive
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-[rgb(var(--surface-muted))] text-ink-500"
                        }`}
                      >
                        {isLive ? (kokoroBackend === "auto" ? "Primary (Auto)" : "Live") : kokoroBackend === "auto" ? "Fallback" : "Standby"}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-500">{item.hint}</p>
                    <input
                      type="url"
                      value={item.value}
                      onChange={(e) => item.onChange(e.target.value)}
                      placeholder={item.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 font-mono text-xs text-ink"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={testingKokoro === item.id}
                        onClick={() => void handleTestKokoro(item.id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink disabled:opacity-40"
                      >
                        {testingKokoro === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5 text-gold" />
                        )}
                        <span>Test health</span>
                      </button>
                      {test && (
                        <span
                          className={`text-xs font-semibold ${
                            test.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"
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
                    <p className="text-[11px] text-ink-500">
                      {item.hint}{" "}
                      <a
                        href={item.setupUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-bold text-gold underline underline-offset-2"
                      >
                        {item.setupLabel}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </p>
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

          {/* Permanent Peebee Course Studio handoff (replaces the old 20-course fixed seeder) */}
          <section className="admin-card flex flex-wrap items-center justify-between gap-4 border-l-4 border-l-gold p-5">
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
                <BookOpen className="h-4 w-4 text-gold" />
                Peebee Course Studio
              </h2>
              <p className="max-w-2xl text-xs leading-relaxed text-ink-500">
                The fixed 20-course bulk seeder has been replaced by the permanent Peebee Course Studio. Generate single courses or unlimited batches as private drafts, preview and edit them in the real player, manage Peebee Schools, and schedule recurring runs — all attributed publicly as “Course by Peebee”. Previously generated courses are preserved.
              </p>
            </div>
            <Link
              href="/course-studio"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-extrabold text-ink-gold transition active:scale-[0.98]"
            >
              <span>Open Course Studio</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </section>

          {/* Provider Studio Subscription & Optional Premium Image Providers */}
          <section className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <div>
              <h2 className="text-base font-black text-ink">Provider Studio Access &amp; Optional Premium Image Providers</h2>
              <p className="text-xs text-ink-500">
                Keep Provider Studio subscriptions separate from learner school subscriptions and AI credits. Open-source defaults (Llama 3.3 70B &amp; FLUX.1 schnell) run without premium credentials and never silently switch to proprietary APIs.
              </p>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-faint)] p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">Require Provider Studio subscription</p>
                <p className="text-xs text-ink-500">
                  Off by default so eligible Learn Providers can use base Studio free. Expiry never deletes drafts, removes published courses, or revokes buyer purchases. Admin staff are never gated.
                </p>
              </div>
              <Switch checked={studioSubRequired} onChange={(e) => setStudioSubRequired(e.target.checked)} aria-label="Require Provider Studio subscription" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Provider Studio Price (UGX)</span>
                <input
                  type="number"
                  min={0}
                  value={studioSubPriceUgx}
                  onChange={(e) => setStudioSubPriceUgx(Number(e.target.value) || 0)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Billing Duration (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={studioSubDays}
                  onChange={(e) => setStudioSubDays(Number(e.target.value) || 30)}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gold/40 bg-gold/5 p-3.5">
              <div>
                <p className="text-sm font-bold text-ink">Image, Stock &amp; Historical/Archival Media Engine</p>
                <p className="text-xs text-ink-500">
                  Manage Pixabay, Pexels, Unsplash, Openverse, Wikimedia Commons, Library of Congress, Europeana, Smithsonian, NASA, Met Museum, Cloudflare FLUX.2 Klein 4B, Gemini Nano Banana 3, OpenAI GPT Image 2.6, BFL FLUX 3.1, Recraft, Fal.ai, and Runware.
                </p>
              </div>
              <Link
                href="/settings/learning-ai/image-providers"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold transition active:scale-[0.98]"
              >
                <span>Manage Image Providers</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </section>

          {/* Peebee Learn Pro Upsell CTA (A/B testing) */}
          <section className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <div>
              <h2 className="text-base font-black text-ink">Peebee Learn Pro Upsell CTA (A/B Test)</h2>
              <p className="text-xs text-ink-500">
                Edit the wide bottom-nav button shown on the free course complete screen (Screen H) and compact Pro card to test which label and icon converts best.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {([
                { label: "Dive deeper", icon: "sparkles" as const },
                { label: "Unlock Pro", icon: "lock_open" as const },
                { label: "Master this", icon: "trophy" as const },
                { label: "Start Pro", icon: "rocket" as const },
              ]).map((preset) => {
                const active = proCtaLabel === preset.label && proCtaIcon === preset.icon;
                const Icon = preset.icon === "sparkles" ? Sparkles : preset.icon === "lock_open" ? LockOpen : preset.icon === "trophy" ? Trophy : Rocket;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setProCtaLabel(preset.label);
                      setProCtaIcon(preset.icon);
                    }}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-extrabold transition ${
                      active ? "border-gold bg-[#E0B93D] text-[#0A0A0A]" : "border-[var(--border-faint)] text-ink hover:bg-black/5 dark:hover:bg-white/5"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Button label</span>
                <input
                  type="text"
                  maxLength={28}
                  value={proCtaLabel}
                  onChange={(e) => setProCtaLabel(e.target.value)}
                  placeholder="Dive deeper"
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm font-semibold"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Icon</span>
                <select
                  value={proCtaIcon}
                  onChange={(e) => setProCtaIcon(e.target.value as "sparkles" | "lock_open" | "trophy" | "rocket")}
                  className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-sm font-semibold text-ink"
                >
                  <option value="sparkles">Sparkles</option>
                  <option value="lock_open">Lock open</option>
                  <option value="trophy">Trophy</option>
                  <option value="rocket">Rocket</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-3 rounded-2xl bg-[#0A0A0A] p-2">
              <span className="flex h-12 flex-1 items-center justify-center gap-2.5 rounded-[18px] bg-[#E0B93D] px-4 text-[17px] font-extrabold text-[#0A0A0A]">
                {proCtaIcon === "sparkles" && <Sparkles className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
                {proCtaIcon === "lock_open" && <LockOpen className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
                {proCtaIcon === "trophy" && <Trophy className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
                {proCtaIcon === "rocket" && <Rocket className="h-5 w-5" strokeWidth={2.2} aria-hidden />}
                <span className="truncate">{proCtaLabel.trim() || "Dive deeper"}</span>
              </span>
            </div>
          </section>
        </div>
      )}
    </SettingsPageShell>
  );
}
