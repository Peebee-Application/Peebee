import type { VideoProvider } from "@peebee/shared";

export class SwappableVideoProvider implements VideoProvider {
  public readonly name: string;
  private readonly override?: (prompt: string) => Promise<{ url: string | null; providerUsed: string }>;

  constructor(
    provider: string,
    override?: (prompt: string) => Promise<{ url: string | null; providerUsed: string }>,
  ) {
    this.name = provider;
    this.override = override;
  }

  async generateVideo(prompt: string): Promise<{ url: string | null; providerUsed: string }> {
    if (this.override) return this.override(prompt);
    if (!this.name || this.name === "disabled") {
      return { url: null, providerUsed: "disabled" };
    }

    const endpoint = process.env.VIDEO_API_URL?.trim();
    const apiKey = process.env.VIDEO_API_KEY?.trim();

    if (!endpoint) {
      return { url: null, providerUsed: "animated-slide-fallback" };
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({ model: this.name, prompt, durationSeconds: 5 }),
      });
      if (!res.ok) {
        return { url: null, providerUsed: "animated-slide-fallback" };
      }
      const data = (await res.json()) as { url?: string | null };
      if (data.url) {
        return { url: data.url, providerUsed: this.name };
      }
    } catch (err) {
      console.warn(`Learn Studio VideoProvider (${this.name}) failed, degrading gracefully:`, err);
    }

    return { url: null, providerUsed: "animated-slide-fallback" };
  }
}
