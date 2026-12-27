/** Client-side defence-in-depth: never embed a public, raw-input or arbitrary
 * URL. The signed URL itself is authority, so never persist it or log it.
 * Only the API's viewer-token endpoint decides whether to issue a grant. */
export interface SchoolPrivateViewerGrant {
  provider: string;
  playerUrl: string;
  expiresAt: string;
}
export function usableSchoolPrivateViewer(grant: SchoolPrivateViewerGrant | null, now = Date.now()): grant is SchoolPrivateViewerGrant {
  if (!grant || grant.provider !== "private_cloudflare") return false;
  const expiry = Date.parse(grant.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now || expiry > now + 300_000) return false;
  try {
    const u = new URL(grant.playerUrl);
    return u.protocol === "https:" && !u.port && !u.username && !u.password &&
      /^customer-[a-z0-9]+\.cloudflarestream\.com$/.test(u.hostname) &&
      /^\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\/iframe$/.test(u.pathname) &&
      !u.search && !u.hash;
  } catch { return false; }
}
