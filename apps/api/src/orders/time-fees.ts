import { timeFeePolicy, type TimeFeePolicy, type OrderTimeFees } from "@peebee/shared";
import { db, executeBatch, type DbStatement } from "../db/client.js";
import { isMoveCustodyActive } from "../car/move.js";
import { newId } from "../lib/ids.js";
import { getTimeFeeSettings } from "../lib/settings.js";
import { reconcilePayment } from "../payments/reconciliation.js";
import { reverseMerchantAllocationsForCancelledOrder } from "../merchants/service.js";
import {hasTable} from '../lib/schema.js';

type Row = Record<string, unknown>;
const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;

export async function snapshotTimeFees(orderId: string, fare: number, explicitWaitingOnly = false) {
  const policy = timeFeePolicy(await getTimeFeeSettings(), fare);
  if (explicitWaitingOnly) policy.waitingFee = 0;
  await db.execute({ sql: "UPDATE orders SET time_fee_policy = ? WHERE id = ? AND time_fee_policy IS NULL", args: [JSON.stringify(policy), orderId] });
}

function policyFor(order: Row): TimeFeePolicy {
  return order.time_fee_policy
    ? { waitingWarningMinutes: 2, ...JSON.parse(String(order.time_fee_policy)) }
    : { cancellationFee: 0, waitingFee: 0, freeWaitingMinutes: 5, waitingWarningMinutes: 2 };
}

export function waitingDue(order: Row, now = Date.now()): number {
  if (!order.rider_arrived_at || order.waiting_closed_at || order.stage !== "Arrived") return 0;
  const policy = policyFor(order);
  return now > Date.parse(String(order.rider_arrived_at)) + policy.freeWaitingMinutes * 60_000 ? policy.waitingFee : 0;
}

function cancellationEligible(order: Row): boolean {
  if (order.rider_departed_at) return ["Deliver", "Arrived"].includes(String(order.stage));
  if (order.is_ride) return ["Create", "Match", "Fund", "Shop"].includes(String(order.stage));
  // A paid parcel can still be cancelled before the rider sets off. The
  // collected amount is returned to the Peebee wallet; a fee only becomes due
  // once rider_departed_at has been recorded above.
  return ["Create", "Match", "Fund", "Shop"].includes(String(order.stage));
}

/** `customerInitiated`: the customer is asking to cancel, so a collection still pending at "Fund" does not block it (the
 * order would otherwise be locked until the payment settles, with the rider attached). cancelCustomerOrder then gives
 * that payment up first. Automatic expiry leaves a payment in progress alone. */
export async function getOrderTimeFees(order: Row, opts: { customerInitiated?: boolean } = {}): Promise<OrderTimeFees> {
  const policy = policyFor(order);
  const [fees, payments] = await Promise.all([
    db.execute({ sql: "SELECT id, kind, amount, note FROM order_time_fees WHERE order_id = ? ORDER BY created_at", args: [String(order.id)] }),
    db.execute({ sql: `SELECT 1 FROM payments WHERE order_id = ? AND ((status = 'pending' AND ${opts.customerInitiated && order.stage === "Fund" ? "type != 'collection'" : "1 = 1"}) OR (type IN ('refund', 'disbursement') AND status = 'successful')) LIMIT 1`, args: [String(order.id)] }),
  ]);
  const protectedBundle=order.delivery_bundle_id && await hasTable("bundle_resolutions") && (await db.execute({sql:`SELECT 1 FROM orders b
    WHERE b.delivery_bundle_id=? AND (EXISTS(SELECT 1 FROM bundle_pickup_confirmations p WHERE p.order_id=b.id)
    OR EXISTS(SELECT 1 FROM bundle_delivery_issues i WHERE i.order_id=b.id AND i.status!='resolved')
    OR EXISTS(SELECT 1 FROM bundle_resolutions r WHERE r.funded_order=b.id OR r.separate_order=b.id)) LIMIT 1`,args:[String(order.delivery_bundle_id)]})).rows.length>0;
  const wait = waitingDue(order);
  const start = order.rider_arrived_at ? String(order.rider_arrived_at) : null;
  return {
    ...policy,
    canCancel: !protectedBundle && cancellationEligible(order) && payments.rows.length === 0,
    // One charge on cancellation, never stack two fees for the same wait.
    cancellationDue: Math.max(order.rider_departed_at ? policy.cancellationFee : 0, wait),
    waitingStartedAt: start,
    waitingEndsAt: start && !order.waiting_closed_at ? new Date(Date.parse(start) + policy.freeWaitingMinutes * 60_000).toISOString() : null,
    waitingDue: wait,
    charged: fees.rows as unknown as OrderTimeFees["charged"],
  };
}

/** Every write is gated by a unique transition token won by a conditional
 * order update in the SAME transaction. Retries and competing requests
 * cannot debit twice or leave a debit without its ledger record. */
function chargeStatements(order: Row, token: string, kind: "cancellation" | "waiting", amount: number, actorId: string | null): DbStatement[] {
  if (amount <= 0) return [];
  const id = newId("timefee");
  const column = order.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const note = kind === "cancellation"
    ? `Cancellation fee: ${money(amount)}. Your rider had already set off to pick you up.`
    : `Waiting fee: ${money(amount)}. Your rider waited longer than the ${policyFor(order).freeWaitingMinutes} free minutes.`;
  return [
    {
      sql: `INSERT OR IGNORE INTO order_time_fees (id, order_id, customer_id, rider_id, kind, amount, note, environment)
            SELECT ?, id, customer_id, rider_id, ?, ?, ?, environment FROM orders WHERE id = ? AND time_action_token = ?`,
      args: [id, kind, amount, note, String(order.id), token],
    },
    {
      sql: `UPDATE users SET ${column} = ${column} - ? WHERE id = ? AND ${column} >= ? AND EXISTS (SELECT 1 FROM order_time_fees WHERE id = ?)`,
      args: [amount, String(order.customer_id), amount, id],
    },
    {
      sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, actor_id, environment)
            SELECT ?, id, 'adjustment', ?, ${column}, ?, ?, ?, ? FROM users
            WHERE id = ? AND changes() = 1 AND EXISTS (SELECT 1 FROM order_time_fees WHERE id = ?)`,
      args: [newId("wl"), -amount, String(order.id), note, actorId, String(order.environment), String(order.customer_id), id],
    },
  ];
}

/** Finish waiting and advance the journey atomically. Waiting fees are
 * separate wallet entries, not added again to the fare or cash due. */
export async function finishWaiting(order: Row, nextStage: "PickedUp" | "Handover", actorId: string): Promise<boolean> {
  const token = newId("transition");
  const now = new Date().toISOString();
  const changes = await executeBatch([
    {
      sql: `UPDATE orders SET stage = ?, waiting_closed_at = COALESCE(waiting_closed_at, ?), time_action_token = ?, updated_at = datetime('now')
            WHERE id = ? AND stage = ? AND rider_id IS ?`,
      args: [nextStage, now, token, String(order.id), String(order.stage), order.rider_id ?? null],
    },
    ...chargeStatements(order, token, "waiting", waitingDue(order, Date.parse(now)), actorId),
  ]);
  return changes[0] > 0;
}

/** Close a rider's waiting period when they leave the stop. The caller can
 * then return the order to the matching pool; the conditional update keeps
 * this fee from being charged twice if the rider retries the action. */
export async function closeWaiting(order: Row, actorId: string): Promise<boolean> {
  if (String(order.stage) !== "Arrived") return true;
  const token = newId("waiting");
  const now = new Date().toISOString();
  const changes = await executeBatch([
    {
      sql: `UPDATE orders SET waiting_closed_at = COALESCE(waiting_closed_at, ?), time_action_token = ?, updated_at = datetime('now')
            WHERE id = ? AND stage = 'Arrived' AND rider_id = ?`,
      args: [now, token, String(order.id), String(order.rider_id)],
    },
    ...chargeStatements(order, token, "waiting", waitingDue(order, Date.parse(now)), actorId),
  ]);
  return changes[0] > 0;
}

/** Cancels an order and returns whatever the customer paid to their wallet.
 * `restoreDraft` puts the list back to a draft (job expiry) instead of
 * cancelling it, so the customer can resend it. `eventNote` replaces the
 * default "Cancelled by customer" timeline text and
 * `actorId` is null when the system (e.g. job expiry) does the cancelling. */
export async function cancelCustomerOrder(
  order: Row,
  actorId: string | null,
  acceptedFee: number,
  opts: { eventNote?: string; restoreDraft?: boolean; customerInitiated?: boolean; waiveFee?: boolean } = {},
): Promise<{ error?: string; fee?: number }> {
  if (order.stage === "Cancelled") return {};
  if (opts.customerInitiated && order.stage === "Fund") {
    // A payment still pending at Funding is the lock: check it one last time and give up on it (a late approval is still
    // credited to the wallet). If it turns out to have succeeded the order moves on and is cancelled and refunded below.
    const live = await db.execute({ sql: "SELECT id FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'pending'", args: [String(order.id)] });
    for (const payment of live.rows as Row[]) await reconcilePayment(String(payment.id), String(actorId ?? "system"), { forceTimeout: true }).catch(() => undefined);
    if (live.rows.length > 0) {
      const fresh = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [String(order.id)] })).rows[0] as Row | undefined;
      if (fresh) order = fresh;
      if (order.stage === "Cancelled") return {};
    }
  }
  const quote = await getOrderTimeFees(order, { customerInitiated: opts.customerInitiated });
  if (await isMoveCustodyActive(String(order.id))) {
    return { error: "Cargo is already loaded in driver custody. Use the Move recovery or return workflow instead of cancelling." };
  }
  if (!quote.canCancel) return { error: "This order cannot be cancelled now. If a payment is processing, wait for it to finish. Otherwise, contact support." };
  const feeDue = opts.waiveFee ? 0 : quote.cancellationDue;
  if (acceptedFee !== feeDue) return { error: "The cancellation fee has changed. Please review the amount and confirm again." };
  const token = newId("cancel");
  const id = String(order.id);
  const column = order.environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";

  // Wallet payments return to the wallet that originally paid. A Mobile Money
  // collection has no wallet ledger owner, so it returns to the customer's
  // primary Peebee wallet. The refund provider is always `wallet`; it must
  // never initiate a second Mobile Money transaction.
  const source = await db.execute({ sql: "SELECT user_id, wallet_id FROM wallet_ledger WHERE order_id = ? AND type = 'order_payment' ORDER BY created_at", args: [id] });
  if (source.rows.length > 1) return { error: "This order has multiple wallet payments. Please contact support to cancel it." };
  const owner = String(source.rows[0]?.user_id ?? order.customer_id);
  const walletId = source.rows[0]?.wallet_id as string | null | undefined;
  const refundId = newId("refund");
  const env = order.environment === "sandbox" ? "sandbox" : "live";
  const refundColumn = env === "sandbox" ? "balance_sandbox" : "balance";
  const creditBalanceColumn = env === "sandbox" ? "credit_balance_sandbox" : "credit_balance";
  const sponsored=await hasTable('travel_charges') && (await db.execute({sql:'SELECT 1 FROM travel_charges WHERE order_id=?',args:[id]})).rows.length>0;
  // Return any promotional credit spent on this order back to credit_lots
  // (preserving partner lock and expiry) so cancelling an order can never
  // convert non-withdrawable credit into withdrawable cash.
  const creditSources = !sponsored && (await hasTable("credit_ledger")) && (await hasTable("credit_lots"))
    ? ((await db.execute({
        sql: `SELECT l.id, l.user_id, l.partner_id, l.campaign, l.expires_at, SUM(-c.amount) AS spent
              FROM credit_ledger c JOIN credit_lots l ON l.id = c.lot_id
              WHERE c.order_id = ? AND c.type = 'spend' AND c.environment = ?
              GROUP BY l.id`,
        args: [id, env],
      })).rows as Row[])
    : [];
  const creditRefundTotal = creditSources.reduce((sum, s) => sum + Math.max(0, Number(s.spent ?? 0)), 0);
  const creditRefundStatements = creditSources.flatMap((s) => {
    const spent = Math.max(0, Number(s.spent ?? 0));
    if (spent <= 0) return [];
    const lotId = newId("clot");
    const creditOwner = String(s.user_id);
    return [
      {
        sql: `INSERT INTO credit_lots (id, user_id, amount, remaining, source, partner_id, campaign, environment, expires_at)
              SELECT ?, ?, ?, ?, 'refund', ?, ?, ?, ? FROM payments WHERE id = ?`,
        args: [lotId, creditOwner, spent, spent, s.partner_id ?? null, s.campaign ?? null, env, s.expires_at ?? null, refundId],
      },
      {
        sql: `UPDATE users SET ${creditBalanceColumn} = ${creditBalanceColumn} + ? WHERE id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ?)`,
        args: [spent, creditOwner, refundId],
      },
      {
        sql: `INSERT INTO credit_ledger (id, user_id, type, amount, balance_after, lot_id, order_id, note, environment)
              SELECT ?, u.id, 'refund', ?, u.${creditBalanceColumn}, ?, ?, 'Cancelled order: credit returned to your wallet', ?
              FROM users u WHERE u.id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ?)`,
        args: [newId("cl"), spent, lotId, id, env, creditOwner, refundId],
      },
    ];
  });
  const custodyGuard=order.delivery_bundle_id && await hasTable("bundle_resolutions") ? `AND NOT EXISTS (SELECT 1 FROM orders b WHERE b.delivery_bundle_id=orders.delivery_bundle_id AND
    (EXISTS(SELECT 1 FROM bundle_pickup_confirmations p WHERE p.order_id=b.id) OR EXISTS(SELECT 1 FROM bundle_delivery_issues i WHERE i.order_id=b.id AND i.status!='resolved') OR EXISTS(SELECT 1 FROM bundle_resolutions r WHERE r.funded_order=b.id OR r.separate_order=b.id)))` : "";
  const listPurchaseGuard = await hasTable("list_merchant_purchases")
    ? "AND NOT EXISTS (SELECT 1 FROM list_merchant_purchases lmp JOIN merchant_payments mp ON mp.id = lmp.payment_id WHERE mp.order_id = orders.id AND lmp.status IN ('pending_delivery', 'released'))"
    : "";
  const cashRefundAmount = "MAX(0, (SELECT amount FROM payments WHERE id = ?) - ?)";
  const changes = await executeBatch([
    {
      sql: `UPDATE orders SET stage = 'Cancelled', waiting_closed_at = COALESCE(waiting_closed_at, ?), time_action_token = ?, updated_at = datetime('now')
            WHERE id = ? AND stage = ? AND rider_id IS ? AND rider_departed_at IS ? AND rider_arrived_at IS ? ${custodyGuard} ${listPurchaseGuard}
            AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND (status = 'pending' OR (type IN ('refund','disbursement') AND status = 'successful')))`,
      args: [new Date().toISOString(), token, id, String(order.stage), order.rider_id ?? null, order.rider_departed_at ?? null, order.rider_arrived_at ?? null, id],
    },
    {
      sql: `INSERT INTO payments (id, order_id, type, provider, amount, currency, status)
            SELECT ?, o.id, 'refund', 'wallet', SUM(p.amount), 'UGX', 'successful'
            FROM orders o JOIN payments p ON p.order_id = o.id AND p.type = 'collection' AND p.status = 'successful'
            WHERE o.id = ? AND o.time_action_token = ? GROUP BY o.id HAVING SUM(p.amount) > 0`,
      args: [refundId, id, token],
    },
    ...(!sponsored ? [
      ...creditRefundStatements,
      walletId ? {
        sql: `UPDATE wallets SET ${refundColumn} = ${refundColumn} + ${cashRefundAmount} WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ? AND amount > ?)`,
        args: [refundId, creditRefundTotal, walletId, owner, refundId, creditRefundTotal],
      } : {
        sql: `UPDATE users SET ${column} = ${column} + ${cashRefundAmount} WHERE id = ? AND EXISTS (SELECT 1 FROM payments WHERE id = ? AND amount > ?)`,
        args: [refundId, creditRefundTotal, owner, refundId, creditRefundTotal],
      },
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, actor_id, environment, wallet_id)
              SELECT ?, ?, 'refund', amount - ?, ${walletId ? `(SELECT ${refundColumn} FROM wallets WHERE id = ?)` : `(SELECT ${column} FROM users WHERE id = ?)`},
                ?, 'Cancelled order: payment returned to your Peebee wallet', ?, ?, ? FROM payments WHERE id = ? AND amount > ?`,
        args: [newId("wl"), owner, creditRefundTotal, walletId ?? owner, id, actorId, String(order.environment), walletId ?? null, refundId, creditRefundTotal],
      },
    ] : []),
    ...chargeStatements(order, token, "cancellation", feeDue, actorId),
    {
      sql: `UPDATE lists SET status = '${opts.restoreDraft ? "draft" : "cancelled"}', updated_at = datetime('now') WHERE id = ? AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND time_action_token = ?)`,
      args: [String(order.list_id), id, token],
    },
    {
      sql: "DELETE FROM rider_order_locks WHERE order_id = ? AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND time_action_token = ?)",
      args: [id, id, token],
    },
    {
      sql: `INSERT INTO order_events (id, order_id, stage, note, actor_id)
            SELECT ?, id, 'Cancelled', ?, ? FROM orders WHERE id = ? AND time_action_token = ?`,
      args: [newId("evt"), opts.eventNote ?? (quote.cancellationDue ? `Cancelled by customer. Cancellation fee: ${money(quote.cancellationDue)}.` : "Cancelled by customer. No cancellation fee."), actorId, id, token],
    },
  ]);
  if (changes[0]) {
    if (await hasTable("store_stock_reservations")) {
      const resRows = (await db.execute({
        sql: "SELECT id, store_id, product_id, variant_id, outlet_id, quantity FROM store_stock_reservations WHERE order_id = ? AND status = 'reserved'",
        args: [id],
      })).rows as Row[];
      if (resRows.length) {
        const restockWrites: DbStatement[] = [];
        const hasOutletInv = await hasTable("store_outlet_inventory");
        for (const r of resRows) {
          const qty = Number(r.quantity);
          restockWrites.push({ sql: "UPDATE store_stock_reservations SET status = 'released', updated_at = datetime('now') WHERE id = ? AND status = 'reserved'", args: [String(r.id)] });
          restockWrites.push({ sql: "UPDATE store_products SET inventory_quantity = inventory_quantity + ? WHERE id = ? AND store_id = ?", args: [qty, String(r.product_id), String(r.store_id)] });
          if (r.variant_id) {
            restockWrites.push({ sql: "UPDATE store_product_variants SET inventory_quantity = inventory_quantity + ? WHERE id = ? AND product_id = ?", args: [qty, String(r.variant_id), String(r.product_id)] });
          }
          if (r.outlet_id && hasOutletInv) {
            restockWrites.push({ sql: "UPDATE store_outlet_inventory SET quantity = quantity + ?, updated_at = datetime('now') WHERE store_id = ? AND product_id = ? AND outlet_id = ?", args: [qty, String(r.store_id), String(r.product_id), String(r.outlet_id)] });
          }
        }
        await executeBatch(restockWrites).catch((err) => console.error("Failed to restock cancelled order", id, err));
      }
    }
    await reverseMerchantAllocationsForCancelledOrder(id, String(actorId ?? "system")).catch((error) => {
      console.error("Failed to reverse merchant allocations for cancelled order", id, error);
    });
    return { fee: quote.cancellationDue };
  }
  return { error: "The journey changed. Refresh the order and review the cancellation again." };
}
