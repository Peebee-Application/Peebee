/**
 * Attach to stream: the items a creator pins to a live stream or an uploaded video, and the button a viewer
 * taps for each. One list of item types for the API, the creator's picker and the viewer card, so the
 * button always matches the item (Buy, Order, Book, Give, Sign, Join).
 */
import type { ChannelsConfig } from "./channels-config.js";

export const ATTACHMENT_ITEM_TYPES = ["product", "dish", "service", "campaign", "project", "petition", "group", "circle"] as const;
export type AttachmentItemType = (typeof ATTACHMENT_ITEM_TYPES)[number];

export const ATTACHMENT_CATEGORIES = ["products", "food", "services", "clarion"] as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

export const ATTACHMENT_CATEGORY_LABELS: Record<AttachmentCategory | "all", string> = { all: "All", products: "Products", food: "Food", services: "Services", clarion: "Clarion" };

/** What the admin decides about attachments (a slice of the Channels config). */
export type StreamAttachmentRules = ChannelsConfig["attachments"];

export const DEFAULT_STREAM_ATTACHMENT_RULES: StreamAttachmentRules = { maxStreamAttachments: 2, productCtaLabel: "buy", attachableSellerScope: "any", allowPrivateCircles: false };

/** A resolved item, as the picker lists it and as a viewer sees it on a stream. */
export type AttachedItem = {
  itemType: AttachmentItemType;
  itemId: string;
  category: AttachmentCategory;
  title: string;
  imageUrl: string | null;
  /** Price, raised amount, signatures or members. */
  subtitle: string;
  /** Short kind label for the picker row, e.g. "Buy", "Eat · Amina Cooks", "Clarion · Petition". */
  kindLabel: string;
  ctaLabel: string;
  targetUrl: string;
};

export type AttachmentRef = { type: AttachmentItemType; id: string };

export function isAttachmentItemType(v: unknown): v is AttachmentItemType {
  return typeof v === "string" && (ATTACHMENT_ITEM_TYPES as readonly string[]).includes(v);
}

export function attachmentCategory(type: AttachmentItemType): AttachmentCategory {
  if (type === "product") return "products";
  if (type === "dish") return "food";
  if (type === "service") return "services";
  return "clarion";
}

/** The button for an item type, following the admin's product label choice. */
export function attachmentCtaLabel(type: AttachmentItemType, rules: Pick<StreamAttachmentRules, "productCtaLabel"> = DEFAULT_STREAM_ATTACHMENT_RULES): string {
  switch (type) {
    case "product": return rules.productCtaLabel === "add_to_cart" ? "Add to cart" : "Buy";
    case "dish": return "Order";
    case "service": return "Book";
    case "campaign":
    case "project": return "Give";
    case "petition": return "Sign";
    case "group":
    case "circle": return "Join";
  }
}

export function clampAttachmentMax(n: unknown): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : DEFAULT_STREAM_ATTACHMENT_RULES.maxStreamAttachments;
  return Math.max(1, Math.min(10, v));
}

/** Cleans a submitted list: known types, non-empty ids, no repeats, original order kept. */
export function normaliseAttachmentRefs(input: unknown): AttachmentRef[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: AttachmentRef[] = [];
  for (const raw of input) {
    const r = raw as { type?: unknown; id?: unknown; itemType?: unknown; itemId?: unknown };
    const type = r?.type ?? r?.itemType;
    const id = r?.id ?? r?.itemId;
    if (!isAttachmentItemType(type) || typeof id !== "string" || !id.trim() || id.length > 120) continue;
    const key = `${type}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type, id: id.trim() });
  }
  return out;
}
