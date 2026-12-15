import { Hono, type Context } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { emailIsReady } from "../lib/email-gateway.js";
import { clientIp, consume, hashKey } from "../lib/ratelimit.js";
import { getSetting, setSetting } from "../lib/settings.js";
import {
  MESSAGE_MAX,
  WEBSITE_MAINTENANCE_MIGRATION,
  getWebsiteMaintenance,
  maintenanceInputSchema,
  newBypassKey,
  publicMaintenanceView,
  saveWebsiteMaintenance,
  sha256Hex,
} from "./config.js";
import { EMAIL_MAX, addSubscriber, normalizePhone, startBackOnlineSend, subscriberCounts, subscribersReady } from "./notify.js";

/**
 * Website maintenance: the public status the website Worker reads, the "notify me" sign-up on the maintenance page,
 * and Admin → Settings → Website maintenance. Mounted before the shared /v1 sign-in catch-all; the admin paths carry
 * their own guards.
 */
export const websiteMaintenanceRoutes = new Hono();

/** Sign-ups allowed per visitor IP in the window below. */
export const SUBSCRIBE_LIMIT = 5;
export const SUBSCRIBE_WINDOW_SECONDS = 10 * 60;

/** Where a no-JavaScript form post is sent back to. Only the website's own hosts. */
const RETURN_ORIGINS = ["https://peebee.online", "https://www.peebee.online"];

function returnOrigin(c: Context): string {
  for (const header of [c.req.header("origin"), c.req.header("referer")]) {
    if (!header) continue;
    try {
      const origin = new URL(header).origin;
      if (RETURN_ORIGINS.includes(origin)) return origin;
    } catch { /* not a URL */ }
  }
  return RETURN_ORIGINS[0];
}

websiteMaintenanceRoutes.get("/public/website-maintenance", async (c) => {
  const view = publicMaintenanceView(await getWebsiteMaintenance());
  c.header("Cache-Control", "public, max-age=15");
  return c.json(view);
});

const subscribeSchema = z.object({
  email: z.string().trim().min(3).max(EMAIL_MAX).email(),
  phone: z.string().trim().max(32).optional().nullable(),
  /** Honeypot: hidden from people, filled in by naive bots. */
  website: z.string().max(200).optional().nullable(),
});

type Outcome = "ok" | "invalid" | "limited" | "closed" | "unavailable";
const STATUS: Record<Outcome, 200 | 400 | 409 | 429 | 503> = { ok: 200, invalid: 400, limited: 429, closed: 409, unavailable: 503 };
const MESSAGES: Record<Outcome, string> = {
  ok: "Thanks. We'll email you once when the site is back.",
  invalid: "Please enter a valid email address (and phone number, if you add one).",
  limited: "Too many sign-ups from this connection. Please try again in a few minutes.",
  closed: "The website is open again, so there's nothing to wait for.",
  unavailable: "Sign-ups are not available right now. Please try again later.",
};

websiteMaintenanceRoutes.post("/public/website-maintenance/subscribe", async (c) => {
  const isForm = (c.req.header("content-type") ?? "").includes("application/x-www-form-urlencoded") || (c.req.header("content-type") ?? "").includes("multipart/form-data");
  const reply = (outcome: Outcome, retryAfter?: number) => {
    if (isForm) return c.redirect(`${returnOrigin(c)}/?notify=${outcome}`, 303);
    if (retryAfter) c.header("Retry-After", String(retryAfter));
    return c.json({ ok: outcome === "ok", outcome, message: MESSAGES[outcome] }, STATUS[outcome]);
  };

  let body: unknown;
  try {
    body = isForm ? Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, typeof v === "string" ? v : ""])) : await c.req.json();
  } catch {
    return reply("invalid");
  }
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) return reply("invalid");
  // A filled honeypot looks like success to the bot and stores nothing.
  if (parsed.data.website) return reply("ok");
  const phone = normalizePhone(parsed.data.phone);
  if (phone === undefined) return reply("invalid");

  if (!(await getWebsiteMaintenance()).enabled) return reply("closed");
  if (!(await subscribersReady())) return reply("unavailable");

  const ipHash = await hashKey(clientIp(c));
  const limit = await consume(`website_notify:${ipHash}`, SUBSCRIBE_LIMIT, SUBSCRIBE_WINDOW_SECONDS);
  if (!limit.allowed) return reply("limited", limit.retryAfterSeconds);

  let host: string | null = null;
  try { host = new URL(returnOrigin(c)).host; } catch { host = null; }
  await addSubscriber({ email: parsed.data.email, phone, host, ipHash });
  return reply("ok");
});

const adminGuard = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
websiteMaintenanceRoutes.use("/admin/website-maintenance", ...adminGuard);
websiteMaintenanceRoutes.use("/admin/website-maintenance/*", ...adminGuard);

async function overview() {
  const [cfg, ready, emailReady, counts, pending] = await Promise.all([
    getWebsiteMaintenance(),
    subscribersReady(),
    emailIsReady(),
    subscriberCounts(),
    getSetting("website_maintenance_notify_pending"),
  ]);
  return {
    config: { enabled: cfg.enabled, message: cfg.message, eta: cfg.eta, hasPreviewKey: Boolean(cfg.bypassHash) },
    ready,
    migration: WEBSITE_MAINTENANCE_MIGRATION,
    emailReady,
    counts,
    notifyPending: pending === "1",
    messageMax: MESSAGE_MAX,
  };
}

websiteMaintenanceRoutes.get("/admin/website-maintenance", async (c) => c.json(await overview()));

websiteMaintenanceRoutes.put("/admin/website-maintenance", async (c) => {
  const parsed = maintenanceInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid settings" }, 400);
  const before = await getWebsiteMaintenance();
  const next = { ...before, enabled: parsed.data.enabled, message: parsed.data.message, eta: parsed.data.eta ? new Date(parsed.data.eta).toISOString() : null };
  if (next.enabled && !before.enabled && !(await subscribersReady())) {
    return c.json({ error: "migration_pending", message: `Apply migration ${WEBSITE_MAINTENANCE_MIGRATION} first (GitHub → Actions → Apply reviewed database migration).` }, 409);
  }
  await saveWebsiteMaintenance(next);
  const turnedOff = before.enabled && !next.enabled;
  if (next.enabled) await setSetting("website_maintenance_notify_pending", "0");
  if (turnedOff) await setSetting("website_maintenance_notify_pending", "1");
  const strip = ({ bypassHash: _b, ...rest }: typeof next) => rest;
  await logActivity({
    actor: c.get("user"),
    action: "website.maintenance.update",
    entityType: "settings",
    entityId: "website_maintenance",
    summary: turnedOff ? "Turned website maintenance off" : next.enabled && !before.enabled ? "Turned website maintenance on" : "Updated website maintenance",
    before: strip(before),
    after: strip(next),
    ip: clientIp(c),
  });
  // Emails go out after the response; the background sweep finishes anything this first batch does not reach.
  if (turnedOff) startBackOnlineSend();
  return c.json(await overview());
});

/** A new owner preview key: lets whoever opens the link see the real site while maintenance is on. Shown once. */
websiteMaintenanceRoutes.post("/admin/website-maintenance/preview-key", async (c) => {
  const cfg = await getWebsiteMaintenance();
  const key = newBypassKey();
  await saveWebsiteMaintenance({ ...cfg, bypassHash: await sha256Hex(key) });
  await logActivity({ actor: c.get("user"), action: "website.maintenance.preview_key", entityType: "settings", entityId: "website_maintenance", summary: "Created a new website preview link", ip: clientIp(c) });
  return c.json({ key, link: `https://peebee.online/?maintenance_preview=${encodeURIComponent(key)}` });
});
