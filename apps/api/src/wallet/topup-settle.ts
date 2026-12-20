/**
 * Settling a wallet top-up: ask the provider, then credit the wallet or fail the top-up.
 *
 * A top-up used to be credited only when the customer's own screen asked for the result. If they paid on a page that did
 * not send them back (Flutterwave's mobile money page ends on "Thanks for your payment!"), or closed the app, the money
 * was taken and nothing ever credited it. Now the same code also runs from a background sweep (sweepPendingTopups) and
 * from the provider webhooks, and the screen's check calls it too, so one place decides what a top-up result means.
 *
 * Only a provider answer of "successful" credits. "unknown" is treated as still pending, never as paid.
 */

import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { isD1Overloaded } from "../lib/d1-load.js";
import { newId } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { grantCredit } from "../offers/credit.js";
import { applyDepositBonus } from "../offers/deposit-bonus.js";
import { planTopupFor } from "../offers/topup.js";
import { checkPaymentStatus } from "../payments/service.js";
import { scheduleReceipt } from "../receipts/dispatcher.js";

type Row = Record<string, unknown>;
export type TopupResult = "pending" | "failed" | "successful";

function isAtomicAbort(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("abort_atomic_write") || msg.includes("bad JSON path");
}

async function providerStatus(topup: Row, customer = false): Promise<TopupResult> {
  if (topup.environment === "sandbox" && !String(topup.provider).endsWith("_mock")) return "pending";
  const status = await checkPaymentStatus({
    provider: String(topup.provider),
    provider_ref: (topup.provider_ref as string | null) ?? null,
    created_at: String(topup.created_at),
    type: "collection",
    ...(customer ? { walletExternalReference: String(topup.id) } : {}),
    expectedAmount: Number(topup.amount),
    expectedCurrency: "UGX",
  }).catch(() => "unknown" as const);
  if (status === "successful") return "successful";
  if (status === "failed") return "failed";
  return "pending";
}

/** A customer wallet top-up (table wallet_topups). Safe to call any number of times: only the call that atomically flips
 * pending to successful credits the wallet and records the ledger entry in the same batch. */
export async function settleCustomerTopup(topup: Row): Promise<TopupResult> {
  if (topup.status === "successful" || topup.status === "failed") return topup.status;
  const id = String(topup.id);
  const userId = String(topup.user_id);

  const result = await providerStatus(topup, true);
  if (result === "pending") {
    // Remember when it was last checked, so the sweep can back off on top-ups that stay pending.
    await db.execute({ sql: "UPDATE wallet_topups SET updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    return "pending";
  }
  if (result === "failed") {
    const failed = await db.execute({ sql: "UPDATE wallet_topups SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    if ((failed.rowsAffected ?? 0) > 0) scheduleReceipt("wallet_topup", id, "unsuccessful");
    return "failed";
  }

  const env = topup.environment === "sandbox" ? "sandbox" : "live";
  const col = env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  // What the gateway took, and how much of it Peebee covers as credit (Admin → Wallet credit). With no gateway rate set up,
  // or before migration 0148, the wallet gets the whole amount exactly as it always has.
  const hasFeeCols = await hasColumn("wallet_topups", "gateway_fee");
  const plan = hasFeeCols ? await planTopupFor({ ...topup, user_id: userId }, env).catch(() => null) : null;
  const cashAmount = plan ? plan.cash : Number(topup.amount);
  const note = plan && plan.gatewayFee > 0 ? `Wallet top-up (gateway fee ${plan.gatewayFee + plan.taxOnFee} deducted)` : "Wallet top-up";

  // Race-guarded & atomic: status flip, balance credit, and ledger entry commit together.
  const statements: DbStatement[] = [
    plan
      ? {
          sql: `UPDATE wallet_topups
                SET status = 'successful', gateway_fee = ?, tax_on_fee = ?, fee_cover = ?, cash_credited = ?, updated_at = datetime('now')
                WHERE id = ? AND status = 'pending'`,
          args: [plan.gatewayFee, plan.taxOnFee, plan.feeCover, plan.cash, id],
        }
      : {
          sql: "UPDATE wallet_topups SET status = 'successful', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
          args: [id],
        },
    requireChangedRow,
    ...(cashAmount > 0
      ? [
          {
            sql: `UPDATE users SET ${col} = ${col} + ?, updated_at = datetime('now') WHERE id = ?`,
            args: [cashAmount, userId],
          },
          requireChangedRow,
          {
            sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, topup_id, counterparty_id, note, actor_id, environment, wallet_id)
                  SELECT ?, id, 'topup', ?, ${col}, NULL, ?, NULL, ?, NULL, ?, NULL FROM users WHERE id = ?`,
            args: [newId("wl"), cashAmount, id, note, env, userId],
          },
        ]
      : []),
  ];

  let won = false;
  try {
    await executeBatch(statements);
    won = true;
  } catch (err) {
    if (!isAtomicAbort(err)) throw err;
  }

  if (won) {
    if (plan && plan.feeCover > 0) {
      await grantCredit({ userId, amount: plan.feeCover, kind: "fee_cover", env, topupId: id, expiryDays: 0, campaign: "fee_cover", note: "Fee on your top-up covered by Peebee" });
    }
    await applyDepositBonus({ userId, topupId: id, amount: Number(topup.amount), env });
    scheduleReceipt("wallet_topup", id, "successful");
  }
  return "successful";
}

/** A rider's wallet top-up (table rider_wallet_topups). Same atomic guarantees as above. */
export async function settleRiderTopup(topup: Row): Promise<TopupResult> {
  if (topup.status === "successful" || topup.status === "failed") return topup.status;
  const id = String(topup.id);

  const result = await providerStatus(topup);
  if (result === "pending") {
    await db.execute({ sql: "UPDATE rider_wallet_topups SET updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    return "pending";
  }
  if (result === "failed") {
    const failed = await db.execute({ sql: "UPDATE rider_wallet_topups SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [id] });
    if ((failed.rowsAffected ?? 0) > 0) scheduleReceipt("rider_wallet_topup", id, "unsuccessful");
    return "failed";
  }
  const balanceColumn = topup.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  let won = false;
  try {
    await executeBatch([
      {
        sql: "UPDATE rider_wallet_topups SET status = 'successful', updated_at = datetime('now') WHERE id = ? AND status = 'pending'",
        args: [id],
      },
      requireChangedRow,
      {
        sql: `UPDATE riders SET ${balanceColumn} = ${balanceColumn} + ?, updated_at = datetime('now') WHERE user_id = ?`,
        args: [Number(topup.amount), String(topup.rider_id)],
      },
      requireChangedRow,
    ]);
    won = true;
  } catch (err) {
    if (!isAtomicAbort(err)) throw err;
  }
  if (won) {
    scheduleReceipt("rider_wallet_topup", id, "successful");
  }
  return "successful";
}

/**
 * Background check of top-ups still pending. Looks at everything from the last 3 days, and backs off as a top-up ages:
 * every run for the first hour, about every 10 minutes for the first day, then hourly, so an abandoned top-up does not
 * cost a provider call every two minutes. Never marks a top-up failed on its own; only the provider's answer does.
 */
export async function sweepPendingTopups(limit = 50): Promise<{ checked: number; credited: number; failed: number; errors: number }> {
  const out = { checked: 0, credited: 0, failed: 0, errors: 0 };
  const due = (table: "wallet_topups" | "rider_wallet_topups") => db.execute({
    sql: `SELECT * FROM ${table}
          WHERE status = 'pending' AND (provider_ref IS NOT NULL ${table === "wallet_topups" ? "OR provider = 'yo'" : ""})
            AND created_at <= datetime('now', '-1 minutes')
            AND (created_at > datetime('now', '-60 minutes')
                 OR (created_at > datetime('now', '-1 days') AND updated_at <= datetime('now', '-10 minutes'))
                 OR (created_at > datetime('now', '-3 days') AND updated_at <= datetime('now', '-60 minutes')))
          ORDER BY created_at LIMIT ?`,
    args: [limit],
  }).catch((err) => {
    // A missing rider table on an older database is empty. An overloaded database must stop the sweep.
    if (isD1Overloaded(err)) throw err;
    return { rows: [] as Row[] };
  });

  for (const [table, settle] of [["wallet_topups", settleCustomerTopup], ["rider_wallet_topups", settleRiderTopup]] as const) {
    for (const raw of (await due(table)).rows as Row[]) {
      out.checked += 1;
      try {
        const result = await settle(raw);
        if (result === "successful") out.credited += 1;
        else if (result === "failed") out.failed += 1;
      } catch (err) {
        if (isD1Overloaded(err)) throw err;
        out.errors += 1;
        console.error("Top-up sweep failed for", raw.id, err);
      }
    }
  }
  return out;
}

/** A provider webhook names a transaction reference; settle the wallet top-up it belongs to, if there is one.
 * Returns whether a top-up matched. */
export async function settleTopupByReference(reference: string, provider?: string): Promise<boolean> {
  for (const [table, settle] of [["wallet_topups", settleCustomerTopup], ["rider_wallet_topups", settleRiderTopup]] as const) {
    const res = await db.execute({
      sql: `SELECT * FROM ${table} WHERE (id = ? OR provider_ref = ?) ${provider ? "AND provider = ? AND environment = 'live'" : ""} LIMIT 1`,
      args: provider ? [reference, reference, provider] : [reference, reference],
    }).catch(() => null);
    const row = res?.rows[0] as Row | undefined;
    if (row) {
      await settle(row);
      return true;
    }
  }
  return false;
}
