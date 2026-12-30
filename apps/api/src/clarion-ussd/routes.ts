import { Hono, type Context } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { hasTable } from "../lib/schema.js";
import { getEnterpriseConfig } from "../clarion-enterprise/config.js";
import { parseUssdXml, type UssdCarrier } from "./adapter.js";
import { hashUssdPin, isValidUssdPin } from "./pin.js";
import { handleUssdHop } from "./state-machine.js";
import { handleInboundSms } from "./sms-fallback.js";

export const clarionUssdRoutes = new Hono();

type Row = Record<string, unknown>;
const first = async (sql: string, args: unknown[] = []) =>
  ((await db.execute({ sql, args: args as never[] })).rows as Row[])[0];

const CARRIER_SECRET_ENV: Record<UssdCarrier, string | undefined> = {
  generic: undefined,
  africas_talking: "CLARION_USSD_AT_SECRET",
  mtn_ug: "CLARION_USSD_MTN_SECRET",
  airtel_ug: "CLARION_USSD_AIRTEL_SECRET",
};

async function extractCarrierPayload(c: Context): Promise<Record<string, unknown>> {
  if (c.req.method === "GET") {
    return Object.fromEntries(new URL(c.req.url).searchParams.entries());
  }
  const ct = (c.req.header("content-type") ?? "").toLowerCase();
  if (ct.includes("xml")) {
    const xml = await c.req.text().catch(() => "");
    return parseUssdXml(xml);
  }
  if (ct.includes("application/json")) {
    return (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  }
  const form = await c.req.parseBody().catch(() => null);
  if (form && Object.keys(form).length > 0) return form as Record<string, unknown>;
  // Fallback: merge query params if body is empty
  return Object.fromEntries(new URL(c.req.url).searchParams.entries());
}

async function handleCarrierWebhook(c: Context, carrier: UssdCarrier): Promise<Response> {
  const cfg = await getEnterpriseConfig();
  const isLive = cfg.environment === "live";
  const enabled = isLive ? cfg.ussdLiveEnabled : cfg.ussdSandboxEnabled;
  if (!enabled || !cfg.schema.ussd) {
    return c.text("END Clarion USSD service is not enabled.", 503);
  }

  const secretKey = CARRIER_SECRET_ENV[carrier];
  const expectedSecret =
    (secretKey ? process.env[secretKey] : undefined) ||
    process.env.CLARION_USSD_CALLBACK_SECRET;
  const provided = c.req.header("x-clarion-ussd-secret");
  if (!expectedSecret || !provided || provided !== expectedSecret) {
    return c.text("END Unauthorized USSD gateway request.", 403);
  }

  const raw = await extractCarrierPayload(c);
  const result = await handleUssdHop(raw, { environment: cfg.environment, cfg, carrier });
  return result.response;
}

// Generic backwards-compatible webhook (uses Admin-configured clarion_ussd_dialect)
clarionUssdRoutes.post("/clarion/ussd/callback", (c) => handleCarrierWebhook(c, "generic"));

// Simultaneous multi-carrier webhooks (zero D1 migration needed):
// - Africa's Talking: CON / END prefix
clarionUssdRoutes.post("/clarion/ussd/callback/africas-talking", (c) => handleCarrierWebhook(c, "africas_talking"));
// - MTN Uganda Direct: Freeflow: FC / FB headers, POST (form/JSON/Comviva XML) or GET
clarionUssdRoutes.post("/clarion/ussd/callback/mtn", (c) => handleCarrierWebhook(c, "mtn_ug"));
clarionUssdRoutes.get("/clarion/ussd/callback/mtn", (c) => handleCarrierWebhook(c, "mtn_ug"));
// - Airtel Uganda Direct: Freeflow: FC / FB + charge: N / amount: 0 headers, POST or GET
clarionUssdRoutes.post("/clarion/ussd/callback/airtel", (c) => handleCarrierWebhook(c, "airtel_ug"));
clarionUssdRoutes.get("/clarion/ussd/callback/airtel", (c) => handleCarrierWebhook(c, "airtel_ug"));

// Two-way inbound SMS fallback webhook (secret-verified, default OFF)
clarionUssdRoutes.post("/clarion/sms/inbound", async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.smsInboundEnabled) {
    return c.json({ ok: false, error: "sms_inbound_disabled", message: "Inbound SMS fallback is disabled." }, 503);
  }
  const expectedSecret = process.env.CLARION_SMS_INBOUND_SECRET || process.env.CLARION_USSD_CALLBACK_SECRET;
  const provided = c.req.header("x-clarion-sms-secret") ?? c.req.header("x-clarion-ussd-secret");
  if (!expectedSecret || !provided || provided !== expectedSecret) {
    return c.json({ ok: false, error: "unauthorized", message: "Unauthorized SMS webhook request." }, 403);
  }
  const raw = await extractCarrierPayload(c);
  const result = await handleInboundSms(raw, { environment: cfg.environment, cfg });
  return c.json({ ok: result.status === "processed" || result.status === "duplicate", ...result });
});

// Admin Sandbox interactive keypad simulator (hits real state machine in sandbox)
clarionUssdRoutes.post(
  "/admin/clarion/ussd/simulate",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const cfg = await getEnterpriseConfig();
    if (!cfg.schema.ussd) {
      return c.json({ error: "migration_pending", message: "Apply migration 0378 before simulating USSD." }, 503);
    }
    const parsed = z.object({
      sessionId: z.string().min(2).max(120),
      phoneNumber: z.string().min(6).max(24),
      text: z.string().max(200).default(""),
      carrier: z.enum(["generic", "africas_talking", "mtn_ug", "airtel_ug"]).optional(),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid simulator input." }, 400);

    const res = await handleUssdHop(parsed.data, {
      environment: "sandbox",
      cfg,
      carrier: parsed.data.carrier ?? "generic",
    });
    return c.json({
      dialect: cfg.ussdDialect,
      carrier: parsed.data.carrier ?? "generic",
      end: res.end,
      message: res.message,
      sessionId: res.sessionId ?? null,
    });
  },
);

// Authenticated customer USSD PIN & language management
clarionUssdRoutes.get("/clarion/ussd/pin/status", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.ussd) return c.json({ schemaReady: false, configured: false, locales: cfg.ussdLocales });
  const userId = c.get("user").sub as string;
  const row = await first(
    "SELECT preferred_locale, failed_attempts, locked_until, updated_at FROM clarion_ussd_credentials WHERE user_id = ?",
    [userId],
  );
  return c.json({
    schemaReady: true,
    configured: Boolean(row),
    preferredLocale: row ? String(row.preferred_locale) : "en",
    locked: row?.locked_until ? Number(row.locked_until) > Math.floor(Date.now() / 1000) : false,
    updatedAt: row ? String(row.updated_at) : null,
    locales: cfg.ussdLocales,
    shortcode: cfg.ussdShortcode,
  });
});

clarionUssdRoutes.put("/clarion/ussd/pin", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.ussd) return c.json({ error: "migration_pending", message: "USSD migration 0378 is pending." }, 503);
  const parsed = z.object({
    pin: z.string().refine(isValidUssdPin, "PIN must be 4 to 6 digits."),
    preferredLocale: z.enum(["en", "lg", "nyn", "luo", "teo", "lgg"]).default("en"),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid PIN." }, 400);

  const userId = c.get("user").sub as string;
  const { pinHash, pinSalt, pinAlgo } = hashUssdPin(parsed.data.pin);
  await db.execute({
    sql: `INSERT INTO clarion_ussd_credentials(user_id, pin_hash, pin_salt, pin_algo, preferred_locale, failed_attempts, locked_until, updated_at)
          VALUES (?, ?, ?, ?, ?, 0, NULL, datetime('now'))
          ON CONFLICT(user_id) DO UPDATE SET
            pin_hash = excluded.pin_hash,
            pin_salt = excluded.pin_salt,
            pin_algo = excluded.pin_algo,
            preferred_locale = excluded.preferred_locale,
            failed_attempts = 0,
            locked_until = NULL,
            updated_at = datetime('now')`,
    args: [userId, pinHash, pinSalt, pinAlgo, parsed.data.preferredLocale],
  });

  return c.json({ ok: true, preferredLocale: parsed.data.preferredLocale });
});

// In-app member Confirm / Dispute endpoint matching the USSD anti-leakage action
clarionUssdRoutes.post("/clarion/circles/:circleId/cash/:entryId/member-confirm", requireAuth, async (c) => {
  if (!(await hasTable("clarion_circle_cash_member_confirmations"))) {
    return c.json({ error: "migration_pending", message: "Apply migration 0378 first." }, 503);
  }
  const circleId = c.req.param("circleId")!;
  const entryId = c.req.param("entryId")!;
  const userId = c.get("user").sub as string;
  const entry = await first(
    "SELECT id, member_id, submitted_by FROM clarion_circle_cash_entries WHERE id = ? AND circle_id = ?",
    [entryId, circleId],
  );
  if (!entry) return c.json({ error: "not_found", message: "Cash record not found." }, 404);
  if (String(entry.member_id) !== userId) {
    return c.json({ error: "forbidden", message: "Only the named member can confirm or dispute this entry." }, 403);
  }
  const parsed = z.object({
    decision: z.enum(["confirmed", "disputed"]),
    note: z.string().trim().max(200).default(""),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid decision." }, 400);

  await db.execute({
    sql: `INSERT INTO clarion_circle_cash_member_confirmations(entry_id, member_id, decision, channel, note)
          VALUES (?, ?, ?, 'in_app', ?)`,
    args: [entryId, userId, parsed.data.decision, parsed.data.note],
  });

  return c.json({ ok: true, entryId, decision: parsed.data.decision }, 201);
});
