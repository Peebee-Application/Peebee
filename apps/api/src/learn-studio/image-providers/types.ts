import type { ImageMode, ImageProviderCategory, MediaAttribution } from "@peebee/shared";

export type ImageProviderId =
  // Stock Media
  | "pixabay"
  | "pexels"
  | "unsplash"
  // Historical & Archival
  | "openverse"
  | "wikimedia_commons"
  | "loc_chronicling_america"
  | "europeana"
  | "smithsonian"
  | "nasa_images"
  | "met_open_access"
  // AI Free / Open-Source
  | "cloudflare_ai"
  | "runware_free"
  // AI Paid / Pro
  | "gemini_nano_banana"
  | "openai_gpt_image"
  | "bfl_flux"
  | "recraft"
  | "fal_ai"
  | "runware_paid";

export type ImageProviderSpec = {
  id: ImageProviderId;
  label: string;
  category: ImageProviderCategory;
  mode: ImageMode;
  defaultModel: string;
  models: string[];
  description: string;
  portalUrl: string | null;
  keyless: boolean;
  nativeBinding?: boolean;
  defaultEnabled: boolean;
  hotlinkOnly?: boolean;
  supportsAsync?: boolean;
  note?: string;
  envKey?: string;
};

/**
 * Authoritative registry of all Learn Studio Image, Stock & Historical/Archival providers.
 *
 * Deprecation guardrail: Do NOT register Together AI serverless image endpoints,
 * dall-e-3, gpt-image-1, gpt-image-2, or gemini-2.5-flash-image.
 */
export const IMAGE_PROVIDER_REGISTRY: readonly ImageProviderSpec[] = [
  // ---- Mode A: Stock Media ----
  {
    id: "pixabay",
    label: "Pixabay",
    category: "stock",
    mode: "stock",
    defaultModel: "pixabay-search-v1",
    models: ["pixabay-search-v1"],
    description: "Default stock photography for business, lifestyle, soft skills, and modern topics.",
    portalUrl: "https://pixabay.com/api/docs/",
    keyless: false,
    defaultEnabled: true,
    note: "Free key, R2-cacheable, great general photography.",
    envKey: "LEARN_PIXABAY_API_KEY",
  },
  {
    id: "pexels",
    label: "Pexels",
    category: "stock",
    mode: "stock",
    defaultModel: "pexels-search-v1",
    models: ["pexels-search-v1"],
    description: "Curated modern stock photography (200 req/hr free key), mirrored to R2.",
    portalUrl: "https://www.pexels.com/api/",
    keyless: false,
    defaultEnabled: false,
    note: "Free key (200 req/hr), mirror to R2.",
    envKey: "LEARN_PEXELS_API_KEY",
  },
  {
    id: "unsplash",
    label: "Unsplash",
    category: "stock",
    mode: "stock",
    defaultModel: "unsplash-search-v1",
    models: ["unsplash-search-v1"],
    description: "Editorial photography. Hotlink-only license; OFF by default for offline-first R2 courses.",
    portalUrl: "https://unsplash.com/developers",
    keyless: false,
    defaultEnabled: false,
    hotlinkOnly: true,
    note: "Compliance: Unsplash prohibits re-hosting; must hotlink with ixid + download trigger.",
    envKey: "LEARN_UNSPLASH_ACCESS_KEY",
  },

  // ---- Mode B: Historical & Archival Media ----
  {
    id: "openverse",
    label: "Openverse",
    category: "archival",
    mode: "archival",
    defaultModel: "openverse-v1",
    models: ["openverse-v1"],
    description: "915M+ open-license images filtered to commercial reuse with full attribution.",
    portalUrl: "https://api.openverse.org/v1/#tag/auth",
    keyless: true,
    defaultEnabled: true,
    note: "Default Archival. Always passes license_type=commercial.",
    envKey: "LEARN_OPENVERSE_API_KEY",
  },
  {
    id: "wikimedia_commons",
    label: "Wikimedia Commons",
    category: "archival",
    mode: "archival",
    defaultModel: "commons-mediawiki-api",
    models: ["commons-mediawiki-api"],
    description: "Real people, global & African history, treaties, monuments, with extmetadata attribution.",
    portalUrl: null,
    keyless: true,
    defaultEnabled: true,
    note: "Keyless. Uses extmetadata for Artist, UsageTerms, Credit, and source URL.",
  },
  {
    id: "loc_chronicling_america",
    label: "Library of Congress & Chronicling America",
    category: "archival",
    mode: "archival",
    defaultModel: "loc-gov-api",
    models: ["loc-gov-api"],
    description: "Digitized historic newspaper pages (through 1963), maps, and archival photos.",
    portalUrl: null,
    keyless: true,
    defaultEnabled: false,
    note: "Note: www.loc.gov currently gates server-side Worker requests with an anti-bot challenge (HTTP 403). Keep OFF unless whitelisted.",
  },
  {
    id: "europeana",
    label: "Europeana",
    category: "archival",
    mode: "archival",
    defaultModel: "europeana-search-v2",
    models: ["europeana-search-v2"],
    description: "6M+ historic photos & 2M+ full-text searchable historic newspapers.",
    portalUrl: "https://pro.europeana.eu/page/get-api",
    keyless: false,
    defaultEnabled: false,
    note: "Filters by commercial reusability (reusability=open).",
    envKey: "LEARN_EUROPEANA_API_KEY",
  },
  {
    id: "smithsonian",
    label: "Smithsonian Open Access",
    category: "archival",
    mode: "archival",
    defaultModel: "smithsonian-openaccess-v1",
    models: ["smithsonian-openaccess-v1"],
    description: "High-res portraits, museum artifacts, cultural & scientific photos. CC0 Public Domain.",
    portalUrl: "https://api.data.gov/signup/",
    keyless: false,
    defaultEnabled: false,
    note: "All results CC0 Public Domain (requires free api.data.gov key).",
    envKey: "LEARN_SMITHSONIAN_API_KEY",
  },
  {
    id: "nasa_images",
    label: "NASA Image Library",
    category: "archival",
    mode: "archival",
    defaultModel: "nasa-images-api",
    models: ["nasa-images-api"],
    description: "Authentic spaceflight, astronomy, aviation, and Earth-observation imagery.",
    portalUrl: "https://api.nasa.gov",
    keyless: true,
    defaultEnabled: true,
    note: "Keyless (api.nasa.gov optional). Public Domain.",
    envKey: "LEARN_NASA_API_KEY",
  },
  {
    id: "met_open_access",
    label: "Met Museum Open Access",
    category: "archival",
    mode: "archival",
    defaultModel: "met-collection-v1",
    models: ["met-collection-v1"],
    description: "CC0 commercial-safe historical art, manuscripts, and museum artifacts.",
    portalUrl: null,
    keyless: true,
    defaultEnabled: true,
    note: "Keyless (80 req/s). CC0 Public Domain, mirrored to R2.",
  },

  // ---- Mode C: AI Image Generation (Free / Open-Source) ----
  {
    id: "cloudflare_ai",
    label: "Cloudflare Workers AI (FLUX.2 Klein 4B)",
    category: "ai_free",
    mode: "ai",
    defaultModel: "@cf/black-forest-labs/flux-2-klein-4b",
    models: ["@cf/black-forest-labs/flux-2-klein-4b"],
    description: "Default Free AI via native env.AI binding. Zero external keys, zero egress to R2.",
    portalUrl: null,
    keyless: true,
    nativeBinding: true,
    defaultEnabled: true,
    note: "Shares 10,000 free Neurons/day pool alongside Whisper STT.",
  },
  {
    id: "runware_free",
    label: "Runware (FLUX.1 [schnell])",
    category: "ai_free",
    mode: "ai",
    defaultModel: "runware:100@1",
    models: ["runware:100@1"],
    description: "Ultra-low-cost open-source FLUX.1 [schnell] rail ($0.0006/img after starter credit).",
    portalUrl: "https://my.runware.ai",
    keyless: false,
    defaultEnabled: false,
    note: "Requires Runware API key.",
    envKey: "LEARN_RUNWARE_API_KEY",
  },

  // ---- Mode C: AI Image Generation (Paid / Pro) ----
  {
    id: "gemini_nano_banana",
    label: "Gemini Nano Banana 3",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "gemini-nano-banana-3",
    models: ["gemini-nano-banana-3", "gemini-nano-banana-3-batch"],
    description: "Default Paid AI. Best cost-to-quality flagship with top diagram & text accuracy.",
    portalUrl: "https://aistudio.google.com/apikey",
    keyless: false,
    defaultEnabled: false,
    supportsAsync: true,
    note: "$0.0336 Std / $0.0168 Batch.",
    envKey: "LEARN_GEMINI_IMAGE_API_KEY",
  },
  {
    id: "openai_gpt_image",
    label: "OpenAI GPT Image 2.6",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "gpt-image-2.6-flare",
    models: ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"],
    description: "Highest blind-test quality + native SVG/GIF support. Run sunburst async.",
    portalUrl: "https://platform.openai.com/api-keys",
    keyless: false,
    defaultEnabled: false,
    supportsAsync: true,
    note: "Supports flare (fast) and sunburst (async high quality).",
    envKey: "LEARN_OPENAI_IMAGE_API_KEY",
  },
  {
    id: "bfl_flux",
    label: "Black Forest Labs (FLUX 3.1 / 2 Pro)",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "flux-3.1",
    models: ["flux-3.1", "flux-2-pro"],
    description: "Strong photorealism. URLs expire in 10 min — mirrored to R2 immediately.",
    portalUrl: "https://api.bfl.ai",
    keyless: false,
    defaultEnabled: false,
    supportsAsync: true,
    note: "10-min URL expiry; always mirrored to R2 immediately.",
    envKey: "LEARN_BFL_API_KEY",
  },
  {
    id: "recraft",
    label: "Recraft (V4.1 Flash / Vector SVG)",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "recraft-v4.1-flash-v2",
    models: ["recraft-v4.1-flash-v2", "recraft-v4.1-vector-svg"],
    description: "Fast raster ($0.007) or native SVG ($0.08) ideal for low-bandwidth mobile.",
    portalUrl: "https://app.recraft.ai/profile/api",
    keyless: false,
    defaultEnabled: false,
    note: "OpenAI-compatible REST; mirrored to R2 before 24h expiry.",
    envKey: "LEARN_RECRAFT_API_KEY",
  },
  {
    id: "fal_ai",
    label: "Fal.ai (FLUX.2 Pro / Z-Image Turbo)",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "fal-ai/flux-2-pro",
    models: ["fal-ai/flux-2-pro", "fal-ai/z-image-turbo"],
    description: "Fastest burst-safe multi-model queue with zero 429 drops.",
    portalUrl: "https://fal.ai/dashboard/keys",
    keyless: false,
    defaultEnabled: false,
    note: "Fast queue, immediately mirrored to R2.",
    envKey: "LEARN_FAL_API_KEY",
  },
  {
    id: "runware_paid",
    label: "Runware Pro (FLUX.2 Pro / Qwen-Image 3.5)",
    category: "ai_paid",
    mode: "ai",
    defaultModel: "runware:flux-2-pro",
    models: ["runware:flux-2-pro", "runware:qwen-image-3.5"],
    description: "Lowest-cost high-volume paid raster generation.",
    portalUrl: "https://my.runware.ai",
    keyless: false,
    defaultEnabled: false,
    note: "Uses Runware API key.",
    envKey: "LEARN_RUNWARE_API_KEY",
  },
] as const;

export const IMAGE_PROVIDER_BY_ID = new Map<ImageProviderId, ImageProviderSpec>(
  IMAGE_PROVIDER_REGISTRY.map((p) => [p.id, p]),
);

export type ImageProviderCallOptions = {
  apiKey: string | null;
  model?: string;
  courseId?: string;
  label?: string;
  excludeUrls?: Set<string>;
  timeoutMs?: number;
};

export type ImageProviderPayload = {
  /** Either raw bytes (preferred for AI/mirrored assets) or a remote HTTPS URL to mirror. */
  bytes?: Uint8Array;
  mimeType?: string;
  remoteUrl?: string;
  /** Set true ONLY for hotlink-only licenses (e.g. Unsplash). */
  hotlinkOnly?: boolean;
  /** Optional Unsplash download trigger URL to call per compliance. */
  downloadTriggerUrl?: string;
  /** Async job reference when a slow provider queues generation. */
  asyncJobId?: string;
  providerUsed: string;
  modelUsed?: string;
  attribution?: MediaAttribution | null;
};

export interface ImageProviderAdapter {
  readonly id: ImageProviderId;
  readonly category: ImageProviderCategory;
  readonly mode: ImageMode;
  generate?(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null>;
  searchMedia?(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null>;
  testConnection(apiKey: string | null): Promise<{ ok: boolean; detail: string }>;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "into", "about", "that", "this", "your",
  "course", "cover", "lesson", "module", "overview", "introduction", "guide",
  "editorial", "authentic", "realistic", "photograph", "photo", "illustration",
  "illustrating", "diagram", "visual", "image", "picture", "showing", "clean",
  "high", "resolution", "modern", "educational", "concept", "how", "why", "what",
]);

export function extractVisualQuery(raw: string, maxWords = 5): string {
  const cleaned = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));
  return (words.length > 0 ? words : cleaned.split(" "))
    .slice(0, maxWords)
    .join(" ")
    .trim();
}

const GENERIC_SCENE_WORDS = new Set([
  "backyard", "outdoor", "indoor", "home", "garden", "nature", "environment", "environmental",
  "factors", "conditions", "optimal", "assessing", "monitoring", "maintaining", "choosing",
  "right", "understanding", "preparing", "selecting", "applying", "healthy", "modern",
  "temperature", "humidity", "moisture", "sunlight", "light", "shade", "water", "soil",
  "air", "warm", "cool", "humid", "dry", "wet", "fresh", "natural", "background", "close",
  "step", "steps", "basic", "basics", "practical", "essential", "tips", "care", "growth",
  "growing", "process", "system", "method", "methods", "technique", "techniques", "cultivation",
  "management", "maintenance", "summary", "review", "practice", "introduction", "overview",
]);

/**
 * Extracts high-signal subject terms from a course title or lesson label (e.g. "mushroom"
 * from "Backyard Mushroom Cultivation") so stock/archival queries stay anchored on topic
 * and never drift to swimming pools or raindrops on a window.
 */
export function extractSubjectTerms(raw: string | undefined): string[] {
  if (!raw) return [];
  const cleaned = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .toLowerCase();
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/s$/, "")) // simple singularization for matching
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t) && !GENERIC_SCENE_WORDS.has(t));
  return Array.from(new Set(tokens)).slice(0, 4);
}

/**
 * Scores a stock/archival candidate's metadata text against the required subject terms.
 */
export function scoreVisualMatch(candidateText: string, anchorTerms: string[]): number {
  if (anchorTerms.length === 0) return 1;
  const hay = candidateText.toLowerCase();
  let score = 0;
  for (const term of anchorTerms) {
    if (hay.includes(term)) score += 1;
  }
  return score;
}

export function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isSafeHttpsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",").pop() || "" : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}
