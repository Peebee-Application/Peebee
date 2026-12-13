/**
 * Pictures for receipt emails: absolute https image URLs, signed links for private R2 images, and the ride route
 * snapshot. Email clients fetch images anonymously, so every URL here must work without a session.
 */
import { getMapsCredential } from "../maps/credentials.js";
import { getActiveMapsProvider, type MapsProviderIdentity } from "../lib/settings.js";
import { absoluteUrl } from "./template.js";

export const PUBLIC_SITE = "https://peebee.online";

/** Absolute https URL for an image, or null. Relative paths resolve against the site (or the given base). */
export const absoluteImageUrl = absoluteUrl;

/** Same rule for links (CTA buttons): https only, relative paths on peebee.online. */
export const absoluteLink = (raw: unknown) => absoluteImageUrl(raw);

export function apiBase(): string {
  return absoluteImageUrl(process.env.PUBLIC_API_URL || "https://api.peebee.online") ?? "https://api.peebee.online";
}

/** Private R2 images an email may show, by kind. Served by receipt-image-routes.ts. */
export const SIGNED_IMAGE_KINDS = ["menu_item", "restaurant_cover", "edu_course"] as const;
export type SignedImageKind = (typeof SIGNED_IMAGE_KINDS)[number];

async function hmac(text: string): Promise<string> {
  const secret = process.env.JWT_SECRET || "peebee-receipts";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`receipt-image:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return Array.from(sig.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function imageSignature(kind: SignedImageKind, id: string): Promise<string> {
  return hmac(`${kind}:${id}`);
}

export async function signedImageUrl(kind: SignedImageKind, id: string): Promise<string> {
  return `${apiBase()}/v1/receipt-images/${kind}/${encodeURIComponent(id)}/${await imageSignature(kind, id)}`;
}

export async function verifyImageSignature(kind: string, id: string, sig: string): Promise<boolean> {
  if (!(SIGNED_IMAGE_KINDS as readonly string[]).includes(kind) || !/^[0-9a-f]{32}$/.test(sig)) return false;
  const expected = await imageSignature(kind as SignedImageKind, id);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export type LatLng = { lat: number; lng: number };
export const validPoint = (p: Partial<LatLng> | null | undefined): p is LatLng =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat!) <= 90 && Math.abs(p.lng!) <= 180 && !(p.lat === 0 && p.lng === 0);

const GOLD_HEX = "C9A227";
const INK_HEX = "0A0A0A";
const fix = (n: number) => n.toFixed(5);

/**
 * A static map image URL with pickup (A, ink) and drop-off (B, gold) markers and a straight gold path between them.
 * Pure: the caller supplies the provider and key. Providers without a static-image API return null (route card).
 */
export function buildRouteMapUrl(provider: MapsProviderIdentity, key: string | undefined, pickup: LatLng, dropoff: LatLng, size = { width: 600, height: 280 }): string | null {
  if (!key || !validPoint(pickup) || !validPoint(dropoff)) return null;
  const { width, height } = size;
  const a = `${fix(pickup.lat)},${fix(pickup.lng)}`;
  const b = `${fix(dropoff.lat)},${fix(dropoff.lng)}`;
  if (provider === "google") {
    const q = new URLSearchParams({ size: `${width}x${height}`, scale: "2", maptype: "roadmap", key });
    return `https://maps.googleapis.com/maps/api/staticmap?${q.toString()}&markers=${encodeURIComponent(`color:0x${INK_HEX}|label:A|${a}`)}&markers=${encodeURIComponent(`color:0x${GOLD_HEX}|label:B|${b}`)}&path=${encodeURIComponent(`color:0x${GOLD_HEX}ff|weight:5|${a}|${b}`)}`;
  }
  if (provider === "mapbox") {
    const la = `${fix(pickup.lng)},${fix(pickup.lat)}`;
    const lb = `${fix(dropoff.lng)},${fix(dropoff.lat)}`;
    const path = `path-5+${GOLD_HEX}-0.9(${encodeURIComponent(encodePolyline([pickup, dropoff]))})`;
    return `https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/${path},pin-s-a+${INK_HEX}(${la}),pin-s-b+${GOLD_HEX}(${lb})/auto/${width}x${height}@2x?padding=48&access_token=${encodeURIComponent(key)}`;
  }
  if (provider === "maptiler") {
    const markers = `${fix(pickup.lng)},${fix(pickup.lat)},#${INK_HEX}|${fix(dropoff.lng)},${fix(dropoff.lat)},#${GOLD_HEX}`;
    const path = `stroke:#${GOLD_HEX}|width:5|${fix(pickup.lng)},${fix(pickup.lat)}|${fix(dropoff.lng)},${fix(dropoff.lat)}`;
    return `https://api.maptiler.com/maps/streets-v2/static/auto/${width}x${height}@2x.png?key=${encodeURIComponent(key)}&padding=48&markers=${encodeURIComponent(markers)}&path=${encodeURIComponent(path)}`;
  }
  return null;
}

/** Google's encoded polyline format (also accepted by Mapbox path overlays). */
export function encodePolyline(points: LatLng[]): string {
  let out = "";
  let lastLat = 0;
  let lastLng = 0;
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    out += enc(lat - lastLat) + enc(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }
  return out;
}

const KEY_FIELD: Partial<Record<MapsProviderIdentity, string>> = { google: "apiKey", mapbox: "accessToken", maptiler: "apiKey" };

/** The admin's active map provider, if it can draw static images, with its key. */
export async function routeMapUrl(pickup: Partial<LatLng>, dropoff: Partial<LatLng>): Promise<string | null> {
  if (!validPoint(pickup) || !validPoint(dropoff)) return null;
  try {
    const provider = await getActiveMapsProvider();
    const field = KEY_FIELD[provider];
    if (!field) return null;
    const key = await getMapsCredential(provider as Exclude<MapsProviderIdentity, "streetmaps">, field);
    return buildRouteMapUrl(provider, key, pickup, dropoff);
  } catch {
    return null;
  }
}
