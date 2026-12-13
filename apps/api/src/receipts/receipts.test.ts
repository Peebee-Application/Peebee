import assert from "node:assert/strict";
import test from "node:test";
import { freshDatabase } from "../test-support/db.js";
import { setHtmlEmailSenderForTests } from "../lib/email-gateway.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { DEFAULT_RECEIPT_CONFIG, normalizeReceiptConfig, receiptStatusOn, saveReceiptConfig } from "./config.js";
import { flushReceipts, loadReceiptRecord, orderModuleLabel, RECEIPT_SOURCE_TYPES, receiptFor, scheduleReceipt, sweepReceipts } from "./dispatcher.js";
import { formatEat, formatUgx, RECEIPT_STATUSES, renderReceipt } from "./template.js";
import { settleCustomerTopup } from "../wallet/topup-settle.js";

type Sent = { to: string; subject: string; html: string; text: string };

async function setup() {
  const client = await freshDatabase();
  invalidateSettingsCache();
  const sent: Sent[] = [];
  setHtmlEmailSenderForTests(async (to, subject, html, text) => { sent.push({ to, subject, html, text }); });
  await client.execute("INSERT INTO users (id, phone, email, name, password_hash, role, status) VALUES ('cust', '+256700000001', 'jane@example.com', 'Jane Doe', 'h', 'customer', 'active')");
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role, status) VALUES ('noemail', '+256700000002', 'No Mail', 'h', 'customer', 'active')");
  return { client, sent };
}

async function addTopup(client: Awaited<ReturnType<typeof freshDatabase>>, id: string, status: string, minutesAgo = 10, user = "cust", environment = "live") {
  await client.execute({
    sql: `INSERT INTO wallet_topups (id, user_id, amount, provider, provider_ref, status, environment, created_at, updated_at)
          VALUES (?, ?, 25000, 'flutterwave', ?, ?, ?, datetime('now', ?), datetime('now', ?))`,
    args: [id, user, id, status, environment, `-${minutesAgo} minutes`, `-${minutesAgo} minutes`],
  });
}

test.afterEach(() => { setHtmlEmailSenderForTests(null); });

test("template renders every status with Peebee branding, UGX amounts and EAT time", () => {
  assert.equal(formatUgx(1234567), "UGX 1,234,567");
  assert.equal(formatUgx(999.6), "UGX 1,000");
  assert.equal(formatEat("2026-12-13 09:05:00"), "13 Dec 2026, 12:05 PM EAT");
  for (const status of RECEIPT_STATUSES) {
    const r = renderReceipt({ status, amount: 45500, reference: "ORD-1", module: "Shopping", at: "2026-12-13 09:05:00", method: "MTN Mobile Money", lines: [{ label: "Includes delivery fee", amount: 5000 }], customerName: "Jane <b>Doe</b>" });
    assert.match(r.html, /Peebee/);
    assert.match(r.html, /#C9A227/i, "gold");
    assert.match(r.html, /#0A0A0A/i, "ink");
    assert.match(r.html, /#F7F3EE/i, "cream");
    assert.match(r.html, /UGX 45,500/);
    assert.match(r.html, /UGX 5,000/);
    assert.match(r.html, /ORD-1/);
    assert.match(r.html, /EAT/);
    assert.match(r.html, /MTN Mobile Money/);
    assert.ok(!r.html.includes("<b>Doe"), "names are escaped");
    assert.match(r.text, /UGX 45,500/);
    assert.match(r.subject, /UGX 45,500/);
  }
  assert.match(renderReceipt({ status: "successful", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Successful</);
  assert.match(renderReceipt({ status: "pending", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Pending</);
  assert.match(renderReceipt({ status: "abandoned", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Abandoned</);
  assert.match(renderReceipt({ status: "unsuccessful", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Unsuccessful</);
});

test("order module labels", () => {
  assert.equal(orderModuleLabel({ is_ride: 1, type: "parcel" }), "Ride");
  assert.equal(orderModuleLabel({ restaurant_id: "r1", type: "shopping" }), "Food");
  assert.equal(orderModuleLabel({ laundry_job_id: "j1" }), "Laundry");
  assert.equal(orderModuleLabel({ type: "parcel" }), "Delivery");
  assert.equal(orderModuleLabel({ type: "shopping" }), "Shopping");
});

test("config defaults, clamping and toggle gating", () => {
  const d = normalizeReceiptConfig(null);
  assert.deepEqual(d, DEFAULT_RECEIPT_CONFIG);
  assert.equal(d.pending, false);
  assert.equal(receiptStatusOn(d, "successful"), true);
  assert.equal(receiptStatusOn(d, "pending"), false);
  assert.equal(receiptStatusOn({ ...d, enabled: false }, "successful"), false, "global switch wins");
  for (const s of RECEIPT_STATUSES) assert.equal(receiptStatusOn({ ...d, [s]: false }, s), false);
  const c = normalizeReceiptConfig({ pendingAfterMinutes: 30, abandonAfterMinutes: 10, lookbackHours: 999 });
  assert.equal(c.abandonAfterMinutes, 31);
  assert.equal(c.lookbackHours, 72);
});

test("a successful top-up sends one receipt, never twice", async () => {
  const { client, sent } = await setup();
  await addTopup(client, "t1", "successful");
  assert.equal(await receiptFor("wallet_topup", "t1"), "sent");
  assert.equal(await receiptFor("wallet_topup", "t1"), "duplicate");
  assert.equal((await sweepReceipts()).sent, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "jane@example.com");
  assert.match(sent[0].subject, /Wallet top-up/);
  assert.match(sent[0].html, /UGX 25,000/);
  const log = (await client.execute("SELECT status, outcome FROM transaction_receipts")).rows;
  assert.deepEqual(log.map((r) => [r.status, r.outcome]), [["successful", "sent"]]);
});

test("each status switch and the global switch stop sends", async () => {
  const { client, sent } = await setup();
  await addTopup(client, "ok", "successful");
  await addTopup(client, "bad", "failed");
  await addTopup(client, "slow", "pending", 10);
  await addTopup(client, "gone", "pending", 120);
  await saveReceiptConfig({ enabled: false });
  assert.equal(await receiptFor("wallet_topup", "ok"), "disabled");
  await saveReceiptConfig({ enabled: true, successful: false, unsuccessful: false, pending: false, abandoned: false });
  for (const id of ["ok", "bad", "slow", "gone"]) assert.equal(await receiptFor("wallet_topup", id), "disabled");
  assert.equal(sent.length, 0);
  await saveReceiptConfig({ successful: true, unsuccessful: true, pending: true, abandoned: true });
  assert.equal(await receiptFor("wallet_topup", "ok"), "sent");
  assert.equal(await receiptFor("wallet_topup", "bad"), "sent");
  assert.equal(await receiptFor("wallet_topup", "slow"), "sent");
  assert.equal(await receiptFor("wallet_topup", "gone"), "sent");
  const statuses = (await client.execute("SELECT source_id, status FROM transaction_receipts ORDER BY source_id")).rows.map((r) => `${r.source_id}:${r.status}`);
  assert.deepEqual(statuses, ["bad:unsuccessful", "gone:abandoned", "ok:successful", "slow:pending"]);
  assert.match(sent.find((s) => s.subject.startsWith("Payment unsuccessful"))!.html, /Unsuccessful/);
});

test("a failure after an abandoned receipt is not sent again; sandbox and no-email are skipped", async () => {
  const { client, sent } = await setup();
  await addTopup(client, "a", "pending", 120);
  assert.equal(await receiptFor("wallet_topup", "a"), "sent");
  await client.execute("UPDATE wallet_topups SET status = 'failed' WHERE id = 'a'");
  assert.equal(await receiptFor("wallet_topup", "a"), "superseded");
  await addTopup(client, "sb", "successful", 5, "cust", "sandbox");
  assert.equal(await receiptFor("wallet_topup", "sb"), "sandbox");
  await addTopup(client, "nm", "successful", 5, "noemail");
  assert.equal(await receiptFor("wallet_topup", "nm"), "no_email");
  assert.equal(await receiptFor("wallet_topup", "nm"), "duplicate");
  assert.equal(sent.length, 1);
});

test("a provider error is recorded and never thrown; a missing table sends nothing", async () => {
  const { client } = await setup();
  setHtmlEmailSenderForTests(async () => { throw new Error("resend down"); });
  await addTopup(client, "f", "successful");
  assert.equal(await receiptFor("wallet_topup", "f"), "failed");
  const row = (await client.execute("SELECT outcome, error FROM transaction_receipts WHERE source_id = 'f'")).rows[0];
  assert.equal(row.outcome, "failed");
  assert.match(String(row.error), /resend down/);

  let sends = 0;
  setHtmlEmailSenderForTests(async () => { sends++; });
  await client.execute("DROP TABLE transaction_receipts");
  resetSchemaCache();
  await addTopup(client, "g", "successful");
  assert.equal(await receiptFor("wallet_topup", "g"), "not_ready");
  assert.deepEqual(await sweepReceipts(), { checked: 0, sent: 0, skipped: 0 });
  scheduleReceipt("wallet_topup", "g", "successful");
  await flushReceipts();
  assert.equal(sends, 0);
});

test("the sweep covers order payments and subscriptions", async () => {
  const { client, sent } = await setup();
  await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('l1', 'cust', 'Lunch')");
  await client.execute("INSERT INTO orders (id, list_id, customer_id, stage, type, environment, delivery_fee) VALUES ('o1', 'l1', 'cust', 'Shop', 'shopping', 'live', 3000)");
  await client.execute("INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('p1', 'o1', 'collection', 'wallet', 30000, 'UGX', 'successful')");
  await client.execute("INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('p2', 'o1', 'collection', 'bundle_child', 30000, 'UGX', 'successful')");
  await client.execute("INSERT INTO rider_subscription_payments (id, rider_id, mode, amount, provider, status, period_start, period_end, environment) VALUES ('rs1', 'cust', 'once', 15000, 'mtn', 'failed', '2026-12-01', '2026-12-31', 'live')");
  const result = await sweepReceipts();
  assert.ok(result.sent >= 2, JSON.stringify(result));
  const subjects = sent.map((s) => s.subject);
  assert.ok(subjects.some((s) => /Your Peebee receipt: Shopping, UGX 30,000/.test(s)), subjects.join(" | "));
  assert.ok(subjects.some((s) => /Payment unsuccessful: Rider subscription/.test(s)), subjects.join(" | "));
  assert.equal(subjects.filter((s) => /Shopping/.test(s)).length, 1, "bundle children never get their own receipt");
  assert.match(sent.find((s) => /Shopping/.test(s.subject))!.html, /Peebee wallet/);
  const again = await sweepReceipts();
  assert.equal(again.sent, 0);
});

test("lifecycle hook: settling a wallet top-up emails the receipt", async (t) => {
  const { client, sent } = await setup();
  process.env.FLUTTERWAVE_SECRET_KEY = "FLWSECK-live-test-X";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown) => {
    const url = new URL(String(input));
    if (!url.hostname.includes("flutterwave")) throw new Error("unexpected fetch " + url);
    const reference = url.searchParams.get("tx_ref") ?? "";
    return new Response(JSON.stringify({ status: "success", data: { status: "successful", id: 1, tx_ref: reference, amount: 25000, currency: "UGX" } }), { status: 200 });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = realFetch; delete process.env.FLUTTERWAVE_SECRET_KEY; });
  await setSetting("payments_active_providers", JSON.stringify(["flutterwave"])).catch(() => undefined);
  await addTopup(client, "hook1", "pending", 1);
  const row = (await client.execute("SELECT * FROM wallet_topups WHERE id = 'hook1'")).rows[0] as unknown as Record<string, unknown>;
  assert.equal(await settleCustomerTopup(row), "successful");
  await flushReceipts();
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Your Peebee receipt: Wallet top-up, UGX 25,000/);
});

test("every receipt source query runs against the real schema", async () => {
  await setup();
  assert.ok(RECEIPT_SOURCE_TYPES.length >= 14);
  for (const type of RECEIPT_SOURCE_TYPES) assert.equal(await loadReceiptRecord(type, "missing"), null, type);
});
