import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { sendSmsWithFallback } from "../lib/sms-gateway.js";
import { getEnterpriseConfig, type EnterpriseConfig } from "../clarion-enterprise/config.js";
import { computePassbookDetail } from "../clarion-enterprise/passbook-routes.js";
import { hashPhoneForSession, isValidUssdPin, normalizeE164, verifyUssdPin } from "./pin.js";

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

const nowSec = () => Math.floor(Date.now() / 1000);
const todayIso = () => new Date().toISOString().slice(0, 10);
const fmt = (n: number) => n.toLocaleString("en-US");

export type SmsCommand =
  | "bal"
  | "sale"
  | "spend"
  | "home"
  | "confirm"
  | "dispute"
  | "save"
  | "repay"
  | "help"
  | "unknown";

export interface ParsedInboundSms {
  provider: string;
  externalMessageId: string;
  from: string;
  rawText: string;
  command: SmsCommand;
  arg: string | null;
  pin: string | null;
  redactedText: string;
}

export function resolveSmsCommand(word: string, keywords: Record<string, string[]>): SmsCommand {
  const upper = word.trim().toUpperCase();
  const allowed: SmsCommand[] = ["bal", "sale", "spend", "home", "confirm", "dispute", "save", "repay", "help"];
  for (const cmd of allowed) {
    const aliases = (keywords[cmd] ?? []).map((a) => a.toUpperCase());
    if (cmd.toUpperCase() === upper || aliases.includes(upper)) return cmd;
  }
  return "unknown";
}

/**
 * Normalizes inbound SMS payloads from Africa's Talking, MTN, Twilio, and HttpSms.
 * Redacts any PIN token (4-6 digits at end when PIN is provided) before logging.
 */
export function parseInboundSmsPayload(
  raw: Record<string, unknown>,
  keywords: Record<string, string[]>,
  pinRequired: boolean,
): ParsedInboundSms {
  const provider = String(raw.provider ?? raw.gateway ?? (raw.SmsSid ? "twilio" : raw.linkId ? "africas_talking" : "generic")).toLowerCase();
  const from = String(raw.from ?? raw.From ?? raw.phone_no ?? raw.msisdn ?? raw.MSISDN ?? raw.sender_id ?? raw.TN ?? "").trim();
  const rawText = String(raw.text ?? raw.message ?? raw.Body ?? raw.content ?? raw.fulltext ?? raw.MS ?? "").trim();
  const externalMessageId = String(
    raw.id ?? raw.message_id ?? raw.SmsSid ?? raw.linkId ?? raw.externalId ?? `${from}:${rawText.slice(0, 32)}:${todayIso()}`,
  ).trim();

  const tokens = rawText.split(/\s+/).filter(Boolean);
  const firstWord = tokens[0] ?? "";
  const command = resolveSmsCommand(firstWord, keywords);

  let arg: string | null = null;
  let pin: string | null = null;
  let redactedTokens = [...tokens];

  if (command === "bal") {
    if (pinRequired && tokens[1] && isValidUssdPin(tokens[1])) {
      pin = tokens[1];
      redactedTokens[1] = "[PIN]";
    }
  } else if (command !== "help" && command !== "unknown") {
    arg = tokens[1] ?? null;
    if (pinRequired && tokens[2] && isValidUssdPin(tokens[2])) {
      pin = tokens[2];
      redactedTokens[2] = "[PIN]";
    }
  }

  return {
    provider,
    externalMessageId,
    from,
    rawText,
    command,
    arg,
    pin,
    redactedText: redactedTokens.join(" ").slice(0, 200),
  };
}

export async function handleInboundSms(
  rawPayload: Record<string, unknown>,
  options: { environment: "live" | "sandbox"; cfg?: EnterpriseConfig },
): Promise<{ status: "processed" | "rejected" | "duplicate" | "error"; command: SmsCommand; reply: string }> {
  const cfg = options.cfg ?? (await getEnterpriseConfig());
  const parsed = parseInboundSmsPayload(rawPayload, cfg.smsKeywords, cfg.smsPinRequired);

  if (!parsed.from || !parsed.rawText) {
    return { status: "rejected", command: "unknown", reply: "Invalid SMS payload." };
  }

  const normalizedPhone = normalizeE164(parsed.from);
  const barePhone = normalizedPhone.replace(/^\+/, "");
  const phoneHash = hashPhoneForSession(normalizedPhone);
  const logId = newId("smin");

  const logEntry = async (
    userId: string | null,
    status: "processed" | "rejected" | "duplicate" | "error",
    reply: string,
  ) => {
    if (await hasTable("clarion_sms_inbound_log")) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_sms_inbound_log(
                id, environment, provider, external_message_id, phone_hash, user_id,
                command, body_redacted, status, reply_summary
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          logId,
          options.environment,
          parsed.provider,
          parsed.externalMessageId,
          phoneHash,
          userId,
          parsed.command,
          parsed.redactedText,
          status,
          reply.slice(0, 160),
        ],
      });
    }
    if (status !== "duplicate" && cfg.smsFallbackOrder.length > 0) {
      await sendSmsWithFallback(normalizedPhone, reply, cfg.smsFallbackOrder).catch(() => {});
    }
    return { status, command: parsed.command, reply };
  };

  // Deduplication check against retried carrier deliveries
  if (await hasTable("clarion_sms_inbound_log")) {
    const dup = await first(
      "SELECT reply_summary FROM clarion_sms_inbound_log WHERE provider = ? AND external_message_id = ?",
      [parsed.provider, parsed.externalMessageId],
    );
    if (dup) {
      return { status: "duplicate", command: parsed.command, reply: String(dup.reply_summary || "Already processed.") };
    }
  }

  const helpText = cfg.smsPinRequired
    ? `Peebee SMS: BAL <PIN>, SALE <AMT> <PIN>, SPEND <AMT> <PIN>, HOME <AMT> <PIN>, SAVE <AMT> <PIN>, REPAY <AMT> <PIN>, CONFIRM <REF> <PIN>, DISPUTE <REF> <PIN>.${cfg.ussdShortcode ? ` USSD: ${cfg.ussdShortcode}` : ""}`
    : `Peebee SMS: BAL, SALE <AMT>, SPEND <AMT>, HOME <AMT>, SAVE <AMT>, REPAY <AMT>, CONFIRM <REF>, DISPUTE <REF>.${cfg.ussdShortcode ? ` USSD: ${cfg.ussdShortcode}` : ""}`;

  if (parsed.command === "help") {
    return logEntry(null, "processed", helpText);
  }
  if (parsed.command === "unknown") {
    return logEntry(null, "rejected", `Unknown command. ${helpText}`);
  }

  const userRow = await first(
    `SELECT id FROM users
     WHERE (phone = ? OR phone = ?) AND status = 'active' AND phone_verified_at IS NOT NULL
     LIMIT 1`,
    [normalizedPhone, barePhone],
  );
  if (!userRow) {
    return logEntry(null, "rejected", "Peebee: No verified account for this number.");
  }
  const userId = String(userRow.id);

  // Admin-toggleable PIN verification (default ON)
  if (cfg.smsPinRequired) {
    const cred = await first("SELECT * FROM clarion_ussd_credentials WHERE user_id = ?", [userId]);
    if (!cred) return logEntry(userId, "rejected", "Peebee: Set your PIN in the app first.");
    const now = nowSec();
    if (cred.locked_until && Number(cred.locked_until) > now) {
      return logEntry(userId, "rejected", "Peebee: PIN locked. Try again later or reset in app.");
    }
    if (!parsed.pin || !verifyUssdPin(parsed.pin, String(cred.pin_hash), String(cred.pin_salt))) {
      const nextAttempts = Number(cred.failed_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= cfg.ussdPinMaxAttempts;
      await db.execute({
        sql: "UPDATE clarion_ussd_credentials SET failed_attempts = ?, locked_until = ?, updated_at = datetime('now') WHERE user_id = ?",
        args: [nextAttempts, shouldLock ? now + cfg.ussdPinLockoutMinutes * 60 : null, userId],
      });
      return logEntry(userId, "rejected", shouldLock ? "Peebee: PIN locked." : "Peebee: Wrong or missing PIN.");
    }
    await db.execute({
      sql: "UPDATE clarion_ussd_credentials SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE user_id = ?",
      args: [userId],
    });
  }

  const idemp = `sms:${parsed.provider}:${parsed.externalMessageId}`;

  switch (parsed.command) {
    case "bal": {
      let sav = 0;
      if (await hasTable("clarion_circle_holdings")) {
        const h = await first(
          `SELECT COALESCE(SUM(h.paid), 0) AS paid FROM clarion_circle_holdings h
           JOIN clarion_circle_cycles cy ON cy.id = h.cycle_id
           WHERE h.user_id = ? AND cy.environment = ? AND cy.status = 'open'`,
          [userId, options.environment],
        );
        sav = Number(h?.paid ?? 0);
      }
      let extPart = "Ext Loan: None";
      if (await hasTable("clarion_external_loan_passbooks")) {
        const pb = await first(
          "SELECT id FROM clarion_external_loan_passbooks WHERE environment = ? AND user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
          [options.environment, userId],
        );
        if (pb) {
          const d = await computePassbookDetail(String(pb.id));
          if (d) extPart = `Ext Bal: UGX ${fmt(d.summary.remainingBalanceUgx)} (grace ${d.summary.graceEndDate})`;
        }
      }
      return logEntry(userId, "processed", `Peebee: Circle Sav UGX ${fmt(sav)}. ${extPart}.`);
    }

    case "sale":
    case "spend":
    case "home": {
      const amt = Math.round(Number(parsed.arg));
      if (!Number.isSafeInteger(amt) || amt <= 0 || amt > 1_000_000_000) {
        return logEntry(userId, "rejected", "Peebee: Enter a valid UGX amount.");
      }
      if (!(await hasTable("clarion_enterprise_cashbook_entries"))) {
        return logEntry(userId, "error", "Peebee: Cashbook unavailable.");
      }
      const flowKind =
        parsed.command === "sale" ? "business_sale" : parsed.command === "spend" ? "business_spend" : "household_draw";
      const id = newId("ceb");
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_enterprise_cashbook_entries(
                id, environment, user_id, flow_kind, amount_ugx, entry_date, channel, idempotency_key
              ) VALUES (?, ?, ?, ?, ?, ?, 'in_app', ?)`,
        args: [id, options.environment, userId, flowKind, amt, todayIso(), idemp],
      });
      return logEntry(userId, "processed", `Peebee: Logged ${parsed.command.toUpperCase()} UGX ${fmt(amt)}. Ref ${id.slice(-6)}.`);
    }

    case "confirm":
    case "dispute": {
      const refSuffix = (parsed.arg ?? "").trim();
      if (!refSuffix) return logEntry(userId, "rejected", "Peebee: Include entry ref code.");
      const decision = parsed.command === "confirm" ? "confirmed" : "disputed";
      if (await hasTable("clarion_circle_cash_entries") && await hasTable("clarion_circle_cash_member_confirmations")) {
        const entry = await first(
          `SELECT id FROM clarion_circle_cash_entries
           WHERE member_id = ? AND environment = ? AND id LIKE ? ORDER BY created_at DESC LIMIT 1`,
          [userId, options.environment, `%${refSuffix}`],
        );
        if (entry) {
          await db.execute({
            sql: "INSERT OR IGNORE INTO clarion_circle_cash_member_confirmations(entry_id, member_id, decision, channel) VALUES (?, ?, ?, 'ussd')",
            args: [String(entry.id), userId, decision],
          });
          return logEntry(userId, "processed", `Peebee: Entry ${refSuffix} marked ${decision}.`);
        }
      }
      return logEntry(userId, "rejected", `Peebee: Entry ref ${refSuffix} not found.`);
    }

    case "save": {
      const amt = Math.round(Number(parsed.arg));
      if (!Number.isSafeInteger(amt) || amt <= 0 || amt > 1_000_000_000) {
        return logEntry(userId, "rejected", "Peebee: Enter a valid UGX amount.");
      }
      if (!(await hasTable("clarion_circle_cash_entries"))) {
        return logEntry(userId, "error", "Peebee: Cash records unavailable.");
      }
      const mem = await first(
        "SELECT circle_id FROM clarion_circle_members WHERE user_id = ? AND status = 'active' LIMIT 1",
        [userId],
      );
      if (!mem) return logEntry(userId, "rejected", "Peebee: No active Circle found.");
      const id = newId("cce");
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_circle_cash_entries(
                id, circle_id, member_id, submitted_by, kind, delta_ugx, idempotency_key, note, environment
              ) VALUES (?, ?, ?, ?, 'record', ?, ?, 'SMS fallback claim', ?)`,
        args: [id, String(mem.circle_id), userId, userId, amt, idemp, options.environment],
      });
      return logEntry(userId, "processed", `Peebee: Saving claim UGX ${fmt(amt)} pending review. Ref ${id.slice(-6)}.`);
    }

    case "repay": {
      const amt = Math.round(Number(parsed.arg));
      if (!Number.isSafeInteger(amt) || amt <= 0 || amt > 1_000_000_000) {
        return logEntry(userId, "rejected", "Peebee: Enter a valid UGX amount.");
      }
      if (!(await hasTable("clarion_external_loan_passbooks"))) {
        return logEntry(userId, "error", "Peebee: Passbook unavailable.");
      }
      const pb = await first(
        "SELECT id FROM clarion_external_loan_passbooks WHERE environment = ? AND user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
        [options.environment, userId],
      );
      if (!pb) return logEntry(userId, "rejected", "Peebee: No active external loan passbook.");
      const id = newId("epe");
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_external_loan_entries(
                id, passbook_id, submitted_by, entry_kind, amount_ugx, entry_date, channel, idempotency_key
              ) VALUES (?, ?, ?, 'repayment_claim', ?, ?, 'in_app', ?)`,
        args: [id, String(pb.id), userId, amt, todayIso(), idemp],
      });
      return logEntry(userId, "processed", `Peebee: Repay claim UGX ${fmt(amt)} pending review. Ref ${id.slice(-6)}.`);
    }
  }
}
