import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { getDeliverySettings, getMaxOrderValue } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { postLedgerTransaction, type LedgerPosting } from "../ledger/service.js";

type Row = Record<string, unknown>;
export const isConcierge = (order: Row) => order.type === "shopping" && !order.restaurant_id && !order.store_id;
export const orderTotal = (order: Row) => Number(order.final_total ?? order.estimated_total ?? 0);

/** The accepted base budget excludes customer surcharges and includes platform-funded discounts.
 * Never treat a pending provider response as collected money.
 */
export async function shoppingFunding(order: Row) {
  const id = String(order.id);
  const paid = (await db.execute({
    sql: `SELECT COALESCE(SUM(CASE WHEN type='collection' AND status='successful' THEN amount ELSE 0 END),0) AS collected,
      COALESCE(SUM(CASE WHEN type='refund' AND status='successful' THEN amount ELSE 0 END),0) AS refunded,
      COALESCE(SUM(CASE WHEN status IN ('pending','unknown') THEN 1 ELSE 0 END),0) AS pending FROM payments WHERE order_id=?`, args: [id],
  })).rows[0];
  const fees = (await db.execute({ sql: "SELECT * FROM order_fees WHERE order_id=?", args: [id] })).rows[0] as Row | undefined;
  const offers = await hasTable("offer_redemptions") ? (await db.execute({ sql: "SELECT COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(CASE WHEN funder!='rider' THEN discount ELSE 0 END),0) AS platform_discount FROM offer_redemptions WHERE order_id=? AND status IN ('pending','applied','settled')", args: [id] })).rows[0] : undefined;
  const discount = Number(offers?.discount ?? 0);
  const collected = Number(paid.collected), refunded = Number(paid.refunded);
  const surcharge = Number(fees?.service_fee ?? 0) + Number(fees?.processing_fee_customer ?? 0);
  return { collected, refunded, pending: Number(paid.pending), fees, discount, platformDiscount: Number(offers?.platform_discount ?? 0), surcharge, budget: Math.max(0, collected - refunded - surcharge + discount) };
}

export async function validateShoppingTotal(order: Row, next: number): Promise<string | null> {
  const ceiling = Math.max(await getMaxOrderValue(), orderTotal(order));
  if (!Number.isSafeInteger(next) || next < Number(order.delivery_fee ?? 0) || next > ceiling) return "The new total must include delivery and stay within the maximum order value.";
  if (!isConcierge(order) || order.payment_rail !== "escrow") return null;
  const funding = await shoppingFunding(order);
  if (funding.pending) return "Wait for the pending payment to finish before changing the price.";
  if (funding.collected > 0) {
    const { conciergePriceChanges } = await getDeliverySettings();
    if (conciergePriceChanges === "before_funding" && next !== orderTotal(order)) return "Price changes are allowed only before payment. Contact support about this funded order.";
    if (funding.discount > 0 && next !== orderTotal(order)) return "This paid order has a locked discount. Contact support to review the price and offer together before changing it.";
    if (next > funding.budget) return "This total exceeds the funded shopping budget. Agree a total within the paid budget before continuing; no extra payment has been collected.";
  }
  return null;
}

/** A decision, its price change and its stage change are one compare-and-swap transaction. */
export async function decideShoppingSubstitutions(order: Row, ids: string[], approve: boolean, actorId: string): Promise<boolean> {
  const placeholders = ids.map(() => "?").join(",");
  const selected = (await db.execute({ sql: `SELECT id,price_delta FROM substitutions WHERE order_id=? AND id IN (${placeholders}) AND status='pending'`, args: [String(order.id), ...ids] })).rows;
  if (selected.length !== ids.length) return false;
  const delta = approve ? selected.reduce((sum, row) => sum + Number(row.price_delta), 0) : 0;
  const total = orderTotal(order);
  const invalid = approve ? await validateShoppingTotal(order, total + delta) : null;
  if (invalid) throw new ShoppingConflict(invalid);
  try {
    await executeBatch([
      { sql: `UPDATE orders SET final_total=?, stage=CASE WHEN EXISTS(SELECT 1 FROM substitutions WHERE order_id=orders.id AND status='pending' AND id NOT IN (${placeholders})) THEN 'Substitute' ELSE 'Approve' END, updated_at=datetime('now')
          WHERE id=? AND customer_id=? AND stage IN ('Shop','Substitute','Approve') AND COALESCE(final_total,estimated_total,0)=?
          AND (SELECT COUNT(*) FROM substitutions WHERE order_id=orders.id AND id IN (${placeholders}) AND status='pending')=?`,
        args: [total + delta, ...ids, String(order.id), actorId, total, ...ids, ids.length] },
      requireChangedRow,
      { sql: `UPDATE substitutions SET status=?, updated_at=datetime('now') WHERE order_id=? AND id IN (${placeholders}) AND status='pending'`, args: [approve ? "approved" : "rejected", String(order.id), ...ids] },
      { sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Approve',?,?)", args: [newId("evt"), String(order.id), `${ids.length} shopping change(s) ${approve ? "approved" : "rejected"}`, actorId] },
    ]);
    return true;
  } catch (error) {
    const fresh = (await db.execute({ sql: "SELECT stage,COALESCE(final_total,estimated_total,0) AS total FROM orders WHERE id=?", args: [String(order.id)] })).rows[0];
    const pending = (await db.execute({ sql: `SELECT COUNT(*) AS n FROM substitutions WHERE order_id=? AND id IN (${placeholders}) AND status='pending'`, args: [String(order.id), ...ids] })).rows[0];
    if (!fresh || !["Shop","Substitute","Approve"].includes(String(fresh.stage)) || Number(fresh.total) !== total || Number(pending.n) !== ids.length) return false;
    throw error;
  }
}

export class ShoppingConflict extends Error {}

export async function proposeShoppingSubstitutions(order: Row, changes: { itemId?: string; originalName: string; substituteName: string; priceDelta: number }[], actorId: string, batchId?: string) {
  for (const change of changes) {
    if (!change.itemId) continue;
    const item = await db.execute({ sql: "SELECT 1 FROM list_items WHERE id=? AND list_id=?", args: [change.itemId, String(order.list_id)] });
    if (!item.rows.length) throw new ShoppingConflict("That item does not belong to this shopping list.");
  }
  const ids = changes.map(() => newId("sub"));
  try {
    await executeBatch([
      { sql: "UPDATE orders SET stage='Substitute',updated_at=datetime('now') WHERE id=? AND rider_id=? AND stage IN ('Shop','Substitute')", args: [String(order.id), actorId] }, requireChangedRow,
      ...(await hasTable("bundle_pickup_confirmations") ? [{ sql: "UPDATE bundle_pickup_confirmations SET valid=0 WHERE order_id=?", args: [String(order.id)] }] : []),
      ...changes.map((change, i) => ({
        sql: `INSERT INTO substitutions(id,order_id,item_id,original_name,substitute_name,price_delta${batchId ? ",batch_id" : ""}) VALUES(?,?,?,?,?,?${batchId ? ",?" : ""})`,
        args: [ids[i], String(order.id), change.itemId ?? null, change.originalName, change.substituteName, change.priceDelta, ...(batchId ? [batchId] : [])],
      })),
    ]);
    return ids;
  } catch (error) {
    const fresh = (await db.execute({ sql: "SELECT stage FROM orders WHERE id=?", args: [String(order.id)] })).rows[0];
    if (!fresh || !["Shop","Substitute"].includes(String(fresh.stage))) throw new ShoppingConflict("This order changed. Refresh before proposing a substitution.");
    throw error;
  }
}

/** Legacy Concierge's economic completion. Every balance movement and the final state commit together.
 * Uses existing tables so no migration can race this hot path.
 */
export async function settleLegacyShopping(order: Row, input: { actorId: string; payout: number; collected: number; refund: number; note: string }): Promise<boolean> {
  const id = String(order.id), env = order.environment === "sandbox" ? "sandbox" : "live";
  const balance = env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const refundPostings: LedgerPosting[] = [];
  const statements: DbStatement[] = [
    { sql: `UPDATE orders SET stage='Settle',updated_at=datetime('now') WHERE id=? AND rider_id=? AND stage='Handover'
        AND COALESCE(final_total,estimated_total,0)=?
        AND NOT EXISTS(SELECT 1 FROM substitutions WHERE order_id=orders.id AND status='pending')
        AND NOT EXISTS(SELECT 1 FROM fee_proposals WHERE order_id=orders.id AND status='pending')
        AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=? AND (status IN ('pending','unknown') OR (type IN ('refund','disbursement') AND status='successful')))
        AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=? AND type='collection' AND status='successful')=?`,
      args: [id, String(order.rider_id), orderTotal(order), id, id, input.collected] },
    requireChangedRow,
    { sql: `UPDATE riders SET ${balance}=${balance}+?,updated_at=datetime('now') WHERE user_id=?`, args: [input.payout, String(order.rider_id)] },
    requireChangedRow,
  ];
  await appendShoppingRefund(order, input, statements, refundPostings);
  statements.push(
    { sql: "UPDATE lists SET status='delivered',updated_at=datetime('now') WHERE id=?", args: [String(order.list_id)] },
    { sql: "DELETE FROM rider_order_locks WHERE order_id=?", args: [id] },
    { sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Settle',?,?)", args: [`concierge-settlement:${id}`, id, input.note, input.actorId] },
  );
  const postings: LedgerPosting[] = order.payment_rail === "escrow" ? [
    { ownerType: "provider", ownerId: "legacy-collections", purpose: "clearing", environment: env, amount: -input.collected },
    { ownerType: "rider", ownerId: String(order.rider_id), purpose: "earnings_available", environment: env, amount: input.payout },
    ...refundPostings,
    { ownerType: "platform", ownerId: "peebee", purpose: "order_revenue", environment: env, amount: input.collected - input.payout - input.refund },
  ].filter(posting => posting.amount !== 0) as LedgerPosting[] : [
    { ownerType: "rider", ownerId: String(order.rider_id), purpose: "earnings_available", environment: env, amount: input.payout },
    { ownerType: "platform", ownerId: "peebee", purpose: "order_revenue", environment: env, amount: -input.payout },
  ].filter(posting => posting.amount !== 0) as LedgerPosting[];
  try {
    if (!postings.length || !await hasTable("ledger_transactions") || !await hasTable("ledger_accounts") || !await hasTable("ledger_entries")) { await executeBatch(statements); return true; }
    const result = await postLedgerTransaction({ kind: "legacy_concierge_settled", idempotencyKey: `concierge:${id}:settle`, environment: env, referenceType: "order", referenceId: id, actorId: input.actorId, postings, additionalStatements: statements });
    return !result.duplicate;
  }
  catch (error) {
    const fresh = (await db.execute({ sql: "SELECT stage FROM orders WHERE id=?", args: [id] })).rows[0];
    if (fresh?.stage === "Settle") return false;
    throw error;
  }
}

/** The caller reserves the refundable amount in the same batch as these writes. */
export async function appendShoppingRefund(order: Row, input: {actorId:string; refund:number}, statements:DbStatement[], refundPostings:LedgerPosting[]) {
  const id = String(order.id), env = order.environment === "sandbox" ? "sandbox" : "live";
  const balance = env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  if (input.refund > 0) {
    const sources = (await db.execute({ sql: "SELECT user_id,wallet_id,amount FROM wallet_ledger WHERE order_id=? AND type='order_payment' AND environment=?", args: [id, env] })).rows;
    const creditSources = await hasTable("credit_ledger") ? (await db.execute({ sql: `SELECT l.id,l.user_id,l.partner_id,l.campaign,l.expires_at,SUM(-c.amount) AS spent FROM credit_ledger c JOIN credit_lots l ON l.id=c.lot_id WHERE c.order_id=? AND c.type='spend' AND c.environment=? GROUP BY l.id ORDER BY l.id`, args: [id, env] })).rows : [];
    // Return credit as restricted credit first; never turn promotion balances into cash.
    let left = input.refund;
    let returned = creditSources.length ? Number((await db.execute({sql: "SELECT COALESCE(SUM(amount),0) AS n FROM credit_ledger WHERE order_id=? AND type='refund' AND environment=?", args:[id,env]})).rows[0].n) : 0;
    for (const source of creditSources) {
      const spent = Number(source.spent);
      const amount = Math.min(left, spent - returned);
      returned = Math.max(0, returned - spent);
      if (amount <= 0) continue;
      const creditBalance = env === "sandbox" ? "credit_balance_sandbox" : "credit_balance";
      const lot = newId("clot");
      statements.push(
        { sql: "INSERT INTO credit_lots(id,user_id,amount,remaining,source,partner_id,campaign,environment,expires_at) VALUES(?,?,?,?,'refund',?,?,?,?)", args: [lot, source.user_id, amount, amount, source.partner_id ?? null, source.campaign ?? null, env, source.expires_at ?? null] },
        { sql: `UPDATE users SET ${creditBalance}=${creditBalance}+? WHERE id=?`, args: [amount, source.user_id] }, requireChangedRow,
        { sql: `INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,order_id,note,environment) SELECT ?,id,'refund',?,${creditBalance},?,?,'Shopping refund',? FROM users WHERE id=?`, args: [newId("cl"), amount, lot, id, env, source.user_id] },
      );
      refundPostings.push({ ownerType: "customer", ownerId: String(source.user_id), purpose: "credit_payable", environment: env, amount });
      left -= amount;
    }
    const owners = new Set(sources.map(source => `${source.user_id}:${source.wallet_id ?? "primary"}`));
    if (owners.size > 1) throw new ShoppingConflict("Multiple paying wallets require support to reconcile this refund.");
    if (left > 0) {
      const source = sources[0], owner = String(source?.user_id ?? order.customer_id), wallet = source?.wallet_id;
      const cashPaid = sources.reduce((sum, source) => sum - Number(source.amount), 0);
      if (sources.length && cashPaid < left) throw new ShoppingConflict("The unused amount exceeds the paying wallet's cash contribution. Contact support.");
      const col = wallet ? (env === "sandbox" ? "balance_sandbox" : "balance") : balance;
      const table = wallet ? "wallets" : "users", where = wallet ? "id=? AND owner_id=?" : "id=?", who = wallet ? [String(wallet), owner] : [owner];
      statements.push(
        { sql: `UPDATE ${table} SET ${col}=${col}+?,updated_at=datetime('now') WHERE ${where}`, args: [left, ...who] }, requireChangedRow,
        { sql: `INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,order_id,note,actor_id,environment,wallet_id) SELECT ?,?,'refund',?,${col},?,'Shopping refund',?,?,? FROM ${table} WHERE ${where}`, args: [newId("wl"), owner, left, id, input.actorId, env, wallet ?? null, ...who] },
      );
      refundPostings.push({ ownerType: "customer", ownerId: owner, purpose: "wallet_payable", environment: env, amount: left });
    }
    statements.push({ sql: "INSERT INTO payments(id,order_id,type,provider,amount,currency,status) VALUES(?,?,'refund','wallet',?,'UGX','successful')", args: [newId("refund"), id, input.refund] });
  }
}
