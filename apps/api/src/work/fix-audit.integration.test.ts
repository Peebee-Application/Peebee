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
import { payoutReleaseHours, setWorkSettings } from "./settings.js";
import { resetWorkSchemaCache } from "./service.js";
import { splitHeld } from "./service.js";
import { sweepWork } from "./scheduled.js";

process.env.JWT_SECRET = "fix-audit-test-secret";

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
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

type Json = Record<string, any>;
const KAMPALA = { lat: 0.3136, lng: 32.5811 };

async function setup() {
  resetSchemaCache();
  resetWorkSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await setWorkSettings({
    enabled: true, serviceTypes: ["clean", "fix"], pricingModes: ["fixed", "quote"], matchingModes: ["broadcast", "customer_picks"], defaultMatching: "customer_picks",
    providerKinds: ["individual", "company"], commissionPercent: 15, requireApproval: true, offerWindowMinutes: 60, radiusKm: 15, maxNotified: 20, minLeadMinutes: 0,
    maxAdvanceDays: 30, quoteValidHours: 24, maxQuoteUgx: 5_000_000, freeCancelMinutes: 10, lateCancelFeePercent: 20, autoConfirmHours: 24, disputeWindowHours: 48, jobsPerHour: 100,
    fixQuoteWindowMinutes: 20, fixMaxQuotes: 5, fixMinQuoteUgx: 5000, fixFinishCodeRequired: true, fixFinishCodeAttempts: 5, fixFinishCodeLockMinutes: 15,
    fixSelectionDeadlineMinutes: 60, fixNoShowGraceMinutes: 15,
  });
  let n = 0;
  const mkUser = async (id: string, opts: { role?: "customer" | "admin"; wallet?: number } = {}) => {
    n += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, admin_role) VALUES (?, ?, ?, ?, 'x', ?, ?)",
      args: [id, `+25671000${String(n).padStart(4, "0")}`, `User ${id}`, opts.role ?? "customer", opts.wallet ?? 0, opts.role === "admin" ? "super_admin" : null],
    });
    return signToken({ sub: id, role: opts.role ?? "customer" });
  };
  const call = async (path: string, opts: { method?: string; token?: string; body?: unknown } = {}) => {
    const res = await app.request(`/v1/work${path}`, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
  };
  const wallet = async (id: string) => Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM users WHERE id = ?", args: [id] })).rows[0].b);
  const earnings = async (id: string) => Number((await client.execute({ sql: "SELECT COALESCE(SUM(w.balance),0) AS b FROM provider_wallets w JOIN work_providers p ON p.id = w.provider_id WHERE w.provider_type = 'work' AND w.environment = 'live' AND p.user_id = ?", args: [id] })).rows[0].b);
  const admin = await mkUser("audit_admin", { role: "admin" });
  const mkProvider = async (id: string, services: string[]) => {
    const token = await mkUser(id);
    const reg = await call("/provider/register", { token, body: { kind: "individual", displayName: `Provider ${id}`, serviceIds: services } });
    assert.equal(reg.status, 201, JSON.stringify(reg.json));
    await call(`/admin/providers/${reg.json.provider.id}/approve`, { token: admin, body: {} });
    await call("/provider/me", { method: "PUT", token, body: { online: true, ...KAMPALA } });
    return { token, providerId: reg.json.provider.id as string, userId: id };
  };
  const postFix = async (token: string, key: string) => {
    const config = await call("/fix/config", { token });
    const plumbing = (config.json.trades as Json[]).find((t) => t.id === "plumbing");
    if (!plumbing) throw new Error("plumbing trade missing");
    const answers = Object.fromEntries((plumbing.questions as Json[]).map((q) => [q.id, (q.chips as Json[])[0].id]));
    return call("/fix/jobs", { token, body: { tradeId: "plumbing", answers, note: "Drip", address: "Kisaasi", area: "Kisaasi", ...KAMPALA, timeBand: "asap", idempotencyKey: key } });
  };
  return { client, call, mkUser, mkProvider, wallet, earnings, admin, postFix };
}

function moneyParts(rows: { kind: string; amount_ugx: number }[]) {
  const sum = (kind: string) => rows.filter((r) => r.kind === kind).reduce((n, r) => n + Number(r.amount_ugx), 0);
  return { refund: sum("refund"), payout: sum("payout") };
}

test("fix audit: held money splits exactly, including awkward UGX amounts", () => {
  assert.equal(payoutReleaseHours({ autoConfirmHours: 24, disputeWindowHours: 48 }), 48);
  assert.equal(payoutReleaseHours({ autoConfirmHours: 72, disputeWindowHours: 48 }), 72);
  for (const held of [85_000, 33_333, 99_999]) {
    const full = splitHeld(held, 15, 0);
    assert.equal(full.refund + full.commission + full.payout, held);
    const lateFee = Math.round(held * 0.2);
    const late = splitHeld(held, 15, held - lateFee);
    assert.equal(late.refund + late.commission + late.payout, held);
    assert.equal(late.refund, held - lateFee);
  }
});

test("fix audit: finish code accepts the right code, rejects a wrong one, then locks", async () => {
  const { call, mkUser, mkProvider, postFix } = await setup();
  const customer = await mkUser("code_cust", { wallet: 200_000 });
  const pro = await mkProvider("code_pro", ["wsv_fix_plumbing"]);
  const posted = await postFix(customer, "finish-code-key-1");
  const jobId = posted.json.job.id as string;
  assert.equal((await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: 20_000, etaMinutes: 15 } })).status, 200);
  const offer = (await call(`/jobs/${jobId}`, { token: customer })).json.offers[0];
  const chosen = await call(`/jobs/${jobId}/offers/${offer.id}/select`, { token: customer, body: { priceUgx: offer.priceUgx, version: offer.version } });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json));
  const code = String(chosen.json.job.finishCode);
  assert.match(code, /^\d{4}$/);
  assert.equal((await call(`/provider/jobs/${jobId}`, { token: pro.token })).json.job.finishCode, null);
  await call(`/provider/jobs/${jobId}/start`, { token: pro.token, body: {} });
  for (let i = 0; i < 4; i++) {
    const wrong = await call(`/provider/jobs/${jobId}/complete`, { token: pro.token, body: { code: "0000" } });
    assert.equal(wrong.status, 403, JSON.stringify(wrong.json));
    assert.equal(wrong.json.error, "wrong_code");
  }
  const locked = await call(`/provider/jobs/${jobId}/complete`, { token: pro.token, body: { code: "0000" } });
  assert.equal(locked.status, 429, JSON.stringify(locked.json));
  const still = await call(`/provider/jobs/${jobId}/complete`, { token: pro.token, body: { code } });
  assert.equal(still.status, 429, "a right code is refused during the lock");

  const posted2 = await postFix(customer, "finish-code-key-2");
  const job2 = posted2.json.job.id as string;
  assert.equal((await call(`/provider/jobs/${job2}/offer`, { token: pro.token, body: { priceUgx: 20_000 } })).status, 200);
  const offer2 = (await call(`/jobs/${job2}`, { token: customer })).json.offers[0];
  const chosen2 = await call(`/jobs/${job2}/offers/${offer2.id}/select`, { token: customer, body: { priceUgx: 20_000, version: offer2.version } });
  await call(`/provider/jobs/${job2}/start`, { token: pro.token, body: {} });
  const done = await call(`/provider/jobs/${job2}/complete`, { token: pro.token, body: { code: chosen2.json.job.finishCode } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(done.json.job.finishCode, null);
});

test("fix audit: selecting a quote rejects a stale price and returns the new one", async () => {
  const { call, mkUser, mkProvider, postFix, wallet } = await setup();
  const customer = await mkUser("price_cust", { wallet: 200_000 });
  const pro = await mkProvider("price_pro", ["wsv_fix_plumbing"]);
  const jobId = (await postFix(customer, "price-lock-key-1")).json.job.id as string;
  await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: 45_000, etaMinutes: 20 } });
  const first = (await call(`/jobs/${jobId}`, { token: customer })).json.offers[0];
  await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: 50_000, etaMinutes: 20 } });
  const stale = await call(`/jobs/${jobId}/offers/${first.id}/select`, { token: customer, body: { priceUgx: first.priceUgx, version: first.version } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, "quote_changed");
  assert.equal(stale.json.priceUgx, 50_000);
  assert.equal(await wallet("price_cust"), 200_000, "a rejected price holds nothing");
  const fresh = await call(`/jobs/${jobId}/offers/${first.id}/select`, { token: customer, body: { priceUgx: stale.json.priceUgx, version: stale.json.version } });
  assert.equal(fresh.status, 200, JSON.stringify(fresh.json));
  assert.equal(fresh.json.job.heldUgx, 50_000);
  const notices = await call("/provider/notices", { token: pro.token });
  assert.equal(notices.json.notices.length, 1);
  assert.match(String(notices.json.notices[0].title), /picked/i);
});

test("fix audit: quote window with pending quotes waits for the selection deadline, and the sweep is not stuck", async () => {
  const { call, client, mkUser, mkProvider, postFix } = await setup();
  const customer = await mkUser("sweep_cust", { wallet: 100_000 });
  const pro = await mkProvider("sweep_pro", ["wsv_fix_plumbing", "wsv_clean_house_standard"]);
  const pending = (await postFix(customer, "sweep-pending-key")).json.job.id as string;
  await call(`/provider/jobs/${pending}/offer`, { token: pro.token, body: { priceUgx: 12_000 } });
  await client.execute({ sql: "UPDATE work_jobs SET expires_at = datetime('now', '-1 minutes') WHERE id = ?", args: [pending] });
  assert.equal((await sweepWork()).expired, 0, "quotes still inside the selection deadline are not closed");
  assert.equal((await client.execute({ sql: "SELECT status FROM work_jobs WHERE id = ?", args: [pending] })).rows[0].status, "open");

  for (let i = 0; i < 120; i++) {
    const id = `wjob_stuck_${i}`;
    await client.execute({
      sql: `INSERT INTO work_jobs (id, customer_id, service_id, service_type, service_name, pricing_mode, matching_mode, status, address, callout_fee_ugx, held_ugx, price_ugx, environment, expires_at)
            VALUES (?, 'sweep_cust', 'wsv_fix_plumbing', 'fix', 'Plumbing', 'quote', 'customer_picks', 'open', 'x', 0, 0, 0, 'live', datetime('now', '-30 minutes'))`,
      args: [id],
    });
    await client.execute({
      sql: "INSERT INTO work_offers (id, job_id, provider_id, price_ugx, status) VALUES (?, ?, ?, 8000, 'pending')",
      args: [`wof_stuck_${i}`, id, pro.providerId],
    });
  }
  const actionable = "wjob_actionable_clean";
  await client.execute({
    sql: `INSERT INTO work_jobs (id, customer_id, service_id, service_type, service_name, pricing_mode, matching_mode, status, address, held_ugx, price_ugx, environment, expires_at)
          VALUES (?, 'sweep_cust', 'wsv_clean_house_standard', 'clean', 'Clean', 'fixed', 'broadcast', 'open', 'y', 0, 1000, 'live', datetime('now', '-1 minutes'))`,
    args: [actionable],
  });
  const swept = await sweepWork();
  assert.ok(swept.expired >= 1, "an actionable expiry is not blocked by rows the sweep cannot close");
  assert.equal((await client.execute({ sql: "SELECT status FROM work_jobs WHERE id = ?", args: [actionable] })).rows[0].status, "expired");
  assert.equal(Number((await client.execute({ sql: "SELECT COUNT(*) AS n FROM work_jobs WHERE id LIKE 'wjob_stuck_%' AND status = 'open'", args: [] })).rows[0].n), 120);

  await client.execute({ sql: "UPDATE work_jobs SET expires_at = datetime('now', '-3 hours') WHERE id = ?", args: [pending] });
  assert.ok((await sweepWork()).expired >= 1);
  assert.equal((await client.execute({ sql: "SELECT status FROM work_jobs WHERE id = ?", args: [pending] })).rows[0].status, "expired");
  const closed = await call("/provider/notices", { token: pro.token });
  assert.ok((closed.json.notices as Json[]).some((n) => /quote/i.test(String(n.title))));
});

test("fix audit: dispute stays open for the full window, and auto-confirm waits for it", async () => {
  const { call, client, mkUser, mkProvider, postFix } = await setup();
  const customer = await mkUser("disp_cust", { wallet: 200_000 });
  const pro = await mkProvider("disp_pro", ["wsv_fix_plumbing"]);
  const jobId = (await postFix(customer, "dispute-window-key")).json.job.id as string;
  await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: 30_000 } });
  const offer = (await call(`/jobs/${jobId}`, { token: customer })).json.offers[0];
  const chosen = await call(`/jobs/${jobId}/offers/${offer.id}/select`, { token: customer, body: { priceUgx: 30_000, version: offer.version } });
  await call(`/provider/jobs/${jobId}/start`, { token: pro.token, body: {} });
  await call(`/provider/jobs/${jobId}/complete`, { token: pro.token, body: { code: chosen.json.job.finishCode } });
  const confirmBy = String((await client.execute({ sql: "SELECT confirm_by FROM work_jobs WHERE id = ?", args: [jobId] })).rows[0].confirm_by);
  const hoursOut = (new Date(`${confirmBy.replace(" ", "T")}Z`).getTime() - Date.now()) / 3_600_000;
  assert.ok(hoursOut > 47 && hoursOut < 49, `confirm_by should be about 48h out, was ${hoursOut}`);

  await client.execute({ sql: "UPDATE work_jobs SET completed_at = datetime('now', '-30 hours'), confirm_by = datetime('now', '+18 hours') WHERE id = ?", args: [jobId] });
  assert.equal((await call(`/jobs/${jobId}/dispute`, { token: customer, body: { reason: "The leak is still there" } })).status, 200);
  await client.execute({ sql: "UPDATE work_jobs SET status = 'completed', dispute_reason = NULL WHERE id = ?", args: [jobId] });
  assert.equal((await sweepWork()).autoConfirmed, 0, "30h is inside the 48h dispute window, so payout waits");

  await client.execute({ sql: "UPDATE work_jobs SET completed_at = datetime('now', '-50 hours'), confirm_by = datetime('now', '-1 hours') WHERE id = ?", args: [jobId] });
  assert.equal((await call(`/jobs/${jobId}/dispute`, { token: customer, body: { reason: "Too late now please" } })).status, 409);
  assert.equal((await sweepWork()).autoConfirmed, 1);
});

test("fix audit: late cancel and no-show money add up, and a no-show is free with a strike", async () => {
  const { call, client, mkUser, mkProvider, wallet, postFix } = await setup();
  const amounts = [85_000, 33_333, 99_999];
  const customer = await mkUser("money_cust", { wallet: 500_000 });
  const pro = await mkProvider("money_pro", ["wsv_fix_plumbing"]);
  for (const [index, amount] of amounts.entries()) {
    const jobId = (await postFix(customer, `money-key-${index}-abcd`)).json.job.id as string;
    await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: amount, etaMinutes: 20 } });
    const offer = (await call(`/jobs/${jobId}`, { token: customer })).json.offers[0];
    assert.equal((await call(`/jobs/${jobId}/offers/${offer.id}/select`, { token: customer, body: { priceUgx: amount, version: offer.version } })).status, 200);
    await client.execute({ sql: "UPDATE work_jobs SET booked_at = datetime('now', '-2 hours'), assigned_at = datetime('now', '-2 hours') WHERE id = ?", args: [jobId] });
    if (index === 0) {
      const before = await wallet("money_cust");
      assert.equal((await call(`/jobs/${jobId}/cancel`, { token: customer, body: { reason: "They never arrived" } })).status, 200);
      assert.equal(await wallet("money_cust"), before + amount, "a no-show returns the whole hold");
      assert.equal(Number((await client.execute({ sql: "SELECT COUNT(*) AS n FROM work_strikes WHERE job_id = ?", args: [jobId] })).rows[0].n), 1);
    } else {
      await client.execute({ sql: "INSERT INTO work_events (id, job_id, actor_kind, action) VALUES (?, ?, 'provider', 'arrived')", args: [`wev_arr_${index}`, jobId] });
      const before = await wallet("money_cust");
      assert.equal((await call(`/jobs/${jobId}/cancel`, { token: customer, body: { reason: "Changed my mind late" } })).status, 200);
      const rows = (await client.execute({ sql: "SELECT kind, amount_ugx FROM work_money WHERE job_id = ? AND kind IN ('refund', 'payout')", args: [jobId] })).rows as unknown as { kind: string; amount_ugx: number }[];
      const parts = moneyParts(rows);
      const commission = Number((await client.execute({ sql: "SELECT amount_ugx AS n FROM work_commission_ledger WHERE job_id = ? AND kind = 'late_cancel'", args: [jobId] })).rows[0].n);
      assert.equal(parts.refund + commission + parts.payout, amount, `${amount} must add up`);
      assert.equal(await wallet("money_cust") - before, parts.refund);
    }
  }
});

test("fix audit: commission ledger is written once on settle", async () => {
  const { call, client, mkUser, mkProvider, earnings, postFix } = await setup();
  const customer = await mkUser("led_cust", { wallet: 200_000 });
  const pro = await mkProvider("led_pro", ["wsv_fix_plumbing"]);
  const amount = 99_999;
  const jobId = (await postFix(customer, "ledger-key-123456")).json.job.id as string;
  await call(`/provider/jobs/${jobId}/offer`, { token: pro.token, body: { priceUgx: amount } });
  const offer = (await call(`/jobs/${jobId}`, { token: customer })).json.offers[0];
  const chosen = await call(`/jobs/${jobId}/offers/${offer.id}/select`, { token: customer, body: { priceUgx: amount, version: offer.version } });
  await call(`/provider/jobs/${jobId}/start`, { token: pro.token, body: {} });
  await call(`/provider/jobs/${jobId}/complete`, { token: pro.token, body: { code: chosen.json.job.finishCode } });
  assert.equal((await call(`/jobs/${jobId}/confirm`, { token: customer, body: {} })).status, 200);
  assert.equal((await call(`/jobs/${jobId}/confirm`, { token: customer, body: {} })).status, 409);
  const rows = (await client.execute({ sql: "SELECT amount_ugx FROM work_commission_ledger WHERE job_id = ?", args: [jobId] })).rows;
  assert.equal(rows.length, 1);
  const expected = splitHeld(amount, 15, 0);
  assert.equal(Number(rows[0].amount_ugx), expected.commission);
  assert.equal(await earnings("led_pro"), expected.payout);
  assert.equal(expected.refund + expected.commission + expected.payout, amount);
});

test("fix audit: the quote cap is one atomic insert, and a 1 UGX quote is rejected", async () => {
  const { call, mkUser, mkProvider, postFix } = await setup();
  await setWorkSettings({ fixMaxQuotes: 1, fixMinQuoteUgx: 5000 });
  const customer = await mkUser("cap_cust", { wallet: 50_000 });
  const a = await mkProvider("cap_a", ["wsv_fix_plumbing"]);
  const b = await mkProvider("cap_b", ["wsv_fix_plumbing"]);
  const jobId = (await postFix(customer, "cap-race-key-1234")).json.job.id as string;
  assert.equal((await call(`/provider/jobs/${jobId}/offer`, { token: a.token, body: { priceUgx: 1 } })).status, 400);
  const [first, second] = await Promise.all([
    call(`/provider/jobs/${jobId}/offer`, { token: a.token, body: { priceUgx: 8000 } }),
    call(`/provider/jobs/${jobId}/offer`, { token: b.token, body: { priceUgx: 9000 } }),
  ]);
  assert.equal([first, second].filter((r) => r.status === 200).length, 1);
  assert.equal([first, second].filter((r) => r.status === 409).length, 1);
});

test("fix audit: admin moves approved providers between sandbox and live, and can edit services", async () => {
  const { call, client, mkUser, mkProvider, admin } = await setup();
  const live = await mkProvider("env_live", ["wsv_fix_plumbing"]);
  const other = await mkProvider("env_other", ["wsv_fix_plumbing"]);
  const pendingToken = await mkUser("env_pending");
  const pending = await call("/provider/register", { token: pendingToken, body: { kind: "individual", displayName: "Pending Pro", serviceIds: ["wsv_fix_plumbing"] } });
  assert.equal((await call(`/admin/providers/${pending.json.provider.id}/environment`, { token: admin, body: { environment: "sandbox" } })).status, 409);
  assert.equal((await call(`/admin/providers/${live.providerId}/environment`, { token: admin, body: { environment: "sandbox" } })).status, 200);
  assert.equal((await client.execute({ sql: "SELECT environment FROM work_providers WHERE id = ?", args: [live.providerId] })).rows[0].environment, "sandbox");
  const bulk = await call("/admin/providers/bulk-environment", { token: admin, body: { providerIds: [live.providerId, other.providerId, pending.json.provider.id], environment: "live" } });
  assert.equal(bulk.status, 200, JSON.stringify(bulk.json));
  assert.ok((bulk.json.updated as string[]).includes(live.providerId));
  assert.ok((bulk.json.skipped as Json[]).some((s) => s.id === pending.json.provider.id));
  assert.equal((await client.execute({ sql: "SELECT environment FROM work_providers WHERE id = ?", args: [live.providerId] })).rows[0].environment, "live");
  const list = await call("/admin/providers", { token: admin });
  const row = (list.json.providers as Json[]).find((p) => p.id === live.providerId);
  assert.ok(row);
  assert.equal(row.environment, "live");
  assert.equal(Number((await client.execute({ sql: "SELECT COUNT(*) AS n FROM admin_activity_log WHERE action = 'work.provider.environment'", args: [] })).rows[0].n) >= 2, true);
  assert.equal((await call(`/admin/providers/${live.providerId}/services`, { method: "PUT", token: admin, body: { serviceIds: ["wsv_fix_plumbing", "wsv_fix_mechanic"] } })).status, 200);
  const services = await call("/provider/me", { token: live.token });
  assert.ok((services.json.provider.services as Json[]).some((s) => s.id === "wsv_fix_mechanic"));
});

test("fix audit: an admin trade must be a Fix service, and coverage reports zero live pros", async () => {
  const { call, admin } = await setup();
  const res = await app.request("/v1/admin/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin}` },
    body: JSON.stringify({
      work: {
        fixTrades: [{
          id: "glazing", name: "Glazing", serviceId: "wsv_clean_house_standard", popular: false, enabled: true,
          photoPrompt: "Photo of the glass", voicePrompt: "Describe the glass",
          questions: [
            { id: "q1", prompt: "What broke?", chips: [{ id: "pane", label: "Pane" }, { id: "frame", label: "Frame" }] },
            { id: "q2", prompt: "Where?", chips: [{ id: "in", label: "Inside" }, { id: "out", label: "Outside" }] },
          ],
        }],
      },
    }),
  });
  const bad = { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
  assert.equal(bad.status, 400, JSON.stringify(bad.json));
  assert.equal(bad.json.error, "invalid_trade");
  const coverage = await call("/admin/fix-coverage", { token: admin });
  const mechanic = (coverage.json.trades as Json[]).find((t) => t.id === "mechanic");
  assert.ok(mechanic);
  assert.equal(mechanic.liveProviders, 0);
});

test("fix schedule: config exposes minLeadMinutes/maxAdvanceDays and POST /fix/jobs enforces minLeadMinutes", async () => {
  const { call, mkUser } = await setup();
  await setWorkSettings({ minLeadMinutes: 45, maxAdvanceDays: 7 });
  const customer = await mkUser("sched_cust");

  const cfg = await call("/fix/config", { token: customer });
  assert.equal(cfg.status, 200);
  assert.equal(cfg.json.minLeadMinutes, 45);
  assert.equal(cfg.json.maxAdvanceDays, 7);

  const plumbing = (cfg.json.trades as Json[]).find((t) => t.id === "plumbing")!;
  const answers = Object.fromEntries((plumbing.questions as Json[]).map((q) => [q.id, (q.chips as Json[])[0].id]));
  const base = { tradeId: "plumbing", answers, note: "Pipe leak", address: "Plot 5 Ntinda", area: "Ntinda", ...KAMPALA, timeBand: "afternoon" };

  // 20 minutes ahead violates minLeadMinutes=45
  const tooSoon = await call("/fix/jobs", {
    token: customer,
    body: { ...base, scheduledFor: new Date(Date.now() + 20 * 60_000).toISOString(), scheduledLabel: "Today, soon", idempotencyKey: "sched-soon-1" },
  });
  assert.equal(tooSoon.status, 400, JSON.stringify(tooSoon.json));
  assert.equal(tooSoon.json.error, "too_soon");

  // 10 days ahead violates maxAdvanceDays=7
  const tooFar = await call("/fix/jobs", {
    token: customer,
    body: { ...base, scheduledFor: new Date(Date.now() + 10 * 86_400_000).toISOString(), scheduledLabel: "Next week", idempotencyKey: "sched-far-1" },
  });
  assert.equal(tooFar.status, 400, JSON.stringify(tooFar.json));
  assert.equal(tooFar.json.error, "too_far");

  // 90 minutes ahead is valid
  const ok = await call("/fix/jobs", {
    token: customer,
    body: { ...base, scheduledFor: new Date(Date.now() + 90 * 60_000).toISOString(), scheduledLabel: "Today, 14:00", idempotencyKey: "sched-ok-1" },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
});

test("fix privacy: unpicked pros see area only, picked pro sees full address and pin, other pros never do", async () => {
  const { call, mkUser, mkProvider } = await setup();
  const customer = await mkUser("priv_cust", { wallet: 200_000 });
  const proA = await mkProvider("priv_pro_a", ["wsv_fix_plumbing"]);
  const proB = await mkProvider("priv_pro_b", ["wsv_fix_plumbing"]);

  // Move Pro A slightly away so distanceKm > 0 and fallback ETA is exercised
  await call("/provider/me", { method: "PUT", token: proA.token, body: { online: true, lat: 0.3400, lng: 32.6000 } });

  const cfg = await call("/fix/config", { token: customer });
  const plumbing = (cfg.json.trades as Json[]).find((t) => t.id === "plumbing")!;
  const answers = Object.fromEntries((plumbing.questions as Json[]).map((q) => [q.id, (q.chips as Json[])[0].id]));

  const posted = await call("/fix/jobs", {
    token: customer,
    body: {
      tradeId: "plumbing",
      answers,
      note: "Kitchen tap",
      address: "Plot 42 Secret Lane, Gate B",
      area: "Ntinda",
      placeLabel: "My Villa",
      lat: 0.3512,
      lng: 32.6154,
      timeBand: "asap",
      idempotencyKey: "fix-privacy-key-1",
    },
  });
  assert.equal(posted.status, 201, JSON.stringify(posted.json));
  const jobId = posted.json.job.id as string;

  // Before anyone is picked: open feed & detail redact address, exact pin, and placeLabel
  for (const pro of [proA, proB]) {
    const open = await call("/provider/jobs/open", { token: pro.token });
    assert.equal(open.status, 200);
    const row = (open.json.jobs as Json[]).find((j) => j.id === jobId);
    assert.ok(row, "job visible in open feed");
    assert.equal(row.area, "Ntinda");
    assert.equal(row.address, "");
    assert.equal(row.lat, null);
    assert.equal(row.lng, null);
    assert.equal(row.fix?.placeLabel, "");
    assert.ok(!String(row.details).includes("My Villa"), "details must not leak placeLabel");
    assert.ok(!String(row.details).includes("Secret Lane"), "details must not leak address");
    assert.equal(typeof row.distanceKm, "number");

    const detail = await call(`/provider/jobs/${jobId}`, { token: pro.token });
    assert.equal(detail.status, 200);
    assert.equal(detail.json.job.area, "Ntinda");
    assert.equal(detail.json.job.address, "");
    assert.equal(detail.json.job.lat, null);
    assert.equal(detail.json.job.lng, null);
    assert.equal(detail.json.job.fix?.placeLabel, "");
    assert.equal(detail.json.job.customer, null);
  }

  // Both pros send quotes (Pro A omits etaMinutes so server fallback ETA from distanceKm is verified)
  assert.equal((await call(`/provider/jobs/${jobId}/offer`, { token: proA.token, body: { priceUgx: 35_000 } })).status, 200);
  assert.equal((await call(`/provider/jobs/${jobId}/offer`, { token: proB.token, body: { priceUgx: 40_000, etaMinutes: 25 } })).status, 200);

  const custView = await call(`/jobs/${jobId}`, { token: customer });
  assert.equal(custView.status, 200);
  assert.equal(custView.json.job.address, "Plot 42 Secret Lane, Gate B");
  assert.equal(custView.json.job.lat, 0.3512);
  assert.equal(custView.json.job.lng, 32.6154);
  const offerA = (custView.json.offers as Json[]).find((o) => o.provider.name === "Provider priv_pro_a");
  assert.ok(offerA, "Pro A offer present");
  assert.equal(offerA.priceUgx, 35_000);
  assert.equal(typeof offerA.distanceKm, "number");
  assert.ok(offerA.etaMinutes >= 10, "fallback ETA computed from distance");

  // Customer picks Pro A
  const picked = await call(`/jobs/${jobId}/offers/${offerA.id}/select`, {
    token: customer,
    body: { priceUgx: offerA.priceUgx, version: offerA.version },
  });
  assert.equal(picked.status, 200, JSON.stringify(picked.json));

  // Picked Pro A now sees full address, exact pin, placeLabel, and customer info
  const proADetail = await call(`/provider/jobs/${jobId}`, { token: proA.token });
  assert.equal(proADetail.status, 200);
  assert.equal(proADetail.json.job.address, "Plot 42 Secret Lane, Gate B");
  assert.equal(proADetail.json.job.lat, 0.3512);
  assert.equal(proADetail.json.job.lng, 32.6154);
  assert.equal(proADetail.json.job.fix?.placeLabel, "My Villa");
  assert.ok(proADetail.json.job.customer?.name);

  // Unpicked Pro B can no longer view the job at all (404) and does not see it in their list
  const proBDetail = await call(`/provider/jobs/${jobId}`, { token: proB.token });
  assert.equal(proBDetail.status, 404);
  const proBList = await call("/provider/jobs", { token: proB.token });
  assert.equal((proBList.json.jobs as Json[]).some((j) => j.id === jobId), false);
});

