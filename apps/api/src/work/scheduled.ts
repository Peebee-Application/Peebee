import { isFixQuoteJob } from "@peebee/shared";
import { db } from "../db/client.js";
import { hasColumn } from "../lib/schema.js";
import { settleJob } from "./jobs.js";
import { applyPendingMoney, notifyCustomer, notifyProviderUser, transition, workReady, type Row } from "./service.js";
import { purgeTrails } from "./onsite.js";
import { getWorkSettings, payoutReleaseHours } from "./settings.js";

const PAGE = 100;
const MAX_PAGES = 20;

/**
 * Auto-confirm releases at max(auto-confirm hours, dispute window hours).
 * The customer can confirm earlier. They can dispute for the full dispute window,
 * because the sweep does not settle the job until confirm_by, which is never sooner
 * than the dispute window.
 */
export { payoutReleaseHours };

/** Pages oldest-first and moves the cursor past every row, including ones this run cannot action. */
async function eachDue(sql: string, args: Array<string | number>, timeColumn: string, handle: (job: Row) => Promise<boolean>): Promise<number> {
  let acted = 0;
  let cursorTime = "";
  let cursorId = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = (await db.execute({
      sql: `${sql} AND (${timeColumn} > ? OR (${timeColumn} = ? AND id > ?)) ORDER BY ${timeColumn} ASC, id ASC LIMIT ${PAGE}`,
      args: [...args, cursorTime, cursorTime, cursorId],
    })).rows as Row[];
    if (rows.length === 0) break;
    for (const job of rows) {
      cursorTime = String(job[timeColumn] ?? "");
      cursorId = String(job.id);
      if (await handle(job)) acted += 1;
    }
    if (rows.length < PAGE) break;
  }
  return acted;
}

async function expireOpen(job: Row): Promise<boolean> {
  const fix = isFixQuoteJob(job);
  const quotes = fix
    ? (await db.execute({
      sql: `SELECT o.provider_id, p.user_id FROM work_offers o JOIN work_providers p ON p.id = o.provider_id WHERE o.job_id = ? AND o.status = 'pending'`,
      args: [job.id],
    })).rows as Row[]
    : [];
  const reason = quotes.length > 0 ? "The time to choose a quote ended" : fix ? "The quote window ended with no quotes" : "No provider accepted in time";
  const ok = await transition({
    jobId: String(job.id), from: ["open"], to: "expired",
    set: { cancelled_at: new Date().toISOString().slice(0, 19).replace("T", " "), cancelled_by: "system", cancel_reason: reason },
    money: [{ kind: "refund", userId: String(job.customer_id), amount: Number(job.held_ugx), note: `Peebee Work refund — ${job.service_name}` }],
    environment: job.environment === "sandbox" ? "sandbox" : "live", actor: { id: null, kind: "system" }, action: "expired",
  });
  if (!ok) return false;
  if (quotes.length > 0) {
    await db.execute({ sql: "UPDATE work_offers SET status = 'declined' WHERE job_id = ? AND status = 'pending'", args: [job.id] });
    await notifyCustomer(job, "Quote time ended", "No pro was chosen, so this job is closed.");
    for (const row of quotes) {
      await notifyProviderUser(String(row.user_id), String(job.id), "quote_closed", "The customer didn't choose a quote", String(job.service_name));
    }
  } else if (fix) {
    await notifyCustomer(job, "No quotes arrived", "The quote window ended. You can post the job again.");
  }
  return true;
}

/**
 * Runs from the Worker's cron heartbeat. Everything here is safe to repeat:
 * each step is a conditional update, so two overlapping runs can't double-act.
 *  - jobs nobody took in time expire and the customer is refunded;
 *  - quotes the customer ignored lapse (the provider keeps the call-out fee);
 *  - finished jobs the customer never answered pay out by themselves;
 *  - bookings that never got paid are cleared away;
 *  - any refund or payout that didn't finish is applied.
 */
export async function sweepWork(): Promise<{ expired: number; lapsedQuotes: number; autoConfirmed: number; cleared: number; moneyApplied: number }> {
  const result = { expired: 0, lapsedQuotes: 0, autoConfirmed: 0, cleared: 0, moneyApplied: 0 };
  if (!(await workReady())) return result;
  const settings = await getWorkSettings();

  // Fix jobs that already have quotes stay open until the selection deadline. They are excluded here
  // so a pile of them cannot fill the page and block every other expiry.
  const [hasGuaranteed, hasBonus] = await Promise.all([
    hasColumn("work_jobs", "callout_guaranteed"),
    hasColumn("work_jobs", "urgent_bonus_ugx"),
  ]);
  const fixHoldClause = hasGuaranteed && hasBonus
    ? "(COALESCE(callout_guaranteed, 0) = 1 OR (COALESCE(callout_fee_ugx, 0) = 0 AND COALESCE(held_ugx, 0) = COALESCE(urgent_bonus_ugx, 0)))"
    : "COALESCE(callout_fee_ugx, 0) = 0 AND COALESCE(held_ugx, 0) = 0";
  const openSql = `SELECT * FROM work_jobs WHERE status = 'open' AND expires_at IS NOT NULL AND expires_at <= datetime('now')
    AND NOT (
      service_type = 'fix' AND matching_mode = 'customer_picks' AND pricing_mode = 'quote'
      AND ${fixHoldClause}
      AND EXISTS (SELECT 1 FROM work_offers WHERE job_id = work_jobs.id AND status = 'pending')
      AND datetime(expires_at, '+' || ? || ' minutes') > datetime('now')
    )`;
  result.expired = await eachDue(openSql, [settings.fixSelectionDeadlineMinutes], "expires_at", (job) => expireOpen(job));

  result.lapsedQuotes = await eachDue(
    "SELECT * FROM work_jobs WHERE status = 'quoted' AND quote_expires_at IS NOT NULL AND quote_expires_at <= datetime('now') AND provider_id IS NOT NULL",
    [],
    "quote_expires_at",
    async (job) => (await settleJob(job, { from: ["quoted"], to: "settled", refundUgx: 0, actor: { id: null, kind: "system" }, action: "quote_lapsed" })).ok,
  );

  result.autoConfirmed = await eachDue(
    "SELECT * FROM work_jobs WHERE status = 'completed' AND confirm_by IS NOT NULL AND confirm_by <= datetime('now') AND provider_id IS NOT NULL",
    [],
    "confirm_by",
    async (job) => (await settleJob(job, { from: ["completed"], to: "settled", refundUgx: 0, actor: { id: null, kind: "system" }, action: "auto_confirmed" })).ok,
  );

  await db.execute({
    sql: `DELETE FROM work_money WHERE kind = 'hold' AND status = 'pending' AND job_id IN (SELECT id FROM work_jobs WHERE status = 'pending_payment' AND created_at <= datetime('now', '-15 minutes'))`,
    args: [],
  });
  const cleared = await db.execute({
    sql: `DELETE FROM work_jobs WHERE status = 'pending_payment' AND created_at <= datetime('now', '-15 minutes') AND NOT EXISTS (SELECT 1 FROM work_money WHERE job_id = work_jobs.id)`,
    args: [],
  });
  result.cleared = cleared.rowsAffected ?? 0;

  await purgeTrails(settings).catch((err) => console.error("Work trail purge failed:", err));

  result.moneyApplied = await applyPendingMoney();
  return result;
}
