import { db, executeBatch } from "../db/client.js";
import { newId } from "../lib/ids.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { quoteFee } from "./monetization.js";
import { balanceColumn, ugx, type Row } from "./service.js";
import type { TalentSettings } from "./settings.js";

type HiringResult = { ok: true; charged: number; repeated: boolean } |
  { ok: false; status: 402 | 409; error: string; message: string; needed?: number };

/** Commits one placement slot, its fee, and contact approval in one database batch. */
export async function commitHire(job: Row, app: Row, employerId: string, environment: PlatformEnvironment, settings: TalentSettings): Promise<HiringResult> {
  const key = `hire:${app.id}`;
  const previous = (await db.execute({ sql: "SELECT * FROM talent_charges WHERE idempotency_key = ? AND user_id = ? AND environment = ?",
    args: [key, employerId, environment],
  })).rows[0] as Row | undefined;
  if (app.status === "hired") return { ok: true, charged: Number(previous?.amount_ugx ?? 0), repeated: true };
  if (job.status !== "open" || !["applied", "shortlisted"].includes(String(app.status))) {
    return { ok: false, status: 409, error: "not_hireable", message: "This candidate or job is no longer open for hiring." };
  }
  const fee = previous ? { amount: Number(previous.amount_ugx), waived: null } : await quoteFee({
    userId: employerId, audience: "employer", kind: "hire_fee", jobType: "hiring", base: Number(job.budget_max_ugx), settings,
  });
  const balance = balanceColumn(environment);
  const id = String(previous?.id ?? newId("tch"));
  const gate = `EXISTS (
    SELECT 1 FROM talent_jobs j
    JOIN talent_applications a ON a.job_id = j.id AND a.id = ?
    JOIN users u ON u.id = a.worker_id
    JOIN talent_profiles p ON p.user_id = a.worker_id
    WHERE j.id = ? AND j.employer_id = ? AND j.environment = ? AND j.status = 'open'
      AND u.status = 'active' AND p.status = 'approved' AND p.activated_at IS NOT NULL AND p.environment = j.environment
      AND a.status IN ('applied', 'shortlisted')
      AND (SELECT COUNT(*) FROM talent_applications x WHERE x.job_id = j.id AND x.status = 'hired') < j.workers_needed
  )`;
  const gateArgs = [app.id, job.id, employerId, environment];
  const counts = await executeBatch([
    {
      sql: `INSERT OR IGNORE INTO talent_charges (id, user_id, kind, job_id, amount_ugx, status, reason, idempotency_key, environment)
        SELECT ?, ?, 'hire_fee', ?, ?, ?, ?, ?, ? WHERE ${gate} AND (? = 0 OR EXISTS (SELECT 1 FROM users WHERE id = ? AND ${balance} >= ?))`,
      args: [id, employerId, job.id, fee.amount, fee.amount > 0 ? "due" : "waived", fee.waived ?? "fee", key, environment,
        ...gateArgs, fee.amount, employerId, fee.amount],
    },
    {
      sql: `UPDATE users SET ${balance} = ${balance} - ?, updated_at = datetime('now')
        WHERE id = ? AND ? > 0 AND ${balance} >= ? AND ${gate}
          AND EXISTS (SELECT 1 FROM talent_charges WHERE id = ? AND status = 'due')`,
      args: [fee.amount, employerId, fee.amount, fee.amount, ...gateArgs, id],
    },
    {
      sql: "UPDATE talent_charges SET status = 'paid' WHERE id = ? AND status = 'due' AND changes() > 0",
      args: [id],
    },
    {
      sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
        SELECT ?, ?, 'adjustment', ?, (SELECT ${balance} FROM users WHERE id = ?), 'Peebee Hire fee: hire fee', ? WHERE changes() > 0`,
      args: [newId("wl"), employerId, -fee.amount, employerId, environment],
    },
    {
      sql: `UPDATE talent_applications SET status = 'hired', contact_unlocked = 1, updated_at = datetime('now') WHERE id = ? AND ${gate}
        AND EXISTS (SELECT 1 FROM talent_charges WHERE idempotency_key = ? AND user_id = ? AND environment = ? AND status IN ('paid', 'waived'))`,
      args: [app.id, ...gateArgs, key, employerId, environment],
    },
    {
      sql: `UPDATE talent_jobs SET status = 'filled', closed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND changes() > 0
        AND (SELECT COUNT(*) FROM talent_applications WHERE job_id = ? AND status = 'hired') >= workers_needed`,
      args: [job.id, job.id],
    },
  ]);

  if ((counts[4] ?? 0) > 0) return { ok: true, charged: fee.amount, repeated: false };
  const fresh = (await db.execute({ sql: "SELECT status FROM talent_applications WHERE id = ? AND job_id = ?", args: [app.id, job.id] })).rows[0];
  if (fresh?.status === "hired") {
    const paid = (await db.execute({ sql: "SELECT amount_ugx FROM talent_charges WHERE idempotency_key = ? AND user_id = ? AND environment = ?",
      args: [key, employerId, environment],
    })).rows[0];
    return { ok: true, charged: Number(paid?.amount_ugx ?? 0), repeated: true };
  }
  const stillAvailable = (await db.execute({ sql: `SELECT 1 AS ok WHERE ${gate}`, args: gateArgs })).rows[0];
  if (!stillAvailable) return { ok: false, status: 409, error: "not_hireable", message: "The job filled or the candidate became unavailable." };
  return { ok: false, status: 402, error: "insufficient_funds", needed: fee.amount, message: `Top up your wallet: this placement costs ${ugx(fee.amount)}.` };
}
