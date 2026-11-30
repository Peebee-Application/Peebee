import assert from "node:assert/strict";
import test from "node:test";
import { isPracticeMode, startPracticeMode } from "@peebee/shared";
import { createCustomerFetch, retireLegacyCustomerPractice } from "./live-session";

function installStorage() {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, location: { origin: "https://customer.test" } } });
}

test("a signed-out customer never uses practice data, including on the login screen", async () => {
  installStorage();
  startPracticeMode("customer");
  assert.equal(isPracticeMode(), true);
  const calls: string[] = [];
  const real = (async (input: RequestInfo | URL) => {
    calls.push(new URL(String(input), "https://customer.test").pathname);
    return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const fetchImpl = createCustomerFetch(() => null, real);
  await fetchImpl("https://customer.test/v1/auth/login", { method: "POST", body: "{}" });
  await fetchImpl("https://customer.test/v1/auth/google", { method: "POST", body: "{}" });
  await fetchImpl("https://customer.test/v1/marketplace/stores");
  assert.deepEqual(calls, ["/v1/auth/login", "/v1/auth/google", "/v1/marketplace/stores"]);
});

test("legacy practice flags cannot redirect the normal Customer app to a simulator", async () => {
  installStorage();
  startPracticeMode("customer");
  const calls: string[] = [];
  const real = (async (input: RequestInfo | URL) => {
    calls.push(`${(new URL(String(input), "https://customer.test")).pathname}`);
    return new Response(JSON.stringify({ real: true }), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const fetchImpl = createCustomerFetch(() => "live-token", real);
  assert.equal(((await (await fetchImpl("https://customer.test/v1/auth/login", { method: "POST", body: "{}" })).json()) as { real: boolean }).real, true);
  assert.equal(((await (await fetchImpl("https://customer.test/v1/auth/logout", { method: "POST" })).json()) as { real: boolean }).real, true);
  await fetchImpl("https://customer.test/v1/auth/password/change", { method: "POST", body: "{}" });
  assert.deepEqual(calls, ["/v1/auth/login", "/v1/auth/logout", "/v1/auth/password/change"]);
});

test("retiring a shared-world Customer session restores its saved live identity locally", () => {
  installStorage();
  window.localStorage.setItem("peebee_practice_mode", "1");
  window.localStorage.setItem("peebee_customer_token", "old-demo-token");
  window.localStorage.setItem("peebee_customer_user", '{"id":"demo-person"}');
  window.localStorage.setItem("peebee_practice_server", JSON.stringify({ role: "customer", backup: { peebee_customer_token: "saved-live-token", peebee_customer_user: '{"id":"real-person"}' } }));
  retireLegacyCustomerPractice();
  assert.equal(window.localStorage.getItem("peebee_customer_token"), "saved-live-token");
  assert.equal(window.localStorage.getItem("peebee_customer_user"), '{"id":"real-person"}');
  assert.equal(window.localStorage.getItem("peebee_practice_server"), null);
  assert.equal(isPracticeMode(), false);
  retireLegacyCustomerPractice();
  assert.equal(window.localStorage.getItem("peebee_customer_token"), "saved-live-token");
});
