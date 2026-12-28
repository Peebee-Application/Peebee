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
import app from "../app.js";
import { normalizeAddonsConfig, resolveAddons } from "./addons.js";
import { absoluteUrl } from "./template.js";
import { buildRouteMapUrl, encodePolyline, signedImageUrl, verifyImageSignature } from "./visuals.js";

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
  assert.match(renderReceipt({ status: "abandoned", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Unconfirmed</);
  assert.match(renderReceipt({ status: "unsuccessful", amount: 1, reference: "x", module: "Food", at: new Date() }).html, />Unsuccessful</);
});

test("unconfirmed and unsuccessful receipts never assert that the payer was not charged", () => {
  const input = { amount: 25000, reference: "EXAMPLE", module: "Wallet top-up", at: "2026-12-27 12:00:00" };
  const unconfirmed = renderReceipt({ ...input, status: "abandoned" });
  assert.match(unconfirmed.subject, /Payment not confirmed/);
  for (const body of [unconfirmed.text, unconfirmed.html]) {
    assert.match(body, /Payment confirmation can arrive later/);
    assert.match(body, /Do not pay again while the payment is unresolved/);
    assert.doesNotMatch(body, /have not been charged|no money was taken/i);
  }
  const failed = renderReceipt({ ...input, status: "unsuccessful" });
  for (const body of [failed.text, failed.html]) {
    assert.match(body, /reported unsuccessful/);
    assert.match(body, /Check your payment status and balance/);
    assert.doesNotMatch(body, /have not been charged|no money was taken/i);
  }
  assert.match(renderReceipt({ ...input, status: "successful" }).text, /Your payment went through/);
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

test("a late successful confirmation supersedes an earlier unconfirmed checkout email", async () => {
  const { client, sent } = await setup();
  await addTopup(client, "late", "pending", 120);
  assert.equal(await receiptFor("wallet_topup", "late"), "sent");
  assert.match(sent[0].subject, /Payment not confirmed/);
  assert.match(sent[0].text, /Do not pay again while the payment is unresolved/);
  await client.execute("UPDATE wallet_topups SET status = 'successful', updated_at = datetime('now') WHERE id = 'late'");
  assert.equal(await receiptFor("wallet_topup", "late"), "sent");
  assert.match(sent[1].subject, /Your Peebee receipt/);
  assert.match(sent[1].text, /Your payment went through/);
  assert.equal(await receiptFor("wallet_topup", "late"), "duplicate");
  assert.equal(sent.length, 2);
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


// ---- Visuals and dynamic addons ----

test("route snapshot URLs for Google, Mapbox and MapTiler; none without a key or coordinates", () => {
  const a = { lat: 0.3136, lng: 32.5811 };
  const b = { lat: 0.3476, lng: 32.6177 };
  const g = buildRouteMapUrl("google", "GKEY", a, b)!;
  assert.match(g, /^https:\/\/maps\.googleapis\.com\/maps\/api\/staticmap\?/);
  assert.match(g, /key=GKEY/);
  assert.match(decodeURIComponent(g), /label:A\|0\.31360,32\.58110/);
  assert.match(decodeURIComponent(g), /label:B\|0\.34760,32\.61770/);
  assert.match(decodeURIComponent(g), /path=color:0xC9A227ff\|weight:5/);
  const m = buildRouteMapUrl("mapbox", "pk.MB", a, b)!;
  assert.match(m, /^https:\/\/api\.mapbox\.com\/styles\/v1\/mapbox\/streets-v12\/static\/path-5\+C9A227/);
  assert.match(m, /pin-s-a\+0A0A0A\(32\.58110,0\.31360\)/);
  assert.match(m, /access_token=pk\.MB/);
  assert.match(buildRouteMapUrl("maptiler", "MT", a, b)!, /^https:\/\/api\.maptiler\.com\/maps\/streets-v2\/static\/auto\//);
  assert.equal(buildRouteMapUrl("streetmaps", "x", a, b), null);
  assert.equal(buildRouteMapUrl("google", undefined, a, b), null);
  assert.equal(buildRouteMapUrl("google", "k", { lat: 0, lng: 0 }, b), null);
  assert.equal(encodePolyline([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }]), "_p~iF~ps|U_ulLnnqC_mqNvxq`@");
});

test("image URLs are absolute https, relative paths resolve against peebee.online", () => {
  assert.equal(absoluteUrl("https://cdn.x/a.jpg"), "https://cdn.x/a.jpg");
  assert.equal(absoluteUrl("http://cdn.x/a.jpg"), "https://cdn.x/a.jpg");
  assert.equal(absoluteUrl("//cdn.x/a.jpg"), "https://cdn.x/a.jpg");
  assert.equal(absoluteUrl("/media/a.jpg"), "https://peebee.online/media/a.jpg");
  assert.equal(absoluteUrl("/a.jpg", "https://api.peebee.online/"), "https://api.peebee.online/a.jpg");
  for (const bad of ["", "data:image/png;base64,x", "javascript:alert(1)", "a.jpg", 'https://x/"onerror=', null, 42]) assert.equal(absoluteUrl(bad), null, String(bad));
});

test("template renders hero, line thumbnails, route card and addons in HTML and text", () => {
  const r = renderReceipt({
    status: "successful", amount: 20000, reference: "R1", module: "Food", at: new Date(),
    hero: { url: "/img/rolex.jpg", alt: "Rolex" },
    lines: [{ label: "1 × Rolex", amount: 12000, imageUrl: "https://cdn.x/rolex.jpg" }, { label: "No picture", amount: 1, imageUrl: "nope" }],
    route: { pickup: "Kampala Road", dropoff: "Ntinda", distanceKm: 6.2, mapUrl: null },
    addons: [{ type: "discount", title: "10% off your next order", body: "This week only", promoCode: "PEEBEE10", ctaLabel: "Shop now", ctaUrl: "/shop", imageUrl: "/img/offer.jpg" }],
  });
  assert.match(r.html, /<img src="https:\/\/peebee\.online\/img\/rolex\.jpg" alt="Rolex" width="510" height="220" style="[^"]*border-radius:12px;object-fit:cover;/);
  assert.match(r.html, /<img src="https:\/\/cdn\.x\/rolex\.jpg" alt="1 × Rolex" width="44" height="44"/);
  assert.ok(!r.html.includes('src="nope"'));
  assert.match(r.html, /Pickup<\/span><br>Kampala Road/);
  assert.match(r.html, /6\.2 km/);
  assert.match(r.html, /For you/);
  assert.match(r.html, /PEEBEE10/);
  assert.match(r.html, /href="https:\/\/peebee\.online\/shop"/);
  assert.match(r.text, /Pickup: Kampala Road/);
  assert.match(r.text, /For you\n- 10% off your next order: This week only\n  Code: PEEBEE10\n  Shop now: https:\/\/peebee\.online\/shop/);
  const plain = renderReceipt({ status: "successful", amount: 1, reference: "x", module: "Food", at: new Date() });
  assert.ok(!plain.html.includes("<img"), "no pictures when there are none");
  assert.ok(!plain.html.includes("For you"));
});

test("addon toggles, module and status targeting, smart suggestions and the cap", () => {
  const items = [
    { id: "a", type: "discount", title: "Food 10% off", body: "", promoCode: "food10", ctaLabel: "", ctaUrl: "", imageUrl: "", module: "Food", status: "successful", enabled: true },
    { id: "b", type: "special_offer", title: "Come back", body: "", promoCode: "", ctaLabel: "Finish", ctaUrl: "/", imageUrl: "", module: "all", status: "abandoned", enabled: true },
    { id: "c", type: "upsell", title: "Big basket", body: "", promoCode: "", ctaLabel: "", ctaUrl: "", imageUrl: "", module: "Shopping", status: "all", enabled: true },
    { id: "d", type: "cross_sell", title: "Disabled one", body: "", promoCode: "", ctaLabel: "", ctaUrl: "", imageUrl: "", module: "all", status: "all", enabled: false },
  ];
  const cfg = normalizeAddonsConfig({ enabled: true, smartSuggestions: false, items });
  assert.equal(cfg.items[0].promoCode, "FOOD10");
  assert.deepEqual(resolveAddons(cfg, { module: "Food", status: "successful" }).map((a) => a.title), ["Food 10% off"]);
  assert.deepEqual(resolveAddons(cfg, { module: "Food", status: "abandoned" }).map((a) => a.title), ["Come back"]);
  assert.deepEqual(resolveAddons(cfg, { module: "Shopping", status: "pending" }).map((a) => a.title), ["Big basket"]);
  assert.deepEqual(resolveAddons({ ...cfg, discounts: false }, { module: "Food", status: "successful" }), []);
  assert.deepEqual(resolveAddons({ ...cfg, specialOffers: false }, { module: "Ride", status: "abandoned" }), []);
  assert.deepEqual(resolveAddons({ ...cfg, upsells: false }, { module: "Shopping", status: "successful" }), []);
  assert.deepEqual(resolveAddons({ ...cfg, enabled: false }, { module: "Food", status: "successful" }), [], "master switch");
  const smart = resolveAddons({ ...cfg, smartSuggestions: true }, { module: "Ride", status: "successful" });
  assert.deepEqual(smart.map((a) => a.title), ["Hungry after the trip?"]);
  assert.deepEqual(resolveAddons({ ...cfg, smartSuggestions: true }, { module: "Ride", status: "unsuccessful" }), [], "smart suggestions only on successful receipts");
  assert.equal(resolveAddons({ ...cfg, smartSuggestions: true, maxPerEmail: 1 }, { module: "Food", status: "successful" }).length, 1);
  assert.equal(normalizeAddonsConfig(null).enabled, false, "addons are off by default");
});

async function addOrder(client: Awaited<ReturnType<typeof freshDatabase>>, opts: { id: string; isRide?: number; type?: string; restaurant?: string | null; coords?: boolean }) {
  await client.execute({ sql: "INSERT INTO lists (id, customer_id, title) VALUES (?, 'cust', 'List')", args: ["l_" + opts.id] });
  await client.execute({
    sql: "INSERT INTO orders (id, list_id, customer_id, stage, type, is_ride, restaurant_id, environment, pickup_address, destination_address, pickup_lat, pickup_lng, destination_lat, destination_lng, distance_km) VALUES (?, ?, 'cust', 'Shop', ?, ?, ?, 'live', 'Kampala Road', 'Ntinda', ?, ?, ?, ?, 6.2)",
    args: [opts.id, "l_" + opts.id, opts.type ?? "shopping", opts.isRide ?? 0, opts.restaurant ?? null, opts.coords ? 0.3136 : null, opts.coords ? 32.5811 : null, opts.coords ? 0.3476 : null, opts.coords ? 32.6177 : null],
  });
  await client.execute({ sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES (?, ?, 'collection', 'wallet', 20000, 'UGX', 'successful')", args: ["p_" + opts.id, opts.id] });
}

test("ride receipts carry the route map when a static-map key is set, and a route card otherwise", async (t) => {
  const { client, sent } = await setup();
  await addOrder(client, { id: "ride1", isRide: 1, type: "parcel", coords: true });
  assert.equal(await receiptFor("order_payment", "p_ride1"), "sent");
  assert.ok(!sent[0].html.includes("api.mapbox.com"), "streetmaps has no static images");
  assert.match(sent[0].html, /Pickup<\/span><br>Kampala Road/);
  assert.match(sent[0].html, /Drop-off<\/span><br>Ntinda/);
  process.env.MAPBOX_ACCESS_TOKEN = "pk.test";
  t.after(() => { delete process.env.MAPBOX_ACCESS_TOKEN; });
  await setSetting("maps_active_provider", "mapbox");
  invalidateSettingsCache();
  await addOrder(client, { id: "ride2", isRide: 1, type: "parcel", coords: true });
  assert.equal(await receiptFor("order_payment", "p_ride2"), "sent");
  assert.match(sent[1].html, /<img src="https:\/\/api\.mapbox\.com\/styles\/v1\/mapbox\/streets-v12\/static\/[^"]*access_token=pk\.test" alt="Route from Kampala Road to Ntinda"/);
  await saveReceiptConfig({ routeMap: false });
  await addOrder(client, { id: "ride3", isRide: 1, type: "parcel", coords: true });
  assert.equal(await receiptFor("order_payment", "p_ride3"), "sent");
  assert.ok(!sent[2].html.includes("api.mapbox.com"), "route map switch");
});

test("food and shopping receipts show item pictures; learn and give show their cover", async () => {
  const { client, sent } = await setup();
  await client.execute("PRAGMA foreign_keys = OFF");
  await client.execute("INSERT INTO restaurants (id, owner_id, name, status, cover_key) VALUES ('r1', 'cust', 'Mama Rolex', 'active', 'covers/r1.jpg')");
  await client.execute("INSERT INTO menu_items (id, restaurant_id, name, price, photo_key) VALUES ('mi1', 'r1', 'Rolex', 12000, 'menu/mi1.jpg')");
  await addOrder(client, { id: "food1", restaurant: "r1" });
  await client.execute("INSERT INTO list_items (id, list_id, name, quantity, unit_price, source_menu_item_id) VALUES ('li1', 'l_food1', 'Rolex', 1, 12000, 'mi1')");
  assert.equal(await receiptFor("order_payment", "p_food1"), "sent");
  assert.match(sent[0].subject, /Food/);
  assert.match(sent[0].html, /src="https:\/\/api\.peebee\.online\/v1\/receipt-images\/menu_item\/mi1\/[0-9a-f]{32}" alt="1 × Rolex" width="44"/);
  assert.match(sent[0].html, /alt="Rolex" width="510" height="220"/, "the dish is the main picture");

  await client.execute("INSERT INTO store_products (id, store_id, title, slug, price, image_url) VALUES ('sp1', 'st1', 'Fresh milk', 'fresh-milk', 3500, '/products/milk.jpg')");
  await addOrder(client, { id: "shop1" });
  await client.execute("INSERT INTO list_items (id, list_id, name, quantity, unit_price, source_product_id) VALUES ('li2', 'l_shop1', 'Fresh milk', 2, 3500, 'sp1')");
  assert.equal(await receiptFor("order_payment", "p_shop1"), "sent");
  assert.match(sent[1].html, /src="https:\/\/peebee\.online\/products\/milk\.jpg" alt="2 × Fresh milk"/);
  assert.match(sent[1].html, /UGX 7,000/);

  await client.execute("INSERT INTO edu_courses (id, school_id, class_id, stream, title, cover_key) VALUES ('c1', 's1', 'k1', 'skills', 'Intro to Python', 'covers/c1.jpg')");
  await client.execute("INSERT INTO edu_creator_purchases (id, course_id, publication_id, buyer_id, enrollment_id, beneficiary_type, beneficiary_id, price_ugx, commission_ugx, environment, status, request_id) VALUES ('ep1', 'c1', 'pub1', 'cust', 'en1', 'user', 'cust', 25000, 0, 'live', 'settled', 'rq1')");
  assert.equal(await receiptFor("learn_purchase", "ep1"), "sent");
  assert.match(sent[2].html, /receipt-images\/edu_course\/c1\/[0-9a-f]{32}" alt="Intro to Python" width="510"/);
  assert.match(sent[2].html, /Intro to Python/);

  await client.execute("INSERT INTO causes (id, channel_id, owner_id, slug, title, story, cover_url, goal_ugx, ends_at, status, environment) VALUES ('ca1', 'ch1', 'cust', 'water', 'Clean water', 'Story', '/causes/water.jpg', 1000000, '2027-01-01', 'live', 'live')");
  await client.execute("INSERT INTO donations (id, cause_id, code, donor_id, amount_ugx, method, status, environment) VALUES ('d1', 'ca1', 'DN1', 'cust', 10000, 'wallet', 'successful', 'live')");
  assert.equal(await receiptFor("donation", "d1"), "sent");
  assert.match(sent[3].html, /src="https:\/\/peebee\.online\/causes\/water\.jpg" alt="Clean water"/);

  await saveReceiptConfig({ images: false });
  await addOrder(client, { id: "food2", restaurant: "r1" });
  await client.execute("INSERT INTO list_items (id, list_id, name, quantity, unit_price, source_menu_item_id) VALUES ('li3', 'l_food2', 'Rolex', 1, 12000, 'mi1')");
  assert.equal(await receiptFor("order_payment", "p_food2"), "sent");
  assert.ok(!sent[4].html.includes("<img"), "pictures switch");
});

test("signed receipt images verify, and the public route refuses a bad signature", async () => {
  await setup();
  const url = await signedImageUrl("menu_item", "mi1");
  const sig = url.split("/").pop()!;
  assert.equal(await verifyImageSignature("menu_item", "mi1", sig), true);
  assert.equal(await verifyImageSignature("menu_item", "mi2", sig), false);
  assert.equal(await verifyImageSignature("users", "mi1", sig), false);
  const res = await app.fetch(new Request("https://api.peebee.online/v1/receipt-images/menu_item/mi1/" + "0".repeat(32)), {}, { waitUntil() {}, passThroughOnException() {} } as never);
  assert.equal(res.status, 404);
});

test("dispatched receipts include matching dynamic addons only when switched on", async () => {
  const { client, sent } = await setup();
  await addTopup(client, "ad1", "successful");
  assert.equal(await receiptFor("wallet_topup", "ad1"), "sent");
  assert.ok(!sent[0].html.includes("For you"), "addons are off by default");
  await saveReceiptConfig({ addons: { enabled: true, smartSuggestions: false, items: [
    { id: "x", type: "discount", title: "Top-up bonus", body: "Get 5% extra", promoCode: "BONUS5", ctaLabel: "Top up", ctaUrl: "/wallet", imageUrl: "", module: "Wallet top-up", status: "successful", enabled: true },
    { id: "y", type: "special_offer", title: "Food deal", body: "", promoCode: "", ctaLabel: "", ctaUrl: "", imageUrl: "", module: "Food", status: "all", enabled: true },
  ] } });
  await addTopup(client, "ad2", "successful");
  assert.equal(await receiptFor("wallet_topup", "ad2"), "sent");
  assert.match(sent[1].html, /Top-up bonus/);
  assert.match(sent[1].html, /BONUS5/);
  assert.ok(!sent[1].html.includes("Food deal"), "module targeting");
  assert.match(sent[1].text, /Code: BONUS5/);
});
