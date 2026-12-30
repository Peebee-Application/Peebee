/**
 * A customer cashing out deposited cash to mobile money. Off until an admin turns it on (Admin → Wallet credit), and then
 * guarded: money deposited in the last N days can't leave, one request can take only a share of the cash, there is a daily
 * limit, and a withdrawal that follows a recent bonus waits for an admin. Credit (bonuses, cashback, covered fees) is never
 * withdrawable — it isn't part of the cash balance this works from.
 */
import { withdrawalNumberBlocked } from "../account/number-verification.js";
import { withdrawableCash } from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { isD1Overloaded } from "../lib/d1-load.js";
import { newId } from "../lib/ids.js";
import { clientIp, consume, tooManyRequests } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, getWalletAccountSettings, type PlatformEnvironment } from "../lib/settings.js";
import { getCreditConfig } from "../offers/config.js";
import { checkPaymentStatus, prepareWalletDispatch, paymentProviderErrorResponse, paymentProviderHttpStatus, UnsupportedNetworkError } from "../payments/service.js";
import { frozenBody, walletIsFrozen } from "./freeze.js";
import { requireActivePersonalWallet } from "./personal-wallet.js";
import { walletMovementId } from "./movement-attempt.js";

type Row = Record<string, unknown>;

export const customerWithdrawalRoutes = new Hono();

const colFor = (env: PlatformEnvironment) => (env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance");

function isAtomicAbort(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("abort_atomic_write") || msg.includes("bad JSON path");
}

/** What this customer could take out right now, and why not if it is nothing. */
export async function withdrawalAllowance(userId: string, env: PlatformEnvironment): Promise<{ cash: number; locked: number; withdrawnToday: number; allowed: number; enabled: boolean; lockDays: number }> {
  const cfg = await getCreditConfig();
  const w = cfg.withdrawal;
  const cash = Number(((await db.execute({ sql: `SELECT ${colFor(env)} AS b FROM users WHERE id = ?`, args: [userId] })).rows[0] as Row | undefined)?.b ?? 0);
  const lockWindow = `-${Math.max(0, w.lockDays)} days`;
  const [lockedTopupRes, lockedTransferRes, lockedExternalRefundRes, todayRes] = await Promise.all([
    db.execute({
      sql: `SELECT COALESCE(SUM(COALESCE(cash_credited, amount)), 0) AS s FROM wallet_topups
            WHERE user_id = ? AND status = 'successful' AND environment = ? AND created_at > datetime('now', ?)`,
      args: [userId, env, lockWindow],
    }).catch(() => ({ rows: [{ s: 0 }] as Row[] })),
    // Incoming P2P transfers within lockDays are also locked so fresh deposits
    // cannot bypass lockDays by bouncing through a second account.
    db.execute({
      sql: `SELECT COALESCE(SUM(amount), 0) AS s FROM wallet_ledger
            WHERE user_id = ? AND type = 'transfer_in' AND amount > 0 AND environment = ?
              AND counterparty_id IS NOT NULL AND counterparty_id != ?
              AND created_at > datetime('now', ?)`,
      args: [userId, env, userId, lockWindow],
    }).catch(() => ({ rows: [{ s: 0 }] as Row[] })),
    // External card/mobile-money order collections refunded to wallet within lockDays
    // must stay locked just like fresh top-ups.
    db.execute({
      sql: `SELECT COALESCE(SUM(wl.amount), 0) AS s FROM wallet_ledger wl
            WHERE wl.user_id = ? AND wl.type = 'refund' AND wl.amount > 0 AND wl.environment = ?
              AND wl.order_id IS NOT NULL AND wl.created_at > datetime('now', ?)
              AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = wl.order_id AND p.type = 'collection' AND p.status = 'successful' AND p.provider != 'wallet')`,
      args: [userId, env, lockWindow],
    }).catch(() => ({ rows: [{ s: 0 }] as Row[] })),
    db.execute({
      sql: `SELECT COALESCE(SUM(amount), 0) AS s FROM customer_withdrawals WHERE user_id = ? AND environment = ? AND status IN ('review', 'pending', 'successful') AND created_at >= datetime('now', 'start of day')`,
      args: [userId, env],
    }),
  ]);
  const lockedSum = Number((lockedTopupRes.rows[0] as Row).s) + Number((lockedTransferRes.rows[0] as Row).s) + Number((lockedExternalRefundRes.rows[0] as Row).s);
  const locked = Math.min(Math.max(0, cash), lockedSum);
  const withdrawnToday = Number((todayRes.rows[0] as Row).s);
  return { cash, locked, withdrawnToday, allowed: withdrawableCash(cfg, { cashBalance: Math.max(0, cash), lockedCash: locked, withdrawnToday }), enabled: cfg.enabled && w.enabled, lockDays: w.lockDays };
}

customerWithdrawalRoutes.get("/wallet/withdrawals", requireAuth, requireRole("customer"), requireActivePersonalWallet, async (c) => {
  const user = c.get("user");
  const env = await getPlatformEnvironment();
  if (!(await hasTable("customer_withdrawals"))) return c.json({ enabled: false, withdrawals: [], allowed: 0 });
  const [allowance, list] = await Promise.all([
    withdrawalAllowance(user.sub, env),
    db.execute({ sql: "SELECT id, amount, status, msisdn, review_reason, created_at FROM customer_withdrawals WHERE user_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 20", args: [user.sub, env] }),
  ]);
  const cfg = await getCreditConfig();
  return c.json({ ...allowance, minAmount: cfg.withdrawal.minAmount, withdrawals: list.rows });
});

const withdrawSchema = z.object({ amount: z.number().int().positive().max(100_000_000), msisdn: z.string().trim().min(6).max(20), attemptKey: z.string().trim().min(8).max(80).optional() });

customerWithdrawalRoutes.post("/wallet/withdraw", requireAuth, requireRole("customer"), requireActivePersonalWallet, async (c) => {
  const user = c.get("user");
  if (!(await hasTable("customer_withdrawals"))) return c.json({ error: "migration_pending", message: "Withdrawals aren't available yet." }, 503);
  const parsed = withdrawSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const env = await getPlatformEnvironment();
  const { amount, msisdn, attemptKey } = parsed.data;
  const id = await walletMovementId("cwd", user.sub, env, attemptKey);
  const current = async () => (await db.execute({
    sql: `SELECT id, status, amount, msisdn FROM customer_withdrawals WHERE user_id = ? AND environment = ?
          AND (id = ? OR (amount = ? AND msisdn = ? AND status IN ('review', 'pending')))
          ORDER BY id = ? DESC, created_at ASC LIMIT 1`,
    args: [user.sub, env, id, amount, msisdn, id],
  })).rows[0] as Row | undefined;
  const replay = (row: Row) => (
    Number(row.amount) === amount && row.msisdn === msisdn
      ? c.json({ id: row.id, status: row.status, replay: true }, row.status === "pending" || row.status === "review" ? 202 : 200)
      : c.json({ error: "idempotency_key_reused", message: "This withdrawal attempt is already used for another amount or number." }, 409)
  );
  const existing = await current();
  if (existing) return replay(existing);
  const [cfg, accountSettings] = await Promise.all([getCreditConfig(), getWalletAccountSettings()]);
  const w = cfg.withdrawal;
  if (!cfg.enabled || !w.enabled) return c.json({ error: "not_available", message: "Cashing out isn't available. Your wallet balance can be spent on Peebee." }, 403);
  if (user.guestOrderId) return c.json({ error: "guest_scope" }, 403);

  const quota = await consume(`wallet-withdraw:${user.sub}`, accountSettings.transferPerHour, 60 * 60);
  if (!quota.allowed) return tooManyRequests(c, quota, "Too many withdrawal requests just now. Please try again later.");

  const allowance = await withdrawalAllowance(user.sub, env);
  if (amount < w.minAmount) return c.json({ error: "below_minimum", message: `The smallest withdrawal is UGX ${w.minAmount.toLocaleString("en-UG")}.` }, 409);
  if (amount > allowance.allowed) {
    const why = allowance.locked > 0 && allowance.cash - allowance.locked < amount
      ? `Money you added in the last ${w.lockDays} day${w.lockDays === 1 ? "" : "s"} can't be withdrawn yet. You can take out up to UGX ${allowance.allowed.toLocaleString("en-UG")} now.`
      : `You can withdraw up to UGX ${allowance.allowed.toLocaleString("en-UG")} right now.`;
    return c.json({ error: "amount_too_high", message: why, allowed: allowance.allowed }, 409);
  }

  const numberBlocked = await withdrawalNumberBlocked(user.sub, msisdn);
  if (numberBlocked) return c.json(numberBlocked, 409);

  // A withdrawal soon after a bonus waits for an admin to look at it.
  let review = false;
  if (w.reviewIfWithinDays > 0 && (await hasTable("credit_ledger"))) {
    const bonus = await db.execute({ sql: "SELECT 1 FROM credit_ledger WHERE user_id = ? AND type = 'bonus' AND environment = ? AND created_at > datetime('now', ?) LIMIT 1", args: [user.sub, env, `-${w.reviewIfWithinDays} days`] });
    review = bonus.rows.length > 0;
  }

  if (await walletIsFrozen(user.sub)) return c.json(frozenBody(), 409);
  const col = colFor(env);
  let dispatch: Awaited<ReturnType<typeof prepareWalletDispatch>> | undefined;
  if (!review) {
    try {
      dispatch = await prepareWalletDispatch("disbursement", { referenceId: id, msisdn, amount, forceMock: env === "sandbox" });
    } catch (err) {
      if (err instanceof UnsupportedNetworkError) return c.json({ error: "unsupported_network", message: err.message }, 400);
      return c.json(paymentProviderErrorResponse(err, "Couldn't prepare the withdrawal. Your balance has not changed."), paymentProviderHttpStatus(err));
    }
  }
  const note = review ? "Withdrawal (awaiting review)" : "Withdrawal to mobile money";
  // Atomically debit the balance, re-check deposit lock / daily limit / max share,
  // log the wallet ledger entry, and insert customer_withdrawals in one batch so
  // concurrent requests cannot bypass lockDays, dailyLimit, or maxSharePercent.
  const limitClauses: string[] = [`${col} >= ?`, `${col} - ? >= ?`,
    "NOT EXISTS (SELECT 1 FROM customer_withdrawals WHERE user_id = ? AND environment = ? AND amount = ? AND msisdn = ? AND status IN ('review', 'pending'))"];
  const limitArgs: unknown[] = [amount, amount, allowance.locked, user.sub, env, amount, msisdn];
  if (w.dailyLimit > 0) {
    limitClauses.push(
      `(SELECT COALESCE(SUM(amount), 0) FROM customer_withdrawals WHERE user_id = ? AND environment = ? AND status IN ('review', 'pending', 'successful') AND created_at >= datetime('now', 'start of day')) + ? <= ?`,
    );
    limitArgs.push(user.sub, env, amount, w.dailyLimit);
  }
  if (w.maxPercentPerRequest > 0 && w.maxPercentPerRequest < 100) {
    limitClauses.push(`? <= CAST((${col} * ?) / 100 AS INTEGER)`);
    limitArgs.push(amount, w.maxPercentPerRequest);
  }
  try {
    await executeBatch([
      {
        sql: `UPDATE users SET ${col} = ${col} - ?, updated_at = datetime('now') WHERE id = ? AND ${limitClauses.join(" AND ")}`,
        args: [amount, user.sub, ...limitArgs],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
              SELECT ?, id, 'adjustment', ?, ${col}, ?, ? FROM users WHERE id = ?`,
        args: [newId("wl"), -amount, note, env, user.sub],
      },
      {
        sql: `INSERT INTO customer_withdrawals (id, user_id, amount, msisdn, status, review_reason, environment, provider, provider_ref, network) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, user.sub, amount, msisdn, review ? "review" : "pending", review ? `Bonus received in the last ${w.reviewIfWithinDays} days` : null, env, dispatch?.provider ?? null, dispatch?.providerRef ?? null, dispatch?.network ?? null],
      },
    ]);
  } catch {
    const raced = await current();
    if (raced) return replay(raced);
    if (await walletIsFrozen(user.sub)) return c.json(frozenBody(), 409);
    const fresh = await withdrawalAllowance(user.sub, env);
    if (amount > fresh.allowed) {
      return c.json({ error: "amount_too_high", message: `You can withdraw up to UGX ${fresh.allowed.toLocaleString("en-UG")} right now.`, allowed: fresh.allowed }, 409);
    }
    return c.json({ error: "insufficient_wallet_balance" }, 409);
  }
  const balance = Number(((await db.execute({ sql: `SELECT ${col} AS b FROM users WHERE id = ?`, args: [user.sub] })).rows[0] as Row | undefined)?.b ?? 0);
  if (review) return c.json({ id, status: "review", message: "Your withdrawal is being checked. It usually takes a short while.", balance }, 202);
  return disburse(c, id, env, balance, dispatch!);
});

async function failAndRefundWithdrawal(id: string, userId: string, amount: number, env: PlatformEnvironment, note: string, reviewedBy?: string): Promise<boolean> {
  const col = colFor(env);
  try {
    await executeBatch([
      {
        sql: `UPDATE customer_withdrawals SET status = ?, reviewed_by = COALESCE(?, reviewed_by), updated_at = datetime('now')
              WHERE id = ? AND user_id = ? AND environment = ? AND status = ?`,
        args: [reviewedBy ? "rejected" : "failed", reviewedBy ?? null, id, userId, env, reviewedBy ? "review" : "pending"],
      },
      requireChangedRow,
      {
        sql: `UPDATE users SET ${col} = ${col} + ?, updated_at = datetime('now') WHERE id = ?`,
        args: [amount, userId],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
              SELECT ?, id, 'adjustment', ?, ${col}, ?, ? FROM users WHERE id = ?`,
        args: [newId("wl"), amount, note, env, userId],
      },
    ]);
    return true;
  } catch (err) {
    if (isAtomicAbort(err)) return false;
    throw err;
  }
}

async function disburse(c: { json: (b: unknown, s?: 202) => Response }, id: string, env: PlatformEnvironment, balance: number, dispatch: Awaited<ReturnType<typeof prepareWalletDispatch>>) {
  try {
    const initiated = await dispatch.start();
    if (initiated.providerRef) {
      await db.execute({
        sql: "UPDATE customer_withdrawals SET provider_ref = ?, updated_at = datetime('now') WHERE id = ? AND environment = ? AND provider = ? AND status = 'pending'",
        args: [initiated.providerRef, id, env, dispatch.provider],
      });
    }
  } catch {
    // The provider call may have happened even when the transport or final local write failed.
    // Keep the debit and the pre-saved lookup reference; only verified terminal failure refunds.
    console.warn("Customer withdrawal awaiting provider reconciliation:", id, dispatch.provider);
  }
  return c.json({ id, status: "pending", balance }, 202);
}

customerWithdrawalRoutes.get("/wallet/withdrawals/:id/refresh", requireAuth, requireRole("customer"), requireActivePersonalWallet, async (c) => {
  const user = c.get("user");
  const row = (await db.execute({ sql: "SELECT * FROM customer_withdrawals WHERE id = ? AND user_id = ? AND environment = ?", args: [c.req.param("id") as string, user.sub, await getPlatformEnvironment()] })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const settled = await settleWithdrawalStatus(row);
  return c.json({ withdrawal: { id: settled.id, amount: settled.amount, status: settled.status, created_at: settled.created_at } });
});

/** Looks at the provider and finishes a pending withdrawal: success is final, failure atomically puts the money back once. */
export async function settleWithdrawalStatus(row: Row): Promise<Row> {
  if (row.status !== "pending" || !row.provider || (row.environment === "sandbox" && !String(row.provider).endsWith("_mock"))) return row;
  const status = await checkPaymentStatus({
    provider: String(row.provider), provider_ref: typeof row.provider_ref === "string" ? row.provider_ref : null,
    walletExternalReference: String(row.id), created_at: String(row.created_at), type: "disbursement",
    expectedAmount: Number(row.amount), expectedCurrency: "UGX",
  }).catch(() => "unknown" as const);
  if (status !== "successful" && status !== "failed") {
    await db.execute({ sql: "UPDATE customer_withdrawals SET updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [String(row.id)] });
    return row;
  }
  if (status === "failed") {
    const env: PlatformEnvironment = row.environment === "sandbox" ? "sandbox" : "live";
    const changed = await failAndRefundWithdrawal(String(row.id), String(row.user_id), Number(row.amount), env, "Withdrawal failed — returned to your wallet");
    if (changed) return { ...row, status: "failed" };
  } else {
    const changed = await db.execute({
      sql: "UPDATE customer_withdrawals SET status = 'successful', updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'pending'",
      args: [String(row.id), String(row.environment)],
    });
    if (changed.rowsAffected) return { ...row, status: "successful" };
  }
  const latest = await db.execute({ sql: "SELECT status FROM customer_withdrawals WHERE id = ? AND environment = ?", args: [String(row.id), String(row.environment)] });
  return { ...row, status: latest.rows[0]?.status ?? row.status };
}

/** Background sweep for pending customer withdrawals so failed disbursements automatically refund even if the user closed the app. */
export async function sweepPendingCustomerWithdrawals(limit = 50): Promise<{ checked: number; succeeded: number; failed: number; errors: number }> {
  const out = { checked: 0, succeeded: 0, failed: 0, errors: 0 };
  if (!(await hasTable("customer_withdrawals"))) return out;
  const due = await db.execute({
    sql: `SELECT * FROM customer_withdrawals
          WHERE status = 'pending' AND (provider_ref IS NOT NULL OR provider = 'yo')
            AND created_at <= datetime('now', '-1 minutes')
            AND (created_at > datetime('now', '-60 minutes')
                 OR (created_at > datetime('now', '-1 days') AND updated_at <= datetime('now', '-10 minutes'))
                 OR (created_at > datetime('now', '-3 days') AND updated_at <= datetime('now', '-60 minutes')))
          ORDER BY created_at LIMIT ?`,
    args: [limit],
  }).catch((err) => {
    if (isD1Overloaded(err)) throw err;
    return { rows: [] as Row[] };
  });
  for (const raw of due.rows as Row[]) {
    out.checked += 1;
    try {
      const settled = await settleWithdrawalStatus(raw);
      if (settled.status === "successful") out.succeeded += 1;
      else if (settled.status === "failed") out.failed += 1;
    } catch (err) {
      if (isD1Overloaded(err)) throw err;
      out.errors += 1;
      console.error("Customer withdrawal sweep failed for", raw.id, err);
    }
  }
  return out;
}

/** Settle a pending customer withdrawal referenced by a payment provider webhook. */
export async function settleCustomerWithdrawalByReference(reference: string, provider: string): Promise<{ matched: boolean; settled: boolean }> {
  if (!(await hasTable("customer_withdrawals"))) return { matched: false, settled: false };
  const res = await db.execute({
    sql: "SELECT * FROM customer_withdrawals WHERE (id = ? OR provider_ref = ?) AND (provider = ? OR (provider IS NULL AND id = ?)) AND environment = 'live' LIMIT 1",
    args: [reference, reference, provider, reference],
  }).catch(() => null);
  const row = res?.rows[0] as Row | undefined;
  if (!row) return { matched: false, settled: false };
  const settled = await settleWithdrawalStatus(row);
  return { matched: true, settled: settled.status === "successful" || settled.status === "failed" };
}

// --- admin review ----------------------------------------------------------------------------

export const customerWithdrawalAdminRoutes = new Hono();
customerWithdrawalAdminRoutes.use("/admin/wallet-withdrawals/*", requireAuth, requireRole("admin"), requirePermission("payments.manage"));
customerWithdrawalAdminRoutes.use("/admin/wallet-withdrawals", requireAuth, requireRole("admin"), requirePermission("payments.manage"));

customerWithdrawalAdminRoutes.get("/admin/wallet-withdrawals", async (c) => {
  if (!(await hasTable("customer_withdrawals"))) return c.json({ available: false, withdrawals: [] });
  const status = c.req.query("status") ?? "review";
  const envParam = c.req.query("environment");
  const env = envParam === "live" || envParam === "sandbox" || envParam === "all" ? envParam : await getPlatformEnvironment();
  const res = env === "all"
    ? await db.execute({
        sql: `SELECT w.*, u.name FROM customer_withdrawals w LEFT JOIN users u ON u.id = w.user_id WHERE w.status = ? ORDER BY w.created_at ASC LIMIT 100`,
        args: [status],
      })
    : await db.execute({
        sql: `SELECT w.*, u.name FROM customer_withdrawals w LEFT JOIN users u ON u.id = w.user_id WHERE w.status = ? AND w.environment = ? ORDER BY w.created_at ASC LIMIT 100`,
        args: [status, env],
      });
  return c.json({ available: true, environment: env, withdrawals: res.rows });
});

customerWithdrawalAdminRoutes.post("/admin/wallet-withdrawals/:id/approve", async (c) => {
  const row = (await db.execute({ sql: "SELECT * FROM customer_withdrawals WHERE id = ? AND status = 'review'", args: [c.req.param("id") as string] })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const env: PlatformEnvironment = row.environment === "sandbox" ? "sandbox" : "live";
  let dispatch: Awaited<ReturnType<typeof prepareWalletDispatch>>;
  try {
    dispatch = await prepareWalletDispatch("disbursement", { referenceId: String(row.id), amount: Number(row.amount), msisdn: String(row.msisdn), forceMock: env === "sandbox" });
  } catch (err) {
    if (err instanceof UnsupportedNetworkError) return c.json({ error: "unsupported_network", message: err.message }, 400);
    return c.json(paymentProviderErrorResponse(err, "Couldn't prepare the withdrawal; it remains in review."), paymentProviderHttpStatus(err));
  }
  const claimed = await db.execute({
    sql: "UPDATE customer_withdrawals SET status = 'pending', reviewed_by = ?, provider = ?, provider_ref = ?, network = ?, updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'review'",
    args: [c.get("user").sub, dispatch.provider, dispatch.providerRef, dispatch.network, String(row.id), env],
  });
  if (!claimed.rowsAffected) return c.json({ error: "already_handled" }, 409);
  await logActivity({ actor: c.get("user"), action: "wallet.withdrawal.approve", summary: `Approved a customer withdrawal of UGX ${Number(row.amount).toLocaleString("en-UG")}`, entityType: "customer_withdrawal", entityId: String(row.id), ip: clientIp(c) }).catch(() => {});
  const bal = Number(((await db.execute({ sql: `SELECT ${colFor(env)} AS b FROM users WHERE id = ?`, args: [String(row.user_id)] })).rows[0] as Row | undefined)?.b ?? 0);
  return disburse(c, String(row.id), env, bal, dispatch);
});

customerWithdrawalAdminRoutes.post("/admin/wallet-withdrawals/:id/refresh", async (c) => {
  if (!(await hasTable("customer_withdrawals"))) return c.json({ error: "migration_pending" }, 503);
  const row = (await db.execute({
    sql: "SELECT * FROM customer_withdrawals WHERE id = ?",
    args: [c.req.param("id") as string],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const settled = await settleWithdrawalStatus(row);
  return c.json({ id: settled.id, status: settled.status, needsManualReview: settled.status === "pending" && !settled.provider_ref && settled.provider !== "yo" });
});

customerWithdrawalAdminRoutes.post("/admin/wallet-withdrawals/:id/reject", async (c) => {
  const row = (await db.execute({ sql: "SELECT * FROM customer_withdrawals WHERE id = ? AND status = 'review'", args: [c.req.param("id") as string] })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const claimed = await failAndRefundWithdrawal(String(row.id), String(row.user_id), Number(row.amount),
    row.environment === "sandbox" ? "sandbox" : "live", "Withdrawal declined — returned to your wallet", c.get("user").sub);
  if (!claimed) return c.json({ error: "already_handled" }, 409);
  await logActivity({ actor: c.get("user"), action: "wallet.withdrawal.reject", summary: `Declined a customer withdrawal of UGX ${Number(row.amount).toLocaleString("en-UG")}`, entityType: "customer_withdrawal", entityId: String(row.id), ip: clientIp(c) });
  return c.json({ ok: true });
});
