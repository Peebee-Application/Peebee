/**
 * Self-service account deletion, as required by Google Play's User Data policy.
 *
 * Money, order and ledger rows must survive for accounting, so the account is
 * anonymised rather than the row removed: every personal identifier is wiped,
 * the account is closed (status "suspended"), and every session is ended.
 * Behaviour (on/off, the wallet balance above which deletion is refused) is
 * set in Admin → Account deletion.
 */

import bcrypt from "bcryptjs";
import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { checkLockout, clearFailures, recordFailure, tooManyRequests } from "../lib/ratelimit.js";
import { getSetting } from "../lib/settings.js";
import { getR2Bucket } from "../storage/r2.js";

export const accountDeletionRoutes = new Hono();

const bodySchema = z.object({ confirm: z.literal("DELETE"), password: z.string().max(200).optional() });

async function scalar(sql: string, args: unknown[]): Promise<number> {
  const res = await db.execute({ sql, args: args as never[] });
  return Number((res.rows[0] as Record<string, unknown> | undefined)?.n ?? 0);
}

/** Why this account cannot be deleted right now, or null. */
export async function deletionBlocker(userId: string, role: string, maxBalance: number): Promise<string | null> {
  if (role !== "customer") return "Staff and rider accounts are closed by Peebee support. Contact support to delete this account.";
  if (await hasTable("orders")) {
    if ((await scalar("SELECT COUNT(*) AS n FROM orders WHERE customer_id = ? AND status = 'active'", [userId])) > 0) {
      return "You have an order in progress. Delete your account once it is finished or cancelled.";
    }
  }
  let balance = await scalar("SELECT COALESCE(wallet_balance, 0) AS n FROM users WHERE id = ?", [userId]);
  if (await hasTable("wallets")) balance += await scalar("SELECT COALESCE(SUM(balance), 0) AS n FROM wallets WHERE owner_id = ?", [userId]);
  if (balance > maxBalance) return "Your wallet still has money in it. Withdraw or spend it, then delete your account.";
  return null;
}

accountDeletionRoutes.get("/users/me/deletion", requireAuth, async (c) => {
  const user = c.get("user");
  const enabled = (await getSetting("account_deletion_enabled")) === "1";
  const maxBalance = Number(await getSetting("account_deletion_max_wallet_balance"));
  const blocker = enabled ? await deletionBlocker(user.sub, user.role, maxBalance) : "Account deletion is not available right now. Contact support.";
  return c.json({ enabled, blocker });
});

accountDeletionRoutes.post("/users/me/delete", requireAuth, async (c) => {
  const user = c.get("user");
  const parsed = bodySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: 'Type DELETE to confirm.' }, 400);
  if ((await getSetting("account_deletion_enabled")) !== "1") {
    return c.json({ error: "deletion_disabled", message: "Account deletion is not available right now. Contact support." }, 403);
  }

  const lockKey = `acctdelete:${user.sub}`;
  const lock = await checkLockout(lockKey);
  if (!lock.allowed) return tooManyRequests(c, lock, "Too many attempts. Please try again shortly.");

  const found = await db.execute({ sql: "SELECT * FROM users WHERE id = ?", args: [user.sub] });
  const row = found.rows[0] as unknown as { id: string; password_hash: string; password_set_at?: string | null; status: string; name: string } | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);

  // A Google-only account has no password anyone knows; everyone else proves it is them.
  if (row.password_set_at) {
    if (!parsed.data.password || !(await bcrypt.compare(parsed.data.password, row.password_hash))) {
      await recordFailure(lockKey);
      return c.json({ error: "invalid_password", message: "That password is not correct." }, 400);
    }
  }

  const maxBalance = Number(await getSetting("account_deletion_max_wallet_balance"));
  const blocker = await deletionBlocker(user.sub, user.role, maxBalance);
  if (blocker) return c.json({ error: "deletion_blocked", message: blocker }, 409);

  // Remove what is only personal: photo file, push devices, saved places.
  const photo = await db.execute({ sql: "SELECT profile_photo_key FROM users WHERE id = ?", args: [user.sub] });
  const photoKey = (photo.rows[0] as Record<string, unknown> | undefined)?.profile_photo_key as string | null | undefined;
  if (photoKey) await getR2Bucket().delete(photoKey).catch(() => undefined);
  for (const table of ["push_subscriptions", "saved_locations"]) {
    if (await hasTable(table)) await db.execute({ sql: `DELETE FROM ${table} WHERE user_id = ?`, args: [user.sub] });
  }

  const randomHash = await bcrypt.hash(crypto.randomUUID(), 10);
  const sets = [
    "name = 'Deleted account'", "phone = NULL", "email = NULL", "password_hash = ?", "profile_photo_key = NULL",
    "status = 'suspended'", "sessions_valid_from = datetime('now')", "updated_at = datetime('now')",
  ];
  if (await hasColumn("users", "password_set_at")) sets.push("password_set_at = NULL");
  await db.execute({ sql: `UPDATE users SET ${sets.join(", ")} WHERE id = ?`, args: [randomHash, user.sub] });
  await clearFailures(lockKey);

  await logActivity({
    actor: { sub: user.sub, name: row.name, adminRole: null },
    action: "user.self_delete",
    entityType: "user",
    entityId: user.sub,
    summary: "Customer deleted their own account",
  }).catch(() => undefined);

  return c.json({ deleted: true });
});
