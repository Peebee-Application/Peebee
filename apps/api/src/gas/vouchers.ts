import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment, type PlatformEnvironment } from "../lib/settings.js";
import { creditWallet, debitWallet } from "../wallet/service.js";

type Row = Record<string, any>;

/** Vouchers move money, so they only run once migration 0096 has been applied. */
export async function vouchersReady(): Promise<boolean> {
  return (await hasColumn("fuel_codes", "held")) && (await hasColumn("fuel_codes", "environment"));
}

export const voucherEnvironment = (row: Row): PlatformEnvironment =>
  (row.environment === "sandbox" ? "sandbox" : "live");

/** Exact voucher lookup. Codes are PBGAS- plus six digits; no partial matching. */
export function normalizeVoucherCode(raw: string): string | null {
  const digits = raw.trim().toUpperCase().replace(/^PBGAS-/, "");
  return /^\d{6}$/.test(digits) ? `PBGAS-${digits}` : null;
}

export async function findVoucher(code: string): Promise<Row | null> {
  const res = await db.execute({ sql: "SELECT * FROM fuel_codes WHERE code = ? LIMIT 1", args: [code] });
  return (res.rows[0] as Row | undefined) ?? null;
}

export type VoucherWallet = "rider" | "customer";

export async function voucherRefundsReady(): Promise<boolean> {
  return (await hasColumn("fuel_codes", "hold_wallet_kind")) && (await hasColumn("fuel_codes", "refund_due_ugx")) && (await hasColumn("fuel_codes", "refund_posted_at"));
}

const riderBalanceColumn = (environment: PlatformEnvironment) => (environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance");

/**
 * A rider pays for fuel from their rider wallet, the one their top-ups and
 * delivery earnings go into (riders table). Anyone else pays from their
 * customer wallet.
 */
async function hasRiderWallet(userId: string): Promise<boolean> {
  return (await db.execute({ sql: "SELECT 1 FROM riders WHERE user_id = ?", args: [userId] })).rows.length > 0;
}

/** Holds a voucher's amount; returns false when the wallet doesn't cover it. */
export async function holdForVoucher(userId: string, amountUgx: number, environment: PlatformEnvironment): Promise<VoucherWallet | null> {
  if (await hasRiderWallet(userId)) {
    const column = riderBalanceColumn(environment);
    const res = await db.execute({
      sql: `UPDATE riders SET ${column} = ${column} - ?, updated_at = datetime('now') WHERE user_id = ? AND ${column} >= ?`,
      args: [amountUgx, userId, amountUgx],
    });
    return (res.rowsAffected ?? 0) === 1 ? "rider" : null;
  }
  const held = await debitWallet(userId, amountUgx, {
    type: "adjustment",
    environment,
    actorId: userId,
    note: "Fuel voucher — amount held until the fuel is pumped",
  });
  return held !== null ? "customer" : null;
}

/** Gives money back to the wallet the voucher was paid from; failures are logged with the voucher id so they can be reconciled. */
export async function refundToRider(row: Row, amountUgx: number, note: string): Promise<boolean> {
  if (amountUgx <= 0 || Number(row.held) !== 1) return true;
  try {
    const riderId = String(row.rider_id);
    if (row.hold_wallet_kind === "rider" || (row.hold_wallet_kind == null && await hasRiderWallet(riderId))) {
      const column = riderBalanceColumn(voucherEnvironment(row));
      const write = await db.execute({ sql: `UPDATE riders SET ${column} = ${column} + ?, updated_at = datetime('now') WHERE user_id = ?`, args: [amountUgx, riderId] });
      return (write.rowsAffected ?? 0) === 1;
    }
    await creditWallet(riderId, amountUgx, { type: "refund", environment: voucherEnvironment(row), note });
    return true;
  } catch (err) {
    console.error(`[gas] refund of UGX ${amountUgx} for voucher ${row.id} failed:`, err);
    return false;
  }
}

type RefundState = { refund_pending: boolean; refunded_ugx: number; refund_due_ugx: number };
const voucherById = async (id: string) =>
  (await db.execute({ sql: "SELECT * FROM fuel_codes WHERE id = ?", args: [id] })).rows[0] as Row | undefined;

function refundState(row: Row | undefined): RefundState {
  const amount = Number(row?.refund_due_ugx ?? 0);
  return { refund_pending: amount > 0 && !row?.refund_posted_at, refunded_ugx: row?.refund_posted_at ? amount : 0, refund_due_ugx: amount };
}

/** D1's conditional claim, original wallet credit and ledger entry commit in
 * one batch. A retry after an uncertain reply cannot post the refund twice. */
export async function settleVoucherRefund(id: string): Promise<RefundState> {
  const row = await voucherById(id);
  const current = refundState(row);
  if (!row || !current.refund_pending || (row.hold_wallet_kind !== "rider" && row.hold_wallet_kind !== "customer")) return current;
  const amount = current.refund_due_ugx;
  const userId = String(row.rider_id);
  const environment = voucherEnvironment(row);
  const column = riderBalanceColumn(environment);
  const writes: DbStatement[] = [
    { sql: "UPDATE fuel_codes SET refund_posted_at = datetime('now') WHERE id = ? AND refund_due_ugx = ? AND refund_posted_at IS NULL", args: [id, amount] },
    requireChangedRow,
    row.hold_wallet_kind === "rider"
      ? { sql: `UPDATE riders SET ${column} = ${column} + ?, updated_at = datetime('now') WHERE user_id = ?`, args: [amount, userId] }
      : { sql: `UPDATE users SET ${column} = ${column} + ?, updated_at = datetime('now') WHERE id = ?`, args: [amount, userId] },
    requireChangedRow,
  ];
  if (row.hold_wallet_kind === "customer") {
    writes.push({
      sql: `INSERT INTO wallet_ledger (id,user_id,type,amount,balance_after,note,environment) SELECT ?,id,'refund',?,${column},?,? FROM users WHERE id = ?`,
      args: [`wl_fuel_refund_${id}`, amount, "Unused fuel voucher balance", environment, userId],
    });
  }
  try {
    await executeBatch(writes);
    return { refund_pending: false, refunded_ugx: amount, refund_due_ugx: amount };
  } catch (err) {
    const latest = await voucherById(id).catch(() => undefined);
    if (latest?.refund_posted_at) return refundState(latest);
    console.error("[gas] wallet refund is still pending for voucher", id, err);
    return current;
  }
}

/** Close the voucher and write the refund obligation in the same statement. */
export async function closeVoucher(id: string, to: "cancelled" | "expired", note: string): Promise<RefundState | null> {
  const durable = await voucherRefundsReady();
  const res = await db.execute({
    sql: `UPDATE fuel_codes SET status = ?${durable ? ", refund_due_ugx = CASE WHEN held = 1 THEN authorized_amount_ugx ELSE 0 END" : ""}
          WHERE id = ? AND status = 'active'`,
    args: [to, id],
  });
  if ((res.rowsAffected ?? 0) !== 1) return null;
  if (durable) return settleVoucherRefund(id);
  const row = await voucherById(id);
  const amount = Number(row?.held) === 1 ? Number(row?.authorized_amount_ugx ?? 0) : 0;
  const credited = row ? await refundToRider(row, amount, note) : false;
  return { refund_pending: amount > 0 && !credited, refunded_ugx: credited ? amount : 0, refund_due_ugx: amount };
}

/** Expires held vouchers and retries previously recorded refunds in the same sweep. */
export async function expireStaleVouchers(riderId?: string): Promise<number> {
  if (!(await vouchersReady())) return 0;
  const res = await db.execute({
    sql: `SELECT id FROM fuel_codes WHERE status = 'active' AND expires_at <= ? ${riderId ? "AND rider_id = ?" : ""} LIMIT 100`,
    args: riderId ? [new Date().toISOString(), riderId] : [new Date().toISOString()],
  });
  if (await voucherRefundsReady()) {
    const pending = await db.execute({
      sql: `SELECT id FROM fuel_codes WHERE refund_due_ugx > 0 AND refund_posted_at IS NULL AND hold_wallet_kind IN ('rider','customer')
          ${riderId ? "AND rider_id = ?" : ""} ORDER BY created_at LIMIT 100`,
      args: riderId ? [riderId] : [],
    });
    for (const row of pending.rows) await settleVoucherRefund(String(row.id));
  }
  let closed = 0;
  for (const r of res.rows as Row[]) {
    if (await closeVoucher(String(r.id), "expired", "Fuel voucher expired — hold released")) closed += 1;
  }
  return closed;
}

export { getPlatformEnvironment };
