import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { randomSecurityToken } from "./crypto.js";
export type SecurityAccount = {
  user_id: string;
  token_epoch: string | null;
  secret_cipher: string | null;
  factor_version: string | null;
  enabled_at: string | null;
  last_totp_step: number;
  pending_cipher: string | null;
  pending_jti: string | null;
  pending_expires_at: number | null;
};
export async function securityReady() {
  return (
    (await hasTable("account_security")) &&
    (await hasTable("security_challenges")) &&
    (await hasTable("security_recovery_codes")) &&
    (await hasTable("security_audit_log"))
  );
}
export async function securityAccount(
  userId: string,
): Promise<SecurityAccount | null> {
  if (!(await securityReady())) return null;
  return (
    ((
      await db.execute({
        sql: "SELECT * FROM account_security WHERE user_id=?",
        args: [userId],
      })
    ).rows[0] as unknown as SecurityAccount) || null
  );
}
export async function rotateSecurityEpoch(userId: string) {
  if (!(await securityReady())) return;
  await db.execute({
    sql: "INSERT INTO account_security(user_id,token_epoch) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET token_epoch=excluded.token_epoch,updated_at=datetime('now')",
    args: [userId, randomSecurityToken()],
  });
}
export async function securityAudit(
  userId: string | null,
  event: string,
  details: Record<string, unknown> = {},
  actorKind = "account",
) {
  await db.execute({
    sql: "INSERT INTO security_audit_log(id,user_id,actor_kind,event,details_json) VALUES(?,?,?,?,?)",
    args: [
      randomSecurityToken(),
      userId,
      actorKind,
      event,
      JSON.stringify(details),
    ],
  });
}
