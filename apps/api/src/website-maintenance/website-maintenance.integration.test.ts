import assert from "node:assert/strict";
import test from "node:test";
import { setHtmlEmailSenderForTests } from "../lib/email-gateway.js";
import { resetSchemaCache } from "../lib/schema.js";
import { addAdmin, addUser, anonymous, app, freshDatabase } from "../test-support/db.js";
import { parseMaintenance, sha256Hex } from "./config.js";
import { flushBackOnlineSend, normalizePhone, renderBackOnlineEmail, sendBackOnlineEmails, setNotifySendGapForTests, sweepWebsiteNotify } from "./notify.js";
import { SUBSCRIBE_LIMIT } from "./routes.js";

setNotifySendGapForTests(0);

const subscribe = (body: object, ip = "203.0.113.1") => anonymous("/public/website-maintenance/subscribe", "POST", body, { "cf-connecting-ip": ip });
const status = async () => (await anonymous("/public/website-maintenance")).json() as Promise<{ enabled: boolean; message: string; eta: string | null; bypassHash: string }>;

test("website maintenance: switch, public status, sign-up, dedupe, rate limit and one idempotent 'We're back' email each", async () => {
  const client = await freshDatabase();
  const sent: string[] = [];
  let failFor: string | null = null;
  setHtmlEmailSenderForTests(async (to, subject, html, text) => {
    if (to === failFor) throw new Error("mailbox unavailable");
    assert.match(subject, /We're back/);
    assert.match(html, /peebee\.online/);
    assert.ok(text.length > 0);
    sent.push(to);
  });
  try {
    const { call } = await addAdmin(client);
    const customer = await addUser(client, "cust_wm");

    // Off by default; the public view says nothing else.
    assert.deepEqual(await status(), { enabled: false, message: "", eta: null, bypassHash: "" });
    assert.equal((await subscribe({ email: "early@example.com" })).status, 409, "no sign-ups while the site is open");

    // Only staff with settings.manage can change it.
    const asCustomer = await app.request("/v1/admin/website-maintenance", { method: "PUT", headers: { Authorization: `Bearer ${customer}`, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) });
    assert.equal(asCustomer.status, 403);
    assert.equal((await call("/admin/website-maintenance", "PUT", { enabled: true, eta: "not a date" })).status, 400);

    const on = await call("/admin/website-maintenance", "PUT", { enabled: true, message: "Upgrading the shop", eta: "2026-12-16T09:00:00+03:00" });
    assert.equal(on.status, 200);
    const onBody = await on.json() as { config: { enabled: boolean }; ready: boolean };
    assert.equal(onBody.config.enabled, true);
    assert.equal(onBody.ready, true);
    const live = await status();
    assert.equal(live.enabled, true);
    assert.equal(live.message, "Upgrading the shop");
    assert.equal(live.eta, "2026-12-16T06:00:00.000Z");
    const log = await client.execute("SELECT action, summary FROM admin_activity_log WHERE action = 'website.maintenance.update'");
    assert.equal(log.rows.length, 1);
    assert.equal(log.rows[0].summary, "Turned website maintenance on");

    // Sign-ups: validation, honeypot, phone optional, one row per address.
    assert.equal((await subscribe({ email: "not-an-email" })).status, 400);
    assert.equal((await subscribe({ email: "a@example.com", phone: "call me" })).status, 400);
    const bot = await subscribe({ email: "bot@example.com", website: "https://spam.example" }, "203.0.113.9");
    assert.equal(bot.status, 200, "a bot sees success");
    assert.equal((await subscribe({ email: "Jane@Example.com", phone: "+256 700 123 456" })).status, 200);
    assert.equal((await subscribe({ email: " jane@example.com " }, "203.0.113.2")).status, 200);
    assert.equal((await subscribe({ email: "sam@example.com" }, "203.0.113.2")).status, 200);
    // A no-JavaScript form post comes back to the page with the outcome.
    const form = await app.request("/v1/public/website-maintenance/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "cf-connecting-ip": "203.0.113.3", Referer: "https://www.peebee.online/buy" },
      body: new URLSearchParams({ email: "form@example.com", phone: "", website: "" }).toString(),
    });
    assert.equal(form.status, 303);
    assert.equal(form.headers.get("location"), "https://www.peebee.online/?notify=ok");
    const rows = await client.execute("SELECT email_normalized, phone FROM website_maintenance_subscribers ORDER BY email_normalized");
    assert.deepEqual(rows.rows.map((r) => [r.email_normalized, r.phone]), [["form@example.com", null], ["jane@example.com", "+256700123456"], ["sam@example.com", null]]);

    // Per-IP rate limit.
    for (let i = 0; i < SUBSCRIBE_LIMIT; i++) await subscribe({ email: `flood${i}@example.com` }, "198.51.100.7");
    const limited = await subscribe({ email: "flood-extra@example.com" }, "198.51.100.7");
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    await client.execute("DELETE FROM website_maintenance_subscribers WHERE email_normalized LIKE 'flood%'");

    // Switching off sends one email per waiting address, after the response, and marks each notified.
    failFor = "sam@example.com";
    const off = await call("/admin/website-maintenance", "PUT", { enabled: false, message: "", eta: null });
    assert.equal(off.status, 200);
    await flushBackOnlineSend();
    assert.deepEqual([...sent].sort(), ["Jane@Example.com", "form@example.com"]);
    const sam = await client.execute("SELECT notified_at, attempts, last_error, claim_token FROM website_maintenance_subscribers WHERE email_normalized = 'sam@example.com'");
    assert.equal(sam.rows[0].notified_at, null);
    assert.equal(Number(sam.rows[0].attempts), 1);
    assert.equal(sam.rows[0].claim_token, null);
    assert.equal((await sweepWebsiteNotify()).sent, 0, "a failed address waits before its retry");
    await client.execute("UPDATE website_maintenance_subscribers SET claimed_at = datetime('now', '-10 minutes') WHERE email_normalized = 'sam@example.com'");
    assert.equal((await status()).enabled, false);

    // The sweep retries the failure only; nobody already told is emailed again.
    failFor = null;
    const swept = await sweepWebsiteNotify();
    assert.equal(swept.sent, 1);
    assert.equal(swept.done, true);
    assert.deepEqual([...sent].sort(), ["Jane@Example.com", "form@example.com", "sam@example.com"]);
    assert.equal((await sweepWebsiteNotify()).skipped, "not_pending", "nothing owed once everyone is told");

    // Repeat toggles and retries send nothing new.
    await call("/admin/website-maintenance", "PUT", { enabled: true });
    await call("/admin/website-maintenance", "PUT", { enabled: false });
    await flushBackOnlineSend();
    assert.equal((await sendBackOnlineEmails()).sent, 0);
    assert.equal(sent.length, 3);

    // Signing up again in a later maintenance window is told again, once.
    await call("/admin/website-maintenance", "PUT", { enabled: true });
    assert.equal((await subscribe({ email: "jane@example.com" }, "203.0.113.4")).status, 200);
    // A row another sender is working on right now is left alone.
    await client.execute("UPDATE website_maintenance_subscribers SET notified_at = NULL, claim_token = 'other', claimed_at = datetime('now') WHERE email_normalized = 'sam@example.com'");
    await call("/admin/website-maintenance", "PUT", { enabled: false });
    await flushBackOnlineSend();
    assert.equal(sent.filter((e) => e.toLowerCase() === "jane@example.com").length, 2);
    assert.equal(sent.filter((e) => e === "sam@example.com").length, 1);

    // Admin overview counts.
    const overview = await (await call("/admin/website-maintenance")).json() as { counts: { total: number; notified: number; waiting: number } };
    assert.equal(overview.counts.total, 3);
    assert.equal(overview.counts.notified, 2);
    assert.equal(overview.counts.waiting, 1);
  } finally {
    setHtmlEmailSenderForTests(null);
    client.close();
  }
});

test("website maintenance: owner preview key is stored only as a hash and published only while on", async () => {
  const client = await freshDatabase();
  try {
    const { call } = await addAdmin(client);
    const res = await call("/admin/website-maintenance/preview-key", "POST");
    assert.equal(res.status, 200);
    const { key, link } = await res.json() as { key: string; link: string };
    assert.ok(key.length >= 30);
    assert.ok(link.startsWith("https://peebee.online/?maintenance_preview="));
    const stored = await client.execute("SELECT value FROM settings WHERE key = 'website_maintenance'");
    assert.ok(!String(stored.rows[0].value).includes(key), "the key itself is never stored");
    assert.equal((await status()).bypassHash, "", "not published while the site is open");
    await call("/admin/website-maintenance", "PUT", { enabled: true });
    assert.equal((await status()).bypassHash, await sha256Hex(key));
    const overview = await (await call("/admin/website-maintenance")).json() as { config: Record<string, unknown> };
    assert.equal(overview.config.hasPreviewKey, true);
    assert.equal("bypassHash" in overview.config, false);
  } finally {
    client.close();
  }
});

test("website maintenance: cannot be switched on before its migration is applied", async () => {
  const client = await freshDatabase();
  try {
    await client.execute("DROP TABLE website_maintenance_subscribers");
    resetSchemaCache();
    const { call } = await addAdmin(client);
    const res = await call("/admin/website-maintenance", "PUT", { enabled: true });
    assert.equal(res.status, 409);
    assert.match(((await res.json()) as { message: string }).message, /0195_website_maintenance\.sql/);
    assert.equal((await status()).enabled, false);
  } finally {
    client.close();
  }
});

test("website maintenance: parsing and helpers", () => {
  assert.deepEqual(parseMaintenance("not json"), { enabled: false, message: "", eta: null, bypassHash: "" });
  assert.deepEqual(parseMaintenance(JSON.stringify({ enabled: true, eta: "garbage", bypassHash: "short" })), { enabled: true, message: "", eta: null, bypassHash: "" });
  assert.equal(normalizePhone(""), null);
  assert.equal(normalizePhone("0700 123-456"), "0700123456");
  assert.equal(normalizePhone("hello"), undefined);
  const email = renderBackOnlineEmail();
  assert.match(email.html, /#C9A227/);
  assert.match(email.html, /#F7F3EE/);
});
