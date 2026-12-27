import {
  attachmentCtaLabel,
  clampAttachmentMax,
  normaliseAttachmentRefs,
  type AttachedItem,
  type AttachmentCategory,
  type AttachmentItemType,
  type AttachmentRef,
  type ChannelsConfig,
  type StreamAttachmentRules,
} from "@peebee/shared";
import { db, executeBatch } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { absUrl, ChannelsError, requireChannels, type Row } from "./common.js";
import { getPost } from "./posts.js";
import { getLive } from "./live.js";
import { getChannelsConfig, saveChannelsConfig } from "./settings.js";

/**
 * Attach to stream. A creator pins items to an uploaded video or a live stream (a live stream is a post, so one
 * ordered list per post covers both). Every rule comes from the Admin's Channels settings: how many items, what the
 * product button says, whose products and dishes may be attached, and whether private Clarion circles are allowed.
 *
 * Products (Buy), dishes (Eat), services (Clean, Fix, Laundry) and Clarion campaigns (causes) resolve from their own
 * tables. Clarion projects, petitions and groups have no tables on the server yet, and circles are savings groups
 * with no public page, so those types are refused here until they do (practice mode has demo items for each).
 */

export const ATTACHMENTS_TABLE = "post_attachments";

export function attachmentRules(cfg: ChannelsConfig): StreamAttachmentRules {
  const a = cfg.attachments;
  return { ...a, maxStreamAttachments: clampAttachmentMax(a.maxStreamAttachments) };
}

const money = (n: unknown) => `UGX ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;

type Resolved = Omit<AttachedItem, "ctaLabel"> & { ownerIds: string[] };

/** Stores and restaurants this person runs, for the "only their own" rule. */
async function ownSellers(userId: string): Promise<{ stores: Set<string>; restaurants: Set<string> }> {
  const stores = new Set<string>();
  const restaurants = new Set<string>();
  try {
    for (const r of (await db.execute({ sql: "SELECT s.id FROM stores s JOIN merchant_members m ON m.merchant_id = s.merchant_id WHERE m.user_id = ? AND m.status = 'active' AND m.role IN ('owner', 'manager')", args: [userId] })).rows as Row[]) stores.add(String(r.id));
  } catch { /* stores not set up */ }
  try {
    for (const r of (await db.execute({ sql: "SELECT id FROM restaurants WHERE owner_id = ?", args: [userId] })).rows as Row[]) restaurants.add(String(r.id));
  } catch { /* restaurants not set up */ }
  return { stores, restaurants };
}

const like = (q: string) => `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;

async function productRows(env: string, where: string, args: string[], limit: number): Promise<Row[]> {
  if (!(await hasTable("store_products"))) return [];
  return (await db.execute({
    sql: `SELECT p.id, p.title, p.price, p.image_url, p.store_id, s.name AS store_name FROM store_products p JOIN stores s ON s.id = p.store_id
          WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ? ${where} ORDER BY p.sort_order, p.title LIMIT ${limit}`,
    args: [env, ...args],
  })).rows as Row[];
}

async function dishRows(env: string, where: string, args: string[], limit: number): Promise<Row[]> {
  if (!(await hasTable("menu_items"))) return [];
  return (await db.execute({
    sql: `SELECT m.id, m.name, m.price, m.restaurant_id, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id
          WHERE m.available = 1 AND r.status = 'active' AND r.environment = ? ${where} ORDER BY m.sort_order, m.name LIMIT ${limit}`,
    args: [env, ...args],
  })).rows as Row[];
}

async function serviceRows(where: string, args: string[], limit: number): Promise<Row[]> {
  if (!(await hasTable("work_services"))) return [];
  return (await db.execute({ sql: `SELECT id, type, name, pricing_mode, unit_price_ugx, unit_label FROM work_services WHERE active = 1 ${where} ORDER BY sort_order, name LIMIT ${limit}`, args })).rows as Row[];
}

async function campaignRows(env: string, where: string, args: string[], limit: number): Promise<Row[]> {
  if (!(await hasTable("causes"))) return [];
  return (await db.execute({ sql: `SELECT id, slug, title, cover_url, raised_ugx, goal_ugx FROM causes WHERE status = 'live' AND environment = ? ${where} ORDER BY published_at DESC LIMIT ${limit}`, args: [env, ...args] })).rows as Row[];
}

const SERVICE_HOME: Record<string, string> = { clean: "/services/clean", fix: "/services/fix", laundry: "/services/laundry" };

function fromProduct(r: Row, origin: string): Resolved {
  return { itemType: "product", itemId: String(r.id), category: "products", title: String(r.title), imageUrl: absUrl(origin, r.image_url), subtitle: money(r.price), kindLabel: String(r.store_name ?? "Buy"), targetUrl: `/product/${encodeURIComponent(String(r.id))}`, ownerIds: [String(r.store_id)] };
}
function fromDish(r: Row): Resolved {
  return { itemType: "dish", itemId: String(r.id), category: "food", title: String(r.name), imageUrl: null, subtitle: money(r.price), kindLabel: `Eat · ${String(r.restaurant_name ?? "")}`.trim(), targetUrl: `/restaurants/${encodeURIComponent(String(r.restaurant_id))}/items/${encodeURIComponent(String(r.id))}`, ownerIds: [String(r.restaurant_id)] };
}
function fromService(r: Row): Resolved {
  const type = String(r.type);
  const label = type === "fix" ? "Fix" : type === "laundry" ? "Laundry" : "Clean";
  const subtitle = r.pricing_mode === "quote" ? "Quote on booking" : `${money(r.unit_price_ugx)} / ${String(r.unit_label || "job")}`;
  return { itemType: "service", itemId: String(r.id), category: "services", title: String(r.name), imageUrl: null, subtitle, kindLabel: label, targetUrl: SERVICE_HOME[type] ?? "/services", ownerIds: [] };
}
function fromCampaign(r: Row, origin: string): Resolved {
  return { itemType: "campaign", itemId: String(r.id), category: "clarion", title: String(r.title), imageUrl: absUrl(origin, r.cover_url), subtitle: `${money(r.raised_ugx)} raised`, kindLabel: "Clarion · Campaign", targetUrl: `/give/${encodeURIComponent(String(r.slug))}`, ownerIds: [] };
}

const finish = (r: Resolved, rules: StreamAttachmentRules): AttachedItem => {
  const { ownerIds: _owners, ...item } = r;
  return { ...item, ctaLabel: attachmentCtaLabel(r.itemType, rules) };
};

/** The picker's list: what this creator may attach, filtered by search and category. */
export async function searchAttachables(user: { sub: string }, origin: string, input: { q?: string; category?: string }) {
  const cfg = await requireChannels();
  const rules = attachmentRules(cfg);
  const env = await getPlatformEnvironment();
  const q = (input.q ?? "").trim().slice(0, 60);
  const cat = (["products", "food", "services", "clarion"] as const).find((c) => c === input.category) ?? null;
  const want = (c: AttachmentCategory) => !cat || cat === c;
  const per = cat ? 30 : 8;
  const own = rules.attachableSellerScope === "own" ? await ownSellers(user.sub) : null;
  const items: Resolved[] = [];

  if (want("products")) {
    let where = q ? "AND p.title LIKE ? ESCAPE '\\'" : "";
    const args: string[] = q ? [like(q)] : [];
    if (own) {
      if (!own.stores.size) where += " AND 0";
      else { where += ` AND p.store_id IN (${[...own.stores].map(() => "?").join(",")})`; args.push(...own.stores); }
    }
    items.push(...(await productRows(env, where, args, per)).map((r) => fromProduct(r, origin)));
  }
  if (want("food")) {
    let where = q ? "AND m.name LIKE ? ESCAPE '\\'" : "";
    const args: string[] = q ? [like(q)] : [];
    if (own) {
      if (!own.restaurants.size) where += " AND 0";
      else { where += ` AND m.restaurant_id IN (${[...own.restaurants].map(() => "?").join(",")})`; args.push(...own.restaurants); }
    }
    items.push(...(await dishRows(env, where, args, per)).map(fromDish));
  }
  if (want("services")) items.push(...(await serviceRows(q ? "AND name LIKE ? ESCAPE '\\'" : "", q ? [like(q)] : [], per)).map(fromService));
  if (want("clarion")) items.push(...(await campaignRows(env, q ? "AND title LIKE ? ESCAPE '\\'" : "", q ? [like(q)] : [], per)).map((r) => fromCampaign(r, origin)));

  return { items: items.map((r) => finish(r, rules)), rules };
}

/** Looks one item up and checks it may be attached under the current rules. */
async function resolveForAttach(ref: AttachmentRef, rules: StreamAttachmentRules, env: string, origin: string, own: Awaited<ReturnType<typeof ownSellers>> | null): Promise<Resolved> {
  const missing = () => new ChannelsError("attachment_not_found", "One of those items is no longer available.", 404);
  switch (ref.type) {
    case "product": {
      const r = (await productRows(env, "AND p.id = ?", [ref.id], 1))[0];
      if (!r) throw missing();
      if (own && !own.stores.has(String(r.store_id))) throw new ChannelsError("attachment_not_yours", "You can only attach your own products.", 403);
      return fromProduct(r, origin);
    }
    case "dish": {
      const r = (await dishRows(env, "AND m.id = ?", [ref.id], 1))[0];
      if (!r) throw missing();
      if (own && !own.restaurants.has(String(r.restaurant_id))) throw new ChannelsError("attachment_not_yours", "You can only attach your own dishes.", 403);
      return fromDish(r);
    }
    case "service": {
      const r = (await serviceRows("AND id = ?", [ref.id], 1))[0];
      if (!r) throw missing();
      return fromService(r);
    }
    case "campaign": {
      const r = (await campaignRows(env, "AND id = ?", [ref.id], 1))[0];
      if (!r) throw missing();
      return fromCampaign(r, origin);
    }
    case "circle":
      if (!rules.allowPrivateCircles) throw new ChannelsError("private_circles_off", "Private circles cannot be attached.", 403);
      throw new ChannelsError("attachment_unsupported", "That kind of item cannot be attached yet.", 422);
    default:
      throw new ChannelsError("attachment_unsupported", "That kind of item cannot be attached yet.", 422);
  }
}

async function tableReady(): Promise<void> {
  if (!(await hasTable(ATTACHMENTS_TABLE))) throw new ChannelsError("attachments_unavailable", "Attaching items is not available yet.", 503);
}

/** Replaces a post's attached items (an empty list clears them). Only the post's author may change them. */
export async function setPostAttachments(user: { sub: string }, postId: string, rawItems: unknown, origin: string): Promise<AttachedItem[]> {
  const cfg = await requireChannels();
  await tableReady();
  const post = await getPost(postId);
  if (!post || post.status === "removed") throw new ChannelsError("not_found", "That post was not found.", 404);
  if (post.author_id !== user.sub) throw new ChannelsError("forbidden", "Only the person who posted it can change what is attached.", 403);
  return writeAttachments(user, postId, rawItems, cfg, origin);
}

/** The host changes what is attached to their stream, before or during the live. */
export async function setLiveAttachments(user: { sub: string }, liveId: string, rawItems: unknown, origin: string): Promise<AttachedItem[]> {
  const cfg = await requireChannels();
  await tableReady();
  const live = await getLive(liveId);
  if (!live) throw new ChannelsError("not_found", "That stream was not found.", 404);
  if (live.host_id !== user.sub) throw new ChannelsError("forbidden", "Only the host can change what is attached.", 403);
  if (live.status === "ended") throw new ChannelsError("live_ended", "This stream has ended.", 409);
  return writeAttachments(user, String(live.post_id), rawItems, cfg, origin);
}

async function writeAttachments(user: { sub: string }, postId: string, rawItems: unknown, cfg: ChannelsConfig, origin: string): Promise<AttachedItem[]> {
  const rules = attachmentRules(cfg);
  const refs = normaliseAttachmentRefs(rawItems);
  if (Array.isArray(rawItems) && rawItems.length !== refs.length) throw new ChannelsError("invalid_attachments", "Check the items and try again.", 400);
  if (refs.length > rules.maxStreamAttachments) {
    throw new ChannelsError("too_many_attachments", `You can attach up to ${rules.maxStreamAttachments} ${rules.maxStreamAttachments === 1 ? "item" : "items"}.`, 422, { max: rules.maxStreamAttachments });
  }
  const env = await getPlatformEnvironment();
  const own = rules.attachableSellerScope === "own" ? await ownSellers(user.sub) : null;
  const resolved: Resolved[] = [];
  for (const ref of refs) resolved.push(await resolveForAttach(ref, rules, env, origin, own));
  await executeBatch([
    { sql: `DELETE FROM ${ATTACHMENTS_TABLE} WHERE post_id = ?`, args: [postId] },
    ...refs.map((r, i) => ({ sql: `INSERT INTO ${ATTACHMENTS_TABLE} (post_id, position, item_type, item_id, attached_by) VALUES (?, ?, ?, ?, ?)`, args: [postId, i, r.type, r.id, user.sub] })),
  ]);
  return resolved.map((r) => finish(r, rules));
}

/**
 * The attached items of many posts at once, for the feed and the live poll. Items that went away (sold, closed,
 * hidden) are left out rather than shown broken, and the list never runs past the admin's current maximum.
 */
export async function loadAttachments(postIds: string[], origin: string, cfg: ChannelsConfig): Promise<Map<string, AttachedItem[]>> {
  const out = new Map<string, AttachedItem[]>();
  if (!postIds.length || !(await hasTable(ATTACHMENTS_TABLE))) return out;
  const rules = attachmentRules(cfg);
  const marks = postIds.map(() => "?").join(",");
  const rows = (await db.execute({ sql: `SELECT post_id, position, item_type, item_id, cta_label FROM ${ATTACHMENTS_TABLE} WHERE post_id IN (${marks}) ORDER BY post_id, position`, args: postIds })).rows as Row[];
  if (!rows.length) return out;
  const env = await getPlatformEnvironment();
  const byType = new Map<AttachmentItemType, Set<string>>();
  for (const r of rows) {
    const t = String(r.item_type) as AttachmentItemType;
    if (!byType.has(t)) byType.set(t, new Set());
    byType.get(t)!.add(String(r.item_id));
  }
  const found = new Map<string, Resolved>();
  const ids = (t: AttachmentItemType) => [...(byType.get(t) ?? [])];
  const inList = (col: string, list: string[]) => `AND ${col} IN (${list.map(() => "?").join(",")})`;
  if (ids("product").length) for (const r of await productRows(env, inList("p.id", ids("product")), ids("product"), Math.max(100, ids("product").length))) found.set(`product:${r.id}`, fromProduct(r, origin));
  if (ids("dish").length) for (const r of await dishRows(env, inList("m.id", ids("dish")), ids("dish"), Math.max(100, ids("dish").length))) found.set(`dish:${r.id}`, fromDish(r));
  if (ids("service").length) for (const r of await serviceRows(inList("id", ids("service")), ids("service"), Math.max(100, ids("service").length))) found.set(`service:${r.id}`, fromService(r));
  if (ids("campaign").length) for (const r of await campaignRows(env, inList("id", ids("campaign")), ids("campaign"), Math.max(100, ids("campaign").length))) found.set(`campaign:${r.id}`, fromCampaign(r, origin));
  for (const r of rows) {
    const item = found.get(`${r.item_type}:${r.item_id}`);
    if (!item) continue;
    const list = out.get(String(r.post_id)) ?? [];
    if (list.length >= rules.maxStreamAttachments) continue;
    const view = finish(item, rules);
    list.push(r.cta_label ? { ...view, ctaLabel: String(r.cta_label) } : view);
    out.set(String(r.post_id), list);
  }
  return out;
}

export async function readAttachmentRules(): Promise<StreamAttachmentRules> {
  return attachmentRules(await getChannelsConfig());
}

export async function saveAttachmentRules(patch: Partial<StreamAttachmentRules>): Promise<{ before: StreamAttachmentRules; after: StreamAttachmentRules }> {
  const { before, after } = await saveChannelsConfig({ attachments: patch });
  return { before: attachmentRules(before), after: attachmentRules(after) };
}

