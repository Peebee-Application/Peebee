/**
 * Dynamic addons inside receipt emails: upsells and cross-sells, discounts and special offers.
 * Admin-configured items (Admin → Settings → Transaction receipts → Dynamic addons) plus optional smart cross-sell
 * suggestions picked from the transaction's module. Everything is off until the admin turns Dynamic addons on.
 */
import type { ReceiptStatus } from "./template.js";

export type AddonType = "upsell" | "cross_sell" | "discount" | "special_offer";
export const ADDON_TYPES: AddonType[] = ["upsell", "cross_sell", "discount", "special_offer"];

/** Module names exactly as receipts label them; "all" matches every module. */
export const RECEIPT_MODULES = [
  "Shopping", "Food", "Ride", "Delivery", "Laundry", "Wallet top-up", "Rider wallet top-up", "Services booking",
  "Rider subscription", "Rider Pro", "Store plan", "Give", "Channels", "Peebee Hire", "Peebee Learn",
] as const;

export type AddonItem = {
  id: string;
  type: AddonType;
  title: string;
  body: string;
  promoCode: string;
  ctaLabel: string;
  ctaUrl: string;
  imageUrl: string;
  module: string;
  status: ReceiptStatus | "all";
  enabled: boolean;
};

export type AddonsConfig = {
  enabled: boolean;
  upsells: boolean;
  discounts: boolean;
  specialOffers: boolean;
  /** Automatic cross-sells chosen from the module (needs Upsells & cross-sells). */
  smartSuggestions: boolean;
  /** Most addons shown in one email. */
  maxPerEmail: number;
  items: AddonItem[];
};

export const DEFAULT_ADDONS_CONFIG: AddonsConfig = {
  enabled: false,
  upsells: true,
  discounts: true,
  specialOffers: true,
  smartSuggestions: true,
  maxPerEmail: 3,
  items: [],
};

/** What a receipt renders. */
export type ReceiptAddon = { type: AddonType; title: string; body: string; promoCode?: string; ctaLabel?: string; ctaUrl?: string; imageUrl?: string };

const STATUSES = ["successful", "pending", "abandoned", "unsuccessful"];
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function normalizeAddonsConfig(raw: unknown): AddonsConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const bool = (k: keyof AddonsConfig) => (typeof src[k] === "boolean" ? (src[k] as boolean) : (DEFAULT_ADDONS_CONFIG[k] as boolean));
  const max = Math.round(Number(src.maxPerEmail));
  const items = (Array.isArray(src.items) ? src.items : []).slice(0, 30).flatMap((it, i): AddonItem[] => {
    if (!it || typeof it !== "object") return [];
    const o = it as Record<string, unknown>;
    const type = ADDON_TYPES.includes(o.type as AddonType) ? (o.type as AddonType) : null;
    const title = s(o.title, 80);
    if (!type || !title) return [];
    const status = STATUSES.includes(String(o.status)) ? (o.status as ReceiptStatus) : "all";
    const module = s(o.module, 40) || "all";
    return [{
      id: s(o.id, 40) || `addon_${i + 1}`, type, title, body: s(o.body, 300), promoCode: s(o.promoCode, 40).toUpperCase(),
      ctaLabel: s(o.ctaLabel, 40), ctaUrl: s(o.ctaUrl, 500), imageUrl: s(o.imageUrl, 500), module, status,
      enabled: typeof o.enabled === "boolean" ? o.enabled : true,
    }];
  });
  return {
    enabled: bool("enabled"), upsells: bool("upsells"), discounts: bool("discounts"), specialOffers: bool("specialOffers"),
    smartSuggestions: bool("smartSuggestions"), maxPerEmail: Number.isFinite(max) ? Math.min(6, Math.max(1, max)) : DEFAULT_ADDONS_CONFIG.maxPerEmail, items,
  };
}

export function addonTypeOn(config: AddonsConfig, type: AddonType): boolean {
  if (!config.enabled) return false;
  if (type === "upsell" || type === "cross_sell") return config.upsells;
  if (type === "discount") return config.discounts;
  return config.specialOffers;
}

/** Built-in cross-sells: after one service, suggest the next most useful one. Links stay on peebee.online. */
const SMART: Record<string, ReceiptAddon[]> = {
  Ride: [{ type: "cross_sell", title: "Hungry after the trip?", body: "Order from restaurants near you and track it to your door.", ctaLabel: "Order food", ctaUrl: "/food" }],
  Food: [{ type: "cross_sell", title: "Need groceries too?", body: "Shop your everyday essentials and get them delivered.", ctaLabel: "Shop now", ctaUrl: "/shop" }],
  Shopping: [{ type: "cross_sell", title: "Send a parcel today", body: "Peebee riders pick up and deliver across town.", ctaLabel: "Send a parcel", ctaUrl: "/" }],
  Delivery: [{ type: "cross_sell", title: "Going somewhere?", body: "Book a boda or car ride in a couple of taps.", ctaLabel: "Book a ride", ctaUrl: "/" }],
  Laundry: [{ type: "upsell", title: "Make laundry a habit", body: "Schedule a regular wash & fold pickup and never think about it again.", ctaLabel: "Schedule pickup", ctaUrl: "/" }],
  "Wallet top-up": [{ type: "cross_sell", title: "Your wallet is ready", body: "Pay for rides, food and shopping in one tap with your Peebee wallet.", ctaLabel: "Open Peebee", ctaUrl: "/" }],
  "Peebee Learn": [{ type: "upsell", title: "Keep learning", body: "Explore more courses picked for you on Peebee Learn.", ctaLabel: "Browse courses", ctaUrl: "/learn" }],
  "Services booking": [{ type: "cross_sell", title: "Need a ride to your appointment?", body: "Book a boda or car ride and arrive on time.", ctaLabel: "Book a ride", ctaUrl: "/" }],
  Give: [{ type: "cross_sell", title: "Share the cause", body: "Every share helps the campaign reach its goal sooner.", ctaLabel: "Open Peebee", ctaUrl: "/" }],
};
const SMART_DEFAULT: ReceiptAddon[] = [{ type: "cross_sell", title: "More from Peebee", body: "Shopping, food, rides and deliveries for Uganda, all in one app.", ctaLabel: "Open Peebee", ctaUrl: "/" }];

/** The addons a receipt for this module and status should show, in admin order, capped at maxPerEmail. */
export function resolveAddons(config: AddonsConfig, context: { module: string; status: ReceiptStatus }): ReceiptAddon[] {
  if (!config.enabled) return [];
  const mod = context.module.toLowerCase();
  const picked: ReceiptAddon[] = config.items
    .filter((it) => it.enabled && addonTypeOn(config, it.type))
    .filter((it) => it.module === "all" || it.module.toLowerCase() === mod)
    .filter((it) => it.status === "all" || it.status === context.status)
    .map((it) => ({
      type: it.type, title: it.title, body: it.body,
      ...(it.promoCode ? { promoCode: it.promoCode } : {}),
      ...(it.ctaLabel && it.ctaUrl ? { ctaLabel: it.ctaLabel, ctaUrl: it.ctaUrl } : {}),
      ...(it.imageUrl ? { imageUrl: it.imageUrl } : {}),
    }));
  if (config.upsells && config.smartSuggestions && context.status === "successful" && picked.length < config.maxPerEmail) {
    for (const suggestion of SMART[context.module] ?? SMART_DEFAULT) {
      if (!picked.some((p) => p.title === suggestion.title)) picked.push(suggestion);
    }
  }
  return picked.slice(0, config.maxPerEmail);
}
