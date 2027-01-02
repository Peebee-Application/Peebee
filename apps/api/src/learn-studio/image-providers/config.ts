import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../../lib/crypto.js";
import { getRawSetting, setRawSetting } from "../../lib/settings.js";
import {
  IMAGE_PROVIDER_BY_ID,
  IMAGE_PROVIDER_REGISTRY,
  type ImageProviderId,
} from "./types.js";

const CONFIG_KEY = "learn_studio_image_config";
const KEY_PREFIX = "learn_studio_image_key_";

export type LearnStudioImageDefaults = {
  stock: ImageProviderId;
  archival: ImageProviderId;
  ai_free: ImageProviderId;
  ai_paid: ImageProviderId;
};

export type LearnStudioImageCaps = {
  freeUserDaily: number;
  paidUserDaily: number;
  globalDailyAi: number;
  cloudflareDailyNeuronsBudget: number;
};

export type LearnStudioImageConfig = {
  enabled: Record<ImageProviderId, boolean>;
  defaults: LearnStudioImageDefaults;
  caps: LearnStudioImageCaps;
};

export type StoredKeyPayload = {
  enc: string;
  hint: string;
  updatedAt: string;
};

export type MaskedImageKeys = Record<ImageProviderId, { configured: boolean; hint: string | null }>;

export const DEFAULT_IMAGE_CONFIG: LearnStudioImageConfig = {
  enabled: Object.fromEntries(
    IMAGE_PROVIDER_REGISTRY.map((p) => [p.id, p.defaultEnabled]),
  ) as Record<ImageProviderId, boolean>,
  defaults: {
    stock: "pixabay",
    archival: "wikimedia_commons",
    ai_free: "cloudflare_ai",
    ai_paid: "gemini_nano_banana",
  },
  caps: {
    freeUserDaily: 20,
    paidUserDaily: 120,
    globalDailyAi: 500,
    cloudflareDailyNeuronsBudget: 8000,
  },
};

function mergeConfig(raw: unknown): LearnStudioImageConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawEnabled =
    obj.enabled && typeof obj.enabled === "object" ? (obj.enabled as Record<string, unknown>) : {};
  const rawDefaults =
    obj.defaults && typeof obj.defaults === "object" ? (obj.defaults as Record<string, unknown>) : {};
  const rawCaps =
    obj.caps && typeof obj.caps === "object" ? (obj.caps as Record<string, unknown>) : {};

  const enabled = { ...DEFAULT_IMAGE_CONFIG.enabled };
  for (const spec of IMAGE_PROVIDER_REGISTRY) {
    if (typeof rawEnabled[spec.id] === "boolean") {
      enabled[spec.id] = rawEnabled[spec.id] as boolean;
    }
  }

  const pickDefault = (
    val: unknown,
    fallback: ImageProviderId,
    expectedCategory: "stock" | "archival" | "ai_free" | "ai_paid",
  ): ImageProviderId => {
    if (typeof val === "string") {
      const spec = IMAGE_PROVIDER_BY_ID.get(val as ImageProviderId);
      if (spec && spec.category === expectedCategory) return spec.id;
    }
    return fallback;
  };

  const num = (val: unknown, fallback: number, min: number, max: number) => {
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  return {
    enabled,
    defaults: {
      stock: pickDefault(rawDefaults.stock, DEFAULT_IMAGE_CONFIG.defaults.stock, "stock"),
      archival: pickDefault(rawDefaults.archival, DEFAULT_IMAGE_CONFIG.defaults.archival, "archival"),
      ai_free: pickDefault(rawDefaults.ai_free, DEFAULT_IMAGE_CONFIG.defaults.ai_free, "ai_free"),
      ai_paid: pickDefault(rawDefaults.ai_paid, DEFAULT_IMAGE_CONFIG.defaults.ai_paid, "ai_paid"),
    },
    caps: {
      freeUserDaily: num(rawCaps.freeUserDaily, DEFAULT_IMAGE_CONFIG.caps.freeUserDaily, 0, 10_000),
      paidUserDaily: num(rawCaps.paidUserDaily, DEFAULT_IMAGE_CONFIG.caps.paidUserDaily, 0, 100_000),
      globalDailyAi: num(rawCaps.globalDailyAi, DEFAULT_IMAGE_CONFIG.caps.globalDailyAi, 0, 1_000_000),
      cloudflareDailyNeuronsBudget: num(
        rawCaps.cloudflareDailyNeuronsBudget,
        DEFAULT_IMAGE_CONFIG.caps.cloudflareDailyNeuronsBudget,
        0,
        10_000,
      ),
    },
  };
}

export async function getLearnStudioImageConfig(): Promise<LearnStudioImageConfig> {
  const raw = await getRawSetting(CONFIG_KEY);
  if (!raw) return mergeConfig(null);
  try {
    return mergeConfig(JSON.parse(raw));
  } catch {
    return mergeConfig(null);
  }
}

export async function saveLearnStudioImageConfig(
  next: Partial<{
    enabled: Partial<Record<ImageProviderId, boolean>>;
    defaults: Partial<LearnStudioImageDefaults>;
    caps: Partial<LearnStudioImageCaps>;
  }>,
): Promise<LearnStudioImageConfig> {
  const current = await getLearnStudioImageConfig();
  const merged = mergeConfig({
    enabled: { ...current.enabled, ...(next.enabled ?? {}) },
    defaults: { ...current.defaults, ...(next.defaults ?? {}) },
    caps: { ...current.caps, ...(next.caps ?? {}) },
  });
  await setRawSetting(CONFIG_KEY, JSON.stringify(merged));
  return merged;
}

function keyHint(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function setImageProviderKey(
  providerId: ImageProviderId,
  rawKey: string | null,
): Promise<void> {
  const settingKey = `${KEY_PREFIX}${providerId}`;
  const trimmed = rawKey?.trim() ?? "";
  if (!trimmed) {
    await setRawSetting(settingKey, "");
    return;
  }
  if (!isCredentialsEncryptionConfigured()) {
    throw new Error(
      "CREDENTIALS_ENCRYPTION_KEY is not configured; cannot save encrypted Image Provider API key.",
    );
  }
  const enc = await encryptSecret(trimmed);
  const payload: StoredKeyPayload = {
    enc,
    hint: keyHint(trimmed),
    updatedAt: new Date().toISOString(),
  };
  await setRawSetting(settingKey, JSON.stringify(payload));
}

export async function getImageProviderKeysMasked(): Promise<MaskedImageKeys> {
  const result = {} as MaskedImageKeys;
  await Promise.all(
    IMAGE_PROVIDER_REGISTRY.map(async (spec) => {
      const raw = await getRawSetting(`${KEY_PREFIX}${spec.id}`);
      if (!raw) {
        const hasEnv = Boolean(spec.envKey && process.env[spec.envKey]?.trim());
        result[spec.id] = hasEnv
          ? { configured: true, hint: "env" }
          : { configured: false, hint: null };
        return;
      }
      try {
        const parsed = JSON.parse(raw) as Partial<StoredKeyPayload>;
        result[spec.id] = {
          configured: Boolean(parsed.enc),
          hint: typeof parsed.hint === "string" ? parsed.hint : "••••",
        };
      } catch {
        result[spec.id] = { configured: false, hint: null };
      }
    }),
  );
  return result;
}

export async function getImageProviderKeyDecrypted(
  providerId: ImageProviderId,
): Promise<string | null> {
  const spec = IMAGE_PROVIDER_BY_ID.get(providerId);
  const raw = await getRawSetting(`${KEY_PREFIX}${providerId}`);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<StoredKeyPayload>;
      if (parsed.enc) {
        return await decryptSecret(parsed.enc);
      }
    } catch {
      /* ignore corrupt key */
    }
  }
  // Shared Runware key fallback between runware_free and runware_paid
  if (providerId === "runware_free" || providerId === "runware_paid") {
    const otherId = providerId === "runware_free" ? "runware_paid" : "runware_free";
    const otherRaw = await getRawSetting(`${KEY_PREFIX}${otherId}`);
    if (otherRaw) {
      try {
        const parsed = JSON.parse(otherRaw) as Partial<StoredKeyPayload>;
        if (parsed.enc) return await decryptSecret(parsed.enc);
      } catch {
        /* ignore */
      }
    }
  }
  if (spec?.envKey) {
    return process.env[spec.envKey]?.trim() || null;
  }
  return null;
}

export async function isImageProviderConfigured(providerId: ImageProviderId): Promise<boolean> {
  const spec = IMAGE_PROVIDER_BY_ID.get(providerId);
  if (!spec) return false;
  if (spec.keyless || spec.nativeBinding) return true;
  const key = await getImageProviderKeyDecrypted(providerId);
  return Boolean(key);
}
