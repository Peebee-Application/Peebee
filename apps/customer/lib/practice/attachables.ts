import {
  attachmentCategory, attachmentCtaLabel, clampAttachmentMax, DEFAULT_STREAM_ATTACHMENT_RULES, normaliseAttachmentRefs,
  type AttachedItem, type AttachmentItemType, type StreamAttachmentRules,
} from "@peebee/shared";
import { demoFoodMenu, demoFoodPhotoPath } from "@peebee/shared/demo-food";
import { PRACTICE_ENTEBBE_PRODUCTS, PRACTICE_ENTEBBE_STORES, PRACTICE_FOOD_RESTAURANTS } from "@peebee/shared/practice-entebbe";
import { DEMO_LISTINGS } from "../../components/clarion/clarion-practice-data";

const money = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;
const compact = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : String(n);

/** Practice sellers that count as the creator's own when the admin limits creators to their own items. */
const OWN_STORE = "pe_sunrise_bakers";
const OWN_RESTAURANT = "demo-food-sharon-cooks";

type Entry = AttachedItem & { own: boolean; private?: boolean };

function entry(itemType: AttachmentItemType, itemId: string, title: string, imageUrl: string | null, subtitle: string, kindLabel: string, targetUrl: string, own = false, priv = false): Entry {
  return { itemType, itemId, category: attachmentCategory(itemType), title, imageUrl, subtitle, kindLabel, ctaLabel: "", targetUrl, own, ...(priv ? { private: true } : {}) };
}

const menuItems = (id: string) => {
  const menu = demoFoodMenu(id);
  return menu ? [...menu.categories.flatMap((c) => c.items), ...menu.uncategorizedItems].sort((a, b) => a.sort_order - b.sort_order) : [];
};

let catalogue: Entry[] | null = null;
function all(): Entry[] {
  if (catalogue) return catalogue;
  const products = PRACTICE_ENTEBBE_STORES.filter((s) => s.category !== "pharmacy").flatMap((s) =>
    (PRACTICE_ENTEBBE_PRODUCTS[s.id] ?? []).slice(0, 3).map((p) => entry("product", p.id, p.title, p.image_url ?? null, money(p.price), s.name, `/product/${p.id}`, s.id === OWN_STORE)));
  const dishes = PRACTICE_FOOD_RESTAURANTS.slice(0, 6).flatMap((r) =>
    menuItems(r.id).slice(0, 3).map((d) => entry("dish", d.id, d.name, demoFoodPhotoPath(d.id) ?? null, money(d.price), `Eat · ${r.name}`, `/restaurants/${r.id}/items/${d.id}`, r.id === OWN_RESTAURANT)));
  const services = [
    entry("service", "practice-svc-clean", "Home deep clean", "/home-screensaver/clean.webp", "UGX 60,000 / visit", "Clean", "/services/clean"),
    entry("service", "practice-svc-fix", "Fix a leaking tap", "/home-screensaver/fix.webp", "UGX 25,000 / job", "Fix", "/services/fix"),
    entry("service", "practice-svc-laundry", "Wash and fold, one bag", "/laundry/single-load.webp", "UGX 15,000 / bag", "Laundry", "/services/laundry"),
  ];
  const kind = { campaigns: "campaign", projects: "project", petitions: "petition", groups: "group" } as const;
  const clarion = DEMO_LISTINGS.filter((l) => !l.id.startsWith("demo-created-")).map((l) => {
    const type = kind[l.section as keyof typeof kind];
    const subtitle = type === "petition" ? `${compact(l.supporters)} of ${compact(l.target ?? l.supporters)} signed`
      : type === "group" ? `${l.supporters} members`
      : `${money(l.raised ?? 0)} raised`;
    return entry(type, l.id, l.title, l.image, subtitle, `Clarion · ${type[0]!.toUpperCase()}${type.slice(1)}`, `/clarion/${l.section}?open=${l.id}`);
  });
  const circle = entry("circle", "practice-circle-katabi", "Katabi Neighbours Circle", "/clarion/circle-katabi.webp", "5 members", "Clarion · Circle", "/clarion/circles", false, true);
  catalogue = [...products, ...dishes, ...services, ...clarion, circle];
  return catalogue;
}

/** The admin's rules, cleaned the way the API cleans them. */
export function practiceRules(input: Partial<StreamAttachmentRules> | undefined): StreamAttachmentRules {
  const r = { ...DEFAULT_STREAM_ATTACHMENT_RULES, ...input };
  return { maxStreamAttachments: clampAttachmentMax(r.maxStreamAttachments), productCtaLabel: r.productCtaLabel === "add_to_cart" ? "add_to_cart" : "buy", attachableSellerScope: r.attachableSellerScope === "own" ? "own" : "any", allowPrivateCircles: r.allowPrivateCircles === true };
}

const allowed = (e: Entry, rules: StreamAttachmentRules) =>
  (!e.private || rules.allowPrivateCircles) && (rules.attachableSellerScope === "any" || (e.itemType !== "product" && e.itemType !== "dish") || e.own);

const view = ({ own: _own, private: _p, ...item }: Entry, rules: StreamAttachmentRules): AttachedItem => ({ ...item, ctaLabel: attachmentCtaLabel(item.itemType, rules) });

/** What the creator's picker lists, filtered by search and tab, under the admin's rules. */
export function searchPracticeAttachables(rules: StreamAttachmentRules, q: string, category: string | null) {
  const term = q.trim().toLowerCase();
  const items = all().filter((e) => allowed(e, rules)
    && (!category || category === "all" || e.category === category)
    && (!term || `${e.title} ${e.kindLabel}`.toLowerCase().includes(term)));
  // "All" mixes the kinds so every type shows near the top.
  const ordered = !category || category === "all" ? interleave(items) : items;
  return { items: ordered.slice(0, 40).map((e) => view(e, rules)), rules };
}

function interleave(items: Entry[]): Entry[] {
  const groups = new Map<string, Entry[]>();
  for (const e of items) groups.set(e.itemType, [...(groups.get(e.itemType) ?? []), e]);
  const out: Entry[] = [];
  for (let i = 0; out.length < items.length; i++) for (const list of groups.values()) if (list[i]) out.push(list[i]!);
  return out;
}

export type PracticeAttachResult = { items: AttachedItem[] } | { error: string; message: string; max?: number };

/** Saves a creator's choice under the same rules the API enforces. */
export function resolvePracticeAttachments(input: unknown, rules: StreamAttachmentRules): PracticeAttachResult {
  const refs = normaliseAttachmentRefs(input);
  if (refs.length > rules.maxStreamAttachments) return { error: "too_many_attachments", message: `You can attach up to ${rules.maxStreamAttachments}.`, max: rules.maxStreamAttachments };
  const items: AttachedItem[] = [];
  for (const ref of refs) {
    const found = all().find((e) => e.itemType === ref.type && e.itemId === ref.id);
    if (!found) return { error: "attachment_not_found", message: "That item is no longer available." };
    if (found.private && !rules.allowPrivateCircles) return { error: "private_circles_off", message: "Private circles can't be attached." };
    if (!allowed(found, rules)) return { error: "attachment_not_allowed", message: "You can only attach your own items." };
    items.push(view(found, rules));
  }
  return { items };
}

/** Items already on the demo live stream and video, by reference. */
export function practiceAttachedItems(refs: Array<[AttachmentItemType, string]>, rules: StreamAttachmentRules): AttachedItem[] {
  return refs.flatMap(([type, id]) => {
    const found = all().find((e) => e.itemType === type && e.itemId === id);
    return found ? [view(found, rules)] : [];
  }).slice(0, rules.maxStreamAttachments);
}
