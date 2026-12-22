/**
 * Self-service account deletion, as required by Google Play's User Data policy.
 *
 * Money, order and ledger rows must survive for accounting, so the account is
 * deactivated and stripped of its profile data rather than the row removed,
 * the account is closed (status "suspended"), and every session is ended.
 * Behaviour (on/off, the wallet balance above which deletion is refused) is
 * set in Admin → Account deletion.
 */

import bcrypt from "bcryptjs";
import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { checkLockout, clearFailures, recordFailure, tooManyRequests } from "../lib/ratelimit.js";
import { getSetting } from "../lib/settings.js";
import { getR2Bucket } from "../storage/r2.js";

export const accountDeletionRoutes = new Hono();

const bodySchema = z.object({ confirm: z.literal("DELETE"), password: z.string().max(200).optional() });

type Guard = { condition: string; args: Array<string | number>; message: string };
const support = "Contact Peebee support for account deletion help.";
const unavailable = "We couldn’t confirm whether the account can be deleted. Check again or contact Peebee support.";
const inProgress = "Finish or cancel your active bookings and orders before deleting your account.";
const unsettled = "You have a payment or refund still being confirmed. Check your wallet and orders before deleting your account.";
const funded = "Your wallet still has money in it. Withdraw or spend it, then delete your account.";

async function existingDeletionTables() {
  // One strict schema query. Unlike a compatibility probe, a DB error here must stop deletion.
  const { rows } = await db.execute({ sql: "SELECT name FROM sqlite_schema WHERE type = 'table'", args: [] });
  return new Set(rows.map((row) => String(row.name)));
}

function deletionGuards(userId: string, maxBalance: number, tables: Set<string>): Guard[] {
  const guards: Guard[] = [];
  const add = (sql: string, message: string, args: Array<string | number> = [userId]) => {
    guards.push({ condition: `EXISTS (${sql})`, args, message });
  };
  const optional = (names: string[], sql: string, message: string) => {
    if (names.every((name) => tables.has(name))) add(sql, message);
  };
  add("SELECT 1 FROM orders WHERE customer_id = ? AND stage NOT IN ('Settle', 'Cancelled')", inProgress);
  optional(["payments"], "SELECT 1 FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.customer_id = ? AND p.status IN ('pending', 'unknown')", unsettled);
  optional(["wallet_topups"], "SELECT 1 FROM wallet_topups WHERE user_id = ? AND status = 'pending'", unsettled);
  optional(["customer_withdrawals"], "SELECT 1 FROM customer_withdrawals WHERE user_id = ? AND status IN ('review', 'pending')", unsettled);
  optional(["work_jobs"], "SELECT 1 FROM work_jobs WHERE customer_id = ? AND status NOT IN ('settled','cancelled','expired','refunded')", inProgress);
  optional(["rentals"], "SELECT 1 FROM rentals WHERE renter_id = ? AND status IN ('requested','approved','active','disputed')", inProgress);
  optional(["space_bookings"], "SELECT 1 FROM space_bookings WHERE customer = ? AND status IN ('requested','accepted','confirmed') AND ends > unixepoch()", inProgress);
  optional(["stay_checkout_intents", "stay_intervals"],
    "SELECT 1 FROM stay_checkout_intents i JOIN stay_intervals r ON r.id = i.id WHERE i.guest_id = ? AND ((r.status = 'held' AND r.hold_until_ms > unixepoch() * 1000) OR (r.status = 'confirmed' AND r.end_ms > unixepoch() * 1000))", inProgress);
  optional(["user_roles"], "SELECT 1 FROM user_roles WHERE user_id = ? AND role != 'customer'", support);
  const extra = tables.has("wallets") ? " + (SELECT COALESCE(SUM(MAX(balance, 0)), 0) FROM wallets WHERE owner_id = users.id)" : "";
  add(`SELECT 1 FROM users WHERE id = ? AND MAX(COALESCE(wallet_balance, 0), 0)${extra} > ?`, funded, [userId, maxBalance]);
  return guards;
}

async function firstBlocker(guards: Guard[]): Promise<string | null> {
  const { rows } = await db.execute({
    sql: `SELECT CASE ${guards.map((g, i) => `WHEN ${g.condition} THEN ${i}`).join(" ")} ELSE -1 END AS n`,
    args: guards.flatMap((g) => g.args),
  });
  return guards[Number(rows[0]?.n ?? -1)]?.message ?? null;
}

function checkedMaxBalance(value: unknown) {
  const balance = Number(value);
  if (!Number.isSafeInteger(balance) || balance < 0) throw new Error("Invalid account closure balance setting");
  return balance;
}

/** Why this account cannot be deleted right now, or null. */
export async function deletionBlocker(userId: string, role: string, maxBalance: number): Promise<string | null> {
  if (role !== "customer") return support;
  return firstBlocker(deletionGuards(userId, checkedMaxBalance(maxBalance), await existingDeletionTables()));
}

accountDeletionRoutes.get("/users/me/deletion", requireAuth, async (c) => {
  const user = c.get("user");
  if (user.practice || user.guestOrderId) return c.json({ enabled: false, blocker: "Sign in to your real customer account to delete it." });
  try {
    const enabled = (await getSetting("account_deletion_enabled")) === "1";
    const blocker = enabled
      ? await deletionBlocker(user.sub, user.role, checkedMaxBalance(await getSetting("account_deletion_max_wallet_balance")))
      : "Account deletion is not available right now. Contact support.";
    return c.json({ enabled, blocker });
  } catch {
    return c.json({ error: "deletion_status_unavailable", message: unavailable }, 503);
  }
});

accountDeletionRoutes.post("/users/me/delete", requireAuth, async (c) => {
  const user = c.get("user");
  if (user.practice || user.guestOrderId || user.role !== "customer") return c.json({ error: "deletion_unavailable", message: support }, 403);
  const parsed = bodySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: 'Type DELETE to confirm.' }, 400);
  if ((await getSetting("account_deletion_enabled")) !== "1") {
    return c.json({ error: "deletion_disabled", message: "Account deletion is not available right now. Contact support." }, 403);
  }

  const lockKey = `acctdelete:${user.sub}`;
  const lock = await checkLockout(lockKey);
  if (!lock.allowed) return tooManyRequests(c, lock, "Too many attempts. Please try again shortly.");

  const found = await db.execute({ sql: "SELECT * FROM users WHERE id = ?", args: [user.sub] });
  const row = found.rows[0] as unknown as { id: string; password_hash: string; password_set_at?: string | null; status: string; profile_photo_key?: string | null } | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);

  // A Google-only account has no password anyone knows; everyone else proves it is them.
  if (row.password_set_at) {
    if (!parsed.data.password || !(await bcrypt.compare(parsed.data.password, row.password_hash))) {
      await recordFailure(lockKey);
      return c.json({ error: "invalid_password", message: "That password is not correct." }, 400);
    }
  }

  let guards: Guard[];
  let tables: Set<string>;
  try {
    const maxBalance = checkedMaxBalance(await getSetting("account_deletion_max_wallet_balance"));
    tables = await existingDeletionTables();
    guards = deletionGuards(user.sub, maxBalance, tables);
    const blocker = await firstBlocker(guards);
    if (blocker) return c.json({ error: "deletion_blocked", message: blocker }, 409);
  } catch {
    return c.json({ error: "deletion_status_unavailable", message: unavailable }, 503);
  }

  // A failed photo erase must not be reported as completed. Check ownership and the
  // reviewed photo key again when closing the profile so a concurrent edit is not lost.
  const photoKey = row.profile_photo_key ?? null;
  try { if (photoKey) await getR2Bucket().delete(photoKey); }
  catch { return c.json({ error: "deletion_photo_pending", message: unavailable }, 503); }
  const randomHash = await bcrypt.hash(crypto.randomUUID(), 10);
  const sets = [
    "name = 'Deleted account'", "phone = NULL", "email = NULL", "password_hash = ?", "profile_photo_key = NULL",
    "phone_verified_at = NULL", "email_verified_at = NULL", "status = 'suspended'",
    "sessions_valid_from = datetime('now')", "updated_at = datetime('now')",
  ];
  if ("password_set_at" in row) sets.push("password_set_at = NULL");
  if ("username" in row) sets.push("username = NULL");
  const personal = ["push_subscriptions", "saved_locations", "account_sessions", "account_preferences", "account_contact_changes"];
  try {
    await executeBatch([
      { sql: `UPDATE users SET ${sets.join(", ")} WHERE id = ? AND status = 'active' AND profile_photo_key IS ?
               AND NOT (${guards.map((g) => g.condition).join(" OR ")})`,
        args: [randomHash, user.sub, photoKey, ...guards.flatMap((g) => g.args)] },
      requireChangedRow,
      ...personal.filter((table) => tables.has(table)).map((table) => ({
        sql: `DELETE FROM ${table} WHERE user_id = ?`, args: [user.sub],
      })),
    ]);
  } catch {
    const blocker = await firstBlocker(guards).catch(() => null);
    if (blocker) return c.json({ error: "deletion_blocked", message: blocker }, 409);
    return c.json({ error: "deletion_status_unavailable", message: unavailable }, 503);
  }
  await clearFailures(lockKey).catch(() => undefined);

  await logActivity({
    actor: { sub: user.sub, name: "Deleted account", adminRole: null },
    action: "user.self_delete",
    entityType: "user",
    entityId: user.sub,
    summary: "Customer deleted their own account",
  }).catch(() => undefined);

  return c.json({ deleted: true });
});
