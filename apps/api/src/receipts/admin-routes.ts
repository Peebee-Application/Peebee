import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { emailIsReady, sendHtmlEmail } from "../lib/email-gateway.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { ADDON_TYPES, RECEIPT_MODULES, resolveAddons } from "./addons.js";
import { DEFAULT_RECEIPT_CONFIG, getReceiptConfig, saveReceiptConfig, type ReceiptConfig } from "./config.js";
import { RECEIPT_SOURCE_TYPES, receiptLog } from "./dispatcher.js";
import { RECEIPT_STATUSES, renderReceipt, type ReceiptImage, type ReceiptLine, type ReceiptRoute, type ReceiptStatus } from "./template.js";
import { absoluteImageUrl, routeMapUrl, signedImageUrl } from "./visuals.js";

/** Admin → Settings → Transaction receipts. Money-adjacent, so it needs the payments permission and is activity-logged. */
export const receiptsAdminRoutes = new Hono();
receiptsAdminRoutes.use("/admin/receipts", requireAuth, requireRole("admin"), requirePermission("payments.manage"));
receiptsAdminRoutes.use("/admin/receipts/*", requireAuth, requireRole("admin"), requirePermission("payments.manage"));

/** "jane@example.com" → "ja***@example.com". The log is for checking delivery, not for reading addresses. */
export function maskEmail(email: unknown): string | null {
  if (!email) return null;
  const [user, domain] = String(email).split("@");
  if (!domain) return "***";
  return `${user.slice(0, 2)}***@${domain}`;
}

/** Modules the test tool can preview. */
export const TEST_MODULES = ["Shopping", "Food", "Ride", "Peebee Learn", "Services booking", "Give", "Channels", "Wallet top-up"] as const;

async function overview() {
  const [config, ready, emailReady, log] = await Promise.all([getReceiptConfig(), hasTable("transaction_receipts"), emailIsReady(), receiptLog(30)]);
  return {
    config,
    defaults: DEFAULT_RECEIPT_CONFIG,
    ready,
    emailReady,
    migration: "0193_transaction_receipts.sql",
    sources: RECEIPT_SOURCE_TYPES,
    modules: RECEIPT_MODULES,
    testModules: TEST_MODULES,
    recent: log.recent.map((r) => ({
      sourceType: String(r.source_type), sourceId: String(r.source_id), status: String(r.status), email: maskEmail(r.email),
      amount: Number(r.amount ?? 0), module: r.module ? String(r.module) : null, reference: r.reference ? String(r.reference) : null,
      outcome: String(r.outcome), error: r.error ? String(r.error) : null, createdAt: String(r.created_at),
    })),
    counts: log.counts.map((r) => ({ status: String(r.status), outcome: String(r.outcome), count: Number(r.n ?? 0) })),
  };
}

receiptsAdminRoutes.get("/admin/receipts", async (c) => c.json(await overview()));

const httpsOrPath = z.string().trim().max(500).refine((v) => v === "" || v.startsWith("/") || /^https?:\/\//i.test(v), "Use an https:// link or a /path on peebee.online");
const addonItemSchema = z.object({
  id: z.string().trim().max(40).optional(),
  type: z.enum(ADDON_TYPES as [string, ...string[]]),
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().max(300).default(""),
  promoCode: z.string().trim().max(40).default(""),
  ctaLabel: z.string().trim().max(40).default(""),
  ctaUrl: httpsOrPath.default(""),
  imageUrl: httpsOrPath.default(""),
  module: z.string().trim().max(40).default("all"),
  status: z.enum(["all", ...RECEIPT_STATUSES] as [string, ...string[]]).default("all"),
  enabled: z.boolean().default(true),
});

const configSchema = z.object({
  enabled: z.boolean().optional(),
  successful: z.boolean().optional(),
  pending: z.boolean().optional(),
  abandoned: z.boolean().optional(),
  unsuccessful: z.boolean().optional(),
  pendingAfterMinutes: z.number().int().min(1).max(1440).optional(),
  abandonAfterMinutes: z.number().int().min(2).max(10080).optional(),
  lookbackHours: z.number().int().min(1).max(72).optional(),
  includeSandbox: z.boolean().optional(),
  images: z.boolean().optional(),
  routeMap: z.boolean().optional(),
  addons: z.object({
    enabled: z.boolean().optional(),
    upsells: z.boolean().optional(),
    discounts: z.boolean().optional(),
    specialOffers: z.boolean().optional(),
    smartSuggestions: z.boolean().optional(),
    maxPerEmail: z.number().int().min(1).max(6).optional(),
    items: z.array(addonItemSchema).max(30).optional(),
  }).strict().optional(),
}).strict();

const onOff = (b: boolean) => (b ? "on" : "off");

receiptsAdminRoutes.put("/admin/receipts/config", async (c) => {
  const parsed = configSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request", message: "Check the receipt settings and try again.", issues: parsed.error.issues }, 400);
  const before = await getReceiptConfig();
  const after = await saveReceiptConfig(parsed.data as Parameters<typeof saveReceiptConfig>[0]);
  await logActivity({
    actor: c.get("user"), action: "settings.transaction_receipts",
    summary: `Transaction receipts ${onOff(after.enabled)} (successful ${onOff(after.successful)}, pending ${onOff(after.pending)}, abandoned ${onOff(after.abandoned)}, unsuccessful ${onOff(after.unsuccessful)}; dynamic addons ${onOff(after.addons.enabled)}, ${after.addons.items.length} configured)`,
    ip: clientIp(c), entityType: "setting", entityId: "transaction_receipts", before, after,
  }).catch(() => undefined);
  return c.json(await overview());
});

type Sample = { module: string; title: string; amount: number; method: string; lines: ReceiptLine[]; hero?: ReceiptImage | null; route?: ReceiptRoute | null };

const tryRow = async (sql: string) => {
  try { return (await db.execute(sql)).rows[0] as Record<string, unknown> | undefined; } catch { return undefined; }
};

/** A realistic preview: real pictures from the catalogue when there are any, so the owner sees what customers will see. */
export async function sampleFor(module: string, config: ReceiptConfig): Promise<Sample> {
  const images = config.images;
  if (module === "Ride") {
    const pickup = { lat: 0.3136, lng: 32.5811 };
    const dropoff = { lat: 0.3476, lng: 32.6177 };
    return { module, title: "Boda ride", amount: 8500, method: "Peebee wallet", lines: [],
      route: { pickup: "Kampala Road, Kampala", dropoff: "Ntinda Shopping Centre", distanceKm: 6.2, mapUrl: config.routeMap ? await routeMapUrl(pickup, dropoff) : null } };
  }
  if (module === "Food") {
    const items = images ? await (async () => { try { return (await db.execute("SELECT i.id, i.name, i.price FROM menu_items i JOIN restaurants r ON r.id = i.restaurant_id WHERE i.photo_key IS NOT NULL AND r.status = 'active' ORDER BY i.updated_at DESC LIMIT 2")).rows as Record<string, unknown>[]; } catch { return []; } })() : [];
    const lines: ReceiptLine[] = items.length
      ? await Promise.all(items.map(async (it) => ({ label: `1 × ${String(it.name)}`, amount: Number(it.price) || 15000, imageUrl: await signedImageUrl("menu_item", String(it.id)) })))
      : [{ label: "1 × Rolex special", amount: 12000 }, { label: "1 × Fresh passion juice", amount: 5000 }];
    return { module, title: "Food order", amount: lines.reduce((s, l) => s + (l.amount ?? 0), 0) + 3000, method: "MTN Mobile Money",
      lines: [...lines, { label: "Includes delivery fee", amount: 3000 }], hero: lines[0]?.imageUrl ? { url: lines[0].imageUrl, alt: lines[0].label.replace(/^1 × /, "") } : null };
  }
  if (module === "Shopping") {
    const items = images ? await (async () => { try { return (await db.execute("SELECT title, price, image_url FROM store_products WHERE image_url IS NOT NULL AND image_url != '' AND status = 'active' ORDER BY updated_at DESC LIMIT 3")).rows as Record<string, unknown>[]; } catch { return []; } })() : [];
    const lines: ReceiptLine[] = items.length
      ? items.map((it) => ({ label: `1 × ${String(it.title)}`, amount: Number(it.price) || 10000, imageUrl: absoluteImageUrl(it.image_url) }))
      : [{ label: "2 × Fresh milk 1L", amount: 7000 }, { label: "1 × Bread loaf", amount: 5500 }];
    const first = lines.find((l) => l.imageUrl);
    return { module, title: "Shopping order", amount: lines.reduce((s, l) => s + (l.amount ?? 0), 0) + 4000, method: "Airtel Money",
      lines: [...lines, { label: "Includes delivery fee", amount: 4000 }], hero: first?.imageUrl ? { url: first.imageUrl, alt: first.label.replace(/^1 × /, "") } : null };
  }
  if (module === "Peebee Learn") {
    const course = images ? await tryRow("SELECT id, title, price_ugx FROM edu_courses WHERE cover_key IS NOT NULL ORDER BY updated_at DESC LIMIT 1") : undefined;
    return { module, title: course ? String(course.title) : "Course purchase", amount: Number(course?.price_ugx) || 25000, method: "Peebee wallet", lines: [],
      hero: course ? { url: await signedImageUrl("edu_course", String(course.id)), alt: String(course.title) } : null };
  }
  if (module === "Services booking") {
    const o = images ? await tryRow("SELECT title, price_ugx, image_url FROM service_offerings WHERE image_url IS NOT NULL AND image_url != '' ORDER BY updated_at DESC LIMIT 1") : undefined;
    const url = absoluteImageUrl(o?.image_url);
    return { module, title: o ? String(o.title) : "Booking deposit", amount: Number(o?.price_ugx) || 30000, method: "MTN Mobile Money", lines: [], hero: url ? { url, alt: String(o?.title) } : null };
  }
  if (module === "Give") {
    const cause = images ? await tryRow("SELECT title, cover_url FROM causes WHERE cover_url IS NOT NULL AND cover_url != '' ORDER BY updated_at DESC LIMIT 1") : undefined;
    const url = absoluteImageUrl(cause?.cover_url);
    return { module, title: cause ? String(cause.title) : "Donation", amount: 20000, method: "MTN Mobile Money", lines: [{ label: "Donation", amount: 20000 }], hero: url ? { url, alt: String(cause?.title) } : null };
  }
  if (module === "Channels") {
    const ch = images ? await tryRow("SELECT display_name, banner_url, avatar_url FROM channels WHERE COALESCE(banner_url, avatar_url) IS NOT NULL ORDER BY updated_at DESC LIMIT 1") : undefined;
    const url = absoluteImageUrl(ch?.banner_url) ?? absoluteImageUrl(ch?.avatar_url);
    return { module, title: ch ? `${String(ch.display_name)} subscription` : "Channel subscription", amount: 5000, method: "Peebee wallet", lines: [], hero: url ? { url, alt: String(ch?.display_name) } : null };
  }
  return { module: "Wallet top-up", title: "Peebee wallet top-up", amount: 50000, method: "MTN Mobile Money", lines: [{ label: "Credited to wallet", amount: 50000 }] };
}

const testSchema = z.object({
  status: z.enum(RECEIPT_STATUSES as [string, ...string[]]).default("successful"),
  email: z.string().email().optional(),
  module: z.enum(TEST_MODULES as unknown as [string, ...string[]]).default("Shopping"),
});

/** Sends a sample receipt (not recorded, not deduplicated) with the module's pictures and the current dynamic addons. */
receiptsAdminRoutes.post("/admin/receipts/test", async (c) => {
  const parsed = testSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_request", message: "Pick a status, a module and a valid email address." }, 400);
  const user = c.get("user");
  const own = (await db.execute({ sql: "SELECT email, name FROM users WHERE id = ?", args: [user.sub] })).rows[0] as { email?: string | null; name?: string | null } | undefined;
  const to = parsed.data.email ?? (own?.email ? String(own.email) : null);
  if (!to) return c.json({ error: "no_email", message: "Your admin account has no email address. Enter one to send the test to." }, 400);
  if (!(await emailIsReady())) return c.json({ error: "email_not_configured", message: "No email provider is set up. Add a key in Settings → Email API keys." }, 409);
  const status = parsed.data.status as ReceiptStatus;
  const config = await getReceiptConfig();
  const sample = await sampleFor(parsed.data.module, config);
  // Preview addons even while the master switch is off, so the owner can check them before turning them on.
  const addons = resolveAddons({ ...config.addons, enabled: true }, { module: sample.module, status });
  const rendered = renderReceipt({
    status, amount: sample.amount, reference: "TEST-RECEIPT", module: sample.module, title: sample.title, customerName: own?.name ? String(own.name) : "Peebee customer",
    method: sample.method, at: new Date(), lines: sample.lines, hero: sample.hero, route: sample.route, addons,
  });
  try {
    await sendHtmlEmail(to, `[Test] ${rendered.subject}`, rendered.html, rendered.text);
  } catch (err) {
    console.error("test receipt failed", err);
    return c.json({ error: "send_failed", message: "The email provider refused the test receipt. Check Settings → Email API keys." }, 502);
  }
  await logActivity({ actor: user, action: "settings.transaction_receipts.test", summary: `Sent a test ${status} ${sample.module} receipt to ${maskEmail(to)}`, ip: clientIp(c) }).catch(() => undefined);
  return c.json({ ok: true, to: maskEmail(to), module: sample.module, images: Boolean(sample.hero || sample.lines.some((l) => l.imageUrl)), routeMap: Boolean(sample.route?.mapUrl), addons: addons.length });
});
