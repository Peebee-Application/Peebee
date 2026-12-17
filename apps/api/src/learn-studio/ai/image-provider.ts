import type { ImageProvider } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { buildSvgDiagram } from "./curriculum-fallback.js";
import { findCachedMedia, saveMediaAsset, sha256Hex } from "./media-store.js";

export class SwappableImageProvider implements ImageProvider {
  public readonly name: string;
  private readonly override?: (prompt: string) => Promise<{ url: string; providerUsed: string }>;

  constructor(
    provider: string,
    override?: (prompt: string) => Promise<{ url: string; providerUsed: string }>,
  ) {
    this.name = provider;
    this.override = override;
  }

  async generateImage(
    prompt: string,
    context?: { courseId?: string; label?: string },
  ): Promise<{ url: string; providerUsed: string }> {
    if (this.override) return this.override(prompt);
    if (this.name === "disabled") {
      return { url: "", providerUsed: "disabled" };
    }

    const cacheKey = await sha256Hex(`img:${this.name}:${prompt.trim()}`);
    const cached = await findCachedMedia(cacheKey);
    if (cached) {
      return { url: cached.url, providerUsed: cached.providerUsed };
    }

    try {
      if ((this.name === "cf-flux-schnell" || this.name === "cf-sdxl") && isAiConfigured()) {
        const ai = getAiBinding();
        const model =
          this.name === "cf-sdxl"
            ? "@cf/stabilityai/stable-diffusion-xl-base-1.0"
            : "@cf/black-forest-labs/flux-1-schnell";
        const out = (await Promise.race([
          ai.run(model, { prompt, num_steps: 4 }),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error(`Image generation timed out (${model})`)), 7_000);
          }),
        ])) as
          | { image?: string }
          | Uint8Array
          | ArrayBuffer
          | ReadableStream;

        let bytes: Uint8Array | null = null;
        let mimeType = "image/png";

        if (out instanceof Uint8Array) {
          bytes = out;
        } else if (out instanceof ArrayBuffer) {
          bytes = new Uint8Array(out);
        } else if (out && typeof out === "object" && "image" in out && typeof out.image === "string") {
          const bin = atob(out.image);
          bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
          mimeType = "image/jpeg";
        } else if (out && typeof (out as ReadableStream).getReader === "function") {
          bytes = new Uint8Array(await new Response(out as ReadableStream).arrayBuffer());
        }

        if (bytes && bytes.byteLength > 0) {
          const saved = await saveMediaAsset({
            cacheKey,
            kind: "image",
            mimeType,
            bytes,
            providerUsed: this.name,
            courseId: context?.courseId ?? null,
          });
          return { url: saved.url, providerUsed: this.name };
        }
      }

      if (this.name === "openai-gpt-image" && process.env.OPENAI_API_KEY) {
        const res = await fetch("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          signal: AbortSignal.timeout(45_000),
          body: JSON.stringify({
            model: "gpt-image-1",
            prompt,
            size: "1024x1024",
            output_format: "webp",
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
          const b64 = data.data?.[0]?.b64_json;
          if (b64) {
            const bin = atob(b64);
            const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
            const saved = await saveMediaAsset({
              cacheKey,
              kind: "image",
              mimeType: "image/webp",
              bytes,
              providerUsed: "openai-gpt-image",
              courseId: context?.courseId ?? null,
            });
            return { url: saved.url, providerUsed: "openai-gpt-image" };
          }
          if (data.data?.[0]?.url) {
            return { url: data.data[0].url, providerUsed: "openai-gpt-image" };
          }
        }
      }
    } catch (err) {
      console.warn(`Learn Studio ImageProvider (${this.name}) failed, falling back to SVG diagram:`, err);
    }

    // Zero-cost, low-bandwidth educational SVG diagram fallback (never blocks course creation).
    const svgBytes = buildSvgDiagram(prompt, context?.label ?? "Lesson Visual");
    const svgKey = await sha256Hex(`img:svg-diagram:${prompt.trim()}`);
    const saved = await saveMediaAsset({
      cacheKey: svgKey,
      kind: "image",
      mimeType: "image/svg+xml",
      bytes: svgBytes,
      providerUsed: "svg-diagram",
      courseId: context?.courseId ?? null,
    });
    return { url: saved.url, providerUsed: "svg-diagram" };
  }
}
