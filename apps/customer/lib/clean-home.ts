/** Pure helpers for the Clean home: tile prices, hourly slots, and the prefill that carries choices into booking. */

export const CLEAN_BOOK = "/services/clean/book";

export type CleanCategoryId = "house" | "office" | "car" | "household";
export const CLEAN_TILES: { id: CleanCategoryId; label: string }[] = [
  { id: "house", label: "Home" },
  { id: "office", label: "Office" },
  { id: "car", label: "Car" },
  { id: "household", label: "Household" },
];

type PriceSource = { category: string; pricingMode: "fixed" | "quote"; unitPriceUgx: number; calloutFeeUgx: number };
export type TilePrice = { kind: "from"; ugx: number } | { kind: "quote" };

/** The cheapest fixed price in a category, or "Quote" when everything there is priced after inspection. null = no services. */
export function categoryPrice(services: PriceSource[], category: string): TilePrice | null {
  const list = services.filter((s) => s.category === category);
  if (list.length === 0) return null;
  const fixed = list.filter((s) => s.pricingMode === "fixed" && s.unitPriceUgx > 0).map((s) => s.unitPriceUgx);
  return fixed.length ? { kind: "from", ugx: Math.min(...fixed) } : { kind: "quote" };
}

export const groupThousands = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const tilePriceLabel = (p: TilePrice): string => (p.kind === "from" ? `From ${groupThousands(p.ugx)}` : "Quote");

// ---- when: days, clusters, hourly slots ------------------------------------

export type TimeCluster = "morning" | "afternoon" | "evening";
export const CLEAN_FIRST_HOUR = 8;
export const CLEAN_LAST_HOUR = 20; // last slot starts at 19:00, ends 20:00

export const clusterOfHour = (hour: number): TimeCluster => (hour < 12 ? "morning" : hour < 16 ? "afternoon" : "evening");

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Today and the days after it, up to the booking horizon (max 6 chips, like laundry). */
export function cleanDays(now: Date, maxAdvanceDays: number): Date[] {
  const count = Math.max(1, Math.min(6, Math.floor(maxAdvanceDays) + 1));
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });
}

export type CleanSlot = { id: string; hour: number; label: string; startsAt: Date };

/** Hourly slots for one day, 8:00 to 20:00. */
export function hourlySlots(day: string): CleanSlot[] {
  const out: CleanSlot[] = [];
  for (let h = CLEAN_FIRST_HOUR; h < CLEAN_LAST_HOUR; h++) {
    out.push({ id: `${day}T${pad(h)}:00`, hour: h, label: `${h}:00 – ${h + 1}:00`, startsAt: new Date(`${day}T${pad(h)}:00:00`) });
  }
  return out;
}

/** A slot is bookable once it is further away than the admin's minimum lead time. */
export const slotOpen = (s: { startsAt: Date }, now: Date, minLeadMinutes: number): boolean =>
  (s.startsAt.getTime() - now.getTime()) / 60_000 > minLeadMinutes;

/** "Thu 3 · 9:00" */
export function slotPillLabel(startsAt: Date): string {
  const wd = startsAt.toLocaleDateString("en-UG", { weekday: "short" });
  return `${wd} ${startsAt.getDate()} · ${startsAt.getHours()}:${pad(startsAt.getMinutes())}`;
}

// ---- carrying choices into booking ----------------------------------------

export type CleanChoice = {
  category?: CleanCategoryId | null;
  address?: string | null;
  area?: string | null;
  lat?: number | null;
  lng?: number | null;
  /** Local "YYYY-MM-DDTHH:mm" of the chosen slot; absent means now. */
  at?: string | null;
};

export function cleanBookHref(choice: CleanChoice = {}): string {
  const q = new URLSearchParams();
  if (choice.category) q.set("category", choice.category);
  if (choice.address) q.set("address", choice.address.slice(0, 200));
  if (choice.area) q.set("area", choice.area.slice(0, 120));
  if (choice.lat != null && Number.isFinite(choice.lat) && choice.lng != null && Number.isFinite(choice.lng)) {
    q.set("lat", String(choice.lat));
    q.set("lng", String(choice.lng));
  }
  if (choice.at) {
    q.set("when", "later");
    q.set("at", choice.at);
  }
  const s = q.toString();
  return s ? `${CLEAN_BOOK}?${s}` : CLEAN_BOOK;
}

export type BookPrefill = {
  category?: string;
  address?: string;
  area?: string;
  coords?: { lat: number; lng: number };
};

/** Place and category choices from the Clean home. Time and matching are read by the booking form itself. */
export function readBookPrefill(search: string): BookPrefill {
  const q = new URLSearchParams(search);
  const out: BookPrefill = {};
  const category = q.get("category");
  if (category && /^[a-z_]{2,40}$/.test(category)) out.category = category;
  const address = q.get("address")?.trim();
  if (address) out.address = address.slice(0, 200);
  const area = q.get("area")?.trim();
  if (area) out.area = area.slice(0, 120);
  const lat = Number(q.get("lat"));
  const lng = Number(q.get("lng"));
  if (q.get("lat") && q.get("lng") && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) out.coords = { lat, lng };
  return out;
}
