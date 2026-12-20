import assert from "node:assert/strict";
import test from "node:test";
import { isExempt, loadStatus, maintenanceResponse, renderMaintenancePage, resetMaintenanceMemo, retryAfterSeconds, sha256Hex, type MaintenanceStatus, type StatusDeps } from "./maintenance";

const ON: MaintenanceStatus = { enabled: true, message: "Upgrading <the> shop", eta: "2026-12-16T06:00:00.000Z", bypassHash: "" };

function deps(status: MaintenanceStatus | null | "error", calls = { n: 0 }): StatusDeps {
  return {
    cache: null,
    now: () => Date.now(),
    fetch: (async () => {
      calls.n++;
      if (status === "error") throw new Error("network down");
      if (status === null) return new Response("nope", { status: 500 });
      return new Response(JSON.stringify(status), { headers: { "Content-Type": "application/json" } });
    }) as typeof fetch,
  };
}

async function gate(url: string, status: MaintenanceStatus | null | "error", init: RequestInit = {}) {
  resetMaintenanceMemo();
  return maintenanceResponse(new Request(url, init), {}, undefined, deps(status));
}

test("only the marketing website is gated", () => {
  const gated = ["https://peebee.online/", "https://www.peebee.online/", "https://peebee.online/buy", "https://peebee.online/partners/boda", "https://peebee.online/about?x=1"];
  for (const u of gated) assert.equal(isExempt(new URL(u)), false, u);
  const exempt = [
    "https://stores.peebee.online/", "https://stores.peebee.online/dashboard",
    "https://peebee.online/portal", "https://peebee.online/portal/login",
    "https://peebee.online/site/mama-shop", "https://peebee.online/d/abc123", "https://peebee.online/services/salon",
    "https://peebee.online/_next/static/chunks/main.js", "https://peebee.online/brand/peebee-logo-light.svg",
    "https://peebee.online/sw.js", "https://peebee.online/manifest.webmanifest", "https://peebee.online/robots.txt", "https://peebee.online/favicon.svg",
    "https://peebee.online/?storefront=mama-shop",
    "https://mama-shop.peebee.online/", "https://shop.brand.ug/", "https://peebee.peebeeapp.workers.dev/", "https://abc-peebee.peebeeapp.workers.dev/buy",
    "https://api.peebee.online/v1/settings", "https://app.peebee.online/", "https://admin.peebee.online/",
  ];
  for (const u of exempt) assert.equal(isExempt(new URL(u)), true, u);
  assert.equal(isExempt(new URL("https://peebee.online/sitemap")), false, "a page name that only starts like an exempt prefix is still gated");
  assert.equal(isExempt(new URL("https://peebee.online/dashboard")), false);
});

test("maintenance on: branded 503 that search engines will not cache or index", async () => {
  const res = await gate("https://peebee.online/buy", ON);
  assert.ok(res);
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.ok(Number(res.headers.get("retry-after")) >= 60);
  assert.match(res.headers.get("content-security-policy") ?? "", /form-action https:\/\/api\.peebee\.online/);
  const html = await res.text();
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /Notify me when it's back/);
  assert.match(html, /action="https:\/\/api\.peebee\.online\/v1\/public\/website-maintenance\/subscribe"/);
  assert.match(html, /name="email"[^>]*required/);
  assert.match(html, /name="phone"/);
  assert.match(html, /name="website"/, "honeypot field");
  assert.match(html, /Upgrading &lt;the&gt; shop/, "admin message is escaped");
  assert.match(html, /Expected back by .* EAT/);
  assert.match(html, /--color-cream/);
  assert.match(html, /--color-gold/);
  const head = await gate("https://peebee.online/", ON, { method: "HEAD" });
  assert.equal(head?.status, 503);
  assert.equal(await head?.text(), "");
  const ok = await (await gate("https://peebee.online/?notify=ok", ON))!.text();
  assert.match(ok, /data-tone="ok">Thanks/);
});

test("maintenance off, exempt paths and an unreadable status all serve the normal site", async () => {
  assert.equal(await gate("https://peebee.online/", { ...ON, enabled: false }), null);
  assert.equal(await gate("https://peebee.online/", null), null);
  assert.equal(await gate("https://peebee.online/", "error"), null);
  assert.equal(await gate("https://stores.peebee.online/", ON), null);
  assert.equal(await gate("https://peebee.online/site/mama-shop", ON), null);
});

test("public deletion, privacy and terms help remain reachable during maintenance", async () => {
  for (const path of ["/delete-account", "/delete-account/", "/privacy", "/terms"]) {
    assert.equal(await gate(`https://peebee.online${path}`, ON), null);
  }
  assert.equal((await gate("https://peebee.online/delete-account/private", ON))?.status, 503);
  assert.equal((await gate("https://peebee.online/buy", ON))?.status, 503);
});

test("owner preview link sets a cookie that shows the real site", async () => {
  const key = "owner-preview-key-1234567890abcdef";
  const status = { ...ON, bypassHash: await sha256Hex(key) };
  const redirect = await gate(`https://peebee.online/buy?maintenance_preview=${key}`, status);
  assert.equal(redirect?.status, 302);
  assert.equal(redirect?.headers.get("location"), "https://peebee.online/buy");
  const cookie = redirect?.headers.get("set-cookie") ?? "";
  assert.match(cookie, /pb_maintenance_preview=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.equal(await gate("https://peebee.online/buy", status, { headers: { cookie: `a=b; pb_maintenance_preview=${key}` } }), null);
  assert.equal((await gate("https://peebee.online/buy", status, { headers: { cookie: "pb_maintenance_preview=wrong" } }))?.status, 503);
  assert.equal((await gate("https://peebee.online/?maintenance_preview=wrong", status))?.status, 503);
  // No key set: nobody gets through.
  assert.equal((await gate("https://peebee.online/", ON, { headers: { cookie: "pb_maintenance_preview=" } }))?.status, 503);
});

test("status is fetched at most once per short window per isolate", async () => {
  resetMaintenanceMemo();
  const calls = { n: 0 };
  const d = deps(ON, calls);
  for (let i = 0; i < 5; i++) await loadStatus("https://api.peebee.online", undefined, d);
  assert.equal(calls.n, 1);
});

test("Retry-After follows the stated return time, within bounds", () => {
  const now = Date.parse("2026-12-15T06:00:00Z");
  assert.equal(retryAfterSeconds(null, now), 3600);
  assert.equal(retryAfterSeconds("2026-12-15T07:00:00Z", now), 3600);
  assert.equal(retryAfterSeconds("2026-12-15T06:00:10Z", now), 60);
  assert.equal(retryAfterSeconds("2026-12-20T06:00:00Z", now), 86400);
  assert.equal(retryAfterSeconds("2026-12-14T06:00:00Z", now), 3600);
});

test("rendered email check accepts addresses containing the letter s", () => {
  const html = renderMaintenancePage({ status: { enabled: true, message: "", eta: null, bypassHash: "" } as MaintenanceStatus, api: "https://api.example", nonce: "n" });
  const src = html.match(/if \(!(\/\^.*\$\/)\.test\(data\.email/)?.[1];
  assert.ok(src, "email check present");
  const re = new Function(`return ${src}`)() as RegExp;
  assert.ok(re.test("xristoinno@gmail.com"));
  assert.ok(re.test("sales@shop.co.ug"));
  assert.ok(!re.test("not an email"));
  assert.ok(!re.test("a@b"));
});
