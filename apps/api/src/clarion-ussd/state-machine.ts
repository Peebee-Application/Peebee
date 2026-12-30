import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { sendSms } from "../lib/sms-gateway.js";
import { getEnterpriseConfig, type EnterpriseConfig } from "../clarion-enterprise/config.js";
import { computePassbookDetail } from "../clarion-enterprise/passbook-routes.js";
import { summarizeCashbook } from "../clarion-enterprise/cashbook-routes.js";
import { parseUssdPayload, formatUssdResponse, carrierDialect, type UssdCarrier } from "./adapter.js";
import { hashPhoneForSession, normalizeE164, verifyUssdPin } from "./pin.js";
import { getUssdCopy, LOCALE_LABELS } from "./locales.js";

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

const nowSec = () => Math.floor(Date.now() / 1000);
const todayIso = () => new Date().toISOString().slice(0, 10);
const fmt = (n: number) => n.toLocaleString("en-US");

interface SessionDraft {
  pendingGroups?: Array<{ id: string; name: string }>;
  pendingEntryId?: string;
  pendingEntryKind?: "circle_cash" | "ext_loan";
  pendingPassbookId?: string;
  cashbookKind?: "business_spend" | "business_sale" | "household_draw";
  declareKind?: "cash_saving" | "ext_repay";
  pendingAmount?: number;
}

async function sendPrivacySafeSmsReceipt(
  cfg: EnterpriseConfig,
  userId: string,
  phone: string,
  entityId: string,
  template: string,
  ref: string,
) {
  if (!cfg.ussdSmsReceiptsEnabled || !cfg.smsCredentialsPresent) return;
  try {
    const res = await sendSms(phone, `Peebee Clarion: ${template} recorded. Ref ${ref}.`);
    if (await hasTable("sacco_sms_delivery_log")) {
      await db.execute({
        sql: `INSERT INTO sacco_sms_delivery_log(id, scope, entity_id, user_id, template, provider, status, external_id, error)
              VALUES (?, 'circle', ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          newId("ssms"),
          entityId,
          userId,
          template,
          cfg.smsProvider,
          res.status === "sent" ? "sent" : "failed",
          res.status === "sent" ? res.externalId : null,
          res.status === "failed" ? res.error : null,
        ],
      });
    }
  } catch {
    // Non-fatal: never fail a USSD transaction reply because SMS dispatch failed
  }
}

async function pendingConfirmations(userId: string, env: "live" | "sandbox") {
  const items: Array<{ id: string; kind: "circle_cash" | "ext_loan"; label: string; amountUgx: number; passbookId?: string }> = [];
  if (await hasTable("clarion_circle_cash_entries") && await hasTable("clarion_circle_cash_member_confirmations")) {
    const cashRows = await rows(
      `SELECT e.id, e.delta_ugx, e.created_at
       FROM clarion_circle_cash_entries e
       WHERE e.member_id = ? AND e.environment = ? AND e.kind = 'record'
         AND e.submitted_by != ?
         AND NOT EXISTS (SELECT 1 FROM clarion_circle_cash_member_confirmations mc WHERE mc.entry_id = e.id)
       ORDER BY e.created_at ASC LIMIT 5`,
      [userId, env, userId],
    );
    for (const r of cashRows) {
      items.push({
        id: String(r.id),
        kind: "circle_cash",
        label: `Cash record ${String(r.created_at).slice(0, 10)}`,
        amountUgx: Number(r.delta_ugx),
      });
    }
  }
  if (await hasTable("clarion_external_loan_entries") && await hasTable("clarion_external_loan_attestations")) {
    const extRows = await rows(
      `SELECT e.id, e.passbook_id, e.entry_kind, e.amount_ugx, e.entry_date
       FROM clarion_external_loan_entries e
       JOIN clarion_external_loan_passbooks p ON p.id = e.passbook_id
       WHERE p.user_id = ? AND p.environment = ? AND e.submitted_by != ?
         AND NOT EXISTS (SELECT 1 FROM clarion_external_loan_attestations a WHERE a.entry_id = e.id AND a.actor_role = 'borrower')
       ORDER BY e.created_at ASC LIMIT 5`,
      [userId, env, userId],
    );
    for (const r of extRows) {
      items.push({
        id: String(r.id),
        kind: "ext_loan",
        label: `Loan ${String(r.entry_kind).replace(/_/g, " ")} ${String(r.entry_date)}`,
        amountUgx: Number(r.amount_ugx),
        passbookId: String(r.passbook_id),
      });
    }
  }
  return items;
}

async function buildMainMenu(userId: string, env: "live" | "sandbox", groupName: string, locale: string): Promise<string> {
  const t = getUssdCopy(locale);
  const pending = await pendingConfirmations(userId, env);
  const badge = pending.length > 0 ? ` (${pending.length})` : "";
  return [
    groupName ? `${groupName.slice(0, 26)}` : t.mainTitle,
    `1. ${t.menuPassbook}`,
    `2. ${t.menuConfirm}${badge}`,
    `3. ${t.menuCashbook}`,
    `4. ${t.menuSaveRepay}`,
    `5. ${t.menuSettings}`,
    `0. ${t.menuExit}`,
  ].join("\n");
}

export async function handleUssdHop(
  rawPayload: Record<string, unknown>,
  options: { environment: "live" | "sandbox"; cfg?: EnterpriseConfig; carrier?: UssdCarrier },
): Promise<{ message: string; end: boolean; response: Response; sessionId?: string }> {
  const cfg = options.cfg ?? (await getEnterpriseConfig());
  const carrier: UssdCarrier = options.carrier ?? "generic";
  const parsed = parseUssdPayload(rawPayload, cfg.ussdShortcode, carrier);
  const dialect = carrierDialect(carrier, cfg.ussdDialect);
  const maxChars = cfg.ussdMaxScreenChars;

  const reply = (message: string, end: boolean, sessionId?: string) => ({
    message,
    end,
    sessionId,
    response: formatUssdResponse(message, end, dialect, maxChars, carrier),
  });

  if (!cfg.schema.ussd) {
    return reply("USSD service migration is pending.", true);
  }
  if (!parsed.namespacedSessionId || !parsed.phoneNumber) {
    return reply("Invalid USSD request.", true);
  }

  // Handle carrier-initiated abort/hangup signals cleanly without debiting or erroring
  if (parsed.isAbort) {
    await db.execute({
      sql: "UPDATE clarion_ussd_sessions SET closed = 1, updated_at = datetime('now') WHERE gateway_dialect = ? AND provider_session_id = ?",
      args: [dialect, parsed.namespacedSessionId],
    });
    return reply(getUssdCopy("en").exitMsg, true);
  }

  const normalizedPhone = normalizeE164(parsed.phoneNumber);
  const barePhone = normalizedPhone.replace(/^\+/, "");
  const phoneHash = hashPhoneForSession(normalizedPhone);
  const now = nowSec();

  // Look up active verified user (fallback to bare digits match for gateways omitting '+')
  const userRow = await first(
    `SELECT id, name, phone FROM users
     WHERE (phone = ? OR phone = ?) AND status = 'active' AND phone_verified_at IS NOT NULL
     LIMIT 1`,
    [normalizedPhone, barePhone],
  );
  if (!userRow) {
    return reply(getUssdCopy("en").noAccount, true);
  }
  const userId = String(userRow.id);

  const cred = await first("SELECT * FROM clarion_ussd_credentials WHERE user_id = ?", [userId]);
  if (cfg.ussdPinRequired && !cred) {
    return reply(getUssdCopy("en").noPinSet, true);
  }
  let locale = String(cred?.preferred_locale || "en");
  let t = getUssdCopy(locale);

  const openAfterAuth = async (existingId: string | null) => {
    const groups = await rows(
      `SELECT g.id, g.name FROM clarion_group_members gm
       JOIN clarion_groups g ON g.id = gm.group_id
       WHERE gm.user_id = ? AND gm.status = 'active'
       ORDER BY g.name ASC LIMIT 5`,
      [userId],
    );
    const id = existingId ?? newId("ussd");
    const expiresAt = now + cfg.ussdSessionTtlSeconds;
    const isMulti = groups.length > 1;
    const draftObj: SessionDraft = isMulti ? { pendingGroups: groups.map((g) => ({ id: String(g.id), name: String(g.name) })) } : {};
    const nodeName = isMulti ? "group_pick" : "main";
    const groupId = isMulti ? null : groups[0] ? String(groups[0].id) : null;
    if (!existingId) {
      await db.execute({
        sql: `INSERT INTO clarion_ussd_sessions(
                id, provider_session_id, gateway_dialect, environment, phone_hash, user_id,
                pin_verified, selected_group_id, current_node, draft_json, next_seq, closed, expires_at
              ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 0, ?)`,
        args: [id, parsed.namespacedSessionId, dialect, options.environment, phoneHash, userId, groupId, nodeName, JSON.stringify(draftObj), expiresAt],
      });
    }
    const msg = isMulti
      ? `${t.pickGroup}\n${draftObj.pendingGroups!.map((g, i) => `${i + 1}. ${g.name.slice(0, 22)}`).join("\n")}`
      : await buildMainMenu(userId, options.environment, groups[0] ? String(groups[0].name) : "", locale);
    return reply(msg, false, id);
  };

  // Load or initialize session (namespaced per carrier to prevent ID collisions)
  let session = await first(
    "SELECT * FROM clarion_ussd_sessions WHERE gateway_dialect = ? AND provider_session_id = ?",
    [dialect, parsed.namespacedSessionId],
  );
  if (session && parsed.isNewRequest && parsed.isInitialHop) {
    if (!cfg.ussdPinRequired) {
      await db.execute({
        sql: `UPDATE clarion_ussd_sessions SET current_node = 'main', pin_verified = 1, draft_json = '{}', next_seq = 1, closed = 0, expires_at = ?, updated_at = datetime('now') WHERE id = ?`,
        args: [now + cfg.ussdSessionTtlSeconds, String(session.id)],
      });
      return openAfterAuth(String(session.id));
    }
    await db.execute({
      sql: `UPDATE clarion_ussd_sessions
            SET current_node = 'pin_entry', pin_verified = 0, draft_json = '{}', next_seq = 1,
                closed = 0, expires_at = ?, updated_at = datetime('now')
            WHERE id = ?`,
      args: [now + cfg.ussdSessionTtlSeconds, String(session.id)],
    });
    return reply(t.enterPin, false, String(session.id));
  }
  if (!session) {
    if (!cfg.ussdPinRequired) {
      return openAfterAuth(null);
    }
    const id = newId("ussd");
    const expiresAt = now + cfg.ussdSessionTtlSeconds;
    await db.execute({
      sql: `INSERT INTO clarion_ussd_sessions(
              id, provider_session_id, gateway_dialect, environment, phone_hash, user_id,
              pin_verified, current_node, draft_json, next_seq, closed, expires_at
            ) VALUES (?, ?, ?, ?, ?, ?, 0, 'pin_entry', '{}', 1, 0, ?)`,
      args: [id, parsed.namespacedSessionId, dialect, options.environment, phoneHash, userId, expiresAt],
    });
    return reply(t.enterPin, false, id);
  }

  const sessionId = String(session.id);
  if (Number(session.closed) === 1 || Number(session.expires_at) <= now) {
    return reply(t.sessionExpired, true, sessionId);
  }

  // Exact replay cache check (GSM retries must not double-execute)
  const stepSeq = Math.max(1, parsed.segments.length);
  const priorStep = await first(
    "SELECT response_body, is_terminal FROM clarion_ussd_steps WHERE session_id = ? AND sequence = ?",
    [sessionId, stepSeq],
  );
  if (priorStep) {
    return reply(String(priorStep.response_body), Number(priorStep.is_terminal) === 1, sessionId);
  }

  const node = String(session.current_node);
  const seg = parsed.latestSegment;
  let draft: SessionDraft = {};
  try {
    draft = JSON.parse(String(session.draft_json || "{}")) as SessionDraft;
  } catch {
    draft = {};
  }

  let nextNode = node;
  let pinVerified = !cfg.ussdPinRequired || Number(session.pin_verified) === 1;
  let selectedGroupId = session.selected_group_id ? String(session.selected_group_id) : null;
  let outMsg = "";
  let outEnd = false;
  let redactLog = false;

  const commit = async (msg: string, end: boolean) => {
    outMsg = msg;
    outEnd = end;
    await db.execute({
      sql: `UPDATE clarion_ussd_sessions
            SET current_node = ?, pin_verified = ?, selected_group_id = ?, draft_json = ?,
                next_seq = next_seq + 1, closed = ?, updated_at = datetime('now')
            WHERE id = ?`,
      args: [nextNode, pinVerified ? 1 : 0, selectedGroupId, JSON.stringify(draft), end ? 1 : 0, sessionId],
    });
    await db.execute({
      sql: `INSERT INTO clarion_ussd_steps(session_id, sequence, raw_segment_redacted, response_body, is_terminal, expires_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      args: [sessionId, stepSeq, redactLog ? "[PIN]" : seg.slice(0, 40), msg, end ? 1 : 0, Number(session.expires_at)],
    });
    return reply(msg, end, sessionId);
  };

  // Step 1: PIN verification (when Admin has clarion_ussd_pin_required ON)
  if (!pinVerified) {
    if (!cred) return commit(getUssdCopy("en").noPinSet, true);
    redactLog = true;
    const lockedUntil = cred.locked_until ? Number(cred.locked_until) : 0;
    if (lockedUntil > now) {
      return commit(t.pinLocked, true);
    }
    const ok = verifyUssdPin(seg, String(cred.pin_hash), String(cred.pin_salt));
    if (!ok) {
      const nextAttempts = Number(cred.failed_attempts ?? 0) + 1;
      const shouldLock = nextAttempts >= cfg.ussdPinMaxAttempts;
      await db.execute({
        sql: `UPDATE clarion_ussd_credentials
              SET failed_attempts = ?, locked_until = ?, updated_at = datetime('now')
              WHERE user_id = ?`,
        args: [nextAttempts, shouldLock ? now + cfg.ussdPinLockoutMinutes * 60 : null, userId],
      });
      if (shouldLock) return commit(t.pinLocked, true);
      return commit(t.wrongPin, false);
    }

    await db.execute({
      sql: "UPDATE clarion_ussd_credentials SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE user_id = ?",
      args: [userId],
    });
    pinVerified = true;

    const groups = await rows(
      `SELECT g.id, g.name FROM clarion_group_members gm
       JOIN clarion_groups g ON g.id = gm.group_id
       WHERE gm.user_id = ? AND gm.status = 'active'
       ORDER BY g.name ASC LIMIT 5`,
      [userId],
    );
    if (groups.length > 1) {
      draft.pendingGroups = groups.map((g) => ({ id: String(g.id), name: String(g.name) }));
      nextNode = "group_pick";
      const list = draft.pendingGroups.map((g, i) => `${i + 1}. ${g.name.slice(0, 22)}`).join("\n");
      return commit(`${t.pickGroup}\n${list}`, false);
    }
    selectedGroupId = groups[0] ? String(groups[0].id) : null;
    nextNode = "main";
    return commit(await buildMainMenu(userId, options.environment, groups[0] ? String(groups[0].name) : "", locale), false);
  }

  // Group picker
  if (node === "group_pick") {
    const idx = Number(seg) - 1;
    const picked = draft.pendingGroups?.[idx];
    if (!picked) {
      const list = (draft.pendingGroups ?? []).map((g, i) => `${i + 1}. ${g.name.slice(0, 22)}`).join("\n");
      return commit(`${t.invalidInput}\n${list}`, false);
    }
    selectedGroupId = picked.id;
    nextNode = "main";
    return commit(await buildMainMenu(userId, options.environment, picked.name, locale), false);
  }

  const groupRow = selectedGroupId ? await first("SELECT name FROM clarion_groups WHERE id = ?", [selectedGroupId]) : undefined;
  const groupName = groupRow ? String(groupRow.name) : "";

  // Global Back / Exit from non-amount screens
  if (node === "main" && seg === "0") return commit(t.exitMsg, true);
  if (seg === "0" && !["cashbook_amount", "declare_amount"].includes(node)) {
    nextNode = "main";
    return commit(await buildMainMenu(userId, options.environment, groupName, locale), false);
  }

  // Main menu
  if (node === "main") {
    if (seg === "1") {
      // Passbook summary (Circle savings + External loan passbook)
      let extLine = "Ext Loan: None";
      if (await hasTable("clarion_external_loan_passbooks")) {
        const pb = await first(
          "SELECT id FROM clarion_external_loan_passbooks WHERE environment = ? AND user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
          [options.environment, userId],
        );
        if (pb) {
          const d = await computePassbookDetail(String(pb.id));
          if (d) {
            extLine = `Ext Bal: UGX ${fmt(d.summary.remainingBalanceUgx)}\nGrace: ${d.summary.graceEndDate}`;
          }
        }
      }
      let savLine = "Circle Sav: UGX 0";
      if (await hasTable("clarion_circle_holdings")) {
        const h = await first(
          `SELECT COALESCE(SUM(h.paid), 0) AS paid FROM clarion_circle_holdings h
           JOIN clarion_circle_cycles cy ON cy.id = h.cycle_id
           WHERE h.user_id = ? AND cy.environment = ? AND cy.status = 'open'`,
          [userId, options.environment],
        );
        savLine = `Circle Sav: UGX ${fmt(Number(h?.paid ?? 0))}`;
      }
      nextNode = "sub_view";
      return commit(`${savLine}\n${extLine}\n${t.back}`, false);
    }

    if (seg === "2") {
      const pending = await pendingConfirmations(userId, options.environment);
      if (!pending.length) {
        nextNode = "sub_view";
        return commit(`${t.noPendingConfirm}\n${t.back}`, false);
      }
      const p = pending[0]!;
      draft.pendingEntryId = p.id;
      draft.pendingEntryKind = p.kind;
      draft.pendingPassbookId = p.passbookId;
      nextNode = "confirm_action";
      return commit(`${p.label}\nUGX ${fmt(p.amountUgx)}\n${t.confirmEntry}\n${t.disputeEntry}\n${t.back}`, false);
    }

    if (seg === "3") {
      nextNode = "cashbook_menu";
      return commit(`${t.cbSpend}\n${t.cbSale}\n${t.cbHome}\n${t.cbNet}\n${t.back}`, false);
    }

    if (seg === "4") {
      nextNode = "save_repay_menu";
      return commit(`${t.declareCashSaving}\n${t.declareExtRepay}\n${t.back}`, false);
    }

    if (seg === "5") {
      nextNode = "lang_menu";
      const list = cfg.ussdLocales.map((code, i) => `${i + 1}. ${LOCALE_LABELS[code] ?? code}`).join("\n");
      return commit(`${t.langTitle}\n${list}\n${t.back}`, false);
    }

    return commit(await buildMainMenu(userId, options.environment, groupName, locale), false);
  }

  // Confirm / Dispute anti-leakage flow
  if (node === "confirm_action" && draft.pendingEntryId) {
    if (seg !== "1" && seg !== "2") {
      return commit(`${t.invalidInput}\n${t.confirmEntry}\n${t.disputeEntry}\n${t.back}`, false);
    }
    const decision = seg === "1" ? "confirmed" : "disputed";
    if (draft.pendingEntryKind === "circle_cash") {
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_circle_cash_member_confirmations(entry_id, member_id, decision, channel)
              VALUES (?, ?, ?, 'ussd')`,
        args: [draft.pendingEntryId, userId, decision],
      });
    } else if (draft.pendingEntryKind === "ext_loan") {
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_external_loan_attestations(id, entry_id, actor_id, actor_role, decision, channel)
              VALUES (?, ?, ?, 'borrower', ?, 'ussd')`,
        args: [newId("epa"), draft.pendingEntryId, userId, decision],
      });
    }
    await sendPrivacySafeSmsReceipt(cfg, userId, normalizedPhone, draft.pendingEntryId, `entry_${decision}`, draft.pendingEntryId.slice(-6));
    return commit(decision === "confirmed" ? t.confirmDone : t.disputeDone, true);
  }

  // 3-Button Daily Cashbook
  if (node === "cashbook_menu") {
    if (seg === "1" || seg === "2" || seg === "3") {
      draft.cashbookKind = seg === "1" ? "business_spend" : seg === "2" ? "business_sale" : "household_draw";
      nextNode = "cashbook_amount";
      return commit(t.enterAmount, false);
    }
    if (seg === "4") {
      const today = todayIso();
      if (!(await hasTable("clarion_enterprise_cashbook_entries"))) {
        return commit("Cashbook unavailable.", true);
      }
      const s = await summarizeCashbook(options.environment, userId, `${today.slice(0, 7)}-01`, today);
      nextNode = "sub_view";
      return commit(
        `Sales: UGX ${fmt(s.businessSaleUgx)}\nSpend: UGX ${fmt(s.businessSpendUgx)}\nHome: UGX ${fmt(s.householdDrawUgx)}\nNet: UGX ${fmt(s.netRetainedCashUgx)}\n${t.back}`,
        false,
      );
    }
    nextNode = "main";
    return commit(await buildMainMenu(userId, options.environment, groupName, locale), false);
  }

  if (node === "cashbook_amount" && draft.cashbookKind) {
    const amount = Math.round(Number(seg));
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) {
      return commit(`${t.invalidInput}\n${t.enterAmount}`, false);
    }
    const idemp = `ussd:${sessionId}:${stepSeq}`;
    const id = newId("ceb");
    await db.execute({
      sql: `INSERT OR IGNORE INTO clarion_enterprise_cashbook_entries(
              id, environment, user_id, group_id, flow_kind, amount_ugx, entry_date, channel, idempotency_key
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ussd', ?)`,
      args: [id, options.environment, userId, selectedGroupId, draft.cashbookKind, amount, todayIso(), idemp],
    });
    await sendPrivacySafeSmsReceipt(cfg, userId, normalizedPhone, id, draft.cashbookKind, id.slice(-6));
    return commit(`${t.cbSaved} UGX ${fmt(amount)}.`, true);
  }

  // Save / Repay pending physical claims (never touches digital pool balances!)
  if (node === "save_repay_menu") {
    if (seg === "1" || seg === "2") {
      draft.declareKind = seg === "1" ? "cash_saving" : "ext_repay";
      nextNode = "declare_amount";
      return commit(t.enterAmount, false);
    }
    nextNode = "main";
    return commit(await buildMainMenu(userId, options.environment, groupName, locale), false);
  }

  if (node === "declare_amount" && draft.declareKind) {
    const amount = Math.round(Number(seg));
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) {
      return commit(`${t.invalidInput}\n${t.enterAmount}`, false);
    }
    const idemp = `ussd:${sessionId}:${stepSeq}`;
    if (draft.declareKind === "ext_repay" && (await hasTable("clarion_external_loan_passbooks"))) {
      const pb = await first(
        "SELECT id FROM clarion_external_loan_passbooks WHERE environment = ? AND user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
        [options.environment, userId],
      );
      if (!pb) return commit("No active external loan passbook.", true);
      const id = newId("epe");
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_external_loan_entries(
                id, passbook_id, submitted_by, entry_kind, amount_ugx, entry_date, channel, idempotency_key
              ) VALUES (?, ?, ?, 'repayment_claim', ?, ?, 'ussd', ?)`,
        args: [id, String(pb.id), userId, amount, todayIso(), idemp],
      });
      await sendPrivacySafeSmsReceipt(cfg, userId, normalizedPhone, id, "ext_repay_claim", id.slice(-6));
      return commit(`${t.pendingLogged} Ref ${id.slice(-6)}.`, true);
    }

    if (await hasTable("clarion_circle_cash_entries")) {
      const mem = await first(
        "SELECT circle_id FROM clarion_circle_members WHERE user_id = ? AND status = 'active' LIMIT 1",
        [userId],
      );
      if (!mem) return commit("No active Circle membership found.", true);
      const id = newId("cce");
      await db.execute({
        sql: `INSERT OR IGNORE INTO clarion_circle_cash_entries(
                id, circle_id, member_id, submitted_by, kind, delta_ugx, idempotency_key, note, environment
              ) VALUES (?, ?, ?, ?, 'record', ?, ?, 'USSD declaration', ?)`,
        args: [id, String(mem.circle_id), userId, userId, amount, idemp, options.environment],
      });
      await sendPrivacySafeSmsReceipt(cfg, userId, normalizedPhone, id, "cash_saving_claim", id.slice(-6));
      return commit(`${t.pendingLogged} Ref ${id.slice(-6)}.`, true);
    }
    return commit("Feature unavailable.", true);
  }

  // Language switcher
  if (node === "lang_menu") {
    const picked = cfg.ussdLocales[Number(seg) - 1];
    if (!picked) {
      const list = cfg.ussdLocales.map((code, i) => `${i + 1}. ${LOCALE_LABELS[code] ?? code}`).join("\n");
      return commit(`${t.invalidInput}\n${list}\n${t.back}`, false);
    }
    await db.execute({
      sql: "UPDATE clarion_ussd_credentials SET preferred_locale = ?, updated_at = datetime('now') WHERE user_id = ?",
      args: [picked, userId],
    });
    locale = picked;
    t = getUssdCopy(locale);
    return commit(t.langSaved, true);
  }

  // Fallback return to main menu
  nextNode = "main";
  return commit(await buildMainMenu(userId, options.environment, groupName, locale), false);
}
