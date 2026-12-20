import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import app from "../app.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { resetWorkSchemaCache, splitHeldWithBonus } from "./service.js";
import { activatePersonalWallet } from "../wallet/personal-wallet.js";
import { getWorkSettings, setWorkSettings } from "./settings.js";

process.env.JWT_SECRET = "work-enrichment-test-secret";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return {
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(
        statements.map(({ sql, args }) => ({ sql, args: args as InArgs })),
        "write",
      );
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
}

type Json = Record<string, any>;
const KAMPALA = { lat: 0.3136, lng: 32.5811 };

async function setup(opts: { skip0187?: boolean } = {}) {
  resetSchemaCache();
  resetWorkSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    if (opts.skip0187 && file.startsWith("0187_")) continue;
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await setWorkSettings({
    enabled: true,
    serviceTypes: ["clean", "fix"],
    pricingModes: ["fixed", "quote"],
    matchingModes: ["broadcast", "customer_picks"],
    defaultMatching: "customer_picks",
    providerKinds: ["individual", "company"],
    commissionPercent: 15,
    requireApproval: true,
    offerWindowMinutes: 60,
    radiusKm: 15,
    maxNotified: 20,
    minLeadMinutes: 0,
    maxAdvanceDays: 30,
    quoteValidHours: 24,
    maxQuoteUgx: 5_000_000,
    freeCancelMinutes: 10,
    lateCancelFeePercent: 20,
    autoConfirmHours: 24,
    disputeWindowHours: 48,
    jobsPerHour: 100,
    fixQuoteWindowMinutes: 20,
    fixMaxQuotes: 5,
    fixMinQuoteUgx: 5_000,
    fixFinishCodeRequired: true,
    fixFinishCodeAttempts: 5,
    fixFinishCodeLockMinutes: 15,
    fixSelectionDeadlineMinutes: 60,
    fixNoShowGraceMinutes: 15,
    boostEnabled: true,
    boostPriorityFeeUgx: 5_000,
    boostWideInviteFeeUgx: 10_000,
    boostWideRadiusMultiplier: 2,
    boostAutoInviteCount: 5,
    urgentBonusOptionsUgx: [10_000, 20_000, 35_000],
    urgentBonusCommissionPercent: 0,
    calloutGuaranteeEnabled: true,
    careRemindersEnabled: true,
    chatEnabled: true,
  });

  let n = 0;
  const mkUser = async (id: string, uOpts: { role?: "customer" | "admin"; wallet?: number } = {}) => {
    n += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, admin_role) VALUES (?, ?, ?, ?, 'x', ?, ?)",
      args: [
        id,
        `+25672000${String(n).padStart(4, "0")}`,
        `User ${id}`,
        uOpts.role ?? "customer",
        uOpts.wallet ?? 0,
        uOpts.role === "admin" ? "super_admin" : null,
      ],
    });
    return signToken({ sub: id, role: uOpts.role ?? "customer" });
  };

  const call = async (path: string, reqOpts: { method?: string; token?: string; body?: unknown } = {}) => {
    const res = await app.request(`/v1/work${path}`, {
      method: reqOpts.method ?? (reqOpts.body !== undefined ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(reqOpts.token ? { Authorization: `Bearer ${reqOpts.token}` } : {}),
      },
      body: reqOpts.body !== undefined ? JSON.stringify(reqOpts.body) : undefined,
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
  };

  const wallet = async (id: string) =>
    Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM users WHERE id = ?", args: [id] })).rows[0].b);

  const admin = await mkUser("enrich_admin", { role: "admin" });

  const mkProvider = async (id: string, services: string[]) => {
    const token = await mkUser(id);
    const reg = await call("/provider/register", {
      token,
      body: { kind: "individual", displayName: `Provider ${id}`, serviceIds: services },
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.json));
    await call(`/admin/providers/${reg.json.provider.id}/approve`, { token: admin, body: {} });
    await call("/provider/me", { method: "PUT", token, body: { online: true, ...KAMPALA } });
    return { token, providerId: reg.json.provider.id as string, userId: id };
  };

  const postFix = async (token: string, key: string, tradeId = "plumbing") => {
    const config = await call("/fix/config", { token });
    const trade = (config.json.trades as Json[]).find((t) => t.id === tradeId);
    assert.ok(trade, `${tradeId} trade missing`);
    const answers = Object.fromEntries((trade.questions as Json[]).map((q) => [q.id, (q.chips as Json[])[0].id]));
    return call("/fix/jobs", {
      token,
      body: {
        tradeId,
        answers,
        note: "Leak under sink",
        address: "Ntinda",
        area: "Ntinda",
        ...KAMPALA,
        timeBand: "asap",
        idempotencyKey: key,
      },
    });
  };

  return { client, call, mkUser, mkProvider, wallet, admin, postFix };
}

test("enrichment: splitHeldWithBonus charges 0% commission on urgent bonus by default", () => {
  // Base 100,000 (15% = 15,000) + Urgent bonus 20,000 (0% = 0) => commission 15,000, payout 105,000
  const split = splitHeldWithBonus(120_000, 15, 20_000, 0, 0);
  assert.equal(split.refund, 0);
  assert.equal(split.commission, 15_000);
  assert.equal(split.payout, 105_000);
  assert.equal(split.refund + split.commission + split.payout, 120_000);

  // With 10% commission on bonus: 15% of 100k (15k) + 10% of 20k (2k) = 17k
  const split2 = splitHeldWithBonus(120_000, 15, 20_000, 10, 0);
  assert.equal(split2.commission, 17_000);
  assert.equal(split2.payout, 103_000);
  assert.equal(split2.refund + split2.commission + split2.payout, 120_000);
});

test("enrichment: job boosting, urgent bonus, auto-invite and insufficient wallet", async () => {
  const { call, mkUser, mkProvider, wallet, postFix } = await setup();
  const poorCust = await mkUser("boost_poor", { wallet: 1_000 });
  const richCust = await mkUser("boost_rich", { wallet: 200_000 });
  const pro = await mkProvider("boost_pro", ["wsv_fix_plumbing"]);

  const poorJob = await postFix(poorCust, "boost-poor-1");
  assert.equal(poorJob.status, 201);
  const failBoost = await call(`/jobs/${poorJob.json.job.id}/boost`, {
    token: poorCust,
    body: { tier: "priority", idempotencyKey: "poor-boost-1" },
  });
  assert.equal(failBoost.status, 402, JSON.stringify(failBoost.json));
  assert.equal(failBoost.json.error, "insufficient_wallet");

  const posted = await postFix(richCust, "boost-rich-1");
  assert.equal(posted.status, 201);
  const jobId = posted.json.job.id as string;

  // Priority boost (5,000) + urgent bonus (20,000) = 25,000
  const b1 = await call(`/jobs/${jobId}/boost`, {
    token: richCust,
    body: { tier: "priority", urgentBonusUgx: 20_000, idempotencyKey: "rich-boost-1" },
  });
  assert.equal(b1.status, 200, JSON.stringify(b1.json));
  assert.equal(b1.json.chargedUgx, 25_000);
  assert.equal(b1.json.job.boostTier, "priority");
  assert.equal(b1.json.job.boosted, true);
  assert.equal(b1.json.job.urgentBonusUgx, 20_000);
  assert.equal(await wallet("boost_rich"), 175_000);

  // Upgrade to wide_invite (+5,000 delta) auto-invites eligible online provider
  const b2 = await call(`/jobs/${jobId}/boost`, {
    token: richCust,
    body: { tier: "wide_invite", idempotencyKey: "rich-boost-2" },
  });
  assert.equal(b2.status, 200, JSON.stringify(b2.json));
  assert.equal(b2.json.chargedUgx, 5_000);
  assert.equal(b2.json.job.boostTier, "wide_invite");
  assert.ok(b2.json.invitedProviders >= 1, `expected >= 1 invited provider, got ${b2.json.invitedProviders}`);
  assert.equal(await wallet("boost_rich"), 170_000);

  // Re-submitting same tier & bonus is rejected
  const noop = await call(`/jobs/${jobId}/boost`, {
    token: richCust,
    body: { tier: "priority", urgentBonusUgx: 10_000 },
  });
  assert.equal(noop.status, 400);
  assert.equal(noop.json.error, "nothing_to_upgrade");

  // Provider sees boosted job in open jobs list
  const open = await call("/provider/jobs/open", { token: pro.token });
  assert.equal(open.status, 200);
  const openJob = (open.json.jobs as Json[]).find((j) => j.id === jobId);
  assert.ok(openJob);
  assert.equal(openJob.boostTier, "wide_invite");
  assert.equal(openJob.urgentBonusUgx, 20_000);
});

test("enrichment: itemised quotes and pre-booking Q&A with phone privacy", async () => {
  const { call, mkUser, mkProvider, postFix } = await setup();
  const cust = await mkUser("qa_cust", { wallet: 200_000 });
  const pro = await mkProvider("qa_pro", ["wsv_fix_plumbing"]);

  const posted = await postFix(cust, "qa-job-1");
  const jobId = posted.json.job.id as string;

  // Provider submits an itemised quote without explicit priceUgx — API sums items
  const offered = await call(`/provider/jobs/${jobId}/offer`, {
    token: pro.token,
    body: {
      etaMinutes: 25,
      message: "Can fix today",
      quoteBreakdown: {
        items: [
          { label: "Trap replacement labour", kind: "labour", qty: 1, unitUgx: 35_000 },
          { label: "PVC P-trap + washers", kind: "parts", qty: 2, unitUgx: 12_500 },
        ],
        includes: ["Pressure test after fitting"],
        excludes: ["Wall tiles"],
        warrantyDays: 14,
      },
    },
  });
  assert.equal(offered.status, 200, JSON.stringify(offered.json));
  assert.equal(offered.json.priceUgx, 60_000);

  const detail1 = await call(`/jobs/${jobId}`, { token: cust });
  assert.equal(detail1.status, 200);
  const offer = detail1.json.offers[0];
  assert.equal(offer.priceUgx, 60_000);
  assert.equal(offer.quoteBreakdown.items.length, 2);
  assert.equal(offer.quoteBreakdown.warrantyDays, 14);

  // Customer phone number in Q&A is blocked (422)
  const phoneBlocked = await call(`/jobs/${jobId}/offers/${offer.id}/questions`, {
    token: cust,
    body: { body: "Call me on 0772 123 456 before coming" },
  });
  assert.equal(phoneBlocked.status, 422);
  assert.equal(phoneBlocked.json.error, "contact_hidden");

  // Clean customer question succeeds
  const q1 = await call(`/jobs/${jobId}/offers/${offer.id}/questions`, {
    token: cust,
    body: { body: "Does the 14-day warranty cover leaking joints?" },
  });
  assert.equal(q1.status, 201, JSON.stringify(q1.json));
  assert.equal(q1.json.question.senderKind, "customer");

  // Provider phone number in reply is also blocked (422)
  const proPhoneBlocked = await call(`/provider/jobs/${jobId}/offer/questions`, {
    token: pro.token,
    body: { body: "WhatsApp me +256701987654" },
  });
  assert.equal(proPhoneBlocked.status, 422);
  assert.equal(proPhoneBlocked.json.error, "contact_hidden");

  // Clean provider reply succeeds
  const q2 = await call(`/provider/jobs/${jobId}/offer/questions`, {
    token: pro.token,
    body: { body: "Yes, any joint leak within 14 days is fixed free." },
  });
  assert.equal(q2.status, 201, JSON.stringify(q2.json));
  assert.equal(q2.json.question.senderKind, "provider");

  const detail2 = await call(`/jobs/${jobId}`, { token: cust });
  assert.equal(detail2.json.offers[0].questions.length, 2);
  assert.equal(detail2.json.offers[0].questions[0].senderKind, "customer");
  assert.equal(detail2.json.offers[0].questions[1].senderKind, "provider");
});

test("enrichment: on-site v2 scope revisions (decline + approve) and completion report", async () => {
  const { call, mkUser, mkProvider, wallet, postFix } = await setup();
  const cust = await mkUser("rev_cust", { wallet: 200_000 });
  const pro = await mkProvider("rev_pro", ["wsv_fix_plumbing"]);

  const posted = await postFix(cust, "rev-job-1");
  const jobId = posted.json.job.id as string;

  await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: 50_000, etaMinutes: 20 } });
  const offer = (await call(`/jobs/${jobId}`, { token: cust })).json.offers[0];
  const sel = await call(`/jobs/${jobId}/offers/${offer.id}/select`, {
    token: cust,
    body: { priceUgx: offer.priceUgx, version: offer.version },
  });
  assert.equal(sel.status, 200);
  const finishCode = String(sel.json.job.finishCode);
  assert.equal(await wallet("rev_cust"), 150_000);

  // Cannot propose v2 before job is in_progress
  const tooEarly = await call(`/provider/jobs/${jobId}/revisions`, {
    token: pro.token,
    body: { reason: "Rusted valve found", items: [{ label: "Angle valve", kind: "parts", qty: 1, unitUgx: 25_000 }] },
  });
  assert.equal(tooEarly.status, 409);

  await call(`/provider/jobs/${jobId}/start`, { token: pro.token, body: {} });

  // Propose v2
  const rev2 = await call(`/provider/jobs/${jobId}/revisions`, {
    token: pro.token,
    body: {
      reason: "Found corroded shut-off valve under sink",
      items: [
        { label: "Brass angle valve", kind: "parts", qty: 1, unitUgx: 25_000 },
        { label: "Valve fitting labour", kind: "labour", qty: 1, unitUgx: 15_000 },
      ],
    },
  });
  assert.equal(rev2.status, 201, JSON.stringify(rev2.json));
  assert.equal(rev2.json.revision.version, 2);
  assert.equal(rev2.json.revision.extraUgx, 40_000);

  // Cannot propose another while v2 is pending
  const dupRev = await call(`/provider/jobs/${jobId}/revisions`, {
    token: pro.token,
    body: { reason: "Another extra", items: [{ label: "Tape", kind: "parts", qty: 1, unitUgx: 5_000 }] },
  });
  assert.equal(dupRev.status, 409);
  assert.equal(dupRev.json.error, "revision_pending");

  // Customer declines v2 — wallet and v1 price unchanged
  const dec = await call(`/jobs/${jobId}/revisions/${rev2.json.revision.id}/decide`, {
    token: cust,
    body: { decision: "decline" },
  });
  assert.equal(dec.status, 200);
  assert.equal(await wallet("rev_cust"), 150_000);
  assert.equal(dec.json.job.priceUgx, 50_000);

  // Provider proposes smaller v3 and customer approves
  const rev3 = await call(`/provider/jobs/${jobId}/revisions`, {
    token: pro.token,
    body: {
      reason: "Replace only the leaking washer & flexible pipe",
      items: [{ label: "Braided flex hose", kind: "parts", qty: 1, unitUgx: 20_000 }],
    },
  });
  assert.equal(rev3.status, 201);
  assert.equal(rev3.json.revision.version, 3);

  const app3 = await call(`/jobs/${jobId}/revisions/${rev3.json.revision.id}/decide`, {
    token: cust,
    body: { decision: "approve" },
  });
  assert.equal(app3.status, 200, JSON.stringify(app3.json));
  assert.equal(await wallet("rev_cust"), 130_000);
  assert.equal(app3.json.job.priceUgx, 70_000);
  assert.equal(app3.json.job.heldUgx, 70_000);
  assert.equal(app3.json.job.revisions.length, 2);
  assert.equal(app3.json.job.revisions[0].status, "declined");
  assert.equal(app3.json.job.revisions[1].status, "approved");

  // Provider completes with structured completion report
  const done = await call(`/provider/jobs/${jobId}/complete`, {
    token: pro.token,
    body: {
      code: finishCode,
      checklist: ["Pressure-tested for 5 mins", "Area wiped clean"],
      partsNote: "Fitted 1x 1/2-inch braided flex hose",
    },
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.job.status, "completed");
  assert.deepEqual(done.json.job.completionReport.checklist, ["Pressure-tested for 5 mins", "Area wiped clean"]);
  assert.equal(done.json.job.completionReport.partsNote, "Fitted 1x 1/2-inch braided flex hose");
});

test("enrichment: provider saved-job bookmarks and customer care reminders", async () => {
  const { call, mkUser, mkProvider, postFix } = await setup();
  const cust = await mkUser("save_cust", { wallet: 100_000 });
  const pro = await mkProvider("save_pro", ["wsv_fix_plumbing"]);

  const posted = await postFix(cust, "save-job-1");
  const jobId = posted.json.job.id as string;

  // Save job
  const s1 = await call(`/provider/jobs/${jobId}/save`, { token: pro.token, body: {} });
  assert.equal(s1.status, 200);
  assert.equal(s1.json.saved, true);

  const savedList = await call("/provider/jobs/saved", { token: pro.token });
  assert.equal(savedList.status, 200);
  assert.equal(savedList.json.jobs.length, 1);
  assert.equal(savedList.json.jobs[0].id, jobId);
  assert.equal(savedList.json.jobs[0].savedByMe, true);

  // Toggle off
  const s2 = await call(`/provider/jobs/${jobId}/save`, { token: pro.token, body: {} });
  assert.equal(s2.status, 200);
  assert.equal(s2.json.saved, false);
  const savedAfter = await call("/provider/jobs/saved", { token: pro.token });
  assert.equal(savedAfter.json.jobs.length, 0);

  // Periodic care reminders lifecycle
  const created = await call("/care-reminders", {
    token: cust,
    body: {
      serviceType: "fix",
      tradeId: "ac-cooling",
      title: "AC filter & coil service",
      area: "Ntinda",
      cadenceDays: 90,
      prefill: { units: 2 },
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const remId = created.json.reminder.id as string;
  const firstDue = created.json.reminder.nextDueAt as string;

  const listed = await call("/care-reminders", { token: cust });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.reminders.length, 1);

  const skipped = await call(`/care-reminders/${remId}/skip`, { token: cust, body: {} });
  assert.equal(skipped.status, 200);
  assert.ok(skipped.json.reminder.nextDueAt > firstDue, "skip should advance nextDueAt");

  const paused = await call(`/care-reminders/${remId}/pause`, { token: cust, body: {} });
  assert.equal(paused.status, 200);
  assert.equal(paused.json.reminder.status, "paused");

  const resumed = await call(`/care-reminders/${remId}/resume`, { token: cust, body: {} });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.json.reminder.status, "active");

  const cancelled = await call(`/care-reminders/${remId}/cancel`, { token: cust, body: {} });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.reminder.status, "cancelled");

  const afterCancel = await call("/care-reminders", { token: cust });
  assert.equal(afterCancel.json.reminders.length, 0);
});

test("enrichment: pre-migration safety when 0187 has not been applied yet", async () => {
  const { call, mkUser, mkProvider, postFix } = await setup({ skip0187: true });
  const cust = await mkUser("premig_cust", { wallet: 200_000 });
  const pro = await mkProvider("premig_pro", ["wsv_fix_plumbing"]);

  // Existing Fix hot path still works without migration 0187
  const posted = await postFix(cust, "premig-job-1");
  assert.equal(posted.status, 201, JSON.stringify(posted.json));
  const jobId = posted.json.job.id as string;

  const offered = await call(`/provider/jobs/${jobId}/offer`, {
    token: pro.token,
    body: { priceUgx: 45_000, etaMinutes: 20 },
  });
  assert.equal(offered.status, 200, JSON.stringify(offered.json));

  const detail = await call(`/jobs/${jobId}`, { token: cust });
  assert.equal(detail.status, 200);
  const offerId = detail.json.offers[0].id as string;

  // New write endpoints fail cleanly with 503 work_upgrade_pending
  const boostRes = await call(`/jobs/${jobId}/boost`, { token: cust, body: { tier: "priority" } });
  assert.equal(boostRes.status, 503);
  assert.equal(boostRes.json.error, "work_upgrade_pending");

  const qaRes = await call(`/jobs/${jobId}/offers/${offerId}/questions`, { token: cust, body: { body: "Any warranty?" } });
  assert.equal(qaRes.status, 503);
  assert.equal(qaRes.json.error, "work_upgrade_pending");

  const saveRes = await call(`/provider/jobs/${jobId}/save`, { token: pro.token, body: {} });
  assert.equal(saveRes.status, 503);
  assert.equal(saveRes.json.error, "work_upgrade_pending");

  const remCreate = await call("/care-reminders", {
    token: cust,
    body: { serviceType: "clean", title: "Tank wash", cadenceDays: 180 },
  });
  assert.equal(remCreate.status, 503);
  assert.equal(remCreate.json.error, "work_upgrade_pending");

  // Without bookmarks, Saved & offered preserves the sent offer without exposing new leads.
  const unrelated = await postFix(cust, "premig-job-no-offer");
  assert.equal(unrelated.status, 201, JSON.stringify(unrelated.json));
  const savedList = await call("/provider/jobs/saved", { token: pro.token });
  assert.equal(savedList.status, 200);
  assert.equal(savedList.json.jobs.length, 1);
  assert.equal(savedList.json.jobs[0].id, jobId);
  assert.equal(savedList.json.jobs[0].savedByMe, false);
  assert.equal(savedList.json.jobs[0].myOffer?.status, "pending");

  const remList = await call("/care-reminders", { token: cust });
  assert.equal(remList.status, 200);
  assert.deepEqual(remList.json.reminders, []);
});

test("Fix rejects an unreviewed or changed upfront breakdown before posting or charging", async () => {
  const w = await setup();
  const token = await w.mkUser("fix-review-customer", { wallet: 200_000 });
  await activatePersonalWallet("fix-review-customer");
  const config = await w.call("/fix/config", { token });
  const trade = (config.json.trades as Json[]).find((item) => item.id === "plumbing")!;
  const answers = Object.fromEntries((trade.questions as Json[]).map((question) => [question.id, question.chips[0].id]));
  const body = {
    tradeId: trade.id, answers, address: "Practice address", ...KAMPALA, timeBand: "asap",
    calloutGuarantee: true, urgentBonusUgx: 10_000, boostTier: "priority", idempotencyKey: "fix-upfront-review",
  };
  const post = (expectedUpfront?: object) => w.call("/fix/jobs", { token, body: { ...body, expectedUpfront } });
  const withoutReview = await post();
  assert.equal(withoutReview.status, 409);
  assert.equal(withoutReview.json.error, "fix_upfront_changed");
  const original = withoutReview.json.upfront;
  assert.ok(original.inspectionUgx > 0);
  assert.equal(original.expressUgx, 10_000);
  assert.equal(original.spotlightUgx, 5_000);

  // Move value between the visible fee and held money: an unchanged total still requires review.
  const cfg = await getWorkSettings();
  await setWorkSettings({ ...cfg, boostPriorityFeeUgx: 9_000,
    fixTrades: cfg.fixTrades.map((item) => item.id === trade.id ? { ...item, calloutDefaultUgx: original.inspectionUgx - 4_000 } : item),
  });
  const stale = await post(original);
  assert.equal(stale.status, 409);
  const revised = stale.json.upfront;
  assert.equal(revised.spotlightUgx, 9_000);
  assert.equal(revised.inspectionUgx, original.inspectionUgx - 4_000);
  assert.equal(await w.wallet("fix-review-customer"), 200_000);
  assert.equal((await w.call("/jobs", { token })).json.jobs.length, 0);

  const ok = await post(revised);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.job.heldUgx, revised.inspectionUgx + revised.expressUgx);
  assert.equal(await w.wallet("fix-review-customer"), 200_000 - revised.inspectionUgx - revised.expressUgx - revised.spotlightUgx);
  const replay = await post(original);
  assert.equal(replay.status, 200);
  assert.equal(replay.json.job.id, ok.json.job.id);
  assert.equal(await w.wallet("fix-review-customer"), 200_000 - revised.inspectionUgx - revised.expressUgx - revised.spotlightUgx);
});
