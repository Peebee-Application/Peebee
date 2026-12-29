import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  estimateSchoolSubscription,
  type SchoolFundingPolicy,
  type SchoolSubscriptionEntitlement,
  type SchoolSubscriptionPaymentIntent,
  type SchoolTuitionPaymentIntent,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { hasTable, hasColumn } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { primaryWalletMovementStatements, isAtomicAbort } from "../wallet/service.js";
import { resolveProvider } from "../payments/service.js";
import { PaymentProviderError } from "../payments/gateway.js";
import {
  getSchoolEnvironment,
  isSchoolLiveAuthorized,
  schoolLiveAuthorizedSQL,
  type SchoolEnv,
} from "./live-authorization.js";
import { readPolicy, schoolPlanSchema } from "./subscription-routes.js";
import { staffAuthoritySQL, staffVerifiedUserSQL } from "./staff-access.js";

const idSchema = z.string().min(1).max(160);
const revSchema = z.number().int().min(1);
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(3).max(300);

const subBillingTables = [
  "school_subscription_entitlements",
  "school_subscription_payment_intents",
  "school_subscription_contract_previews",
  "school_subscription_cycle_previews",
  "school_subscription_offers",
  "school_pilot_profiles",
  "personal_wallets",
];

const tuitionBillingTables = [
  "school_tuition_payment_intents",
  "school_tuition_live_receipts",
  "school_tuition_live_refunds",
  "school_tuition_obligations",
  "school_academic_admissions",
  "school_pilot_profiles",
  "personal_wallets",
];

const subReady = async () =>
  (await Promise.all(subBillingTables.map(hasTable))).every(Boolean) &&
  (await hasColumn("wallet_ledger", "idempotency_key")) &&
  (await hasColumn("wallet_ledger", "wallet_id"));

const tuitionReady = async () =>
  (await Promise.all(tuitionBillingTables.map(hasTable))).every(Boolean) &&
  (await hasColumn("wallet_ledger", "idempotency_key")) &&
  (await hasColumn("wallet_ledger", "wallet_id"));

type Row = Record<string, unknown>;

function shapeEntitlement(r: Row): SchoolSubscriptionEntitlement {
  const periodEnd = String(r.current_period_end);
  const graceUntil = String(r.grace_until);
  const now = Date.now();
  const endMs = new Date(periodEnd.replace(" ", "T") + (periodEnd.endsWith("Z") ? "" : "Z")).getTime();
  const graceMs = new Date(graceUntil.replace(" ", "T") + (graceUntil.endsWith("Z") ? "" : "Z")).getTime();
  let status = String(r.status) as SchoolSubscriptionEntitlement["status"];
  if (status === "active" || status === "trial") {
    if (now > graceMs) status = "expired";
    else if (now > endMs) status = "grace";
  }
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    environment: String(r.environment) as "sandbox" | "live",
    contractId: String(r.contract_id),
    offerId: String(r.offer_id),
    fundingPolicy: String(r.funding_policy) as SchoolFundingPolicy,
    status,
    currentCycleId: r.current_cycle_id ? String(r.current_cycle_id) : null,
    currentPeriodStart: String(r.current_period_start),
    currentPeriodEnd: periodEnd,
    graceUntil,
    revision: Number(r.revision),
  };
}

function shapeSubIntent(r: Row): SchoolSubscriptionPaymentIntent {
  return {
    id: String(r.id),
    cycleId: String(r.cycle_id),
    contractId: String(r.contract_id),
    schoolId: String(r.school_id),
    environment: String(r.environment) as "sandbox" | "live",
    amountUgx: Number(r.amount_ugx),
    method: String(r.method) as SchoolSubscriptionPaymentIntent["method"],
    provider: r.provider ? String(r.provider) : null,
    providerRef: r.provider_ref ? String(r.provider_ref) : null,
    requestId: String(r.request_id),
    status: String(r.status) as SchoolSubscriptionPaymentIntent["status"],
    failureReason: r.failure_reason ? String(r.failure_reason) : null,
    revision: Number(r.revision),
    createdAt: String(r.created_at),
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
  };
}

function shapeTuitionIntent(r: Row): SchoolTuitionPaymentIntent {
  return {
    id: String(r.id),
    obligationId: String(r.obligation_id),
    schoolId: String(r.school_id),
    environment: String(r.environment) as "sandbox" | "live",
    amountUgx: Number(r.amount_ugx),
    expectedBalanceUgx: Number(r.expected_balance_ugx),
    method: String(r.method) as SchoolTuitionPaymentIntent["method"],
    provider: r.provider ? String(r.provider) : null,
    providerRef: r.provider_ref ? String(r.provider_ref) : null,
    requestId: String(r.request_id),
    receiptId: r.receipt_id ? String(r.receipt_id) : null,
    status: String(r.status) as SchoolTuitionPaymentIntent["status"],
    failureReason: r.failure_reason ? String(r.failure_reason) : null,
    revision: Number(r.revision),
    createdAt: String(r.created_at),
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
  };
}

const fail = (c: Context, status: 400 | 403 | 404 | 409 | 503, error: string, message: string) =>
  c.json({ error, message }, status);

async function resolveCollectionProvider(
  env: SchoolEnv,
  method: "mtn_momo" | "airtel_money" | "card",
): Promise<{ provider: string } | { error: string; message: string }> {
  try {
    const provider = await resolveProvider("collection", {
      forceMock: env === "sandbox",
      network: method === "mtn_momo" ? "mtn_momo" : method === "airtel_money" ? "airtel_money" : null,
      cardCapable: method === "card",
    });
    if (env === "live" && provider.endsWith("_mock")) {
      return {
        error: "live_provider_unverified",
        message: "Live payment collection requires an approved, configured live payment rail (mock providers are blocked in live mode).",
      };
    }
    return { provider };
  } catch (err) {
    return {
      error: "payment_provider_unavailable",
      message:
        err instanceof PaymentProviderError
          ? err.clientMessage
          : "No approved payment collection provider is configured for this rail.",
    };
  }
}

export const schoolLiveBillingRoutes = new Hono();
const routes = schoolLiveBillingRoutes;

for (const path of [
  "/schools/:schoolId/subscription/entitlement",
  "/schools/:schoolId/subscription/cycles/:contractId/pay-intent",
  "/schools/:schoolId/subscription/payment-intents/:intentId/*",
  "/academic/me/tuition-obligations/:id/pay-intent",
  "/academic/me/tuition-payment-intents/*",
  "/schools/:schoolId/tuition-live-refunds/*",
]) {
  routes.use(path, async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
}

// ============================================================================
// PART A: INSTITUTIONAL SUBSCRIPTION ENTITLEMENTS & LIVE COLLECTION
// ============================================================================

routes.get("/schools/:schoolId/subscription/entitlement", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await subReady())) {
    return c.json({ ready: false, environment: env, entitlement: null, intents: [] });
  }
  const schoolId = c.req.param("schoolId") ?? "";
  const actor = c.get("user").sub;
  const owns = (
    await db.execute({
      sql: "SELECT id FROM edu_schools WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor'",
      args: [schoolId, actor],
    })
  ).rows[0];
  if (!owns) return fail(c, 404, "not_found", "School not found.");

  const [entRes, intentsRes] = await Promise.all([
    db.execute({
      sql: `SELECT * FROM school_subscription_entitlements
            WHERE school_id=? AND environment=? AND owner_id=?
            ORDER BY changed_at DESC LIMIT 1`,
      args: [schoolId, env, actor],
    }),
    db.execute({
      sql: `SELECT * FROM school_subscription_payment_intents
            WHERE school_id=? AND environment=? AND owner_id=?
            ORDER BY created_at DESC LIMIT 50`,
      args: [schoolId, env, actor],
    }),
  ]);
  return c.json({
    ready: true,
    environment: env,
    entitlement: entRes.rows[0] ? shapeEntitlement(entRes.rows[0] as Row) : null,
    intents: intentsRes.rows.map((r) => shapeSubIntent(r as Row)),
  });
});

/**
 * Initiates institutional subscription cycle payment.
 * - Forecast acknowledgement NEVER grants entitlement or charges.
 * - In live mode, requires an active, unexpired 'subscription_billing' live authorization.
 * - Wallet / zero_charge settle atomically and activate entitlement immediately.
 * - External rails (mtn_momo / airtel_money / card) create a 'pending' intent;
 *   entitlement is NEVER granted until authoritative reconciliation verifies payment!
 */
routes.post("/schools/:schoolId/subscription/cycles/:contractId/pay-intent", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await subReady())) return fail(c, 503, "billing_unavailable", "Institutional subscription billing is unavailable.");
  const schoolId = c.req.param("schoolId") ?? "";
  const contractId = c.req.param("contractId") ?? "";
  const actor = c.get("user").sub;

  if (!(await isSchoolLiveAuthorized(schoolId, "subscription_billing", env))) {
    return fail(c, 403, "live_authorization_required", "Verified live institutional billing authorization is required.");
  }

  const parsed = z
    .object({
      cycleId: idSchema,
      cycleRevision: revSchema,
      expectedAmountUgx: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      method: z.enum(["wallet", "mtn_momo", "airtel_money", "card", "zero_charge"]),
      fundingPolicy: z.enum(["owner_wallet", "institutional_rail"]).default("owner_wallet"),
      payerPhone: z.string().trim().min(9).max(20).optional(),
      requestId: uuidSchema,
      confirmed: z.literal(true),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const f = parsed.data;

  // Idempotent replay check
  const prior = (
    await db.execute({
      sql: `SELECT * FROM school_subscription_payment_intents
            WHERE school_id=? AND environment=? AND owner_id=? AND request_id=?`,
      args: [schoolId, env, actor, f.requestId],
    })
  ).rows[0] as Row | undefined;
  if (prior) {
    if (
      String(prior.cycle_id) === f.cycleId &&
      String(prior.contract_id) === contractId &&
      Number(prior.amount_ugx) === f.expectedAmountUgx &&
      String(prior.method) === f.method
    ) {
      return c.json({ ok: true, intent: shapeSubIntent(prior), replayed: true });
    }
    return fail(c, 409, "idempotency_conflict", "This requestId was already used with different payment terms.");
  }

  // Verify school owner, policy, acknowledged cycle within grace period, and exact frozen amount
  const { policy } = await readPolicy(env);
  if (!policy.enabled) return fail(c, 409, "subscription_disabled", "Institutional subscription billing is disabled in policy.");

  const cycleRow = (
    await db.execute({
      sql: `SELECT q.*, x.plan_json, x.offer_id, x.owner_id
            FROM school_subscription_cycle_previews q
            JOIN school_subscription_contract_previews x
              ON x.id = q.contract_id AND x.school_id = q.school_id AND x.environment = q.environment
            JOIN edu_schools s ON s.id = q.school_id
            WHERE q.id = ? AND q.contract_id = ? AND q.school_id = ? AND q.environment = ?
              AND q.status = 'acknowledged' AND q.revision = ? AND q.grace_until >= datetime('now')
              AND x.owner_id = ? AND x.status = 'scheduled_preview'
              AND s.owner_id = ? AND s.status = 'active' AND s.kind != 'independent_tutor'
              AND ${schoolLiveAuthorizedSQL(env, "s.id", "s.owner_id", "subscription_billing")}`,
      args: [f.cycleId, contractId, schoolId, env, f.cycleRevision, actor, actor],
    })
  ).rows[0] as Row | undefined;
  if (!cycleRow) {
    return fail(c, 409, "cycle_not_payable", "An acknowledged cycle within its grace window and current authorization is required.");
  }

  let amountUgx: number;
  try {
    const plan = schoolPlanSchema.parse(JSON.parse(String(cycleRow.plan_json)));
    const estimate = estimateSchoolSubscription(plan, Number(cycleRow.measured_students));
    const frozen = JSON.parse(String(cycleRow.estimate_json));
    if (estimate.totalUgx !== frozen.totalUgx || estimate.studentCount !== frozen.studentCount) {
      return fail(c, 409, "reconciliation_required", "Cycle forecast reconciliation mismatch.");
    }
    amountUgx = estimate.totalUgx;
  } catch {
    return fail(c, 409, "reconciliation_required", "Unable to verify frozen cycle terms.");
  }
  if (amountUgx !== f.expectedAmountUgx) {
    return fail(c, 409, "amount_mismatch", "Expected amount does not match the frozen cycle forecast.");
  }
  if (amountUgx === 0 && f.method !== "zero_charge") {
    return fail(c, 400, "use_zero_charge", "Zero-amount cycles must use method 'zero_charge'.");
  }
  if (amountUgx > 0 && f.method === "zero_charge") {
    return fail(c, 400, "zero_charge_forbidden", "Non-zero cycles require a valid payment method.");
  }

  const intentId = newId("spi");
  const entId = newId("sse");
  const ledgerKey = `school-sub-${env}:${f.cycleId}:${f.requestId}`;

  // Case 1: Immediate atomic settlement via personal wallet or zero_charge
  if (f.method === "wallet" || f.method === "zero_charge") {
    const movements =
      amountUgx > 0
        ? await primaryWalletMovementStatements({
            userId: actor,
            amount: amountUgx,
            environment: env,
            type: "order_payment",
            note: `Institutional school subscription cycle ${String(cycleRow.cycle_number)}`,
            idempotencyKey: ledgerKey,
          })
        : [];
    if (!movements) {
      return fail(c, 409, "wallet_inactive", "Activate your personal wallet before settling this subscription.");
    }

    try {
      await executeBatch([
        {
          sql: `INSERT INTO school_subscription_payment_intents
                (id, cycle_id, contract_id, school_id, environment, owner_id, cycle_revision, amount_ugx, method, provider, request_id, ledger_key, status, verified_at)
                SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'peebee_wallet', ?, ?, 'verified', datetime('now')
                WHERE NOT EXISTS(
                  SELECT 1 FROM school_subscription_payment_intents
                  WHERE cycle_id=? AND environment=? AND status='verified'
                )`,
          args: [
            intentId,
            f.cycleId,
            contractId,
            schoolId,
            env,
            actor,
            f.cycleRevision,
            amountUgx,
            f.method,
            f.requestId,
            amountUgx > 0 ? ledgerKey : null,
            f.cycleId,
            env,
          ],
        },
        requireChangedRow,
        ...movements,
        {
          sql: `INSERT INTO school_subscription_entitlements
                (id, school_id, environment, owner_id, contract_id, offer_id, funding_policy, status, current_cycle_id, current_period_start, current_period_end, grace_until, changed_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
                ON CONFLICT(school_id, environment, contract_id) DO UPDATE SET
                  status='active',
                  current_cycle_id=excluded.current_cycle_id,
                  current_period_start=excluded.current_period_start,
                  current_period_end=excluded.current_period_end,
                  grace_until=excluded.grace_until,
                  funding_policy=excluded.funding_policy,
                  revision=revision+1,
                  changed_by=excluded.changed_by,
                  changed_at=datetime('now')`,
          args: [
            entId,
            schoolId,
            env,
            actor,
            contractId,
            String(cycleRow.offer_id),
            f.fundingPolicy,
            f.cycleId,
            String(cycleRow.period_start),
            String(cycleRow.period_end),
            String(cycleRow.grace_until),
            actor,
          ],
        },
      ]);
    } catch (e) {
      if (isAtomicAbort(e) || String(e).includes("UNIQUE constraint")) {
        return fail(c, 409, "settlement_conflict", "Insufficient wallet balance, duplicate settlement, or changed cycle state. Nothing was charged.");
      }
      throw e;
    }

    const saved = (
      await db.execute({ sql: "SELECT * FROM school_subscription_payment_intents WHERE id=?", args: [intentId] })
    ).rows[0] as Row;
    return c.json({ ok: true, intent: shapeSubIntent(saved) }, 201);
  }

  // Case 2: External Peebee payment rail (mtn_momo / airtel_money / card)
  // NEVER grants entitlement until authoritative verification confirms settlement!
  const rail = await resolveCollectionProvider(env, f.method);
  if ("error" in rail) return fail(c, 409, rail.error, rail.message);

  const providerRef = `PBSUB-${env.toUpperCase()}-${intentId}`;
  const ins = await db.execute({
    sql: `INSERT OR IGNORE INTO school_subscription_payment_intents
          (id, cycle_id, contract_id, school_id, environment, owner_id, cycle_revision, amount_ugx, method, provider, provider_ref, payer_phone, request_id, ledger_key, status)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending'
          WHERE NOT EXISTS(
            SELECT 1 FROM school_subscription_payment_intents
            WHERE cycle_id=? AND environment=? AND status='verified'
          )`,
    args: [
      intentId,
      f.cycleId,
      contractId,
      schoolId,
      env,
      actor,
      f.cycleRevision,
      amountUgx,
      f.method,
      rail.provider,
      providerRef,
      f.payerPhone ?? null,
      f.requestId,
      ledgerKey,
      f.cycleId,
      env,
    ],
  });
  if (ins.rowsAffected !== 1) {
    return fail(c, 409, "cycle_already_settled", "This subscription cycle already has a verified payment or duplicate request.");
  }
  const saved = (
    await db.execute({ sql: "SELECT * FROM school_subscription_payment_intents WHERE id=?", args: [intentId] })
  ).rows[0] as Row;
  return c.json({ ok: true, intent: shapeSubIntent(saved) }, 201);
});

/**
 * Authoritative reconciliation / callback verification for a pending institutional subscription payment intent.
 * Duplicate callbacks are idempotent; failed/expired intents never grant entitlement and allow safe retry.
 */
routes.post(
  "/admin/schools/:schoolId/subscription/payment-intents/:intentId/reconcile",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const env = await getSchoolEnvironment();
    if (!env || !(await subReady())) return fail(c, 503, "billing_unavailable", "Subscription reconciliation unavailable.");
    const schoolId = c.req.param("schoolId") ?? "";
    const intentId = c.req.param("intentId") ?? "";
    const actor = c.get("user");
    const parsed = z
      .object({
        revision: revSchema,
        outcome: z.enum(["verified", "failed", "expired", "cancelled"]),
        providerRef: z.string().trim().min(3).max(160),
        reason: z.string().trim().max(300).optional(),
        confirmed: z.literal(true),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const f = parsed.data;

    const intent = (
      await db.execute({
        sql: `SELECT i.*, q.period_start, q.period_end, q.grace_until, x.offer_id
              FROM school_subscription_payment_intents i
              JOIN school_subscription_cycle_previews q ON q.id = i.cycle_id AND q.school_id = i.school_id AND q.environment = i.environment
              JOIN school_subscription_contract_previews x ON x.id = i.contract_id AND x.school_id = i.school_id AND x.environment = i.environment
              WHERE i.id = ? AND i.school_id = ? AND i.environment = ?`,
        args: [intentId, schoolId, env],
      })
    ).rows[0] as Row | undefined;
    if (!intent) return fail(c, 404, "not_found", "Payment intent not found.");

    // Idempotent duplicate callback handling
    if (String(intent.status) === f.outcome && String(intent.provider_ref ?? "") === f.providerRef) {
      return c.json({ ok: true, intent: shapeSubIntent(intent), replayed: true });
    }
    if (String(intent.status) !== "pending" || Number(intent.revision) !== f.revision) {
      return fail(c, 409, "intent_state_conflict", "Payment intent is no longer pending or revision is stale.");
    }

    if (f.outcome !== "verified") {
      const w = await db.execute({
        sql: `UPDATE school_subscription_payment_intents
              SET status = ?, failure_reason = ?, provider_ref = ?, revision = revision + 1, updated_at = datetime('now')
              WHERE id = ? AND school_id = ? AND environment = ? AND status = 'pending' AND revision = ?`,
        args: [f.outcome, f.reason ?? f.outcome, f.providerRef, intentId, schoolId, env, f.revision],
      });
      if (w.rowsAffected !== 1) return fail(c, 409, "intent_state_conflict", "Payment intent changed concurrently.");
      await logActivity({
        actor,
        action: "schools.subscription_intent_" + f.outcome,
        entityType: "school",
        entityId: schoolId,
        summary: `Reconciled subscription payment intent as ${f.outcome}`,
        after: { intentId, outcome: f.outcome, providerRef: f.providerRef },
        ip: clientIp(c),
      });
      return c.json({ ok: true, status: f.outcome });
    }

    // Verified payment -> atomically mark intent verified AND grant/extend school subscription entitlement
    const entId = newId("sse");
    try {
      await executeBatch([
        {
          sql: `UPDATE school_subscription_payment_intents
                SET status = 'verified', provider_ref = ?, verified_at = datetime('now'), revision = revision + 1, updated_at = datetime('now')
                WHERE id = ? AND school_id = ? AND environment = ? AND status = 'pending' AND revision = ?`,
          args: [f.providerRef, intentId, schoolId, env, f.revision],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO school_subscription_entitlements
                (id, school_id, environment, owner_id, contract_id, offer_id, funding_policy, status, current_cycle_id, current_period_start, current_period_end, grace_until, changed_by)
                VALUES (?, ?, ?, ?, ?, ?, 'institutional_rail', 'active', ?, ?, ?, ?, ?)
                ON CONFLICT(school_id, environment, contract_id) DO UPDATE SET
                  status='active',
                  current_cycle_id=excluded.current_cycle_id,
                  current_period_start=excluded.current_period_start,
                  current_period_end=excluded.current_period_end,
                  grace_until=excluded.grace_until,
                  revision=revision+1,
                  changed_by=excluded.changed_by,
                  changed_at=datetime('now')`,
          args: [
            entId,
            schoolId,
            env,
            String(intent.owner_id),
            String(intent.contract_id),
            String(intent.offer_id),
            String(intent.cycle_id),
            String(intent.period_start),
            String(intent.period_end),
            String(intent.grace_until),
            actor.sub,
          ],
        },
      ]);
    } catch (e) {
      if (isAtomicAbort(e) || String(e).includes("UNIQUE constraint")) {
        return fail(c, 409, "reconciliation_conflict", "Cycle was already settled or intent changed concurrently.");
      }
      throw e;
    }

    await logActivity({
      actor,
      action: "schools.subscription_intent_verified",
      entityType: "school",
      entityId: schoolId,
      summary: "Verified institutional subscription payment and activated entitlement",
      after: { intentId, providerRef: f.providerRef },
      ip: clientIp(c),
    });
    return c.json({ ok: true, status: "verified" });
  },
);

// ============================================================================
// PART B: LIVE TUITION CHECKOUT INTENTS, VERIFIED RECEIPTS & REVERSALS
// ============================================================================

routes.get("/academic/me/tuition-payment-intents", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await tuitionReady())) return c.json({ ready: false, intents: [], receipts: [] });
  const actor = c.get("user").sub;
  const rawLimit = Number(c.req.query("limit") ?? 100);
  const rawOffset = Number(c.req.query("offset") ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 100;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  const [intentsRes, receiptsRes, intentCountRes, receiptCountRes] = await Promise.all([
    db.execute({
      sql: `SELECT * FROM school_tuition_payment_intents
            WHERE payer_id = ? AND environment = ?
            ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      args: [actor, env, limit, offset],
    }),
    db.execute({
      sql: `SELECT r.*, f.id AS refund_id, f.status AS refund_status, f.revision AS refund_revision, f.reviewed_at AS refund_reviewed_at
            FROM school_tuition_live_receipts r
            LEFT JOIN school_tuition_live_refunds f ON f.receipt_id = r.id AND f.status != 'rejected'
            WHERE r.payer_id = ? AND r.environment = ?
            ORDER BY r.paid_at DESC LIMIT ? OFFSET ?`,
      args: [actor, env, limit, offset],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS c FROM school_tuition_payment_intents WHERE payer_id = ? AND environment = ?`,
      args: [actor, env],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS c FROM school_tuition_live_receipts WHERE payer_id = ? AND environment = ?`,
      args: [actor, env],
    }),
  ]);
  const totalIntents = Number((intentCountRes.rows[0] as Row | undefined)?.c ?? intentsRes.rows.length);
  const totalReceipts = Number((receiptCountRes.rows[0] as Row | undefined)?.c ?? receiptsRes.rows.length);
  return c.json({
    ready: true,
    environment: env,
    pagination: {
      limit,
      offset,
      totalIntents,
      totalReceipts,
      hasMoreIntents: offset + intentsRes.rows.length < totalIntents,
      hasMoreReceipts: offset + receiptsRes.rows.length < totalReceipts,
    },
    intents: intentsRes.rows.map((r) => shapeTuitionIntent(r as Row)),
    receipts: receiptsRes.rows.map((r) => ({
      id: String(r.id),
      obligationId: String(r.obligation_id),
      schoolId: String(r.school_id),
      amountUgx: Number(r.amount_ugx),
      method: String(r.method),
      provider: r.provider ? String(r.provider) : null,
      providerRef: r.provider_ref ? String(r.provider_ref) : null,
      paidAt: String(r.paid_at),
      refund: r.refund_id
        ? {
            id: String(r.refund_id),
            status: String(r.refund_status),
            revision: Number(r.refund_revision),
            reviewedAt: r.refund_reviewed_at ? String(r.refund_reviewed_at) : null,
          }
        : null,
    })),
  });
});

/**
 * Initiates a tuition payment (partial or full) using Peebee Wallet or an approved Peebee payment rail.
 * - Live mode requires active, unexpired 'tuition_billing' live authorization for the school.
 * - Wallet payments debit & issue an immutable receipt atomically.
 * - External rails (mtn_momo / airtel_money / card) create a 'pending' intent;
 *   tuition is NEVER marked paid until authoritative verification!
 */
routes.post("/academic/me/tuition-obligations/:id/pay-intent", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await tuitionReady())) return fail(c, 503, "tuition_unavailable", "Tuition payment rails are unavailable.");
  const actor = c.get("user").sub;
  const obligationId = c.req.param("id") ?? "";

  const parsed = z
    .object({
      revision: z.number().int().min(1),
      amountUgx: z.number().int().min(1).max(1_000_000_000),
      expectedBalanceUgx: z.number().int().min(1).max(1_000_000_000),
      method: z.enum(["wallet", "mtn_momo", "airtel_money", "card"]),
      payerPhone: z.string().trim().min(9).max(20).optional(),
      requestId: uuidSchema,
      confirmed: z.literal(true),
    })
    .strict()
    .refine((x) => x.amountUgx <= x.expectedBalanceUgx, { message: "Amount cannot exceed expected remaining balance." })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const f = parsed.data;

  // Idempotent replay check
  const prior = (
    await db.execute({
      sql: `SELECT * FROM school_tuition_payment_intents
            WHERE payer_id = ? AND environment = ? AND request_id = ?`,
      args: [actor, env, f.requestId],
    })
  ).rows[0] as Row | undefined;
  if (prior) {
    if (
      String(prior.obligation_id) === obligationId &&
      Number(prior.amount_ugx) === f.amountUgx &&
      Number(prior.expected_balance_ugx) === f.expectedBalanceUgx &&
      String(prior.method) === f.method
    ) {
      return c.json({ ok: true, intent: shapeTuitionIntent(prior), replayed: true });
    }
    return fail(c, 409, "idempotency_conflict", "This requestId was already used with different tuition payment terms.");
  }

  const ob = (
    await db.execute({
      sql: `SELECT t.*
            FROM school_tuition_obligations t
            JOIN edu_schools s ON s.id = t.school_id
            WHERE t.id = ? AND t.environment = ? AND t.payer_id = ? AND t.status = 'issued' AND t.revision = ?
              AND s.status = 'active' AND s.owner_id = t.owner_id
              AND ${schoolLiveAuthorizedSQL(env, "s.id", "s.owner_id", "tuition_billing")}`,
      args: [obligationId, env, actor, f.revision],
    })
  ).rows[0] as Row | undefined;
  if (!ob) {
    return fail(c, 409, "obligation_unavailable", "Issued tuition obligation, current revision, and live tuition authorization are required.");
  }

  const schoolId = String(ob.school_id);
  const ownerId = String(ob.owner_id);
  const paidRow = (
    await db.execute({
      sql: `SELECT COALESCE(SUM(r.amount_ugx), 0) AS paid
            FROM school_tuition_live_receipts r
            WHERE r.obligation_id = ? AND r.environment = ?
              AND NOT EXISTS(SELECT 1 FROM school_tuition_live_refunds rf WHERE rf.receipt_id = r.id AND rf.status = 'approved')`,
      args: [obligationId, env],
    })
  ).rows[0];
  const netUgx = Number(ob.gross_ugx) - Number(ob.waiver_ugx);
  const remainingUgx = netUgx - Number(paidRow?.paid ?? 0);
  if (remainingUgx !== f.expectedBalanceUgx || f.amountUgx > remainingUgx) {
    return fail(c, 409, "balance_changed", "The remaining tuition balance changed. Refresh and review before paying.");
  }

  const intentId = newId("tpi");
  const ledgerKey = `school-tuition-${env}:${actor}:${f.requestId}`;

  if (f.method === "wallet") {
    const receiptId = newId("tlr");
    const movements = await primaryWalletMovementStatements({
      userId: actor,
      amount: f.amountUgx,
      environment: env,
      type: "order_payment",
      note: `School tuition payment (${String(ob.label)})`,
      idempotencyKey: ledgerKey,
    });
    if (!movements) {
      return fail(c, 409, "wallet_inactive", "Activate your personal wallet before paying tuition.");
    }
    try {
      await executeBatch([
        {
          sql: `INSERT INTO school_tuition_payment_intents
                (id, obligation_id, school_id, environment, owner_id, payer_id, obligation_revision, amount_ugx, expected_balance_ugx, method, provider, request_id, ledger_key, receipt_id, status, verified_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'wallet', 'peebee_wallet', ?, ?, ?, 'verified', datetime('now'))`,
          args: [intentId, obligationId, schoolId, env, ownerId, actor, f.revision, f.amountUgx, f.expectedBalanceUgx, f.requestId, ledgerKey, receiptId],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO school_tuition_live_receipts
                (id, intent_id, obligation_id, school_id, environment, owner_id, payer_id, obligation_revision, amount_ugx, expected_balance_ugx, method, provider, request_id, ledger_key)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'wallet', 'peebee_wallet', ?, ?)`,
          args: [receiptId, intentId, obligationId, schoolId, env, ownerId, actor, f.revision, f.amountUgx, f.expectedBalanceUgx, f.requestId, ledgerKey],
        },
        requireChangedRow,
        ...movements,
      ]);
    } catch (e) {
      if (isAtomicAbort(e) || String(e).includes("UNIQUE constraint")) {
        return fail(c, 409, "payment_conflict", "Insufficient wallet balance, duplicate request, or changed obligation. Nothing was charged.");
      }
      throw e;
    }
    const saved = (await db.execute({ sql: "SELECT * FROM school_tuition_payment_intents WHERE id=?", args: [intentId] })).rows[0] as Row;
    return c.json({ ok: true, intent: shapeTuitionIntent(saved), receiptId }, 201);
  }

  // External rail (mtn_momo / airtel_money / card) -> pending until verified!
  const rail = await resolveCollectionProvider(env, f.method);
  if ("error" in rail) return fail(c, 409, rail.error, rail.message);

  const providerRef = `PBTUI-${env.toUpperCase()}-${intentId}`;
  const ins = await db.execute({
    sql: `INSERT OR IGNORE INTO school_tuition_payment_intents
          (id, obligation_id, school_id, environment, owner_id, payer_id, obligation_revision, amount_ugx, expected_balance_ugx, method, provider, provider_ref, payer_phone, request_id, ledger_key, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    args: [
      intentId,
      obligationId,
      schoolId,
      env,
      ownerId,
      actor,
      f.revision,
      f.amountUgx,
      f.expectedBalanceUgx,
      f.method,
      rail.provider,
      providerRef,
      f.payerPhone ?? null,
      f.requestId,
      ledgerKey,
    ],
  });
  if (ins.rowsAffected !== 1) return fail(c, 409, "duplicate_request", "Duplicate tuition payment request.");
  const saved = (await db.execute({ sql: "SELECT * FROM school_tuition_payment_intents WHERE id=?", args: [intentId] })).rows[0] as Row;
  return c.json({ ok: true, intent: shapeTuitionIntent(saved) }, 201);
});

/**
 * Authoritative reconciliation for a pending external-rail tuition payment intent.
 * Atomically issues the immutable receipt ONLY when outcome='verified' and remaining balance still covers the payment.
 */
routes.post(
  "/admin/schools/:schoolId/tuition/payment-intents/:intentId/reconcile",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const env = await getSchoolEnvironment();
    if (!env || !(await tuitionReady())) return fail(c, 503, "tuition_unavailable", "Tuition reconciliation unavailable.");
    const schoolId = c.req.param("schoolId") ?? "";
    const intentId = c.req.param("intentId") ?? "";
    const actor = c.get("user");
    const parsed = z
      .object({
        revision: revSchema,
        outcome: z.enum(["verified", "failed", "expired", "cancelled"]),
        providerRef: z.string().trim().min(3).max(160),
        reason: z.string().trim().max(300).optional(),
        confirmed: z.literal(true),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const f = parsed.data;

    const intent = (
      await db.execute({
        sql: "SELECT * FROM school_tuition_payment_intents WHERE id=? AND school_id=? AND environment=?",
        args: [intentId, schoolId, env],
      })
    ).rows[0] as Row | undefined;
    if (!intent) return fail(c, 404, "not_found", "Tuition payment intent not found.");

    if (String(intent.status) === f.outcome && String(intent.provider_ref ?? "") === f.providerRef) {
      return c.json({ ok: true, intent: shapeTuitionIntent(intent), replayed: true });
    }
    if (String(intent.status) !== "pending" || Number(intent.revision) !== f.revision) {
      return fail(c, 409, "intent_state_conflict", "Tuition payment intent is no longer pending or revision is stale.");
    }

    if (f.outcome !== "verified") {
      const w = await db.execute({
        sql: `UPDATE school_tuition_payment_intents
              SET status=?, failure_reason=?, provider_ref=?, revision=revision+1, updated_at=datetime('now')
              WHERE id=? AND school_id=? AND environment=? AND status='pending' AND revision=?`,
        args: [f.outcome, f.reason ?? f.outcome, f.providerRef, intentId, schoolId, env, f.revision],
      });
      if (w.rowsAffected !== 1) return fail(c, 409, "intent_state_conflict", "Intent changed concurrently.");
      return c.json({ ok: true, status: f.outcome });
    }

    const receiptId = newId("tlr");
    try {
      await executeBatch([
        {
          sql: `UPDATE school_tuition_payment_intents
                SET status='verified', provider_ref=?, receipt_id=?, verified_at=datetime('now'), revision=revision+1, updated_at=datetime('now')
                WHERE id=? AND school_id=? AND environment=? AND status='pending' AND revision=?`,
          args: [f.providerRef, receiptId, intentId, schoolId, env, f.revision],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO school_tuition_live_receipts
                (id, intent_id, obligation_id, school_id, environment, owner_id, payer_id, obligation_revision, amount_ugx, expected_balance_ugx, method, provider, provider_ref, request_id, ledger_key)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            receiptId,
            intentId,
            String(intent.obligation_id),
            schoolId,
            env,
            String(intent.owner_id),
            String(intent.payer_id),
            Number(intent.obligation_revision),
            Number(intent.amount_ugx),
            Number(intent.expected_balance_ugx),
            String(intent.method),
            intent.provider ? String(intent.provider) : null,
            f.providerRef,
            String(intent.request_id),
            String(intent.ledger_key),
          ],
        },
        requireChangedRow,
      ]);
    } catch (e) {
      if (isAtomicAbort(e) || String(e).includes("UNIQUE constraint")) {
        return fail(c, 409, "reconciliation_conflict", "Receipt already recorded or intent changed concurrently.");
      }
      throw e;
    }

    await logActivity({
      actor,
      action: "schools.tuition_intent_verified",
      entityType: "school",
      entityId: schoolId,
      summary: "Verified tuition payment intent and issued immutable receipt",
      after: { intentId, receiptId, providerRef: f.providerRef },
      ip: clientIp(c),
    });
    return c.json({ ok: true, status: "verified", receiptId });
  },
);

/**
 * Safe closure & authorized reversal: bursar proposes reversal of a live receipt,
 * school owner independently approves and credits the payer's wallet atomically.
 * Remains available even if live tuition billing is suspended so existing obligations can close safely.
 */
routes.post("/schools/:schoolId/tuition-live-refunds", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await tuitionReady())) return fail(c, 503, "tuition_unavailable", "Tuition refunds unavailable.");
  const actor = c.get("user").sub;
  const schoolId = c.req.param("schoolId") ?? "";
  const parsed = z
    .object({ receiptId: idSchema, reason: reasonSchema, confirmed: z.literal(true) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const fid = newId("tlf");
  const w = await db.execute({
    sql: `INSERT OR IGNORE INTO school_tuition_live_refunds
          (id, receipt_id, school_id, environment, owner_id, proposed_by, reason, status)
          SELECT ?, r.id, r.school_id, r.environment, r.owner_id, caller.id, ?, 'proposed'
          FROM school_tuition_live_receipts r
          JOIN edu_schools s ON s.id = r.school_id AND s.owner_id = r.owner_id
          JOIN users caller ON caller.id = ?
          WHERE r.id = ? AND r.school_id = ? AND r.environment = ?
            AND caller.id <> s.owner_id
            AND ${staffAuthoritySQL("s.id", "caller.id", "bursar", env)}`,
    args: [fid, parsed.data.reason, actor, parsed.data.receiptId, schoolId, env],
  });
  return w.rowsAffected === 1
    ? c.json({ ok: true, id: fid }, 201)
    : fail(c, 409, "refund_proposal_conflict", "Verified bursar role and unreversed receipt are required.");
});

routes.post("/schools/:schoolId/tuition-live-refunds/:refundId/review", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await tuitionReady())) return fail(c, 503, "tuition_unavailable", "Tuition refund review unavailable.");
  const actor = c.get("user").sub;
  const schoolId = c.req.param("schoolId") ?? "";
  const refundId = c.req.param("refundId") ?? "";
  const parsed = z
    .object({ revision: revSchema, approve: z.boolean(), reason: reasonSchema, confirmed: z.literal(true) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const f = parsed.data;

  const row = (
    await db.execute({
      sql: `SELECT rf.*, r.payer_id, r.amount_ugx
            FROM school_tuition_live_refunds rf
            JOIN school_tuition_live_receipts r ON r.id = rf.receipt_id
            JOIN edu_schools s ON s.id = rf.school_id
            JOIN users caller ON caller.id = ?
            WHERE rf.id = ? AND rf.school_id = ? AND rf.environment = ?
              AND s.owner_id = caller.id AND ${staffVerifiedUserSQL("caller")}`,
      args: [actor, refundId, schoolId, env],
    })
  ).rows[0] as Row | undefined;
  if (!row) return fail(c, 404, "not_found", "Refund request not found.");

  if (String(row.status) === "approved" && f.approve && Number(row.revision) === f.revision + 1) {
    return c.json({ ok: true, replayed: true });
  }
  if (String(row.status) !== "proposed" || Number(row.revision) !== f.revision || String(row.proposed_by) === actor) {
    return fail(c, 409, "refund_conflict", "Independent owner approval and current proposed revision are required.");
  }

  const ledgerKey = `school-tuition-refund-${env}:${refundId}`;
  const movements = f.approve
    ? await primaryWalletMovementStatements({
        userId: String(row.payer_id),
        amount: Number(row.amount_ugx),
        environment: env,
        type: "refund",
        note: `School tuition receipt reversal ${refundId}`,
        idempotencyKey: ledgerKey,
      })
    : [];
  if (f.approve && !movements) {
    return fail(c, 409, "payer_wallet_unavailable", "Payer wallet unavailable for atomic refund credit.");
  }

  try {
    await executeBatch([
      {
        sql: `UPDATE school_tuition_live_refunds
              SET status = ?, revision = revision + 1, reviewed_by = ?, reviewed_at = datetime('now'), review_reason = ?, ledger_key = ?
              WHERE id = ? AND school_id = ? AND environment = ? AND status = 'proposed' AND revision = ? AND proposed_by <> ?`,
        args: [
          f.approve ? "approved" : "rejected",
          actor,
          f.reason,
          f.approve ? ledgerKey : null,
          refundId,
          schoolId,
          env,
          f.revision,
          actor,
        ],
      },
      requireChangedRow,
      ...(movements ?? []),
    ]);
  } catch (e) {
    if (isAtomicAbort(e) || String(e).includes("UNIQUE constraint")) {
      return fail(c, 409, "refund_conflict", "Refund already processed or state changed concurrently.");
    }
    throw e;
  }
  return c.json({ ok: true, status: f.approve ? "approved" : "rejected" });
});
