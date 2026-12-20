/**
 * Keeps a laundry booking in progress when the customer leaves to buy a bag
 * through the normal Buy flow (product, cart, delivery, Slide to pay).
 */
import { setPayReturn } from "./taxipress-draft";

export const LAUNDRY_BOOK_PATH = "/services/laundry/book";
const DRAFT_KEY = "peebee.laundryBookingDraft";
const BUY_RETURN_KEY = "peebee.laundryReturnAfterBuy";
const LAST_LOCATION_KEY = "peebee.lastSavedLocationId";

export type LaundryBookingDraft = {
  step: "packages" | "items" | "addons" | "pickup" | "pay";
  pkgCounts: Record<string, number>;
  itemCounts: Record<string, number>;
  hasBag: boolean | null;
  tab: "wash" | "dry_clean" | "iron";
  chip: string;
  detergent: "standard" | "fragrance_free";
  notes: string;
  frequency: "one_time" | "weekly" | "biweekly";
  whenMode: "now" | "slot";
  day: string;
  slot: string | null;
  address: string;
  area: string;
  coords: { lat?: number; lng?: number };
  pickupLocationId: string | null;
  returnSame: boolean;
  returnAddress: string;
  returnArea: string;
  returnCoords: { lat?: number; lng?: number };
  returnLocationId: string | null;
};

function session(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function saveLaundryBookingDraft(draft: LaundryBookingDraft, scope: string | null): void {
  if (!scope) return;
  try {
    session()?.setItem(`${DRAFT_KEY}:${scope}`, JSON.stringify(draft));
    session()?.removeItem(DRAFT_KEY);
  } catch { /* private mode: the booking still works on one screen */ }
}

export function readLaundryBookingDraft(scope: string | null): LaundryBookingDraft | null {
  if (!scope) return null;
  try {
    const raw = session()?.getItem(`${DRAFT_KEY}:${scope}`);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<LaundryBookingDraft>;
    if (!d || typeof d !== "object") return null;
    return d as LaundryBookingDraft;
  } catch {
    return null;
  }
}

export function clearLaundryBookingDraft(scope: string | null): void {
  try {
    if (scope) session()?.removeItem(`${DRAFT_KEY}:${scope}`);
    session()?.removeItem(DRAFT_KEY);
  } catch {}
}

/** Remember to come back to the booking after a bag is paid for. */
export function markLaundryBuyReturn(): void {
  try {
    session()?.setItem(BUY_RETURN_KEY, LAUNDRY_BOOK_PATH);
  } catch {}
}

export function takeLaundryBuyReturn(): string | null {
  try {
    const path = session()?.getItem(BUY_RETURN_KEY);
    session()?.removeItem(BUY_RETURN_KEY);
    return path === LAUNDRY_BOOK_PATH ? path : null;
  } catch {
    return null;
  }
}

/** If the customer started a bag purchase from laundry booking, send checkout back there after pay. */
export function bindLaundryPayReturn(orderId: string): void {
  const path = takeLaundryBuyReturn();
  if (path) {
    setPayReturn(orderId, path);
    try { session()?.setItem("peebee.laundryBagJustBought", "1"); } catch {}
  }
}

export function takeLaundryBagJustBought(): boolean {
  try {
    const v = session()?.getItem("peebee.laundryBagJustBought");
    session()?.removeItem("peebee.laundryBagJustBought");
    return v === "1";
  } catch {
    return false;
  }
}

export function readLastSavedLocationId(): string | null {
  try {
    return localStorage.getItem(LAST_LOCATION_KEY);
  } catch {
    return null;
  }
}

export function writeLastSavedLocationId(id: string): void {
  try {
    localStorage.setItem(LAST_LOCATION_KEY, id);
  } catch {}
}
