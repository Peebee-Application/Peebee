import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "../channels/test-harness.js";
import { getCreditConfig } from "../offers/config.js";
import { setD1Binding } from "../db/client.js";
import { setSetting } from "../lib/settings.js";
import { getPaymentAdapter } from "../payments/service.js";
import { setR2Binding } from "../storage/r2.js";

test("Wallet saves a mock payment before starting, resumes the same attempt, and settles verified outcomes once", async (t) => {
  const { client, mkUser, call } = await setup({ sandbox: false });
  const adapter = getPaymentAdapter("yo")!;
  const restore = { isConfigured: adapter.isConfigured, depositFunds: adapter.depositFunds, withdrawFunds: adapter.withdrawFunds };
  const normalFetch = globalThis.fetch;
  const mockedYoBase = "https://wallet-yo.test/fixture";
  const oldYoBase = process.env.YO_BASE_URL;
  const oldYoUser = process.env.YO_API_USERNAME;
  const oldYoPass = process.env.YO_API_PASSWORD;
  process.env.YO_BASE_URL = mockedYoBase;
  process.env.YO_API_USERNAME = "fixture-user";
  process.env.YO_API_PASSWORD = "fixture-password";
  t.after(() => {
    Object.assign(adapter, restore);
    globalThis.fetch = normalFetch;
    for (const [key, value] of Object.entries({ YO_BASE_URL: oldYoBase, YO_API_USERNAME: oldYoUser, YO_API_PASSWORD: oldYoPass })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    setD1Binding(undefined);
    setR2Binding(undefined);
    client.close();
  });

  await setSetting("payments_active_providers", '["yo"]');
  await setSetting("payments_demo_mode", "0");
  await setSetting("wallet_unverified_cap", "70000");
  const config = await getCreditConfig();
  await setSetting("credit_config", JSON.stringify({
    ...config, enabled: true,
    withdrawal: { ...config.withdrawal, enabled: true, lockDays: 0, minAmount: 1000,
      maxPercentPerRequest: 100, dailyLimit: 100000, keepMinimum: 0, reviewIfWithinDays: 0 },
  }));
  const who = await mkUser("wallet-one");
  const other = await mkUser("wallet-two");
  await client.execute("UPDATE users SET wallet_balance = 50000 WHERE id = 'wallet-one'");
  assert.equal((await call("/personal-wallet/activate", { token: who, method: "POST", body: {} })).status, 200);
  assert.equal((await call("/personal-wallet/activate", { token: other, method: "POST", body: {} })).status, 200);
  const balance = async () => Number((await client.execute("SELECT wallet_balance AS balance FROM users WHERE id = 'wallet-one'")).rows[0]?.balance);
  const post = (route: string, body: Record<string, unknown>) => call(route, { method: "POST", token: who, body });
  const get = (route: string) => call(route, { token: who, method: "GET" });
  const payment = new Map<string, { amount: number; status: string }>();
  let topups = 0;
  let payouts = 0;
  adapter.isConfigured = async () => true;
  adapter.depositFunds = async (input) => {
    topups += 1;
    const saved = (await client.execute({ sql: "SELECT provider, amount FROM wallet_topups WHERE id = ?", args: [input.referenceId] })).rows[0];
    assert.equal(saved.provider, "yo");
    assert.equal(saved.amount, input.amount);
    payment.set(input.referenceId, { amount: input.amount, status: "PENDING" });
    throw new Error("fixture: collection accepted, response unavailable");
  };
  adapter.withdrawFunds = async (input) => {
    payouts += 1;
    const saved = (await client.execute({ sql: "SELECT provider, amount FROM customer_withdrawals WHERE id = ?", args: [input.referenceId] })).rows[0];
    assert.equal(saved.provider, "yo");
    assert.equal(saved.amount, input.amount);
    payment.set(input.referenceId, { amount: input.amount, status: "PENDING" });
    throw new Error("fixture: payout accepted, response unavailable");
  };
  globalThis.fetch = async (url, request) => {
    assert.equal(String(url), mockedYoBase, "only the fixture provider can be reached");
    const ref = String(request?.body).match(/<PrivateTransactionReference>([^<]+)<\/PrivateTransactionReference>/)?.[1];
    const row = ref ? payment.get(ref) : undefined;
    assert.ok(ref && row, "lookup uses the original private merchant reference");
    return new Response(`<Response><TransactionStatus>${row.status}</TransactionStatus><TransactionReference>fixture-${ref}</TransactionReference><Amount>${row.amount}</Amount><CurrencyCode>UGX</CurrencyCode></Response>`);
  };

  const number = "0772000123";
  const topupBody = { amount: 10000, msisdn: number, attemptKey: "fixture-topup-original" };
  const top = await post("/wallet/topup", topupBody);
  assert.equal(top.status, 202, top.text);
  const topupId = String(top.json.topupId);
  const replay = await post("/wallet/topup", topupBody);
  assert.equal(replay.json.topupId, topupId);
  assert.equal(topups, 1);
  const cap = await post("/wallet/topup", { ...topupBody, amount: 11000, attemptKey: "fixture-cap-reservation" });
  assert.equal(cap.json.error, "cap_exceeded");
  assert.equal(topups, 1);
  assert.equal((await call(`/wallet/topups/${topupId}/refresh`, { token: other, method: "GET" })).status, 404);
  payment.set(topupId, { amount: 9999, status: "SUCCEEDED" });
  assert.equal((await get(`/wallet/topups/${topupId}/refresh`)).json.topup.status, "pending");
  assert.equal(await balance(), 50000);
  payment.set(topupId, { amount: 10000, status: "SUCCEEDED" });
  await Promise.all([get(`/wallet/topups/${topupId}/refresh`), get(`/wallet/topups/${topupId}/refresh`)]);
  assert.equal((await get(`/wallet/topups/${topupId}/refresh`)).json.topup.status, "successful");
  assert.equal(await balance(), 60000);
  assert.equal((await post("/wallet/topup", topupBody)).json.topupId, topupId);
  assert.equal(topups, 1);

  const cashBody = { amount: 20000, msisdn: number, attemptKey: "fixture-withdrawal-original" };
  const wd = await post("/wallet/withdraw", cashBody);
  assert.equal(wd.status, 202, wd.text);
  const id = String(wd.json.id);
  assert.equal(await balance(), 40000);
  assert.equal((await post("/wallet/withdraw", cashBody)).json.id, id);
  assert.equal(payouts, 1);
  assert.equal((await get(`/wallet/withdrawals/${id}/refresh`)).json.withdrawal.status, "pending");
  assert.equal(await balance(), 40000, "a timeout is not a refund");
  payment.set(id, { amount: 20000, status: "FAILED" });
  await Promise.all([get(`/wallet/withdrawals/${id}/refresh`), get(`/wallet/withdrawals/${id}/refresh`)]);
  assert.equal((await get(`/wallet/withdrawals/${id}/refresh`)).json.withdrawal.status, "failed");
  assert.equal(await balance(), 60000, "verified failure refunds exactly once");
  assert.equal((await post("/wallet/withdraw", cashBody)).json.id, id);
  assert.equal(payouts, 1);
});
