import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { emailIsReady, sendHtmlEmail } from "../lib/email-gateway.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { DEFAULT_RECEIPT_CONFIG, getReceiptConfig, saveReceiptConfig } from "./config.js";
import { RECEIPT_SOURCE_TYPES, receiptLog } from "./dispatcher.js";
import { RECEIPT_STATUSES, renderReceipt } from "./template.js";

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

async function overview() {
  const [config, ready, emailReady, log] = await Promise.all([getReceiptConfig(), hasTable("transaction_receipts"), emailIsReady(), receiptLog(30)]);
  return {
    config,
    defaults: DEFAULT_RECEIPT_CONFIG,
    ready,
    emailReady,
    migration: "0193_transaction_receipts.sql",
    sources: RECEIPT_SOURCE_TYPES,
    recent: log.recent.map((r) => ({
      sourceType: String(r.source_type), sourceId: String(r.source_id), status: String(r.status), email: maskEmail(r.email),
      amount: Number(r.amount ?? 0), module: r.module ? String(r.module) : null, reference: r.reference ? String(r.reference) : null,
      outcome: String(r.outcome), error: r.error ? String(r.error) : null, createdAt: String(r.created_at),
    })),
    counts: log.counts.map((r) => ({ status: String(r.status), outcome: String(r.outcome), count: Number(r.n ?? 0) })),
  };
}

receiptsAdminRoutes.get("/admin/receipts", async (c) => c.json(await overview()));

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
}).strict();

receiptsAdminRoutes.put("/admin/receipts/config", async (c) => {
  const parsed = configSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request", message: "Check the receipt settings and try again.", issues: parsed.error.issues }, 400);
  const before = await getReceiptConfig();
  const after = await saveReceiptConfig(parsed.data);
  await logActivity({
    actor: c.get("user"), action: "settings.transaction_receipts", summary: `Transaction receipts ${after.enabled ? "on" : "off"} (successful ${after.successful ? "on" : "off"}, pending ${after.pending ? "on" : "off"}, abandoned ${after.abandoned ? "on" : "off"}, unsuccessful ${after.unsuccessful ? "on" : "off"})`,
    ip: clientIp(c), entityType: "setting", entityId: "transaction_receipts", before, after,
  }).catch(() => undefined);
  return c.json(await overview());
});

const testSchema = z.object({ status: z.enum(RECEIPT_STATUSES as [string, ...string[]]).default("successful"), email: z.string().email().optional() });

/** Sends a sample receipt (not recorded, not deduplicated) to the admin's own email or the address given. */
receiptsAdminRoutes.post("/admin/receipts/test", async (c) => {
  const parsed = testSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_request", message: "Pick a status and a valid email address." }, 400);
  const user = c.get("user");
  const own = (await db.execute({ sql: "SELECT email, name FROM users WHERE id = ?", args: [user.sub] })).rows[0] as { email?: string | null; name?: string | null } | undefined;
  const to = parsed.data.email ?? (own?.email ? String(own.email) : null);
  if (!to) return c.json({ error: "no_email", message: "Your admin account has no email address. Enter one to send the test to." }, 400);
  if (!(await emailIsReady())) return c.json({ error: "email_not_configured", message: "No email provider is set up. Add a key in Settings → Email API keys." }, 409);
  const status = parsed.data.status as (typeof RECEIPT_STATUSES)[number];
  const sample = renderReceipt({
    status, amount: 45500, reference: "TEST-RECEIPT", module: "Shopping", title: "Shopping order", customerName: own?.name ? String(own.name) : "Peebee customer",
    method: "MTN Mobile Money", at: new Date(), lines: [{ label: "Items", amount: 40500 }, { label: "Includes delivery fee", amount: 5000 }],
  });
  try {
    await sendHtmlEmail(to, `[Test] ${sample.subject}`, sample.html, sample.text);
  } catch (err) {
    console.error("test receipt failed", err);
    return c.json({ error: "send_failed", message: "The email provider refused the test receipt. Check Settings → Email API keys." }, 502);
  }
  await logActivity({ actor: user, action: "settings.transaction_receipts.test", summary: `Sent a test ${status} receipt to ${maskEmail(to)}`, ip: clientIp(c) }).catch(() => undefined);
  return c.json({ ok: true, to: maskEmail(to) });
});
