import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { creditWallet } from "./service.js";
import { getWalletAccountSettings, type PlatformEnvironment } from "../lib/settings.js";

type Row = Record<string, unknown>;

export type TransferIntent = {
  fromUserId?: string;
  toUserId: string;
  amount: number;
  environment: PlatformEnvironment;
  note?: string;
  toWalletId?: string | null;
  fromWalletId?: string | null;
};

type Stored = { status: number; body: unknown };

function intentsMatch(stored: TransferIntent | null, incoming: TransferIntent, userId: string): boolean {
  if (!stored) return false;
  return (
    (stored.fromUserId ?? userId) === (incoming.fromUserId ?? userId) &&
    stored.toUserId === incoming.toUserId &&
    stored.amount === incoming.amount &&
    stored.environment === incoming.environment &&
    (stored.fromWalletId ?? null) === (incoming.fromWalletId ?? null) &&
    (stored.toWalletId ?? null) === (incoming.toWalletId ?? null)
  );
}

/**
 * One idempotency key, one transfer. A retry after a timeout replays the
 * stored result. A crash after the debit but before the credit is finished
 * from the ledger instead of sending the money again. Reusing a key for a
 * different transfer is rejected with 409.
 *
 * When the table is not there yet, the caller just runs the transfer (the
 * old behaviour). The guarantee starts once migration 0161 is applied.
 */
export async function runIdempotentTransfer(
  userId: string,
  key: string | undefined,
  kind: string,
  intent: TransferIntent,
  run: () => Promise<Stored>,
): Promise<Stored & { replay?: boolean }> {
  const trimmed = key?.trim();
  if (!trimmed || trimmed.length < 8 || trimmed.length > 80) return run();
  if (!(await hasTable("wallet_idempotency"))) return run();

  const normalizedIntent: TransferIntent = { ...intent, fromUserId: intent.fromUserId ?? userId };
  const inserted = await db.execute({
    sql: `INSERT INTO wallet_idempotency (user_id, idem_key, kind, status, intent_json)
          VALUES (?, ?, ?, 'pending', ?)
          ON CONFLICT(user_id, idem_key) DO NOTHING`,
    args: [userId, trimmed, kind, JSON.stringify(normalizedIntent)],
  });

  if ((inserted.rowsAffected ?? 0) === 0) {
    const existing = await db.execute({
      sql: "SELECT kind, status, http_status, body_json, intent_json, created_at FROM wallet_idempotency WHERE user_id = ? AND idem_key = ?",
      args: [userId, trimmed],
    });
    const row = existing.rows[0] as Row | undefined;
    if (!row) return run();

    const createdAt = String(row.created_at);
    const ageMs = Date.now() - new Date(`${createdAt.replace(" ", "T")}Z`).getTime();
    const storedIntent = parseIntent(row.intent_json);

    if (row.status === "done" && row.body_json) {
      const { idempotencyHours } = await getWalletAccountSettings();
      if (ageMs >= idempotencyHours * 60 * 60 * 1000) {
        await db.execute({
          sql: "DELETE FROM wallet_idempotency WHERE user_id = ? AND idem_key = ? AND status = 'done' AND created_at = ?",
          args: [userId, trimmed, createdAt],
        });
        return runIdempotentTransfer(userId, trimmed, kind, intent, run);
      }
      if (String(row.kind) !== kind || !intentsMatch(storedIntent, normalizedIntent, userId)) {
        return {
          status: 409,
          body: { error: "idempotency_key_reused", message: "That transfer key was already used for a different transfer." },
        };
      }
      return { status: Number(row.http_status ?? 200), body: JSON.parse(String(row.body_json)), replay: true };
    }

    if (String(row.kind) !== kind || (storedIntent && !intentsMatch(storedIntent, normalizedIntent, userId))) {
      return {
        status: 409,
        body: { error: "idempotency_key_reused", message: "That transfer key was already used for a different transfer." },
      };
    }

    if (ageMs < 20_000) {
      return { status: 409, body: { error: "transfer_in_progress", message: "That transfer is still finishing. Wait a moment, then try the same send again." } };
    }

    // Atomically claim the stale pending row so two concurrent retries cannot
    // both run recover() and double-credit the recipient.
    const leased = await db.execute({
      sql: "UPDATE wallet_idempotency SET created_at = datetime('now') WHERE user_id = ? AND idem_key = ? AND status = 'pending' AND created_at = ?",
      args: [userId, trimmed, createdAt],
    });
    if ((leased.rowsAffected ?? 0) === 0) {
      return { status: 409, body: { error: "transfer_in_progress", message: "That transfer is still finishing. Wait a moment, then try the same send again." } };
    }

    const recovered = await recover(userId, trimmed, String(row.kind), storedIntent ?? normalizedIntent);
    if (recovered) return { ...recovered, replay: true };
    await db.execute({ sql: "DELETE FROM wallet_idempotency WHERE user_id = ? AND idem_key = ? AND status = 'pending'", args: [userId, trimmed] });
    return runIdempotentTransfer(userId, trimmed, kind, intent, run);
  }

  try {
    const result = await run();
    if (result.status >= 200 && result.status < 300) {
      await db.execute({
        sql: "UPDATE wallet_idempotency SET status = 'done', http_status = ?, body_json = ? WHERE user_id = ? AND idem_key = ?",
        args: [result.status, JSON.stringify(result.body), userId, trimmed],
      });
    } else {
      // A clear refusal (not enough money, frozen, unknown person) must not
      // lock the key. The same send can be tried again after it is fixed.
      await db.execute({
        sql: "DELETE FROM wallet_idempotency WHERE user_id = ? AND idem_key = ? AND status = 'pending'",
        args: [userId, trimmed],
      });
    }
    return result;
  } catch (err) {
    // Only clear the pending row if no debit landed; if a debit already
    // committed before the error, keep the row pending so retry recovers it
    // instead of debiting the sender a second time.
    const debited = await hasDebitLedgerEntry(normalizedIntent.fromUserId ?? userId, trimmed, normalizedIntent.environment).catch(() => true);
    if (!debited) {
      await db.execute({
        sql: "DELETE FROM wallet_idempotency WHERE user_id = ? AND idem_key = ? AND status = 'pending'",
        args: [userId, trimmed],
      }).catch(() => undefined);
    }
    throw err;
  }
}

async function hasDebitLedgerEntry(ownerId: string, key: string, environment: PlatformEnvironment): Promise<boolean> {
  if (!(await hasColumn("wallet_ledger", "idempotency_key"))) return false;
  const out = await db.execute({
    sql: `SELECT 1 FROM wallet_ledger
          WHERE user_id = ? AND idempotency_key = ? AND type = 'transfer_out' AND environment = ?
          LIMIT 1`,
    args: [ownerId, key, environment],
  });
  return out.rows.length > 0;
}

function parseIntent(value: unknown): TransferIntent | null {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value) as TransferIntent;
    if (!parsed?.toUserId || !parsed.amount) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Finish a transfer whose debit landed and whose reply was lost. */
async function recover(userId: string, key: string, kind: string, intent: TransferIntent): Promise<Stored | null> {
  if (!(await hasColumn("wallet_ledger", "idempotency_key"))) return null;
  const debitOwnerId = intent.fromUserId ?? userId;
  const out = await db.execute({
    sql: `SELECT balance_after FROM wallet_ledger
          WHERE user_id = ? AND idempotency_key = ? AND type = 'transfer_out' AND environment = ?
          ORDER BY created_at DESC LIMIT 1`,
    args: [debitOwnerId, key, intent.environment],
  });
  const debit = out.rows[0] as Row | undefined;
  if (!debit) return null;

  const inn = await db.execute({
    sql: `SELECT balance_after FROM wallet_ledger
          WHERE user_id = ? AND idempotency_key = ? AND type = 'transfer_in' AND environment = ?
          ORDER BY created_at DESC LIMIT 1`,
    args: [intent.toUserId, key, intent.environment],
  });
  let toBalance: number;
  if (inn.rows.length === 0) {
    toBalance = await creditWallet(intent.toUserId, intent.amount, {
      type: "transfer_in",
      environment: intent.environment,
      counterpartyId: debitOwnerId,
      note: intent.note,
      walletId: intent.toWalletId || undefined,
      idempotencyKey: key,
    });
  } else {
    toBalance = Number((inn.rows[0] as Row).balance_after ?? 0);
  }
  const fromBalance = Number(debit.balance_after ?? 0);
  let body: Record<string, unknown>;
  if (kind === "move") {
    body = { fromBalance, toBalance, replay: true };
  } else {
    const nameRes = await db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [intent.toUserId] });
    body = {
      balance: fromBalance,
      recipientName: String((nameRes.rows[0] as Row | undefined)?.name ?? ""),
      replay: true,
    };
  }
  await db.execute({
    sql: "UPDATE wallet_idempotency SET status = 'done', http_status = 200, body_json = ? WHERE user_id = ? AND idem_key = ?",
    args: [JSON.stringify(body), userId, key],
  });
  return { status: 200, body };
}

/** Deletes completed idempotency keys older than the admin-configured retention window. */
export async function pruneWalletIdempotency(): Promise<number> {
  if (!(await hasTable("wallet_idempotency"))) return 0;
  const { idempotencyHours } = await getWalletAccountSettings();
  const res = await db.execute({
    sql: "DELETE FROM wallet_idempotency WHERE status = 'done' AND created_at <= datetime('now', ?)",
    args: [`-${idempotencyHours} hours`],
  });
  return Number(res.rowsAffected ?? 0);
}
