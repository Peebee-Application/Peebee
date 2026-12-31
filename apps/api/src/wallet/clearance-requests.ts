/**
 * Universal Send for Clearance / Sponsored Pay across ALL Peebee modes:
 *  - `list` (Peebee Lists — student sends shopping list to parent -> parent clears & pays -> paid order dispatched to rider to shop & deliver)
 *  - `buy` (Peebee Buy / Marketplace / Groceries)
 *  - `eat` (Peebee Eat / Food)
 *  - `ride` (Peebee Ride / Boda / Car / Ambulance)
 *  - `spaces` (Peebee Spaces / Stays / Venues)
 *  - `learn` (Peebee Learn / Courses / School)
 *  - `care_prescription`, `care_lab_test`, `care_appointment` (Peebee Care — elderly parent shares medical fee with family/grandchildren for clearance & payment, with treatment privacy by default)
 *
 * Payers can clear & pay from:
 *  - Peebee Wallet (`wallet`)
 *  - Peebee Purpose Account (`purpose_account`) — enforces category rules, monthly cap, and itemized receipts
 *  - Family Care Account (`family_care_account`) — for Care modes, enforces monthly cap & medical privacy
 *  - Mobile Money (`mtn_momo`, `airtel_money`)
 */

import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { hasPeebeeRole } from "../auth/roles.js";
import { getClearanceRequestSettings, getPlatformEnvironment } from "../lib/settings.js";
import { primaryWalletMovementStatements, resolveCustomerByIdentifier } from "./service.js";
import { initiateCollection, paymentProviderErrorResponse, paymentProviderHttpStatus } from "../payments/service.js";
import { activateMerchantAllocationsForFundedOrder } from "../merchants/service.js";
import type { PurposeAccountCategory } from "./purpose-accounts.js";

export const CLEARANCE_MODES = [
  "list",
  "buy",
  "eat",
  "ride",
  "spaces",
  "learn",
  "care_prescription",
  "care_lab_test",
  "care_appointment",
] as const;

export type ClearanceMode = (typeof CLEARANCE_MODES)[number];

const modeSchema = z.enum(CLEARANCE_MODES);

const itemSchema = z.object({
  name: z.string().trim().min(1).max(160),
  quantity: z.number().positive().max(10_000).default(1),
  unit_price_ugx: z.number().int().min(0).max(50_000_000).default(0),
  line_total_ugx: z.number().int().min(0).max(50_000_000).optional(),
});

function getUserId(c: Context): string {
  const u = c.get("user") as { sub?: string; id?: string } | undefined;
  return u?.sub ?? u?.id ?? "";
}

function makeRef(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

function isCareMode(mode: ClearanceMode): boolean {
  return mode === "care_prescription" || mode === "care_lab_test" || mode === "care_appointment";
}

function defaultPurposeCategoryForMode(mode: ClearanceMode): PurposeAccountCategory {
  switch (mode) {
    case "list":
    case "buy":
      return "groceries_household";
    case "eat":
      return "food_dining";
    case "ride":
      return "transport";
    case "learn":
      return "school_education";
    case "care_prescription":
    case "care_lab_test":
    case "care_appointment":
      return "health_care";
    case "spaces":
    default:
      return "shopping_general";
  }
}

function parseItems(raw: unknown): Array<{ name: string; quantity: number; unit_price_ugx: number; line_total_ugx: number }> {
  if (typeof raw !== "string" || !raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.map((it) => {
      const qty = Number(it?.quantity ?? 1) || 1;
      const unit = Number(it?.unit_price_ugx ?? 0) || 0;
      const total = it?.line_total_ugx != null ? Number(it.line_total_ugx) : Math.round(qty * unit);
      return {
        name: String(it?.name ?? "Item"),
        quantity: qty,
        unit_price_ugx: unit,
        line_total_ugx: total,
      };
    });
  } catch {
    return [];
  }
}

async function notifyUser(userId: string, title: string, body: string) {
  try {
    await db.execute({
      sql: `INSERT INTO notifications (id, user_id, title, body, category, read)
            VALUES (?, ?, ?, ?, 'wallet', 0)`,
      args: [newId("notif"), userId, title, body],
    });
  } catch {
    // non-fatal
  }
}

async function resolvePayerByIdentifier(identifier: string): Promise<{ id: string; name: string } | null> {
  const value = identifier.trim();
  if (!value) return null;
  // First try exact phone/email lookup via the existing wallet resolver.
  const viaWallet = await resolveCustomerByIdentifier(value);
  if (viaWallet) return viaWallet;
  // Also allow @username lookup (or plain username) for active customer accounts,
  // even before they activate a wallet (they can pay with Mobile Money).
  const hasUsername = await hasColumn("users", "username");
  if (hasUsername) {
    const normalized = value.replace(/^@+/, "").trim().toLowerCase();
    if (/^[a-z0-9_]{2,64}$/.test(normalized)) {
      const res = await db.execute({
        sql: `SELECT id, name FROM users WHERE status = 'active' AND lower(username) = ? LIMIT 1`,
        args: [normalized],
      });
      const row = res.rows[0];
      if (row && typeof row.id === "string" && typeof row.name === "string" && (await hasPeebeeRole(row.id, "customer"))) {
        return { id: row.id, name: row.name };
      }
    }
  }
  // Finally allow exact phone/email match for active customers even if their personal wallet isn't active yet.
  const direct = await db.execute({
    sql: `SELECT id, name FROM users WHERE status = 'active' AND (phone = ? OR lower(email) = lower(?)) LIMIT 1`,
    args: [value, value],
  });
  const directRow = direct.rows[0];
  if (directRow && typeof directRow.id === "string" && typeof directRow.name === "string" && (await hasPeebeeRole(directRow.id, "customer"))) {
    return { id: directRow.id, name: directRow.name };
  }
  return null;
}

function mapClearanceRow(r: Record<string, unknown>, viewerIsPayer: boolean) {
  const medicalPrivate = Number(r.is_medical_private ?? 0) === 1;
  const hideItems = viewerIsPayer && medicalPrivate;
  return {
    id: String(r.id),
    requester_user_id: String(r.requester_user_id),
    requester_name: r.requester_name ? String(r.requester_name) : null,
    payer_user_id: String(r.payer_user_id),
    payer_name: r.payer_name ? String(r.payer_name) : null,
    mode: String(r.mode) as ClearanceMode,
    title: String(r.title),
    note: hideItems ? "Medical details kept private." : (r.note ? String(r.note) : null),
    amount_ugx: Number(r.amount_ugx ?? 0),
    currency: String(r.currency ?? "UGX"),
    list_id: r.list_id ? String(r.list_id) : null,
    order_id: r.order_id ? String(r.order_id) : null,
    entity_type: r.entity_type ? String(r.entity_type) : null,
    entity_id: r.entity_id ? String(r.entity_id) : null,
    merchant_or_facility_name: r.merchant_or_facility_name ? String(r.merchant_or_facility_name) : null,
    delivery_address: r.delivery_address ? String(r.delivery_address) : null,
    items: hideItems ? [] : parseItems(r.items_json),
    is_medical_private: medicalPrivate,
    status: String(r.status),
    paid_source: r.paid_source ? String(r.paid_source) : null,
    receipt_ref: r.receipt_ref ? String(r.receipt_ref) : null,
    decline_reason: r.decline_reason ? String(r.decline_reason) : null,
    expires_at: String(r.expires_at),
    paid_at: r.paid_at ? String(r.paid_at) : null,
    created_at: String(r.created_at),
  };
}

export const clearanceRequestRoutes = new Hono();
clearanceRequestRoutes.use("/clearance-requests", requireAuth);
clearanceRequestRoutes.use("/clearance-requests/*", requireAuth);

/**
 * GET /v1/clearance-requests
 * Returns incoming (sent to me to pay/clear) and outgoing (sent by me) clearance requests.
 */
clearanceRequestRoutes.get("/clearance-requests", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);

  const settings = await getClearanceRequestSettings();
  if (!settings.enabled) {
    return c.json({ enabled: false, incoming: [], outgoing: [], allowed_modes: settings.allowedModes });
  }
  if (!(await hasTable("clearance_requests"))) {
    return c.json({ enabled: true, available: false, incoming: [], outgoing: [], allowed_modes: settings.allowedModes });
  }

  // Mark expired pending requests passively
  await db.execute({
    sql: `UPDATE clearance_requests SET status = 'expired', updated_at = datetime('now')
          WHERE status = 'pending' AND expires_at <= datetime('now')
            AND (payer_user_id = ? OR requester_user_id = ?)`,
    args: [userId, userId],
  });

  const [inRes, outRes] = await Promise.all([
    db.execute({
      sql: `SELECT cr.*, u.name AS requester_name
            FROM clearance_requests cr
            LEFT JOIN users u ON u.id = cr.requester_user_id
            WHERE cr.payer_user_id = ?
            ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.created_at DESC
            LIMIT 50`,
      args: [userId],
    }),
    db.execute({
      sql: `SELECT cr.*, u.name AS payer_name
            FROM clearance_requests cr
            LEFT JOIN users u ON u.id = cr.payer_user_id
            WHERE cr.requester_user_id = ?
            ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.created_at DESC
            LIMIT 50`,
      args: [userId],
    }),
  ]);

  return c.json({
    enabled: true,
    available: true,
    allowed_modes: settings.allowedModes,
    limits: {
      expiry_hours: settings.expiryHours,
      max_amount_ugx: settings.maxAmountUgx,
    },
    incoming: inRes.rows.map((r) => mapClearanceRow(r as Record<string, unknown>, true)),
    outgoing: outRes.rows.map((r) => mapClearanceRow(r as Record<string, unknown>, false)),
  });
});

/**
 * GET /v1/clearance-requests/:id
 * Fetch a single clearance / pay-for-me request for the requester or designated payer.
 */
clearanceRequestRoutes.get("/clearance-requests/:id", async (c) => {
  const userId = getUserId(c);
  if (!userId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasTable("clearance_requests"))) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  await db.execute({
    sql: `UPDATE clearance_requests SET status = 'expired', updated_at = datetime('now')
          WHERE id = ? AND status = 'pending' AND expires_at <= datetime('now')
            AND (payer_user_id = ? OR requester_user_id = ?)`,
    args: [id, userId, userId],
  });

  const res = await db.execute({
    sql: `SELECT cr.*, req.name AS requester_name, pay.name AS payer_name
          FROM clearance_requests cr
          LEFT JOIN users req ON req.id = cr.requester_user_id
          LEFT JOIN users pay ON pay.id = cr.payer_user_id
          WHERE cr.id = ? AND (cr.payer_user_id = ? OR cr.requester_user_id = ?)
          LIMIT 1`,
    args: [id, userId, userId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) return c.json({ error: "not_found", message: "Request not found." }, 404);

  const viewerIsPayer = String(row.payer_user_id) === userId;
  return c.json({
    request: mapClearanceRow(row, viewerIsPayer),
    viewer_role: viewerIsPayer ? "payer" : "requester",
  });
});

/**
 * POST /v1/clearance-requests
 * Send any Peebee List, Buy, Eat, Ride, Spaces, Learn, or Care fee to another Peebee account holder for clearance & payment.
 */
clearanceRequestRoutes.post("/clearance-requests", async (c) => {
  const requesterId = getUserId(c);
  if (!requesterId) return c.json({ error: "unauthorized" }, 401);

  const settings = await getClearanceRequestSettings();
  if (!settings.enabled) {
    return c.json({ error: "clearance_disabled", message: "Send for Clearance is currently disabled by Admin." }, 403);
  }
  if (!(await hasTable("clearance_requests"))) {
    return c.json({ error: "migration_pending", message: "Apply migration 0371_clearance_requests.sql first." }, 503);
  }

  const body = z.object({
    payer_identifier: z.string().trim().min(3).max(200),
    mode: modeSchema,
    title: z.string().trim().min(2).max(160),
    note: z.string().trim().max(300).optional(),
    amount_ugx: z.number().int().min(500).max(settings.maxAmountUgx),
    list_id: z.string().trim().max(100).optional(),
    order_id: z.string().trim().max(100).optional(),
    entity_type: z.string().trim().max(60).optional(),
    entity_id: z.string().trim().max(100).optional(),
    merchant_or_facility_name: z.string().trim().max(160).optional(),
    delivery_address: z.string().trim().max(240).optional(),
    items: z.array(itemSchema).max(100).default([]),
    is_medical_private: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const data = body.data;
  if (!settings.allowedModes.includes(data.mode)) {
    return c.json({ error: "mode_not_allowed", message: `Send for Clearance is currently turned off for "${data.mode}".` }, 403);
  }

  const payer = await resolvePayerByIdentifier(data.payer_identifier);
  if (!payer) {
    return c.json({ error: "payer_not_found", message: "No Peebee account holder found with that username, phone number, or email." }, 404);
  }
  if (payer.id === requesterId) {
    return c.json({ error: "self_request", message: "You cannot send a payment request to yourself." }, 400);
  }

  if (data.order_id && (await hasTable("orders"))) {
    const ordRes = await db.execute({
      sql: `SELECT customer_id, stage, COALESCE(final_total, estimated_total, 0) AS total FROM orders WHERE id = ?`,
      args: [data.order_id],
    });
    const ord = ordRes.rows[0] as Record<string, unknown> | undefined;
    if (!ord) return c.json({ error: "order_not_found", message: "Linked order not found." }, 404);
    if (String(ord.customer_id) !== requesterId) {
      return c.json({ error: "forbidden", message: "You can only request payment for your own order." }, 403);
    }
    if (!["Create", "Match", "Fund"].includes(String(ord.stage))) {
      return c.json({ error: "order_not_payable", message: "This order is no longer awaiting payment." }, 409);
    }
    const existingPending = await db.execute({
      sql: `SELECT id, payer_user_id FROM clearance_requests WHERE order_id = ? AND status = 'pending' AND expires_at > datetime('now') LIMIT 1`,
      args: [data.order_id],
    });
    if (existingPending.rows[0]) {
      return c.json({
        error: "already_requested",
        existing_id: String(existingPending.rows[0].id),
        message: "This order has already been sent for payment. Cancel the existing request before sending again.",
      }, 409);
    }
    const expectedTotal = Math.round(Number(ord.total ?? 0));
    if (expectedTotal > 0 && data.amount_ugx !== expectedTotal) {
      return c.json({
        error: "amount_mismatch",
        expected_amount_ugx: expectedTotal,
        message: "Request amount must match the linked order total.",
      }, 400);
    }
  }

  if (data.list_id && (await hasTable("lists"))) {
    const listRes = await db.execute({
      sql: `SELECT customer_id FROM lists WHERE id = ?`,
      args: [data.list_id],
    });
    const listRow = listRes.rows[0] as Record<string, unknown> | undefined;
    if (!listRow) return c.json({ error: "list_not_found", message: "Linked list not found." }, 404);
    if (String(listRow.customer_id) !== requesterId) {
      return c.json({ error: "forbidden", message: "You can only request clearance for your own shopping list." }, 403);
    }
  }

  // Hydrate items from an existing Peebee shopping list if `list_id` was supplied without explicit items
  let items = data.items.map((it) => ({
    name: it.name,
    quantity: it.quantity,
    unit_price_ugx: it.unit_price_ugx,
    line_total_ugx: it.line_total_ugx ?? Math.round(it.quantity * it.unit_price_ugx),
  }));
  if (data.list_id && items.length === 0 && (await hasTable("list_items"))) {
    const liRes = await db.execute({
      sql: `SELECT name, quantity, unit_price FROM list_items WHERE list_id = ? ORDER BY rowid ASC`,
      args: [data.list_id],
    });
    items = liRes.rows.map((row) => {
      const qty = Number(row.quantity ?? 1) || 1;
      const unit = Number(row.unit_price ?? 0) || 0;
      return { name: String(row.name ?? "Item"), quantity: qty, unit_price_ugx: unit, line_total_ugx: Math.round(qty * unit) };
    });
  }

  const medicalPrivate = data.is_medical_private ?? isCareMode(data.mode);
  const id = newId("clr");
  const expiresAt = new Date(Date.now() + settings.expiryHours * 3600_000).toISOString().replace("T", " ").slice(0, 19);

  await db.execute({
    sql: `INSERT INTO clearance_requests (
            id, requester_user_id, payer_user_id, mode, title, note, amount_ugx,
            list_id, order_id, entity_type, entity_id, merchant_or_facility_name, delivery_address,
            items_json, is_medical_private, status, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    args: [
      id,
      requesterId,
      payer.id,
      data.mode,
      data.title,
      data.note ?? null,
      data.amount_ugx,
      data.list_id ?? null,
      data.order_id ?? null,
      data.entity_type ?? data.mode,
      data.entity_id ?? null,
      data.merchant_or_facility_name ?? null,
      data.delivery_address ?? null,
      JSON.stringify(items),
      medicalPrivate ? 1 : 0,
      expiresAt,
    ],
  });

  await notifyUser(
    payer.id,
    `Clearance request: ${data.title}`,
    `Requested UGX ${data.amount_ugx.toLocaleString()} (${data.mode.replace(/_/g, " ")}) for clearance.`,
  );

  return c.json({
    id,
    status: "pending",
    payer_user_id: payer.id,
    payer_name: payer.name,
    mode: data.mode,
    amount_ugx: data.amount_ugx,
    expires_at: expiresAt,
    items_count: items.length,
  }, 201);
});

/**
 * POST /v1/clearance-requests/:id/pay
 * Payer clears and pays the request via Peebee Wallet, Purpose Account, Family Care Account (for Care modes),
 * or Mobile Money (MTN MoMo / Airtel Money).
 * Automatically marks linked Peebee Orders/Lists as paid & ready for rider dispatch!
 */
clearanceRequestRoutes.post("/clearance-requests/:id/pay", async (c) => {
  const payerId = getUserId(c);
  if (!payerId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasTable("clearance_requests"))) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const reqRes = await db.execute({
    sql: `SELECT * FROM clearance_requests WHERE id = ? AND payer_user_id = ?`,
    args: [id, payerId],
  });
  const reqRow = reqRes.rows[0];
  if (!reqRow) return c.json({ error: "not_found", message: "Clearance request not found." }, 404);
  if (String(reqRow.status) !== "pending") {
    return c.json({ error: "not_pending", message: `This request is already ${String(reqRow.status)}.` }, 409);
  }
  if (String(reqRow.expires_at) <= new Date().toISOString().replace("T", " ").slice(0, 19)) {
    await db.execute({ sql: `UPDATE clearance_requests SET status = 'expired', updated_at = datetime('now') WHERE id = ?`, args: [id] });
    return c.json({ error: "expired", message: "This clearance request has expired." }, 410);
  }

  const body = z.object({
    payment_source: z.enum(["wallet", "purpose_account", "family_care_account", "mtn_momo", "airtel_money", "sandbox"]).default("wallet"),
    purpose_account_id: z.string().trim().min(1).optional(),
    purpose_category: z.string().trim().min(1).optional(),
    family_care_account_id: z.string().trim().min(1).optional(),
    phone_number: z.string().trim().min(9).max(20).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_payload", issues: body.error.issues }, 400);

  const { payment_source, purpose_account_id, purpose_category, family_care_account_id, phone_number } = body.data;
  const amountUgx = Number(reqRow.amount_ugx);
  const mode = String(reqRow.mode) as ClearanceMode;
  const requesterId = String(reqRow.requester_user_id);
  const env = await getPlatformEnvironment();
  const receiptRef = makeRef("CLR-PAY");
  const items = parseItems(reqRow.items_json);
  const medicalPrivate = Number(reqRow.is_medical_private ?? 0) === 1 || isCareMode(mode);

  // 1. Mobile money collections are asynchronous — never mark paid or dispatch before confirmation.
  if (payment_source === "mtn_momo" || payment_source === "airtel_money") {
    if (!phone_number) return c.json({ error: "phone_required", message: "Enter your MTN MoMo or Airtel Money number." }, 400);
    try {
      const col = await initiateCollection({
        referenceId: receiptRef,
        msisdn: phone_number,
        amount: amountUgx,
        narrative: `Peebee Clearance: ${String(reqRow.title)}`,
        method: "mobile_money",
        forceMock: env === "sandbox",
      });
      return c.json({
        pending: true,
        payment_ref: col.providerRef || receiptRef,
        ...(col.redirectUrl ? { redirect_url: col.redirectUrl } : {}),
        message: "Complete mobile money approval to finish clearing this request. Order dispatch starts once confirmed.",
      }, 202);
    } catch (err) {
      return c.json(paymentProviderErrorResponse(err, "Mobile Money payment failed."), paymentProviderHttpStatus(err));
    }
  }

  if (payment_source === "sandbox" && env !== "sandbox") {
    return c.json({ error: "real_funding_required", message: "In live mode, pay via Wallet, Purpose Account, Care Account, or Mobile Money." }, 400);
  }

  // 2. Build atomic debit statements for the chosen internal source
  let paidSourceId: string | null = null;
  const debitStmts: Array<{ sql: string; args?: unknown[] }> = [];

  if (payment_source === "wallet") {
    const stmts = await primaryWalletMovementStatements({
      userId: payerId,
      amount: amountUgx,
      environment: env,
      type: "order_payment",
      orderId: reqRow.order_id ? String(reqRow.order_id) : undefined,
      note: `Cleared Peebee ${mode}: ${String(reqRow.title)}`,
      actorId: payerId,
      idempotencyKey: receiptRef,
    });
    if (!stmts) {
      return c.json({ error: "personal_wallet_inactive", message: "Activate your Peebee Wallet first." }, 409);
    }
    debitStmts.push(...stmts);
  } else if (payment_source === "purpose_account") {
    if (!purpose_account_id) return c.json({ error: "purpose_account_required", message: "Select a Purpose Account." }, 400);
    if (!(await hasTable("purpose_accounts"))) return c.json({ error: "migration_pending" }, 503);

    const pRes = await db.execute({ sql: `SELECT * FROM purpose_accounts WHERE id = ? AND status = 'active'`, args: [purpose_account_id] });
    const pAcc = pRes.rows[0];
    if (!pAcc) return c.json({ error: "purpose_account_not_found", message: "Active Purpose Account not found." }, 404);
    if ((pAcc.environment === "sandbox" || pAcc.environment === "live") && pAcc.environment !== env) {
      return c.json({ error: "purpose_account_not_found", message: "Active Purpose Account not found in this environment." }, 404);
    }
    if (String(pAcc.owner_user_id) !== payerId) {
      const mRes = await db.execute({
        sql: `SELECT can_spend, role FROM purpose_account_members WHERE account_id = ? AND user_id = ? AND status = 'active'`,
        args: [purpose_account_id, payerId],
      });
      if (!mRes.rows[0] || (Number(mRes.rows[0].can_spend) !== 1 && String(mRes.rows[0].role) !== "manager")) {
        return c.json({ error: "forbidden", message: "You cannot pay from this Purpose Account." }, 403);
      }
    }

    const category = (purpose_category || defaultPurposeCategoryForMode(mode)) as PurposeAccountCategory;
    if (String(pAcc.restriction_mode) === "category_locked") {
      const allowed: string[] = JSON.parse(String(pAcc.allowed_categories_json || "[]"));
      if (!allowed.includes(category)) {
        return c.json({ error: "category_not_allowed", message: `This Purpose Account does not allow "${category}" purchases.` }, 403);
      }
    }
    const spentRes = await db.execute({
      sql: `SELECT COALESCE(SUM(amount_ugx), 0) AS total FROM purpose_account_transactions
            WHERE account_id = ? AND tx_type = 'spend' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`,
      args: [purpose_account_id],
    });
    if (Number(spentRes.rows[0]?.total ?? 0) + amountUgx > Number(pAcc.monthly_limit_ugx ?? 500_000)) {
      return c.json({ error: "monthly_limit_exceeded", message: "Purpose Account monthly limit exceeded." }, 409);
    }

    const txId = newId("patx");
    debitStmts.push(
      {
        sql: `UPDATE purpose_accounts SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
              WHERE id = ? AND status = 'active' AND balance_ugx >= ?
                AND (SELECT COALESCE(SUM(amount_ugx), 0)
                     FROM purpose_account_transactions
                     WHERE account_id = ? AND tx_type = 'spend'
                       AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')) + ? <= monthly_limit_ugx`,
        args: [amountUgx, purpose_account_id, amountUgx, purpose_account_id, amountUgx],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO purpose_account_transactions
              (id, account_id, actor_user_id, tx_type, amount_ugx, category, merchant_name, order_id, receipt_ref, is_medical_private, note)
              VALUES (?, ?, ?, 'spend', ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          txId,
          purpose_account_id,
          payerId,
          amountUgx,
          category,
          reqRow.merchant_or_facility_name ? String(reqRow.merchant_or_facility_name) : String(reqRow.title),
          reqRow.order_id ? String(reqRow.order_id) : null,
          receiptRef,
          medicalPrivate ? 1 : 0,
          medicalPrivate ? null : `Cleared request: ${String(reqRow.title)}`,
        ],
      },
    );
    if (!medicalPrivate && items.length > 0) {
      for (const it of items) {
        debitStmts.push({
          sql: `INSERT INTO purpose_account_receipt_items
                (id, transaction_id, account_id, item_name, item_category, quantity, unit_price_ugx, line_total_ugx)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [newId("pait"), txId, purpose_account_id, it.name, category, it.quantity, it.unit_price_ugx, it.line_total_ugx],
        });
      }
    }
    paidSourceId = purpose_account_id;
  } else if (payment_source === "family_care_account") {
    if (!isCareMode(mode)) {
      return c.json({ error: "care_mode_only", message: "Family Care Accounts can only pay medical/Care clearance requests." }, 400);
    }
    if (!family_care_account_id) return c.json({ error: "family_care_account_required", message: "Select a Family Care Account." }, 400);
    const faRes = await db.execute({
      sql: `SELECT id, sponsor_user_id, beneficiary_user_id, balance_ugx, monthly_limit_ugx FROM care_family_wallets WHERE id = ? AND status = 'active'`,
      args: [family_care_account_id],
    });
    const fa = faRes.rows[0];
    if (!fa) return c.json({ error: "family_care_account_not_found" }, 404);

    let authorized = String(fa.sponsor_user_id) === payerId;
    if (!authorized && (await hasTable("care_family_account_members"))) {
      const mRes = await db.execute({
        sql: `SELECT role, can_spend FROM care_family_account_members
              WHERE account_id = ? AND user_id = ? AND status = 'active'`,
        args: [family_care_account_id, payerId],
      });
      const mem = mRes.rows[0];
      if (mem && (String(mem.role) === "manager" || Number(mem.can_spend) === 1)) {
        authorized = true;
      }
    }
    if (!authorized) {
      return c.json({ error: "forbidden", message: "You are not authorized to pay from this Family Care Account." }, 403);
    }

    const spentRes = await db.execute({
      sql: `SELECT COALESCE(SUM(amount_ugx), 0) AS total FROM care_family_wallet_ledger
            WHERE wallet_id = ? AND entry_type = 'facility_settlement' AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')`,
      args: [family_care_account_id],
    });
    if (Number(spentRes.rows[0]?.total ?? 0) + amountUgx > Number(fa.monthly_limit_ugx ?? 500_000)) {
      return c.json({ error: "monthly_limit_exceeded", message: "Family Care Account monthly limit exceeded." }, 409);
    }
    debitStmts.push(
      {
        sql: `UPDATE care_family_wallets SET balance_ugx = balance_ugx - ?, updated_at = datetime('now')
              WHERE id = ? AND status = 'active' AND balance_ugx >= ?
                AND (SELECT COALESCE(SUM(amount_ugx), 0)
                     FROM care_family_wallet_ledger
                     WHERE wallet_id = ? AND entry_type = 'facility_settlement'
                       AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now')) + ? <= monthly_limit_ugx`,
        args: [amountUgx, family_care_account_id, amountUgx, family_care_account_id, amountUgx],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO care_family_wallet_ledger (id, wallet_id, entry_type, amount_ugx, facility_name, receipt_ref)
              VALUES (?, ?, 'facility_settlement', ?, ?, ?)`,
        args: [
          newId("care"),
          family_care_account_id,
          amountUgx,
          reqRow.merchant_or_facility_name ? String(reqRow.merchant_or_facility_name) : "Verified Care Facility",
          receiptRef,
        ],
      },
    );
    paidSourceId = family_care_account_id;
  }

  // 3. Prepare linked/new Peebee Order dispatch & escrow collection statements inside the same atomic batch
  let dispatchedOrderId: string | null = reqRow.order_id ? String(reqRow.order_id) : null;
  let orderDispatched = false;
  const orderStmts: Array<{ sql: string; args?: unknown[] }> = [];
  const hasPaymentsTable = await hasTable("payments");

  let movedOrderToShop = false;
  if (dispatchedOrderId && (await hasTable("orders"))) {
    const ordStageRes = await db.execute({
      sql: `SELECT rider_id, stage, is_ride FROM orders WHERE id = ? LIMIT 1`,
      args: [dispatchedOrderId],
    });
    const ordRow = ordStageRes.rows[0] as Record<string, unknown> | undefined;
    if (ordRow && ["Create", "Match", "Fund"].includes(String(ordRow.stage))) {
      movedOrderToShop = ordRow.rider_id != null && String(ordRow.rider_id) !== "";
    }
    orderStmts.push({
      sql: `UPDATE orders
            SET payment_rail = 'escrow',
                stage = CASE WHEN rider_id IS NULL THEN 'Match' ELSE 'Shop' END,
                updated_at = datetime('now')
            WHERE id = ? AND stage IN ('Create', 'Match', 'Fund')`,
      args: [dispatchedOrderId],
    });
    if (hasPaymentsTable) {
      orderStmts.push({
        sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
              VALUES (?, ?, 'collection', ?, ?, ?, 'UGX', 'successful')`,
        args: [newId("pay"), dispatchedOrderId, payment_source === "wallet" ? "wallet" : payment_source, receiptRef, amountUgx],
      });
    }
    if (await hasTable("order_events")) {
      orderStmts.push({
        sql: `INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Fund', ?, ?)`,
        args: [
          newId("evt"),
          dispatchedOrderId,
          movedOrderToShop ? "Paid by another Peebee user — order started" : "Paid by another Peebee user — held until a rider is assigned",
          payerId,
        ],
      });
    }
    orderDispatched = true;
  } else if (reqRow.list_id && (await hasTable("orders"))) {
    const listId = String(reqRow.list_id);
    const existing = await db.execute({
      sql: `SELECT id, stage, rider_id FROM orders WHERE list_id = ? AND stage NOT IN ('Cancelled', 'Settle') ORDER BY created_at DESC LIMIT 1`,
      args: [listId],
    });
    if (existing.rows[0]) {
      dispatchedOrderId = String(existing.rows[0].id);
      movedOrderToShop = existing.rows[0].rider_id != null && String(existing.rows[0].rider_id) !== "";
      orderStmts.push({
        sql: `UPDATE orders
              SET payment_rail = 'escrow',
                  stage = CASE WHEN rider_id IS NULL THEN 'Match' ELSE 'Shop' END,
                  updated_at = datetime('now')
              WHERE id = ? AND stage IN ('Create', 'Match', 'Fund')`,
        args: [dispatchedOrderId],
      });
      if (hasPaymentsTable) {
        orderStmts.push({
          sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
                VALUES (?, ?, 'collection', ?, ?, ?, 'UGX', 'successful')`,
          args: [newId("pay"), dispatchedOrderId, payment_source === "wallet" ? "wallet" : payment_source, receiptRef, amountUgx],
        });
      }
      if (await hasTable("order_events")) {
        orderStmts.push({
          sql: `INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Fund', ?, ?)`,
          args: [
            newId("evt"),
            dispatchedOrderId,
            movedOrderToShop ? "Paid by another Peebee user — order started" : "Paid by another Peebee user — held until a rider is assigned",
            payerId,
          ],
        });
      }
      orderDispatched = true;
    } else {
      dispatchedOrderId = newId("ord");
      orderStmts.push({
        sql: `INSERT INTO orders (
                id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee,
                destination_address, environment, is_ride
              ) VALUES (?, ?, ?, 'Match', ?, 'escrow', ?, 0, ?, ?, ?)`,
        args: [
          dispatchedOrderId,
          listId,
          requesterId,
          mode === "ride" ? "parcel" : "shopping",
          amountUgx,
          reqRow.delivery_address ? String(reqRow.delivery_address) : "Requester delivery address",
          env,
          mode === "ride" ? 1 : 0,
        ],
      });
      if (hasPaymentsTable) {
        orderStmts.push({
          sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
                VALUES (?, ?, 'collection', ?, ?, ?, 'UGX', 'successful')`,
          args: [newId("pay"), dispatchedOrderId, payment_source === "wallet" ? "wallet" : payment_source, receiptRef, amountUgx],
        });
      }
      orderDispatched = true;
    }
  }

  // 4. Atomically claim clearance_requests pending -> paid, debit source, dispatch order & record escrow collection
  try {
    await executeBatch([
      {
        sql: `UPDATE clearance_requests
              SET status = 'paid', paid_source = ?, paid_source_id = ?, receipt_ref = ?,
                  order_id = COALESCE(?, order_id), paid_at = datetime('now'), updated_at = datetime('now')
              WHERE id = ? AND payer_user_id = ? AND status = 'pending'`,
        args: [payment_source, paidSourceId, receiptRef, dispatchedOrderId, id, payerId],
      },
      requireChangedRow,
      ...debitStmts,
      ...orderStmts,
    ]);
  } catch {
    const fresh = await db.execute({ sql: `SELECT status FROM clearance_requests WHERE id = ?`, args: [id] });
    if (String(fresh.rows[0]?.status ?? "") !== "pending") {
      return c.json({ error: "not_pending", message: "This clearance request has already been processed." }, 409);
    }
    return c.json({
      error: "insufficient_balance",
      message: "Insufficient balance or monthly limit reached for the selected payment source.",
    }, 402);
  }

  if (movedOrderToShop && dispatchedOrderId) {
    try {
      await activateMerchantAllocationsForFundedOrder(dispatchedOrderId);
    } catch {
      // non-fatal if merchant allocations table isn't populated for this order type
    }
  }

  await notifyUser(
    requesterId,
    `Cleared & paid: ${String(reqRow.title)}`,
    `UGX ${amountUgx.toLocaleString()} was cleared and paid. Ref: ${receiptRef}${orderDispatched ? ". Your paid order is now active for rider dispatch!" : "."}`,
  );

  return c.json({
    ok: true,
    id,
    status: "paid",
    receipt_ref: receiptRef,
    paid_source: payment_source,
    order_id: dispatchedOrderId,
    order_dispatched: orderDispatched,
  });
});

/** POST /v1/clearance-requests/:id/decline — payer declines a pending request. */
clearanceRequestRoutes.post("/clearance-requests/:id/decline", async (c) => {
  const payerId = getUserId(c);
  if (!payerId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasTable("clearance_requests"))) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const body = z.object({ reason: z.string().trim().max(240).optional() }).safeParse(await c.req.json().catch(() => ({})));
  const reason = body.success ? (body.data.reason ?? null) : null;

  const res = await db.execute({
    sql: `UPDATE clearance_requests
          SET status = 'declined', decline_reason = ?, updated_at = datetime('now')
          WHERE id = ? AND payer_user_id = ? AND status = 'pending'`,
    args: [reason, id, payerId],
  });
  if ((res.rowsAffected ?? 0) === 0) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true, id, status: "declined" });
});

/** POST /v1/clearance-requests/:id/cancel — requester cancels their own pending request. */
clearanceRequestRoutes.post("/clearance-requests/:id/cancel", async (c) => {
  const requesterId = getUserId(c);
  if (!requesterId) return c.json({ error: "unauthorized" }, 401);
  if (!(await hasTable("clearance_requests"))) return c.json({ error: "migration_pending" }, 503);

  const id = c.req.param("id");
  const res = await db.execute({
    sql: `UPDATE clearance_requests
          SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND requester_user_id = ? AND status = 'pending'`,
    args: [id, requesterId],
  });
  if ((res.rowsAffected ?? 0) === 0) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true, id, status: "cancelled" });
});
