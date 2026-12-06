import assert from "node:assert/strict";
import test from "node:test";
import { safeHttpsUrl } from "@peebee/shared";
// @ts-expect-error ESM .mjs helper without declaration file
import { buildSecurityHeaders } from "../../../packages/shared/security-headers.mjs";

test("Audit Wave 4 security and URL hardening", async (t) => {
  await t.test("M5: safeHttpsUrl allows https and localhost dev URLs, rejects javascript:/data:/http:", () => {
    assert.equal(safeHttpsUrl("https://checkout.flutterwave.com/v3/hosted/pay/abc"), "https://checkout.flutterwave.com/v3/hosted/pay/abc");
    assert.equal(safeHttpsUrl("http://localhost:8787/download"), "http://localhost:8787/download");
    assert.equal(safeHttpsUrl("http://127.0.0.1:8787/download"), "http://127.0.0.1:8787/download");
    assert.equal(safeHttpsUrl("javascript:alert(1)"), null);
    assert.equal(safeHttpsUrl("data:text/html,<script>alert(1)</script>"), null);
    assert.equal(safeHttpsUrl("http://evil.example/phish"), null);
    assert.equal(safeHttpsUrl(""), null);
    assert.equal(safeHttpsUrl(null), null);
    assert.equal(safeHttpsUrl(undefined), null);
  });

  await t.test("M6: buildSecurityHeaders pins exact Jitsi host without wildcard *.peebee.online", () => {
    const headers: Array<{ key: string; value: string }> = buildSecurityHeaders({
      apiUrl: "https://api.peebee.online",
      liveMeetings: true,
    });
    const csp = headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    assert.equal(csp.includes("*.peebee.online"), false, "CSP must not trust wildcard *.peebee.online");
    assert.equal(csp.includes("https://meet.peebee.online"), true, "CSP must pin https://meet.peebee.online");
  });
});
