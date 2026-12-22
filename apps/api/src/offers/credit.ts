/**
 * Customer wallet credit: bonus money (deposit bonuses, cashback, fee top-ups, offers) that stays on the platform.
 *
 * Cash stays in users.wallet_balance exactly as before, so every existing path that reads or moves it (transfers, shares,
 * refunds) keeps working and can never touch credit by accident. Credit lives in credit_lots (one lot per grant, so the
 * soonest-to-expire is spent first and an expiry sweep knows what is left) with users.credit_balance as the running total.
 */
import { splitWalletPayment, creditAllowedAmount, type CreditModule } from "@peebee/shared";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { getCreditConfig } from "./config.js";

type Row = Record<string, unknown>;
export type CreditKind = "bonus" | "fee_cover" | "cashback" | "offer" | "admin" | "refund";

const column = (env: PlatformEnvironment) => (env === "sandbox" ? "credit_balance_sandbox" : "credit_balance");
// Freeze invite credit as soon as its qualifying transaction becomes uncertain;
// do not wait for the scheduled reversal sweep before checkout refuses it.
async function inviteSpendGuard():Promise<string>{
  if(!(await hasTable("invite_reward_holds")))return "";
  return " AND (campaign IS NULL OR campaign NOT LIKE 'invite_reward:%' OR EXISTS(SELECT 1 FROM invite_reward_holds h JOIN orders o ON o.id=h.order_id AND o.environment=h.environment WHERE credit_lots.campaign=('invite_reward:invite_'||h.environment||'_'||h.invitee_id) AND h.referrer_id=credit_lots.user_id AND h.environment=credit_lots.environment AND h.state='released' AND o.stage='Settle' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='refund' AND p.status IN ('pending','successful'))))";
}

/** Whether migration 0147's credit tables are applied. Until they are, credit is simply unavailable. */
export async function creditAvailable(): Promise<boolean> {
  return (await hasTable("credit_lots")) && (await hasTable("credit_ledger")) && (await hasColumn("users", "credit_balance"));
}

export async function getCreditBalance(userId: string, env: PlatformEnvironment): Promise<number> {
  if (!(await creditAvailable())) return 0;
  const res = await db.execute({ sql: `SELECT ${column(env)} AS balance FROM users WHERE id = ?`, args: [userId] });
  return Math.max(0, Number((res.rows[0] as Row | undefined)?.balance ?? 0));
}

async function ledger(input: { userId: string; type: string; amount: number; balanceAfter: number; env: PlatformEnvironment; lotId?: string | null; orderId?: string | null; topupId?: string | null; note?: string | null }): Promise<void> {
  await db.execute({
    sql: `INSERT INTO credit_ledger (id, user_id, type, amount, balance_after, lot_id, order_id, topup_id, note, environment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [newId("cl"), input.userId, input.type, input.amount, input.balanceAfter, input.lotId ?? null, input.orderId ?? null, input.topupId ?? null, input.note ?? null, input.env],
  });
}

/** Gives a customer credit. Returns the lot id, or null when credit is switched off or unavailable. */
export async function grantCredit(input: {
  userId: string;
  amount: number;
  kind: CreditKind;
  env: PlatformEnvironment;
  partnerId?: string | null;
  campaign?: string | null;
  orderId?: string | null;
  topupId?: string | null;
  note?: string;
  /** Overrides the configured expiry; 0 = never. */
  expiryDays?: number;
}): Promise<string | null> {
  const amount = Math.floor(input.amount);
  if (amount <= 0 || !(await creditAvailable())) return null;
  const cfg = await getCreditConfig();
  if (!cfg.enabled) return null;
  const days = input.expiryDays ?? cfg.expiryDays;
  const lotId = newId("clot");
  await db.execute({
    sql: `INSERT INTO credit_lots (id, user_id, amount, remaining, source, partner_id, campaign, environment, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ${days > 0 ? `datetime('now', '+${Math.floor(days)} days')` : "NULL"})`,
    args: [lotId, input.userId, amount, amount, input.kind, input.partnerId ?? null, input.campaign ?? null, input.env],
  });
  await db.execute({ sql: `UPDATE users SET ${column(input.env)} = ${column(input.env)} + ?, updated_at = datetime('now') WHERE id = ?`, args: [amount, input.userId] });
  const balance = await getCreditBalance(input.userId, input.env);
  await ledger({ userId: input.userId, type: input.kind, amount, balanceAfter: balance, env: input.env, lotId, orderId: input.orderId, topupId: input.topupId, note: input.note ?? null });
  return lotId;
}

/**
 * Spends up to `amount` of credit, soonest-to-expire first, never touching a lot that is locked to a different partner.
 * Each lot is decremented with a guarded UPDATE so two requests cannot spend the same credit. Returns what was spent.
 */
export async function spendCredit(input: { userId: string; amount: number; env: PlatformEnvironment; orderId: string; partnerId?: string | null; note?: string; onlySources?: string[] }): Promise<number> {
  let need = Math.floor(input.amount);
  if (need <= 0 || !(await creditAvailable())) return 0;
  const cfg = await getCreditConfig();
  const guard=await inviteSpendGuard();
  const lots = await db.execute({
    sql: `SELECT id, remaining, partner_id, source FROM credit_lots
          WHERE user_id = ? AND environment = ? AND remaining > 0 AND (expires_at IS NULL OR expires_at > datetime('now'))${guard}
          ORDER BY (expires_at IS NULL), expires_at ASC, created_at ASC`,
    args: [input.userId, input.env],
  });
  let spent = 0;
  const taken: Array<{ lotId: string; amount: number }> = [];
  for (const row of lots.rows as Row[]) {
    if (need <= 0) break;
    if (input.onlySources && !input.onlySources.includes(String(row.source))) continue;
    const lotPartner = row.partner_id ? String(row.partner_id) : null;
    // Credit tagged to a partner campaign only pays at that partner (admin can relax this).
    if (lotPartner && cfg.partnerCreditLocked && lotPartner !== (input.partnerId ?? null)) continue;
    const take = Math.min(need, Number(row.remaining));
    const res = await db.execute({ sql: "UPDATE credit_lots SET remaining = remaining - ? WHERE id = ? AND remaining >= ?"+guard, args: [take, String(row.id), take] });
    if (!res.rowsAffected) continue;
    need -= take;
    spent += take;
    taken.push({ lotId: String(row.id), amount: take });
  }
  if (spent > 0) {
    await db.execute({ sql: `UPDATE users SET ${column(input.env)} = MAX(0, ${column(input.env)} - ?), updated_at = datetime('now') WHERE id = ?`, args: [spent, input.userId] });
    const balanceAfter = await getCreditBalance(input.userId, input.env);
    for (const part of taken) {
      await ledger({ userId: input.userId, type: "spend", amount: -part.amount, balanceAfter, env: input.env, lotId: part.lotId, orderId: input.orderId, note: input.note ?? "Paid with credit" });
    }
  }
  return spent;
}

/** How much credit could pay for an order right now (before the order's own cap), for showing and splitting. */
export async function spendableCredit(userId: string, env: PlatformEnvironment, partnerId?: string | null, onlySources?: string[]): Promise<number> {
  if (!(await creditAvailable())) return 0;
  const cfg = await getCreditConfig();
  const guard=await inviteSpendGuard();
  const lots = await db.execute({
    sql: `SELECT remaining, partner_id, source FROM credit_lots WHERE user_id = ? AND environment = ? AND remaining > 0 AND (expires_at IS NULL OR expires_at > datetime('now'))${guard}`,
    args: [userId, env],
  });
  return (lots.rows as Row[]).reduce((sum, r) => {
    if (onlySources && !onlySources.includes(String(r.source))) return sum;
    const lotPartner = r.partner_id ? String(r.partner_id) : null;
    return lotPartner && cfg.partnerCreditLocked && lotPartner !== (partnerId ?? null) ? sum : sum + Number(r.remaining);
  }, 0);
}

/** What an order paid with credit, so a refund can return credit to credit and cash to cash. */
export async function creditPaidForOrder(orderId: string): Promise<number> {
  if (!(await hasTable("credit_ledger"))) return 0;
  const res = await db.execute({
    sql: `SELECT COALESCE(SUM(-amount), 0) AS paid FROM credit_ledger WHERE order_id = ? AND type = 'spend'`,
    args: [orderId],
  });
  const refunded = await db.execute({ sql: `SELECT COALESCE(SUM(amount), 0) AS back FROM credit_ledger WHERE order_id = ? AND type = 'refund'`, args: [orderId] });
  return Math.max(0, Number((res.rows[0] as Row)?.paid ?? 0) - Number((refunded.rows[0] as Row)?.back ?? 0));
}

/**
 * Restores credit spent on an order back to credit_lots while preserving each
 * original lot's `partner_id`, `campaign`, and `expires_at` so failed payments
 * and refunds can never launder partner-locked or expiring credit into fresh
 * unrestricted credit.
 */
export async function restoreCreditForOrder(input: {
  userId: string;
  amount: number;
  env: PlatformEnvironment;
  orderId: string;
  note?: string;
}): Promise<number> {
  const target = Math.floor(input.amount);
  if (target <= 0 || !(await creditAvailable())) return 0;
  const note = input.note ?? "Order refund (credit)";
  const sources = (await db.execute({
    sql: `SELECT l.id, l.partner_id, l.campaign, l.expires_at, SUM(-c.amount) AS spent
          FROM credit_ledger c JOIN credit_lots l ON l.id = c.lot_id
          WHERE c.order_id = ? AND c.user_id = ? AND c.type = 'spend' AND c.environment = ?
          GROUP BY l.id`,
    args: [input.orderId, input.userId, input.env],
  })).rows as Row[];
  let left = target;
  let restored = 0;
  const hasInviteSources=sources.some(s=>String(s.campaign??"").startsWith("invite_reward:"));
  for (const s of sources) {
    if (left <= 0) break;
    const part = Math.min(left, Math.max(0, Number(s.spent ?? 0)));
    if (part <= 0) continue;
    const lotId = newId("clot");
    if(String(s.campaign??"").startsWith("invite_reward:")){
      // Preserve the exact reward lineage. A reversed reward's refund is accounted for
      // but cannot restore spendable credit. Recheck the current state inside the batch.
      const original=String(s.campaign).slice("invite_reward:".length);
      const source=String(s.id);
      for(let attempt=0;attempt<2;attempt++){
        const hold=(await db.execute({sql:"SELECT invitee_id,state FROM invite_reward_holds WHERE ('invite_'||environment||'_'||invitee_id)=? AND referrer_id=? AND environment=?",args:[original,input.userId,input.env]})).rows[0];
        if(!hold||!["released","reversed"].includes(String(hold.state)))throw new Error("Invite credit source unavailable");
        const already=Number((await db.execute({sql:"SELECT COALESCE(SUM(amount),0) n FROM credit_ledger WHERE order_id=? AND type='refund' AND restored_from_lot_id=? AND user_id=? AND environment=?",args:[input.orderId,source,input.userId,input.env]})).rows[0]?.n??0);
        const n=Math.min(left,Math.max(0,Number(s.spent)-already));
        if(!n)break;
        const reversed=hold.state==="reversed",balanceCol=column(input.env);
        try{
          await executeBatch([
            {sql:`INSERT INTO credit_lots(id,user_id,amount,remaining,source,partner_id,campaign,environment,expires_at)
              SELECT ?,?,?,?,'refund',?,?,?,? WHERE EXISTS(SELECT 1 FROM invite_reward_holds WHERE invitee_id=? AND environment=? AND referrer_id=? AND state=?)
              AND (SELECT COALESCE(SUM(amount),0) FROM credit_ledger WHERE order_id=? AND type='refund' AND restored_from_lot_id=? AND user_id=? AND environment=?)=?`,
              args:[lotId,input.userId,n,reversed?0:n,s.partner_id?String(s.partner_id):null,String(s.campaign),input.env,s.expires_at?String(s.expires_at):null,String(hold.invitee_id),input.env,input.userId,String(hold.state),input.orderId,source,input.userId,input.env,already]},requireChangedRow,
            {sql:`UPDATE users SET ${balanceCol}=${balanceCol}+? WHERE id=?`,args:[reversed?0:n,input.userId]},requireChangedRow,
            {sql:`INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,order_id,note,environment,restored_from_lot_id) SELECT ?,id,'refund',?,${balanceCol},?,?,?,?,? FROM users WHERE id=?`,args:[newId("cl"),n,lotId,input.orderId,note,input.env,source,input.userId]},
            ...(reversed?[
              {sql:`INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,order_id,note,environment) SELECT ?,id,'clawback',-?,${balanceCol},?,?,'Reversed invite reward refund',? FROM users WHERE id=?`,args:[newId("cl"),n,lotId,input.orderId,input.env,input.userId]},
              {sql:"UPDATE invite_reward_holds SET reversed_spent_ugx=MAX(0,reversed_spent_ugx-?) WHERE invitee_id=? AND environment=? AND state='reversed'",args:[n,String(hold.invitee_id),input.env]},requireChangedRow,
            ]:[]),
          ]);
          left-=n;restored+=n;break;
        }catch(error){if(attempt===1)throw error;}
      }
      continue;
    }
    await db.execute({
      sql: `INSERT INTO credit_lots (id, user_id, amount, remaining, source, partner_id, campaign, environment, expires_at)
            VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`,
      args: [
        lotId,
        input.userId,
        part,
        part,
        s.partner_id ? String(s.partner_id) : null,
        s.campaign ? String(s.campaign) : null,
        input.env,
        s.expires_at ? String(s.expires_at) : null,
      ],
    });
    await db.execute({
      sql: `UPDATE users SET ${column(input.env)} = ${column(input.env)} + ?, updated_at = datetime('now') WHERE id = ?`,
      args: [part, input.userId],
    });
    await ledger({
      userId: input.userId,
      type: "refund",
      amount: part,
      balanceAfter: await getCreditBalance(input.userId, input.env),
      env: input.env,
      lotId,
      orderId: input.orderId,
      note,
    });
    left -= part;
    restored += part;
  }
  // Fallback for legacy spend rows recorded before lot_id was populated on spend entries.
  if (left > 0 && !hasInviteSources) {
    await grantCredit({ userId: input.userId, amount: left, kind: "refund", env: input.env, orderId: input.orderId, note });
    restored += left;
  }
  return restored;
}

/** Credit that was spent on an order comes back as credit (never as withdrawable cash). */
export async function refundCreditForOrder(orderId: string, userId: string, env: PlatformEnvironment): Promise<number> {
  const back = await creditPaidForOrder(orderId);
  if (back <= 0) return 0;
  return restoreCreditForOrder({ userId, amount: back, env, orderId, note: "Order refund (credit)" });
}

/** Credit past its expiry is removed. Run from the scheduled sweep. */
export async function expireCredit(): Promise<number> {
  if (!(await creditAvailable())) return 0;
  const lots = await db.execute({
    sql: `SELECT id, user_id, remaining, environment FROM credit_lots WHERE remaining > 0 AND expires_at IS NOT NULL AND expires_at <= datetime('now') LIMIT 200`,
    args: [],
  });
  let total = 0;
  for (const row of lots.rows as Row[]) {
    const left = Number(row.remaining);
    const res = await db.execute({ sql: "UPDATE credit_lots SET remaining = 0 WHERE id = ? AND remaining = ?", args: [String(row.id), left] });
    if (!res.rowsAffected) continue;
    const env: PlatformEnvironment = row.environment === "sandbox" ? "sandbox" : "live";
    await db.execute({ sql: `UPDATE users SET ${column(env)} = MAX(0, ${column(env)} - ?), updated_at = datetime('now') WHERE id = ?`, args: [left, String(row.user_id)] });
    await ledger({ userId: String(row.user_id), type: "expiry", amount: -left, balanceAfter: await getCreditBalance(String(row.user_id), env), env, lotId: String(row.id), note: "Credit expired" });
    total += left;
  }
  return total;
}

/**
 * Splits a wallet payment between credit and cash under the admin rules, and takes both. Returns null when the wallet
 * cannot cover it (nothing is taken). `payCash` performs the cash debit and must return false when cash was short, so
 * credit that was already taken can be put back.
 */
export async function payWithCreditAndCash(input: {
  userId: string;
  amount: number;
  env: PlatformEnvironment;
  orderId: string;
  module: CreditModule;
  partnerId?: string | null;
  cashBalance: number;
  /** False when paying from a shared or secondary wallet: credit belongs to the person, not to a wallet. */
  creditEligible: boolean;
  payCash: (cashAmount: number) => Promise<boolean>;
}): Promise<{ credit: number; cash: number } | null> {
  const cfg = await getCreditConfig();
  let allowed = input.creditEligible ? creditAllowedAmount(cfg, { module: input.module, amount: input.amount, partnerId: input.partnerId }) : 0;
  // Credit that only gives a customer back the fee on their own top-up (fee_cover) works for anything on the platform.
  let onlySources: string[] | undefined;
  if (allowed === 0 && input.creditEligible && cfg.enabled) {
    allowed = Math.floor((input.amount * Math.min(100, Math.max(1, cfg.maxSharePercent))) / 100);
    onlySources = ["fee_cover"];
  }
  const available = allowed > 0 ? await spendableCredit(input.userId, input.env, input.partnerId, onlySources) : 0;
  const split = splitWalletPayment({ amount: input.amount, cash: input.cashBalance, credit: available, creditAllowedAmount: allowed, order: cfg.spendOrder });
  if (split.shortfall > 0) return null;
  let credit = 0;
  if (split.credit > 0) {
    credit = await spendCredit({ userId: input.userId, amount: split.credit, env: input.env, orderId: input.orderId, partnerId: input.partnerId, onlySources });
    // Credit was spent by someone else in between: the cash side must cover the difference.
    if (credit < split.credit) {
      const remainder = input.amount - credit;
      if (remainder > input.cashBalance) {
        if (credit > 0) await restoreCreditForOrder({ userId: input.userId, amount: credit, env: input.env, orderId: input.orderId, note: "Payment could not complete" });
        return null;
      }
    }
  }
  const cash = input.amount - credit;
  if (cash > 0 && !(await input.payCash(cash))) {
    if (credit > 0) await restoreCreditForOrder({ userId: input.userId, amount: credit, env: input.env, orderId: input.orderId, note: "Payment could not complete" });
    return null;
  }
  return { credit, cash };
}
