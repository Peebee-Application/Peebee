/**
 * Validates an external redirect or download URL before navigating or rendering it in an anchor.
 * Allows only `https:` URLs (and `http:` on localhost/127.0.0.1 for local development) so
 * API-supplied URLs cannot execute `javascript:`, `data:`, or other unsafe schemes.
 */
export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.href;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
