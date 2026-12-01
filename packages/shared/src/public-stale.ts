/**
 * Which customer reads may keep a last-good copy when the API or D1 is down.
 * The API stores only the shared public rows. Personal rows stay on the device.
 * The service worker's public cache lists the same exact paths (except car config).
 */

export const STALE_HEADER = "X-Peebee-Stale";
export const STALE_AT_HEADER = "X-Peebee-Stale-At";

export const SAVED_COPY_MESSAGE = "This is a saved copy. Payments and changes wait until Peebee is back.";

/** Identical for every visitor. Safe to share across people and logins. */
export const PUBLIC_SHARED_EXACT = [
  "/v1/settings",
  "/v1/auth/config",
  "/v1/guest/config",
  "/v1/channels/config",
  "/v1/maps/public",
  "/v1/marketplace/spotlight",
  "/v1/marketplace/stores",
  "/v1/marketplace/live",
  "/v1/public/causes",
  "/v1/public/channels-sitemap",
  "/v1/restaurants",
  "/v1/food/nearby-items",
  "/v1/car/config",
  "/v1/education/streams",
  "/v1/education/institutions",
  "/v1/education/catalog/home-config",
  "/v1/education/catalog/courses",
  "/v1/work/laundry/catalog",
  "/v1/pharmacy/pharmacies",
] as const;

/**
 * The phone's service worker does not store car config. A cached copy can
 * bring a retired car type back while the network is only slow. The API and
 * the app still keep one, and use it only when the live request fails.
 */
export const SW_UNCACHED_PUBLIC = ["/v1/car/config"] as const;

const SHARED_PATTERNS: RegExp[] = [
  /^\/v1\/marketplace\/stores\/[^/]+$/,
  /^\/v1\/marketplace\/stores\/[^/]+\/products$/,
  /^\/v1\/marketplace\/products\/[^/]+$/,
  /^\/v1\/restaurants\/[^/]+$/,
  /^\/v1\/restaurants\/[^/]+\/menu$/,
  /^\/v1\/education\/institutions\/[^/]+$/,
  /^\/v1\/education\/catalog\/courses\/[^/]+$/,
];

const VIEWER_PATTERNS: { re: RegExp; respectPrivate: boolean }[] = [
  { re: /^\/v1\/public\/channels\/[^/]+$/, respectPrivate: false },
  { re: /^\/v1\/public\/channels\/[^/]+\/posts$/, respectPrivate: false },
  { re: /^\/v1\/public\/causes\/[^/]+$/, respectPrivate: true },
];

const PERSONAL_EXACT = new Set([
  "/v1/wallet",
  "/v1/wallet/shares",
  "/v1/wallet/alerts",
  "/v1/wallet/provider-wallets",
  "/v1/wallets",
  "/v1/personal-wallet/status",
  "/v1/orders/active",
  "/v1/orders/recent-places",
  "/v1/lists/recent",
  "/v1/home/context",
]);

const GEO = new Set(["lat", "lng", "pickuplat", "pickuplng", "destinationlat", "destinationlng"]);

export type PublicStaleRule = {
  /** Likes, follows, membership, or an owner's draft. The API keeps the signed-out copy only. */
  viewerSpecific: boolean;
  /** A private response (an owner's draft) is not stored. */
  respectPrivate: boolean;
};

export function publicStaleRule(pathname: string, search: URLSearchParams): PublicStaleRule | null {
  if (pathname === "/v1/restaurants/me" || pathname.startsWith("/v1/restaurants/me/")) return null;
  if ((PUBLIC_SHARED_EXACT as readonly string[]).includes(pathname)) return { viewerSpecific: false, respectPrivate: false };
  if (SHARED_PATTERNS.some((re) => re.test(pathname))) return { viewerSpecific: false, respectPrivate: false };
  if (pathname === "/v1/spotlight/feed") {
    if (search.get("filter") === "following") return null;
    return { viewerSpecific: true, respectPrivate: false };
  }
  const viewer = VIEWER_PATTERNS.find((item) => item.re.test(pathname));
  if (viewer) return { viewerSpecific: true, respectPrivate: viewer.respectPrivate };
  return null;
}

export function isPersonalRead(pathname: string): boolean {
  if (PERSONAL_EXACT.has(pathname)) return true;
  if (/^\/v1\/orders\/[^/]+$/.test(pathname)) return true;
  if (/^\/v1\/lists\/[^/]+$/.test(pathname)) return true;
  return false;
}

export type StaleScope = "public" | "personal";

/** Where this browser may keep the response. Personal rows are dropped on sign-out. */
export function clientStaleScope(method: string, pathname: string, search: URLSearchParams, signedIn: boolean): StaleScope | null {
  const verb = method.toUpperCase();
  if (verb !== "GET" && verb !== "HEAD") return null;
  if (pathname === "/v1/spotlight/feed" && search.get("filter") === "following") return signedIn ? "personal" : null;
  const rule = publicStaleRule(pathname, search);
  if (rule) return rule.viewerSpecific && signedIn ? "personal" : "public";
  if (isPersonalRead(pathname)) return signedIn ? "personal" : null;
  return null;
}

/** Money and order changes. Shown from the saved copy, they must not pretend to go through. */
export function isSavedCopyWrite(method: string, pathname: string): boolean {
  const verb = method.toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return false;
  return /^\/v1\/(wallet|wallets|orders|payments|lists)(\/|$)/.test(pathname)
    || pathname === "/v1/marketplace/checkout"
    || /^\/v1\/restaurants\/[^/]+\/order$/.test(pathname)
    || pathname === "/v1/personal-wallet/activate";
}

/** Nearby reads share a copy about 1 km across, so one outage does not store every GPS point. */
export function normalizePublicSearch(search: URLSearchParams): string {
  const entries: [string, string][] = [];
  for (const [key, value] of search.entries()) {
    if (GEO.has(key.toLowerCase())) {
      const n = Number(value);
      entries.push([key, Number.isFinite(n) ? n.toFixed(2) : value]);
    } else entries.push([key, value]);
  }
  entries.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
}

export async function publicStaleStorageKey(pathname: string, search: URLSearchParams): Promise<string> {
  const normalized = `${pathname}?${normalizePublicSearch(search)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const slug = pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 80);
  return `${slug}/${hex.slice(0, 32)}`;
}
