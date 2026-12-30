/**
 * Customer wallet ledger — the one place balance actually moves, so every
 * credit/debit is both applied to users.wallet_balance and recorded in
 * wallet_ledger in the same call. The running balance is a cache; the
 * ledger is the source of truth an admin (or a support dispute) can always
 * reconstruct it from.
 */

import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import type { CreditModule } from "@peebee/shared";
import { creditPaidForOrder, payWithCreditAndCash, restoreCreditForOrder } from "../offers/credit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getWalletSettings, type PlatformEnvironment } from "../lib/settings.js";
import { scheduleMoneyAlert } from "./alerts.js";
import { walletIsFrozen } from "./freeze.js";
import { findActiveUserWithRoleByIdentifier } from "../auth/roles.js";
import { personalWalletIsActive } from "./personal-wallet.js";

type Row = Record<string, unknown>;

export type LedgerType = "topup" | "order_payment" | "refund" | "adjustment" | "transfer_out" | "transfer_in";

function assertPositiveWholeAmount(amount: number, context = "Wallet amount"): void {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`${context} must be a positive whole UGX amount`);
  }
}

export function isAtomicAbort(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("abort_atomic_write") || msg.includes("bad JSON path");
}

/** `users.wallet_balance` is the live column (unrenamed, so every
 * pre-sandbox caller keeps working); `wallet_balance_sandbox` is its
 * counterpart — see migrations/0030_sandbox_live_state.sql. Every
 * credit/debit in this file requires an explicit environment rather than
 * defaulting to one, so a caller can't accidentally move real money on a
 * sandbox action or vice versa. */
function balanceColumn(environment: PlatformEnvironment): "wallet_balance" | "wallet_balance_sandbox" {
  return environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
}

function namedWalletBalanceColumn(environment: PlatformEnvironment): "balance" | "balance_sandbox" {
  return environment === "sandbox" ? "balance_sandbox" : "balance";
}

/** Sum of a customer's primary wallet and all secondary named wallets in the given environment. */
export async function getTotalCustomerWalletBalance(userId: string, environment: PlatformEnvironment): Promise<number> {
  const userCol = balanceColumn(environment);
  const walletCol = namedWalletBalanceColumn(environment);
  const userRes = await db.execute({
    sql: `SELECT ${userCol} as balance FROM users WHERE id = ?`,
    args: [userId],
  });
  const primary = Number((userRes.rows[0] as Row | undefined)?.balance ?? 0);
  if (!(await hasTable("wallets"))) return primary;
  const secondaryRes = await db.execute({
    sql: `SELECT COALESCE(SUM(${walletCol}), 0) as total FROM wallets WHERE owner_id = ?`,
    args: [userId],
  });
  return primary + Number((secondaryRes.rows[0] as Row | undefined)?.total ?? 0);
}

export async function getWalletCap(userId: string): Promise<{ cap: number; verified: boolean }> {
  const res = await db.execute({
    sql: "SELECT phone_verified_at, email_verified_at FROM users WHERE id = ?",
    args: [userId],
  });
  const row = res.rows[0] as Row | undefined;
  const verified = !!(row?.phone_verified_at || row?.email_verified_at);
  const settings = await getWalletSettings();
  return { cap: verified ? settings.verifiedCap : settings.unverifiedCap, verified };
}

function ledgerInsertFromAccountStatement(input: {
  userId: string;
  type: LedgerType;
  amount: number;
  environment: PlatformEnvironment;
  orderId?: string;
  topupId?: string;
  counterpartyId?: string;
  note?: string;
  actorId?: string;
  walletId?: string;
  idempotencyKey?: string;
  withKey: boolean;
}): DbStatement {
  const table = input.walletId ? "wallets" : "users";
  const col = input.walletId ? namedWalletBalanceColumn(input.environment) : balanceColumn(input.environment);
  const where = input.walletId ? "id = ? AND owner_id = ?" : "id = ?";
  const whereArgs = input.walletId ? [input.walletId, input.userId] : [input.userId];
  return {
    sql: input.withKey
      ? `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, topup_id, counterparty_id, note, actor_id, environment, wallet_id, idempotency_key)
         SELECT ?, ?, ?, ?, ${col}, ?, ?, ?, ?, ?, ?, ?, ? FROM ${table} WHERE ${where}`
      : `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, topup_id, counterparty_id, note, actor_id, environment, wallet_id)
         SELECT ?, ?, ?, ?, ${col}, ?, ?, ?, ?, ?, ?, ? FROM ${table} WHERE ${where}`,
    args: [
      newId("wl"),
      input.userId,
      input.type,
      input.amount,
      input.orderId ?? null,
      input.topupId ?? null,
      input.counterpartyId ?? null,
      input.note ?? null,
      input.actorId ?? null,
      input.environment,
      input.walletId ?? null,
      ...(input.withKey ? [input.idempotencyKey ?? null] : []),
      ...whereArgs,
    ],
  };
}

/** Build an atomic primary-wallet entry for a transaction that also grants access.
 * A spending debit retains the normal activation, balance and freeze protections.
 */
export async function primaryWalletMovementStatements(input: {
  userId: string;
  amount: number;
  environment: PlatformEnvironment;
  type: "order_payment" | "adjustment" | "refund";
  orderId?: string;
  note: string;
  counterpartyId?: string;
  actorId?:string;
  idempotencyKey: string;
}): Promise<DbStatement[] | null> {
  const debit = input.type === "order_payment";
  assertPositiveWholeAmount(input.amount, debit ? "Wallet debit" : "Wallet credit");
  if (debit && !(await personalWalletIsActive(input.userId))) return null;
  const column = balanceColumn(input.environment);
  const [frozen, withKey] = await Promise.all([
    debit ? hasColumn("users", "primary_wallet_frozen_at") : Promise.resolve(false),
    hasColumn("wallet_ledger", "idempotency_key"),
  ]);
  const amount = debit ? -input.amount : input.amount;
  return [
    {
      sql: `UPDATE users SET ${column} = ${column} + ?, updated_at = datetime('now')
            WHERE id = ?${debit ? ` AND ${column} >= ?${frozen ? " AND primary_wallet_frozen_at IS NULL" : ""}` : ""}`,
      args: [amount, input.userId, ...(debit ? [input.amount] : [])],
    },
    requireChangedRow,
    ledgerInsertFromAccountStatement({ ...input, amount, withKey }),
  ];
}

async function readAccountBalance(userId: string, environment: PlatformEnvironment, walletId?: string): Promise<number> {
  if (walletId) {
    const col = namedWalletBalanceColumn(environment);
    const res = await db.execute({ sql: `SELECT ${col} as balance FROM wallets WHERE id = ? AND owner_id = ?`, args: [walletId, userId] });
    return Number((res.rows[0] as Row | undefined)?.balance ?? 0);
  }
  const col = balanceColumn(environment);
  const res = await db.execute({ sql: `SELECT ${col} as balance FROM users WHERE id = ?`, args: [userId] });
  return Number((res.rows[0] as Row | undefined)?.balance ?? 0);
}

async function recordLedgerEntry(input: {
  userId: string;
  type: LedgerType;
  amount: number;
  balanceAfter: number;
  environment: PlatformEnvironment;
  orderId?: string;
  topupId?: string;
  counterpartyId?: string;
  note?: string;
  actorId?: string;
  walletId?: string;
  idempotencyKey?: string;
}): Promise<void> {
  const withKey = !!input.idempotencyKey && (await hasColumn("wallet_ledger", "idempotency_key"));
  await db.execute({
    sql: withKey
      ? `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, topup_id, counterparty_id, note, actor_id, environment, wallet_id, idempotency_key)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, topup_id, counterparty_id, note, actor_id, environment, wallet_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      newId("wl"),
      input.userId,
      input.type,
      input.amount,
      input.balanceAfter,
      input.orderId ?? null,
      input.topupId ?? null,
      input.counterpartyId ?? null,
      input.note ?? null,
      input.actorId ?? null,
      input.environment,
      input.walletId ?? null,
      ...(withKey ? [input.idempotencyKey ?? null] : []),
    ],
  });
}

/** Atomically credits a customer wallet and writes its ledger entry in one
 * batch. Throws if the target wallet row does not exist so money can never
 * be silently dropped. Returns the balance afterward. */
export async function creditWallet(
  userId: string,
  amount: number,
  info: {
    type: LedgerType;
    environment: PlatformEnvironment;
    orderId?: string;
    topupId?: string;
    counterpartyId?: string;
    note?: string;
    actorId?: string;
    walletId?: string;
    idempotencyKey?: string;
  },
): Promise<number> {
  assertPositiveWholeAmount(amount, "Wallet credit");
  const withKey = !!info.idempotencyKey && (await hasColumn("wallet_ledger", "idempotency_key"));
  const updateStmt: DbStatement = info.walletId
    ? {
        sql: `UPDATE wallets SET ${namedWalletBalanceColumn(info.environment)} = ${namedWalletBalanceColumn(info.environment)} + ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?`,
        args: [amount, info.walletId, userId],
      }
    : {
        sql: `UPDATE users SET ${balanceColumn(info.environment)} = ${balanceColumn(info.environment)} + ?, updated_at = datetime('now') WHERE id = ?`,
        args: [amount, userId],
      };

  await executeBatch([
    updateStmt,
    requireChangedRow,
    ledgerInsertFromAccountStatement({ userId, amount, withKey, ...info }),
  ]);
  return readAccountBalance(userId, info.environment, info.walletId);
}

/**
 * Atomically debits iff the balance covers it and the account is not frozen,
 * writing the ledger entry in the same batch. Returns the balance afterward,
 * or null if the balance was insufficient, frozen, or the personal wallet is
 * inactive.
 */
export async function debitWallet(
  userId: string,
  amount: number,
  info: {
    type: LedgerType;
    environment: PlatformEnvironment;
    orderId?: string;
    counterpartyId?: string;
    note?: string;
    actorId?: string;
    walletId?: string;
    idempotencyKey?: string;
    /** Only legacy provider-work accounting may touch the pre-migration shared balance. */
    allowInactivePersonalWallet?: boolean;
  },
): Promise<number | null> {
  assertPositiveWholeAmount(amount, "Wallet debit");
  if (!info.allowInactivePersonalWallet && !(await personalWalletIsActive(userId))) return null;
  const [withKey, hasFrozenCol] = await Promise.all([
    info.idempotencyKey ? hasColumn("wallet_ledger", "idempotency_key") : Promise.resolve(false),
    info.walletId ? hasColumn("wallets", "frozen_at") : hasColumn("users", "primary_wallet_frozen_at"),
  ]);
  const updateStmt: DbStatement = info.walletId
    ? {
        sql: `UPDATE wallets SET ${namedWalletBalanceColumn(info.environment)} = ${namedWalletBalanceColumn(info.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND owner_id = ? AND ${namedWalletBalanceColumn(info.environment)} >= ?${hasFrozenCol ? " AND frozen_at IS NULL" : ""}`,
        args: [amount, info.walletId, userId, amount],
      }
    : {
        sql: `UPDATE users SET ${balanceColumn(info.environment)} = ${balanceColumn(info.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND ${balanceColumn(info.environment)} >= ?${hasFrozenCol ? " AND primary_wallet_frozen_at IS NULL" : ""}`,
        args: [amount, userId, amount],
      };

  try {
    await executeBatch([
      updateStmt,
      requireChangedRow,
      ledgerInsertFromAccountStatement({ userId, amount: -amount, withKey, ...info }),
    ]);
  } catch (err) {
    if (isAtomicAbort(err)) return null;
    throw err;
  }
  return readAccountBalance(userId, info.environment, info.walletId);
}

/**
 * Takes money the platform is owed from a wallet even when the balance does not cover it: the balance
 * goes below zero, and the next payment into that wallet nets against it. For a cash commission, where the
 * driver already holds the cash and Peebee is collecting its cut. Returns the balance afterward.
 * Never use this for money a person is spending.
 */
export async function debitWalletAllowNegative(
  userId: string,
  amount: number,
  info: { type: LedgerType; environment: PlatformEnvironment; orderId?: string; note?: string; actorId?: string; allowInactivePersonalWallet?: boolean },
): Promise<number | null> {
  assertPositiveWholeAmount(amount, "Wallet debit");
  if (!info.allowInactivePersonalWallet && !(await personalWalletIsActive(userId))) return null;
  const column = balanceColumn(info.environment);
  await executeBatch([
    {
      sql: `UPDATE users SET ${column} = ${column} - ?, updated_at = datetime('now') WHERE id = ?`,
      args: [amount, userId],
    },
    requireChangedRow,
    ledgerInsertFromAccountStatement({ userId, amount: -amount, withKey: false, ...info }),
  ]);
  return readAccountBalance(userId, info.environment);
}

/** The atomic balance check-and-subtract shared by non-atomic bundle payments; returns the balance afterward, or null if it did not cover `amount`. */
async function applyDebit(userId: string, amount: number, environment: PlatformEnvironment, walletId?: string): Promise<number | null> {
  assertPositiveWholeAmount(amount, "Wallet debit");
  const hasFrozenCol = walletId
    ? await hasColumn("wallets", "frozen_at")
    : await hasColumn("users", "primary_wallet_frozen_at");
  const column = balanceColumn(environment);
  if (walletId) {
    const walletColumn = namedWalletBalanceColumn(environment);
    const res = await db.execute({
      sql: `UPDATE wallets SET ${walletColumn} = ${walletColumn} - ?, updated_at = datetime('now')
            WHERE id = ? AND owner_id = ? AND ${walletColumn} >= ?${hasFrozenCol ? " AND frozen_at IS NULL" : ""}`,
      args: [amount, walletId, userId, amount],
    });
    if ((res.rowsAffected ?? 0) === 0) return null;
    return readAccountBalance(userId, environment, walletId);
  }
  const res = await db.execute({
    sql: `UPDATE users SET ${column} = ${column} - ?, updated_at = datetime('now')
          WHERE id = ? AND ${column} >= ?${hasFrozenCol ? " AND primary_wallet_frozen_at IS NULL" : ""}`,
    args: [amount, userId, amount],
  });
  if ((res.rowsAffected ?? 0) === 0) return null;
  return readAccountBalance(userId, environment);
}

/**
 * Pays for an order directly out of the customer's wallet — atomically debits
 * the balance, inserts the ledger line, and inserts the successful `payments`
 * row in a single batch so escrow/settle accounting is always consistent.
 *
 * Returns the new payments.id, or null if the balance was insufficient, frozen,
 * or the personal wallet is inactive.
 */
export async function payFromWallet(input: {
  userId: string;
  amount: number;
  orderId: string;
  environment: PlatformEnvironment;
  note?: string;
  actorId?: string;
  walletId?: string;
}): Promise<string | null> {
  assertPositiveWholeAmount(input.amount, "Wallet payment");
  if (!(await personalWalletIsActive(input.userId))) return null;
  const hasFrozenCol = input.walletId
    ? await hasColumn("wallets", "frozen_at")
    : await hasColumn("users", "primary_wallet_frozen_at");
  const paymentId = newId("pay");
  const updateStmt: DbStatement = input.walletId
    ? {
        sql: `UPDATE wallets SET ${namedWalletBalanceColumn(input.environment)} = ${namedWalletBalanceColumn(input.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND owner_id = ? AND ${namedWalletBalanceColumn(input.environment)} >= ?${hasFrozenCol ? " AND frozen_at IS NULL" : ""}`,
        args: [input.amount, input.walletId, input.userId, input.amount],
      }
    : {
        sql: `UPDATE users SET ${balanceColumn(input.environment)} = ${balanceColumn(input.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND ${balanceColumn(input.environment)} >= ?${hasFrozenCol ? " AND primary_wallet_frozen_at IS NULL" : ""}`,
        args: [input.amount, input.userId, input.amount],
      };

  try {
    await executeBatch([
      updateStmt,
      requireChangedRow,
      ledgerInsertFromAccountStatement({
        userId: input.userId,
        type: "order_payment",
        amount: -input.amount,
        environment: input.environment,
        orderId: input.orderId,
        note: input.note,
        actorId: input.actorId,
        walletId: input.walletId,
        withKey: false,
      }),
      {
        sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
              VALUES (?, ?, 'collection', 'wallet', NULL, ?, 'UGX', 'successful')`,
        args: [paymentId, input.orderId, input.amount],
      },
    ]);
  } catch (err) {
    if (isAtomicAbort(err)) return null;
    throw err;
  }
  return paymentId;
}

/**
 * Like payFromWallet, but the customer's wallet credit (bonuses, cashback) pays first or second under the admin rules,
 * where credit is allowed for this kind of order. Credit never leaves the platform, so it is only used from the customer's
 * own primary wallet, never from a shared or secondary one. The payment row records the whole amount, so everything downstream
 * (settlement, refunds) sees what the order was paid. Returns the payment id, or null if the wallet could not cover it.
 */
export async function payFromWalletWithCredit(input: {
  userId: string;
  amount: number;
  orderId: string;
  environment: PlatformEnvironment;
  note?: string;
  actorId?: string;
  walletId?: string;
  creditModule: CreditModule;
  partnerId?: string | null;
}): Promise<string | null> {
  assertPositiveWholeAmount(input.amount, "Wallet payment");
  if (!(await personalWalletIsActive(input.userId))) return null;
  // Secondary and shared wallets are never eligible for personal credit, so run
  // the single atomic wallet payment directly against the selected wallet.
  if (input.walletId || input.actorId) {
    return payFromWallet({
      userId: input.userId,
      amount: input.amount,
      orderId: input.orderId,
      environment: input.environment,
      note: input.note,
      actorId: input.actorId,
      walletId: input.walletId,
    });
  }
  if (await walletIsFrozen(input.userId)) return null;
  const cashBalance = await readAccountBalance(input.userId, input.environment);
  const paid = await payWithCreditAndCash({
    userId: input.userId,
    amount: input.amount,
    env: input.environment,
    orderId: input.orderId,
    module: input.creditModule,
    partnerId: input.partnerId,
    cashBalance,
    creditEligible: true,
    payCash: async (cash) =>
      (await debitWallet(input.userId, cash, { type: "order_payment", environment: input.environment, orderId: input.orderId, note: input.note })) !== null,
  });
  if (!paid) return null;
  const paymentId = newId("pay");
  try {
    await db.execute({
      sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
            VALUES (?, ?, 'collection', 'wallet', NULL, ?, 'UGX', 'successful')`,
      args: [paymentId, input.orderId, input.amount],
    });
  } catch (err) {
    if (paid.credit > 0) {
      await restoreCreditForOrder({ userId: input.userId, amount: paid.credit, env: input.environment, orderId: input.orderId, note: "Payment record failed — credit restored" }).catch(() => {});
    }
    if (paid.cash > 0) {
      await creditWallet(input.userId, paid.cash, { type: "refund", environment: input.environment, orderId: input.orderId, note: "Payment record failed — cash restored" }).catch(() => {});
    }
    throw err;
  }
  return paymentId;
}

/**
 * One wallet payment that covers several orders (a combined delivery with two
 * pickups). The wallet is debited once for the total, then each order gets its
 * own ledger line and its own successful collection row, so every later
 * per-order step (settlement, merchant holds, refunds, cancellation) sees
 * exactly what that order was paid. Returns the payment ids in `parts` order,
 * or null if the balance did not cover the total (nothing is changed then).
 */
export async function payBundleFromWallet(input: {
  atomic?: boolean;
  userId: string;
  parts: Array<{ orderId: string; amount: number }>;
  environment: PlatformEnvironment;
  note?: string;
  actorId?: string;
  walletId?: string;
}): Promise<string[] | null> {
  if (!(await personalWalletIsActive(input.userId))) return null;
  if (await walletIsFrozen(input.userId, input.walletId)) return null;
  if (!input.parts.length || input.parts.some((p) => !Number.isSafeInteger(p.amount) || p.amount <= 0)) {
    throw new Error("Invalid bundle payment amounts");
  }
  const total = input.parts.reduce((sum, part) => sum + part.amount, 0);
  if (input.atomic !== false) {
    const hasFrozenCol = input.walletId
      ? await hasColumn("wallets", "frozen_at")
      : await hasColumn("users", "primary_wallet_frozen_at");
    const frozenGuard = hasFrozenCol ? (input.walletId ? " AND frozen_at IS NULL" : " AND primary_wallet_frozen_at IS NULL") : "";
    const column = input.walletId ? namedWalletBalanceColumn(input.environment) : balanceColumn(input.environment);
    const table = input.walletId ? "wallets" : "users";
    const where = input.walletId ? "id = ? AND owner_id = ?" : "id = ?";
    const who = input.walletId ? [input.walletId, input.userId] : [input.userId];
    const paymentIds = input.parts.map(() => newId("pay"));
    const ledgerIds = input.parts.map(() => newId("wl"));
    const statements: DbStatement[] = [
      {
        sql: `UPDATE ${table} SET ${column} = ${column} - ?, updated_at = datetime('now') WHERE ${where} AND ${column} >= ?${frozenGuard}`,
        args: [total, ...who, total],
      },
    ];
    let through = 0;
    for (const [i, part] of input.parts.entries()) {
      through += part.amount;
      statements.push({
        sql: `INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,order_id,note,actor_id,environment,wallet_id)
        SELECT ?,?,'order_payment',?,${column}+?,?,?, ?,?,? FROM ${table} WHERE ${where} AND ${i === 0 ? "changes() = 1" : "EXISTS (SELECT 1 FROM wallet_ledger WHERE id = ?)"} `,
        args: [ledgerIds[i], input.userId, -part.amount, total - through, part.orderId, input.note ?? null, input.actorId ?? null, input.environment, input.walletId ?? null, ...who, ...(i === 0 ? [] : [ledgerIds[0]])],
      });
      statements.push({
        sql: "INSERT INTO payments(id,order_id,type,provider,amount,currency,status) SELECT ?,?,'collection','wallet',?,'UGX','successful' WHERE EXISTS (SELECT 1 FROM wallet_ledger WHERE id = ?)",
        args: [paymentIds[i], part.orderId, part.amount, ledgerIds[0]],
      });
    }
    const changed = await executeBatch(statements);
    return changed[0] ? paymentIds : null;
  }
  const balanceAfter = await applyDebit(input.userId, total, input.environment, input.walletId);
  if (balanceAfter === null) return null;
  let running = balanceAfter + total;
  const paymentIds: string[] = [];
  for (const part of input.parts) {
    running -= part.amount;
    await recordLedgerEntry({
      userId: input.userId,
      type: "order_payment",
      amount: -part.amount,
      balanceAfter: running,
      environment: input.environment,
      orderId: part.orderId,
      note: input.note,
      actorId: input.actorId,
      walletId: input.walletId,
    });
    const paymentId = newId("pay");
    await db.execute({
      sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
            VALUES (?, ?, 'collection', 'wallet', NULL, ?, 'UGX', 'successful')`,
      args: [paymentId, part.orderId, part.amount],
    });
    paymentIds.push(paymentId);
  }
  return paymentIds;
}

/**
 * Returns money for an order to a customer's wallet. The part that was paid with wallet credit goes back as credit (never
 * as withdrawable cash); the rest goes back as cash. Returns the cash balance afterward.
 */
export async function refundToWallet(
  userId: string,
  amount: number,
  info: { orderId: string; environment: PlatformEnvironment; note?: string; actorId?: string },
): Promise<number> {
  // Sponsored refunds are allocated atomically by the payment-refund trigger.
  // The caller has already recorded its successful refund payment. Never pay
  // corporate credit or a voucher to the traveller as withdrawable cash.
  if (await hasTable('travel_charges') && (await db.execute({sql:'SELECT 1 FROM travel_charges WHERE order_id=?',args:[info.orderId]})).rows.length) {
    return Number((await db.execute({sql:`SELECT ${balanceColumn(info.environment)} AS balance FROM users WHERE id=?`,args:[userId]})).rows[0]?.balance ?? 0);
  }
  const creditBack = Math.min(amount, await creditPaidForOrder(info.orderId).catch(() => 0));
  const cashBack = amount - creditBack;
  if (creditBack > 0) await restoreCreditForOrder({ userId, amount: creditBack, env: info.environment, orderId: info.orderId, note: info.note ?? "Order refund (credit)" });
  if (cashBack > 0) return creditWallet(userId, cashBack, { type: "refund", environment: info.environment, orderId: info.orderId, note: info.note ?? "Order refund", actorId: info.actorId });
  const res = await db.execute({ sql: `SELECT ${balanceColumn(info.environment)} AS balance FROM users WHERE id = ?`, args: [userId] });
  return Number((res.rows[0] as Row | undefined)?.balance ?? 0);
}

/**
 * Admin-issued refund of an order's collected payment(s) back to the
 * customer's wallet — the confirmed shape for "refunds from cancelled
 * orders return to the wallet" without a full self-service cancellation
 * flow (which doesn't exist in the app yet; this is a deliberate scope
 * boundary, see the wallet feature's design notes). Refunds at most what
 * was actually collected for the order, and only once.
 */
export async function refundOrderToWallet(input: {
  orderId: string;
  customerId: string;
  actorId: string;
  /** The order's own environment — the refund always lands in the same
   * balance the original collection would have paid out of, regardless of
   * whatever's currently active. */
  environment: PlatformEnvironment;
  note?: string;
}): Promise<{ refunded: number } | { error: "nothing_to_refund" | "already_refunded" }> {
  const [collectedRes, refundedRes] = await Promise.all([
    db.execute({
      sql: "SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful'",
      args: [input.orderId],
    }),
    db.execute({
      sql: "SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'successful'",
      args: [input.orderId],
    }),
  ]);
  const collected = Number((collectedRes.rows[0] as Row)?.total ?? 0);
  const alreadyRefunded = Number((refundedRes.rows[0] as Row)?.total ?? 0);
  const refundable = collected - alreadyRefunded;
  if (collected === 0) return { error: "nothing_to_refund" };
  if (refundable <= 0) return { error: "already_refunded" };

  // Atomically claim the refund row only if cumulative refunds stay within collected principal
  // so concurrent refund requests cannot double-credit the customer's wallet.
  const inserted = await db.execute({
    sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
          SELECT ?, ?, 'refund', 'wallet', NULL, ?, 'UGX', 'successful'
          WHERE (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'successful') + ?
             <= (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful')`,
    args: [newId("pay"), input.orderId, refundable, input.orderId, refundable, input.orderId],
  });
  if (!inserted.rowsAffected) return { error: "already_refunded" };
  await refundToWallet(input.customerId, refundable, { orderId: input.orderId, environment: input.environment, note: input.note, actorId: input.actorId });
  return { refunded: refundable };
}

/** Finds an active customer by exact phone or email match — used to
 * resolve who a transfer or a wallet-share invite is for. Exact match
 * only (not LIKE): this is a money-moving lookup, not a search box, so
 * it shouldn't return anyone other than exactly who was typed. */
export async function resolveCustomerByIdentifier(identifier: string): Promise<{ id: string; name: string } | null> {
  const row = await findActiveUserWithRoleByIdentifier(identifier, "customer");
  if (!row || !(await personalWalletIsActive(row.id))) return null;
  return { id: row.id, name: row.name };
}

async function runAtomicWalletTransfer(input: {
  fromUserId: string;
  toUserId: string;
  amount: number;
  environment: PlatformEnvironment;
  note?: string;
  fromWalletId?: string;
  toWalletId?: string;
  actorId?: string;
  idempotencyKey?: string;
  /** Optional caller-owned guards included in the same atomic wallet transaction. */
  beforeTransfer?: readonly DbStatement[];
}): Promise<{ fromBalance: number; toBalance: number } | null> {
  assertPositiveWholeAmount(input.amount, "Wallet transfer");
  if (!(await personalWalletIsActive(input.fromUserId))) return null;

  const [withKey, hasFrozenCol] = await Promise.all([
    input.idempotencyKey ? hasColumn("wallet_ledger", "idempotency_key") : Promise.resolve(false),
    input.fromWalletId ? hasColumn("wallets", "frozen_at") : hasColumn("users", "primary_wallet_frozen_at"),
  ]);

  const debitStmt: DbStatement = input.fromWalletId
    ? {
        sql: `UPDATE wallets SET ${namedWalletBalanceColumn(input.environment)} = ${namedWalletBalanceColumn(input.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND owner_id = ? AND ${namedWalletBalanceColumn(input.environment)} >= ?${hasFrozenCol ? " AND frozen_at IS NULL" : ""}`,
        args: [input.amount, input.fromWalletId, input.fromUserId, input.amount],
      }
    : {
        sql: `UPDATE users SET ${balanceColumn(input.environment)} = ${balanceColumn(input.environment)} - ?, updated_at = datetime('now')
              WHERE id = ? AND ${balanceColumn(input.environment)} >= ?${hasFrozenCol ? " AND primary_wallet_frozen_at IS NULL" : ""}`,
        args: [input.amount, input.fromUserId, input.amount],
      };

  const creditStmt: DbStatement = input.toWalletId
    ? {
        sql: `UPDATE wallets SET ${namedWalletBalanceColumn(input.environment)} = ${namedWalletBalanceColumn(input.environment)} + ?, updated_at = datetime('now')
              WHERE id = ? AND owner_id = ?`,
        args: [input.amount, input.toWalletId, input.toUserId],
      }
    : {
        sql: `UPDATE users SET ${balanceColumn(input.environment)} = ${balanceColumn(input.environment)} + ?, updated_at = datetime('now')
              WHERE id = ?`,
        args: [input.amount, input.toUserId],
      };

  try {
    await executeBatch([
      ...(input.beforeTransfer ?? []),
      debitStmt,
      requireChangedRow,
      ledgerInsertFromAccountStatement({
        userId: input.fromUserId,
        type: "transfer_out",
        amount: -input.amount,
        environment: input.environment,
        counterpartyId: input.toUserId,
        note: input.note,
        walletId: input.fromWalletId,
        actorId: input.actorId,
        idempotencyKey: input.idempotencyKey,
        withKey,
      }),
      creditStmt,
      requireChangedRow,
      ledgerInsertFromAccountStatement({
        userId: input.toUserId,
        type: "transfer_in",
        amount: input.amount,
        environment: input.environment,
        counterpartyId: input.fromUserId,
        note: input.note,
        walletId: input.toWalletId,
        idempotencyKey: input.idempotencyKey,
        withKey,
      }),
    ]);
  } catch (err) {
    if (isAtomicAbort(err)) return null;
    throw err;
  }

  const [fromBalance, toBalance] = await Promise.all([
    readAccountBalance(input.fromUserId, input.environment, input.fromWalletId),
    readAccountBalance(input.toUserId, input.environment, input.toWalletId),
  ]);
  return { fromBalance, toBalance };
}

/**
 * Atomically moves money directly from one customer's wallet into another's
 * in a single batch (debit + credit + both ledger entries).
 *
 * Returns both balances afterward, or null if the sender's balance was
 * insufficient, frozen, or the target wallet did not exist.
 */
export async function transferWallet(input: {
  fromUserId: string;
  toUserId: string;
  amount: number;
  environment: PlatformEnvironment;
  note?: string;
  /** Omitted means the sender's original (Main) account. */
  fromWalletId?: string;
  /** Omitted means the recipient's original (Main) account. Money in is allowed even when that account is frozen. */
  toWalletId?: string;
  /** Set when the sender is spending an account someone shared with them. */
  actorId?: string;
  idempotencyKey?: string;
  /** Optional caller-owned guards included in the same atomic wallet transaction. */
  beforeTransfer?: readonly DbStatement[];
}): Promise<{ fromBalance: number; toBalance: number } | null> {
  const moved = await runAtomicWalletTransfer(input);
  if (!moved) return null;
  if (input.fromUserId !== input.toUserId && input.environment === "live") {
    scheduleMoneyAlert({
      transferId: input.idempotencyKey ? `transfer:${input.fromUserId}:${input.idempotencyKey}` : newId("xfer"),
      amount: input.amount,
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      fromWalletId: input.fromWalletId,
      toWalletId: input.toWalletId,
      context: input.note,
    });
  }
  return moved;
}

/**
 * Atomically moves money between two of the SAME customer's own wallets — e.g.
 * their primary wallet and a named secondary one, or two secondary wallets.
 */
export async function transferBetweenOwnWallets(input: {
  ownerId: string;
  fromWalletId?: string;
  toWalletId?: string;
  amount: number;
  environment: PlatformEnvironment;
  note?: string;
  idempotencyKey?: string;
}): Promise<{ fromBalance: number; toBalance: number } | null> {
  return runAtomicWalletTransfer({
    fromUserId: input.ownerId,
    toUserId: input.ownerId,
    amount: input.amount,
    environment: input.environment,
    note: input.note,
    fromWalletId: input.fromWalletId,
    toWalletId: input.toWalletId,
    idempotencyKey: input.idempotencyKey,
  });
}
