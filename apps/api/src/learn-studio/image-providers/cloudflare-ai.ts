import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import {
  decodeBase64ToBytes,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

/**
 * Default Free / Open-Source AI Image provider.
 * Uses native `env.AI.run("@cf/black-forest-labs/flux-2-klein-4b")` — zero external keys.
 */
export const cloudflareAiAdapter: ImageProviderAdapter = {
  id: "cloudflare_ai",
  category: "ai_free",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!isAiConfigured()) return null;
    const ai = getAiBinding();
    const model = opts.model || DEFAULT_MODEL;
    const styledPrompt = `${prompt}. Authentic documentary photograph or crisp editorial illustration, natural lighting, high detail, zero text, zero watermarks.`;

    const out = (await Promise.race([
      ai.run(model, { prompt: styledPrompt, steps: 4 }),
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error(`Cloudflare AI image generation timed out (${model})`)),
          opts.timeoutMs ?? 20_000,
        );
      }),
    ])) as { image?: string } | Uint8Array | ArrayBuffer | ReadableStream;

    let bytes: Uint8Array | null = null;
    let mimeType = "image/png";

    if (out instanceof Uint8Array) {
      bytes = out;
    } else if (out instanceof ArrayBuffer) {
      bytes = new Uint8Array(out);
    } else if (out && typeof out === "object" && "image" in out && typeof out.image === "string") {
      bytes = decodeBase64ToBytes(out.image);
      mimeType = "image/jpeg";
    } else if (out && typeof (out as ReadableStream).getReader === "function") {
      bytes = new Uint8Array(await new Response(out as ReadableStream).arrayBuffer());
    }

    if (!bytes || bytes.byteLength === 0) return null;
    return {
      bytes,
      mimeType,
      providerUsed: "cloudflare_ai",
      modelUsed: model,
    };
  },

  async testConnection() {
    if (!isAiConfigured()) {
      return { ok: false, detail: "Cloudflare env.AI binding is not configured on this runtime." };
    }
    return { ok: true, detail: `Native env.AI binding ready (${DEFAULT_MODEL}).` };
  },
};
