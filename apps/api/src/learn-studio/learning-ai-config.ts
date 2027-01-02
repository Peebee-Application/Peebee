import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { getRawSetting, setRawSetting, invalidateSettingsCache } from "../lib/settings.js";
import {db} from "../db/client.js";

/**
 * Dedicated, isolated AI configuration for Peebee Learn Studio.
 *
 * IMPORTANT: Learn Studio NEVER reads from the general Peebee `ai_api_keys` rotation
 * pool or generic AI feature settings. It owns its own encrypted API keys, per-objective
 * provider routing, and per-objective active language rules.
 */

export const LEARN_AI_OBJECTIVES = [
  {
    id: "research_outline",
    label: "Research & Syllabus Design",
    description: "Turns the learner brief + live research into a subject-native syllabus, concrete outcomes, and myth-busting plan.",
    kind: "llm" as const,
  },
  {
    id: "lesson_writing",
    label: "Lesson & Lecturer Scripts",
    description: "Writes conversational lecturer scripts, structured slides, synced captions, and myth-vs-fact explanations.",
    kind: "llm" as const,
  },
  {
    id: "quiz_assessment",
    label: "Quizzes & Final Exam",
    description: "Authors module checks and cumulative scenario questions that test what learners can actually DO afterwards.",
    kind: "llm" as const,
  },
  {
    id: "visuals",
    label: "Visuals & Illustrations",
    description: "Generates cover artwork and slide visuals (with Wikimedia Commons real-photo fallback).",
    kind: "image" as const,
  },
  {
    id: "narration_tts",
    label: "Voice Narration (TTS)",
    description: "Synthesizes spoken lesson narration audio for learners.",
    kind: "tts" as const,
  },
  {
    id: "voice_stt",
    label: "Voice-to-Topic (STT)",
    description: "Transcribes spoken topic prompts into text.",
    kind: "stt" as const,
  },
] as const;

export type LearnAiObjectiveId = (typeof LEARN_AI_OBJECTIVES)[number]["id"];

export const LEARN_LLM_PROVIDERS = [
  { value: "cf-llama-3.3-70b", label: "Llama 3.3 70B (Cloudflare Open Source)", openSource: true, keyKind: null },
  { value: "cf-qwen3-30b-a3b", label: "Qwen3 30B A3B (Cloudflare; verify quota)", openSource: true, keyKind: null },
  { value: "groq-gpt-oss-20b", label: "GPT-OSS 20B (Groq; efficient structured generation)", openSource: true, keyKind: "groq" as const },
  { value: "groq-gpt-oss-120b", label: "GPT-OSS 120B (Groq; complex teaching and review)", openSource: true, keyKind: "groq" as const },
  { value: "cf-qwen-2.5-72b", label: "Qwen 2.5 32B/72B (Cloudflare Open Source)", openSource: true, keyKind: null },
  { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Learn Gemini Key)", openSource: false, keyKind: "gemini" as const },
  { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro (Learn Gemini Key)", openSource: false, keyKind: "gemini" as const },
  { value: "groq-llama-3.3-70b", label: "Llama 3.3 70B (Learn Groq Key)", openSource: true, keyKind: "groq" as const },
  { value: "openai-gpt-4o", label: "GPT-4o (Learn OpenAI Key)", openSource: false, keyKind: "openai" as const },
  { value: "claude-sonnet", label: "Claude 3.7 Sonnet (Learn Anthropic Key)", openSource: false, keyKind: "anthropic" as const },
] as const;

export const LEARN_IMAGE_PROVIDERS = [
  { value: "cloudflare_ai", label: "FLUX.2 Klein 4B (Cloudflare Open Source · Default Free AI)", openSource: true },
  { value: "wikimedia-only", label: "Historical & Archival Only (Openverse / Wikimedia)", openSource: true },
  { value: "disabled", label: "Disabled (Icons & Clean Cards Only)", openSource: true },
] as const;

export const LEARN_TTS_PROVIDERS = [
  { value: "deepgram-aura-cf", label: "Deepgram Aura Neural Voice (Cloudflare AI · Built-in)", openSource: true },
  { value: "gemini-tts", label: "Gemini 2.5 Studio Narrator (Learn Gemini Key)", openSource: false },
  { value: "kokoro-onnx", label: "Kokoro ONNX (Self-hosted TTS URL)", openSource: true },
  { value: "piper", label: "Piper TTS (Self-hosted)", openSource: true },
  { value: "coqui-xtts", label: "Coqui XTTS v2 (Voice Cloning)", openSource: true },
  { value: "disabled", label: "Disabled (Browser Speech / Captions)", openSource: true },
] as const;

export const LEARN_STT_PROVIDERS = [
  { value: "whisper-cf", label: "Whisper (Cloudflare Open Source)", openSource: true },
  { value: "disabled", label: "Disabled", openSource: true },
] as const;

export const ALL_LEARN_LANGUAGES = [
  "English",
  "Luganda",
  "Swahili",
  "Runyankole",
  "Acholi",
  "Ateso",
  "French",
  "German",
  "Arabic",
  "Spanish",
] as const;

export type LearnAiKeyKind = "gemini" | "groq" | "openai" | "anthropic" | "elevenlabs";

export const KOKORO_BACKENDS = ["railway", "cloudflare", "auto"] as const;
export type KokoroBackend = (typeof KOKORO_BACKENDS)[number];
export const DEFAULT_KOKORO_RAILWAY_URL = "https://kokoro-tts-production-c4f8e64f.up.railway.app";
export const DEFAULT_KOKORO_CLOUDFLARE_URL = "https://peebee-kokoro-cf.peebeeapp.workers.dev";

export type LearnObjectiveConfig = {
  provider: string;
  /** "auto" matches the learner's chosen/prompt language; any explicit language overrides it for that objective. */
  language: string;
};

export type LearnAiConfig = {
  objectives: Record<LearnAiObjectiveId, LearnObjectiveConfig>;
  activeLanguages: string[];
  allowOpenSourceFallback: boolean;
  /** Active self-hosted Kokoro backend: railway (default), cloudflare, or auto (Railway -> Cloudflare fallback). */
  kokoroBackend: KokoroBackend;
  kokoroRailwayUrl: string;
  kokoroCloudflareUrl: string;
};

export type LearnAiKeysMasked = Record<
  LearnAiKeyKind,
  { configured: boolean; hint: string | null }
>;

export type LearnAiKeysDecrypted = Record<LearnAiKeyKind, string | null>;

const CONFIG_SETTING_KEY = "learn_ai_dedicated_config";
const KEY_SETTING_PREFIX = "learn_ai_dedicated_key_";

export const DEFAULT_LEARN_AI_CONFIG: LearnAiConfig = {
  objectives: {
    research_outline: { provider: "cf-llama-3.3-70b", language: "auto" },
    lesson_writing: { provider: "cf-llama-3.3-70b", language: "auto" },
    quiz_assessment: { provider: "cf-llama-3.3-70b", language: "auto" },
    visuals: { provider: "wikimedia-only", language: "auto" },
    narration_tts: { provider: "deepgram-aura-cf", language: "auto" },
    voice_stt: { provider: "whisper-cf", language: "auto" },
  },
  activeLanguages: ["English"],
  allowOpenSourceFallback: true,
  kokoroBackend: "railway",
  kokoroRailwayUrl: DEFAULT_KOKORO_RAILWAY_URL,
  kokoroCloudflareUrl: DEFAULT_KOKORO_CLOUDFLARE_URL,
};

/**
 * Resolves the effective course language against Admin-configured activeLanguages.
 * Non-English languages are Admin-only and off by default: Customer Learn always stays English
 * unless Admin explicitly enables additional languages.
 */
export function resolveAllowedCourseLanguage(
  topic: string,
  requested: string | undefined,
  activeLanguages: string[],
  isAdmin = false,
): string {
  const allowed = activeLanguages.length > 0 ? activeLanguages : ["English"];
  const findAllowed = (candidate: string): string | null => {
    const low = candidate.trim().toLowerCase();
    return allowed.find((l) => l.trim().toLowerCase() === low) ?? null;
  };
  const fallback = findAllowed("English") ?? allowed[0] ?? "English";

  const clean = requested?.trim();
  if (clean && clean.toLowerCase() !== "auto") {
    const matched = findAllowed(clean);
    if (matched) return matched;
    if (isAdmin) return clean;
    return fallback;
  }

  const lower = topic.toLowerCase();
  if (/\b(luganda|okuyiga|enkola|obusuubuzi|omusujja|ekitabo)\b/.test(lower)) {
    const lug = findAllowed("Luganda");
    if (lug) return lug;
  }
  if (/\b(kiswahili|kilimo|biashara|jinsi ya|elimu)\b/.test(lower)) {
    const sw = findAllowed("Swahili");
    if (sw) return sw;
  }
  return fallback;
}

function mergeConfig(raw: unknown): LearnAiConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawObjectives =
    obj.objectives && typeof obj.objectives === "object"
      ? (obj.objectives as Record<string, unknown>)
      : {};

  const objectives = { ...DEFAULT_LEARN_AI_CONFIG.objectives };
  for (const def of LEARN_AI_OBJECTIVES) {
    const entry = rawObjectives[def.id];
    if (entry && typeof entry === "object") {
      const e = entry as Record<string, unknown>;
      objectives[def.id] = {
        provider:
          typeof e.provider === "string" && e.provider.trim()
            ? e.provider.trim()
            : DEFAULT_LEARN_AI_CONFIG.objectives[def.id].provider,
        language:
          typeof e.language === "string" && e.language.trim()
            ? e.language.trim()
            : "auto",
      };
    }
  }

  const rawLangs = Array.isArray(obj.activeLanguages)
    ? obj.activeLanguages.filter((l): l is string => typeof l === "string" && l.trim().length > 0)
    : [];
  const activeLanguages =
    rawLangs.length > 0 ? Array.from(new Set(rawLangs)) : [...DEFAULT_LEARN_AI_CONFIG.activeLanguages];

  const kokoroBackend: KokoroBackend =
    obj.kokoroBackend === "railway" || obj.kokoroBackend === "cloudflare" || obj.kokoroBackend === "auto"
      ? obj.kokoroBackend
      : DEFAULT_LEARN_AI_CONFIG.kokoroBackend;

  return {
    objectives,
    activeLanguages,
    allowOpenSourceFallback:
      typeof obj.allowOpenSourceFallback === "boolean"
        ? obj.allowOpenSourceFallback
        : DEFAULT_LEARN_AI_CONFIG.allowOpenSourceFallback,
    kokoroBackend,
    kokoroRailwayUrl:
      typeof obj.kokoroRailwayUrl === "string" && obj.kokoroRailwayUrl.trim()
        ? obj.kokoroRailwayUrl.trim()
        : DEFAULT_LEARN_AI_CONFIG.kokoroRailwayUrl,
    kokoroCloudflareUrl:
      typeof obj.kokoroCloudflareUrl === "string" && obj.kokoroCloudflareUrl.trim()
        ? obj.kokoroCloudflareUrl.trim()
        : DEFAULT_LEARN_AI_CONFIG.kokoroCloudflareUrl,
  };
}

export async function getLearnAiConfig(): Promise<LearnAiConfig> {
  const raw = await getRawSetting(CONFIG_SETTING_KEY);
  if (!raw) return mergeConfig(null);
  try {
    return mergeConfig(JSON.parse(raw));
  } catch {
    return mergeConfig(null);
  }
}

async function freshRouteSetting(){
  const res=await db.execute({sql:"SELECT value FROM settings WHERE key=?",args:[CONFIG_SETTING_KEY]});
  const raw=res.rows[0]?.value;
  const stored=typeof raw==="string"?raw:null;
  let parsed:unknown=null;try{if(stored)parsed=JSON.parse(stored);}catch{/* old invalid setting uses defaults */}
  return {stored,config:mergeConfig(parsed)};
}
export async function getLearnAiConfigForAdmin(){return (await freshRouteSetting()).config;}
export async function learnAiConfigVersion(config:LearnAiConfig){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(config)));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
export class LearnAiRouteConflict extends Error{}
export async function saveLearnAiConfig(next: Partial<LearnAiConfig>,expectedVersion?:string): Promise<LearnAiConfig> {
  const {stored,config:current}=await freshRouteSetting();
  if(expectedVersion&&await learnAiConfigVersion(current)!==expectedVersion)throw new LearnAiRouteConflict("Learn routes changed");
  const merged = mergeConfig({
    ...current,...next,objectives:{...current.objectives,...(next.objectives??{})},
  });
  const value=JSON.stringify(merged);
  const res=stored===null
    ?await db.execute({sql:"INSERT INTO settings(key,value,updated_at) VALUES(?,?,datetime('now')) ON CONFLICT(key) DO NOTHING",args:[CONFIG_SETTING_KEY,value]})
    :await db.execute({sql:"UPDATE settings SET value=?,updated_at=datetime('now') WHERE key=? AND value=?",args:[value,CONFIG_SETTING_KEY,stored]});
  if(res.rowsAffected!==1)throw new LearnAiRouteConflict("Learn routes changed");
  invalidateSettingsCache();
  return merged;
}

type StoredKeyPayload = {
  enc: string;
  hint: string;
  updatedAt: string;
};

function keyHint(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function setLearnAiKey(kind: LearnAiKeyKind, rawKey: string | null): Promise<void> {
  const settingKey = `${KEY_SETTING_PREFIX}${kind}`;
  const trimmed = rawKey?.trim() ?? "";
  if (!trimmed) {
    await setRawSetting(settingKey, "");
    return;
  }
  if (!isCredentialsEncryptionConfigured()) {
    throw new Error("CREDENTIALS_ENCRYPTION_KEY is not configured; cannot save encrypted Learn AI key.");
  }
  const enc = await encryptSecret(trimmed);
  const payload: StoredKeyPayload = {
    enc,
    hint: keyHint(trimmed),
    updatedAt: new Date().toISOString(),
  };
  await setRawSetting(settingKey, JSON.stringify(payload));
}

export async function getLearnAiKeysMasked(): Promise<LearnAiKeysMasked> {
  const kinds: LearnAiKeyKind[] = ["gemini", "groq", "openai", "anthropic", "elevenlabs"];
  const result = {} as LearnAiKeysMasked;
  await Promise.all(
    kinds.map(async (kind) => {
      const raw = await getRawSetting(`${KEY_SETTING_PREFIX}${kind}`);
      if (!raw) {
        result[kind] = { configured: false, hint: null };
        return;
      }
      try {
        const parsed = JSON.parse(raw) as Partial<StoredKeyPayload>;
        result[kind] = {
          configured: Boolean(parsed.enc),
          hint: typeof parsed.hint === "string" ? parsed.hint : "••••",
        };
      } catch {
        result[kind] = { configured: false, hint: null };
      }
    }),
  );
  return result;
}

/**
 * Returns decrypted Learn-dedicated API keys ONLY (never reads Peebee's general ai_api_keys rotation).
 * Optionally falls back to LEARN_GEMINI_API_KEY / LEARN_GROQ_API_KEY / LEARN_OPENAI_API_KEY / LEARN_ANTHROPIC_API_KEY / ELEVENLABS_API_KEY env vars if explicitly set.
 */
export async function getLearnAiKeysDecrypted(): Promise<LearnAiKeysDecrypted> {
  const envMap: Record<LearnAiKeyKind, string | undefined> = {
    gemini: process.env.LEARN_GEMINI_API_KEY,
    groq: process.env.LEARN_GROQ_API_KEY,
    openai: process.env.LEARN_OPENAI_API_KEY,
    anthropic: process.env.LEARN_ANTHROPIC_API_KEY,
    elevenlabs: process.env.ELEVENLABS_API_KEY,
  };
  const kinds: LearnAiKeyKind[] = ["gemini", "groq", "openai", "anthropic", "elevenlabs"];
  const result: LearnAiKeysDecrypted = { gemini: null, groq: null, openai: null, anthropic: null, elevenlabs: null };

  await Promise.all(
    kinds.map(async (kind) => {
      const raw = await getRawSetting(`${KEY_SETTING_PREFIX}${kind}`);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Partial<StoredKeyPayload>;
          if (parsed.enc) {
            result[kind] = await decryptSecret(parsed.enc);
            return;
          }
        } catch {
          /* ignore corrupt key */
        }
      }
      result[kind] = envMap[kind]?.trim() || null;
    }),
  );

  return result;
}

export async function testLearnAiKey(
  kind: LearnAiKeyKind,
  rawKey: string,
): Promise<{ ok: boolean; detail: string }> {
  const key = rawKey.trim();
  if (key.length < 10) return { ok: false, detail: "Key looks too short." };
  try {
    if (kind === "gemini") {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000) },
      );
      if (res.ok) return { ok: true, detail: "Gemini key verified." };
      return { ok: false, detail: `Google returned HTTP ${res.status}.` };
    }
    if (kind === "groq") {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true, detail: "Groq key verified." };
      return { ok: false, detail: `Groq returned HTTP ${res.status}.` };
    }
    if (kind === "openai") {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true, detail: "OpenAI key verified." };
      return { ok: false, detail: `OpenAI returned HTTP ${res.status}.` };
    }
    if (kind === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true, detail: "Anthropic key verified." };
      return { ok: false, detail: `Anthropic returned HTTP ${res.status}.` };
    }
    if (kind === "elevenlabs") {
      const res = await fetch("https://api.elevenlabs.io/v1/user", {
        headers: { "xi-api-key": key },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true, detail: "ElevenLabs key verified." };
      return { ok: false, detail: `ElevenLabs returned HTTP ${res.status}.` };
    }
    return { ok: false, detail: "Unsupported provider." };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "Network error testing key.",
    };
  }
}

export function resolveObjectiveLanguage(
  objectiveLang: string | undefined,
  learnerLang: string,
): string {
  const clean = objectiveLang?.trim();
  if (!clean || clean.toLowerCase() === "auto") return learnerLang;
  return clean;
}
