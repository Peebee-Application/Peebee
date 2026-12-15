import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { emailIsReady, sendHtmlEmail } from "../lib/email-gateway.js";
import { hasTable } from "../lib/schema.js";
import { getSetting, setSetting } from "../lib/settings.js";
import { ResendDeliveryError } from "../verify/email-keys.js";
import { keepAliveAfterResponse } from "../wallet/alerts.js";
import { SUBSCRIBERS_TABLE, getWebsiteMaintenance } from "./config.js";

/**
 * "Notify me when it's back" for the website maintenance page.
 *
 * Sign-ups are one row per lower-cased email. When an admin switches maintenance off, the admin route marks the
 * send as owed (website_maintenance_notify_pending = "1") and starts a first batch after the response; the rotating
 * background sweep finishes whatever is left and clears the flag. Each batch claims its rows in one UPDATE (only rows
 * with notified_at IS NULL and no live claim), sends one email per row, then stamps notified_at. A repeat toggle, a
 * retry or two senders running at once therefore never email the same person twice.
 */

export const NOTIFY_BATCH_SIZE = 25;
export const NOTIFY_MAX_ATTEMPTS = 5;
/** A claim older than this belongs to a sender that died mid-batch; its rows may be claimed again. */
const CLAIM_STALE_SECONDS = 15 * 60;
/** A failed address waits this long before the next try, so one bad mailbox is not retried in a tight loop. */
const RETRY_DELAY_SECONDS = 5 * 60;
/** Gap between emails, to stay under Resend's per-second request limit. */
let sendGapMs = 600;
/** Test seam. */
export function setNotifySendGapForTests(ms: number): void {
  sendGapMs = ms;
}

export const EMAIL_MAX = 254;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Keeps digits and a leading +. Returns null for empty, undefined for something that is not a phone number. */
export function normalizePhone(phone: string | null | undefined): string | null | undefined {
  const raw = (phone ?? "").trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s().-]/g, "");
  return /^\+?\d{7,15}$/.test(compact) ? compact : undefined;
}

export async function subscribersReady(): Promise<boolean> {
  return hasTable(SUBSCRIBERS_TABLE);
}

/**
 * Adds (or refreshes) a sign-up. Signing up again with the same address keeps one row; if that address was already
 * told about an earlier return, it is set to be told again about this one.
 */
export async function addSubscriber(input: { email: string; phone: string | null; host: string | null; ipHash: string | null }): Promise<void> {
  await db.execute({
    sql: `INSERT INTO website_maintenance_subscribers (id, email, email_normalized, phone, source_host, ip_hash)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(email_normalized) DO UPDATE SET
            phone = COALESCE(excluded.phone, website_maintenance_subscribers.phone),
            notified_at = NULL,
            attempts = 0,
            last_error = NULL,
            claimed_at = CASE WHEN website_maintenance_subscribers.claim_token IS NULL THEN NULL ELSE website_maintenance_subscribers.claimed_at END,
            updated_at = datetime('now')`,
    args: [newId("wms"), input.email.trim(), normalizeEmail(input.email), input.phone, input.host, input.ipHash],
  });
}

export async function subscriberCounts(): Promise<{ total: number; waiting: number; notified: number; failed: number }> {
  if (!(await subscribersReady())) return { total: 0, waiting: 0, notified: 0, failed: 0 };
  const res = await db.execute({
    sql: `SELECT COUNT(*) AS total,
                 SUM(CASE WHEN notified_at IS NULL AND attempts < ? THEN 1 ELSE 0 END) AS waiting,
                 SUM(CASE WHEN notified_at IS NOT NULL THEN 1 ELSE 0 END) AS notified,
                 SUM(CASE WHEN notified_at IS NULL AND attempts >= ? THEN 1 ELSE 0 END) AS failed
          FROM website_maintenance_subscribers`,
    args: [NOTIFY_MAX_ATTEMPTS, NOTIFY_MAX_ATTEMPTS],
  });
  const row = (res.rows[0] ?? {}) as Record<string, unknown>;
  return { total: Number(row.total ?? 0), waiting: Number(row.waiting ?? 0), notified: Number(row.notified ?? 0), failed: Number(row.failed ?? 0) };
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The Peebee brand palette (BRAND.md), as in the transaction receipts.
const INK = "#0A0A0A";
const CREAM = "#F7F3EE";
const GOLD = "#C9A227";
const SURFACE = "#FFFFFF";
const MUTED = "#6B6B6B";
const FAINT = "#E8E1D6";

export const SITE_URL = "https://peebee.online";

export function renderBackOnlineEmail(): { subject: string; html: string; text: string } {
  const subject = "We're back: peebee.online is open again";
  const heading = "We're back";
  const body = "Thanks for waiting. The Peebee website is open again, so you can pick up where you left off: shopping, delivery and rides across Uganda.";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${CREAM};font-family:Roboto,Helvetica,Arial,sans-serif;color:${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="background:${INK};border-radius:16px 16px 0 0;padding:20px 24px;">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="width:36px;height:36px;border-radius:10px;background:${GOLD};color:${INK};font-weight:800;font-size:20px;text-align:center;vertical-align:middle;">P</td>
    <td style="padding-left:10px;color:${GOLD};font-size:22px;font-weight:800;letter-spacing:0.5px;">Peebee</td>
  </tr></table>
</td></tr>
<tr><td style="background:${SURFACE};padding:28px 24px;border:1px solid ${FAINT};border-top:0;border-radius:0 0 16px 16px;">
  <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${CREAM};color:${INK};font-size:12px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;border:1px solid ${FAINT};">Back online</span>
  <h1 style="margin:16px 0 8px;font-size:26px;line-height:1.25;color:${INK};">${escapeHtml(heading)}</h1>
  <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:${INK};">${escapeHtml(body)}</p>
  <a href="${SITE_URL}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:${INK};color:${GOLD};font-size:15px;font-weight:700;text-decoration:none;">Visit peebee.online</a>
</td></tr>
<tr><td style="padding:18px 8px;text-align:center;font-size:12px;line-height:1.6;color:${MUTED};">
  <span style="color:${GOLD};font-weight:700;">Peebee</span> · Shopping, delivery and transport for Uganda · <a href="${SITE_URL}" style="color:${INK};">peebee.online</a><br>
  You are receiving this one-off email because you asked to be told when the Peebee website was back. We will not email you again about it.
</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`Peebee: ${heading}`, "", body, "", `Visit ${SITE_URL}`, "", "You asked to be told when the Peebee website was back. This is a one-off email."].join("\n");
  return { subject, html, text };
}

type Claimed = { id: string; email: string };

async function claimBatch(token: string): Promise<Claimed[]> {
  await db.execute({
    sql: `UPDATE website_maintenance_subscribers SET claim_token = ?, claimed_at = datetime('now')
          WHERE id IN (
            SELECT id FROM website_maintenance_subscribers
            WHERE notified_at IS NULL AND attempts < ?
              AND (
                (claim_token IS NULL AND (claimed_at IS NULL OR claimed_at <= datetime('now', ?)))
                OR (claim_token IS NOT NULL AND claimed_at <= datetime('now', ?))
              )
            ORDER BY created_at LIMIT ?
          )`,
    args: [token, NOTIFY_MAX_ATTEMPTS, `-${RETRY_DELAY_SECONDS} seconds`, `-${CLAIM_STALE_SECONDS} seconds`, NOTIFY_BATCH_SIZE],
  });
  const res = await db.execute({ sql: "SELECT id, email FROM website_maintenance_subscribers WHERE claim_token = ? AND notified_at IS NULL", args: [token] });
  return res.rows.map((r) => ({ id: String(r.id), email: String(r.email) }));
}

async function releaseClaim(token: string, ids: string[]): Promise<void> {
  for (const id of ids) {
    await db.execute({ sql: "UPDATE website_maintenance_subscribers SET claim_token = NULL, claimed_at = NULL WHERE id = ? AND claim_token = ?", args: [id, token] });
  }
}

export type NotifyResult = { sent: number; failed: number; done: boolean; skipped?: "migration_pending" | "maintenance_on" | "email_not_configured" | "not_pending" | "rate_limited" };

let running: Promise<NotifyResult> | null = null;

/**
 * Sends "We're back" to everyone still waiting, in claimed batches, until the list is empty or the time budget runs
 * out. Stops at once if maintenance has been switched back on, or if Resend says to slow down (the sweep resumes).
 */
export async function sendBackOnlineEmails(opts: { budgetMs?: number } = {}): Promise<NotifyResult> {
  if (running) return running;
  running = (async () => {
    try {
      return await sendBatches(opts.budgetMs ?? 20_000);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function sendBatches(budgetMs: number): Promise<NotifyResult> {
  const started = Date.now();
  const result: NotifyResult = { sent: 0, failed: 0, done: false };
  if (!(await subscribersReady())) return { ...result, skipped: "migration_pending" };
  if ((await getWebsiteMaintenance()).enabled) return { ...result, skipped: "maintenance_on" };
  if (!(await emailIsReady())) return { ...result, skipped: "email_not_configured" };
  const email = renderBackOnlineEmail();
  while (Date.now() - started < budgetMs) {
    const token = newId("wmc");
    const batch = await claimBatch(token);
    if (batch.length === 0) {
      // Nothing claimable now. Finished only when nobody is left waiting (not even a retry that is resting, or rows
      // another sender holds); otherwise the sweep comes back for them.
      const left = await db.execute({ sql: "SELECT 1 FROM website_maintenance_subscribers WHERE notified_at IS NULL AND attempts < ? LIMIT 1", args: [NOTIFY_MAX_ATTEMPTS] });
      if (left.rows.length === 0) {
        result.done = true;
        await setSetting("website_maintenance_notify_pending", "0");
      }
      return result;
    }
    for (let i = 0; i < batch.length; i++) {
      const row = batch[i];
      // Out of time, or maintenance went back on: hand the rest of the batch back for the next run.
      if (Date.now() - started >= budgetMs || (i > 0 && i % 5 === 0 && (await getWebsiteMaintenance()).enabled)) {
        await releaseClaim(token, batch.slice(i).map((r) => r.id));
        return result;
      }
      try {
        await sendHtmlEmail(row.email, email.subject, email.html, email.text);
        await db.execute({
          sql: "UPDATE website_maintenance_subscribers SET notified_at = datetime('now'), claim_token = NULL, claimed_at = NULL, last_error = NULL, updated_at = datetime('now') WHERE id = ? AND claim_token = ?",
          args: [row.id, token],
        });
        result.sent++;
      } catch (error) {
        if (error instanceof ResendDeliveryError && error.status === 429) {
          // Quota or rate limit: not this address's fault. Give the rows back untouched and let the sweep retry later.
          await releaseClaim(token, batch.slice(i).map((r) => r.id));
          return { ...result, skipped: "rate_limited" };
        }
        result.failed++;
        await db.execute({
          sql: "UPDATE website_maintenance_subscribers SET claim_token = NULL, claimed_at = datetime('now'), attempts = attempts + 1, last_error = ?, updated_at = datetime('now') WHERE id = ? AND claim_token = ?",
          args: [String((error as Error)?.message ?? error).slice(0, 300), row.id, token],
        });
      }
      if (sendGapMs > 0) await new Promise((resolve) => setTimeout(resolve, sendGapMs));
    }
  }
  return result;
}

let pending: Promise<unknown> = Promise.resolve();

/** Starts the first batch after the admin's response (waitUntil on a Worker). Never delays or fails the caller. */
export function startBackOnlineSend(): void {
  const task = sendBackOnlineEmails().catch((error) => {
    console.error("Website back-online email failed:", error);
    return null;
  });
  pending = Promise.all([pending, task]).catch(() => undefined);
  keepAliveAfterResponse(task);
}

/** Tests wait for a started send. */
export function flushBackOnlineSend(): Promise<unknown> {
  return pending;
}

/** The background sweep: finishes an owed send. Reads only the (cached) settings while nothing is owed. */
export async function sweepWebsiteNotify(): Promise<NotifyResult> {
  if ((await getSetting("website_maintenance_notify_pending")) !== "1") return { sent: 0, failed: 0, done: true, skipped: "not_pending" };
  return sendBackOnlineEmails({ budgetMs: 90_000 });
}
