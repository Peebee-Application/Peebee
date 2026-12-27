import assert from "node:assert/strict";
import test from "node:test";
import { createSpacesSimulation } from "./spaces";
import { homeLeaseEstimate } from "../home-lease-estimate";

function fixture() {
  const simulate = createSpacesSimulation();
  return async function call(path: string, method = "GET", body: Record<string, unknown> = {}) {
    const res = simulate(new URL("/v1/spaces" + path, "https://practice.invalid"), method, body);
    assert.ok(res);
    return { status: res.status, data: await res.json() };
  };
}

test("Spaces Practice uses Uganda wall-clock calendar months and first rent plus deposit", async () => {
  const call = fixture();
  const input = { space: "sp_home_bugolobi", kind: "booking", start: "2035-06-15T10:00", units: 3, requestKey: "fictional-demo-request" };
  assert.equal((await call("/bookings", "POST", { ...input, units: 1 })).status, 400);
  const created = await call("/bookings", "POST", input);
  const retry = await call("/bookings", "POST", input);
  assert.equal(retry.data.id, created.data.id);
  assert.equal((await call("/bookings", "POST", { ...input, units: 4 })).status, 409);
  const records = (await call("/bookings")).data.filter((row: { id: string }) => row.id === created.data.id);
  assert.equal(records.length, 1);
  const row = records[0];
  assert.equal(row.status, "requested");
  assert.equal(row.starts, Date.parse("2035-06-15T07:00:00Z"));
  assert.equal(row.ends, Date.parse("2035-09-15T07:00:00Z"));
  assert.equal(row.detail.period_rate, "1850000");
  assert.equal(row.detail.deposit, "1850000");
  assert.equal(row.detail.total, "3700000");
  assert.equal(row.detail.included_platform_fee, "0");
});

test("Spaces Practice viewing waits for host confirmation and takes no payment", async () => {
  const call = fixture();
  const res = await call("/bookings", "POST", { space: "sp_home_bugolobi", kind: "viewing", start: "2035-06-16T10:00", units: 1, requestKey: "fictional-viewing" });
  const row = (await call("/bookings")).data.find((booking: { id: string }) => booking.id === res.data.id);
  assert.equal(row.status, "requested");
  assert.equal(row.detail.total, "0");
  assert.equal(row.ends - row.starts, 30 * 60_000);
  assert.equal(row.access, undefined);
});

test("home lease estimate separates initial rent and deposit from future rent", () => {
  const data = { pricing_currency: "UGX", rate: "100000", deposit: "50000", minimum_months: "1" };
  assert.deepEqual(homeLeaseEstimate(data, "3"), {
    currency: "UGX", months: 3, monthlyRent: 100000, deposit: 50000,
    firstPayment: 150000, remainingRent: 200000, totalRentAndDeposit: 350000,
  });
  assert.deepEqual(homeLeaseEstimate({ ...data, pricing_currency: "USD", rate: "100", deposit: "0" }, "1"), {
    currency: "USD", months: 1, monthlyRent: 100, deposit: 0,
    firstPayment: 100, remainingRent: 0, totalRentAndDeposit: 100,
  });
});

test("home lease estimate omits invalid terms, missing prices and unsafe totals", () => {
  const data = { pricing_currency: "UGX", rate: "100000", deposit: "50000", minimum_months: "3" };
  for (const units of ["", "0", "-3", "2", "3.5", "1e3", "9007199254740991"]) {
    assert.equal(homeLeaseEstimate(data, units), null);
  }
  for (const invalid of [
    { rate: "" }, { rate: "0" }, { deposit: "" }, { deposit: "-1" },
    { pricing_currency: "EUR" }, { minimum_months: "" },
  ]) assert.equal(homeLeaseEstimate({ ...data, ...invalid }, "3"), null);
});
