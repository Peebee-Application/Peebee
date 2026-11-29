import {
  db,
  executeBatch,
  requireChangedRow,
  type DbStatement,
} from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { securityReady } from "./state.js";
import { randomSecurityToken } from "./crypto.js";
/** Password replacement, reset-code consumption and token invalidation commit together. */
export async function replacePassword(
  userId: string,
  passwordHash: string,
  options: {
    forceChange?: boolean;
    oldHash?: string;
    epoch?: string;
    reset?: { id: string; maxAttempts: number };
  } = {},
) {
  const ready = await securityReady(),
    statements: DbStatement[] = [];
  if (options.reset)
    statements.push(
      {
        sql: "UPDATE otp_codes SET consumed_at=datetime('now') WHERE id=? AND user_id=? AND consumed_at IS NULL AND attempts<? AND julianday(expires_at)>julianday('now')",
        args: [options.reset.id, userId, options.reset.maxAttempts],
      },
      requireChangedRow,
    );
  const guards = options.oldHash
    ? " AND password_hash=?" +
      (ready
        ? " AND COALESCE((SELECT token_epoch FROM account_security WHERE user_id=users.id),'')=?"
        : "")
    : "";
  statements.push(
    {
      sql:
        "UPDATE users SET password_hash=?,sessions_valid_from=datetime('now'),password_set_at=datetime('now'),force_password_change=?,updated_at=datetime('now') WHERE id=?" +
        guards,
      args: [
        passwordHash,
        options.forceChange ? 1 : 0,
        userId,
        ...(options.oldHash
          ? [options.oldHash, ...(ready ? [options.epoch || ""] : [])]
          : []),
      ],
    },
    requireChangedRow,
  );
  if (ready)
    statements.push(
      {
        sql: "INSERT INTO account_security(user_id,token_epoch) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET token_epoch=excluded.token_epoch,updated_at=datetime('now')",
        args: [userId, randomSecurityToken()],
      },
      {
        sql: "INSERT INTO security_audit_log(id,user_id,event,details_json) VALUES(?,?,?,?)",
        args: [
          randomSecurityToken(),
          userId,
          options.reset ? "password.reset" : "password.changed",
          "{}",
        ],
      },
    );
  // Push endpoints also carry account data. Revoke them with the password,
  // including subscriptions without a session_jti from older app versions.
  if (await hasTable("push_subscriptions"))
    statements.push({
      sql: "DELETE FROM push_subscriptions WHERE user_id=?",
      args: [userId],
    });
  await executeBatch(statements);
}
