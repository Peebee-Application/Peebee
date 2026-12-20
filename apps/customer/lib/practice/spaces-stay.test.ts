import assert from "node:assert/strict";
import test from "node:test";
import { createSpacesSimulation } from "./spaces";

const base = "https://practice.invalid";
const firstDay = Date.parse("2030-01-01T06:00:00Z");
const listing = "/v1/stay/listings/stay_entebbe_lake";
const key = (n: number) => `09a9dba1-38fc-4183-9b47-00000000000${n}`;
const hourly = { mode: "hourly", arrival: "2030-01-03", departure: "2030-01-03", time: "12:00", hours: 3, guests: 2, extras: [0, 1] };

function fixture() {
  let now = firstDay;
  const simulate = createSpacesSimulation({ now: () => now });
  return {
    setTime(value: number) { now = value; },
    async call(path: string, method = "GET", body: Record<string, unknown> = {}) {
      const response = simulate(new URL(path, base), method, body);
      assert.ok(response, `${method} ${path} is handled in Practice`);
      return { status: response.status, data: await response.json() };
    },
  };
}

test("Stay demo quotes check real Uganda calendar, capacity, stay mode, extras and host blackouts", async () => {
  const { call } = fixture();
  const { data, status } = await call(listing + "/quote", "POST", { ...hourly, extras: [0, 0, 1] });
  assert.equal(status, 200);
  assert.equal(data.quote.startsAt, Date.parse("2030-01-03T09:00:00Z"));
  assert.equal(data.quote.endsAt, Date.parse("2030-01-03T12:00:00Z"));
  assert.equal(data.quote.totalUgx, 280_000);
  for (const invalid of [
    { ...hourly, arrival: "2030-02-31" },
    { ...hourly, arrival: "2029-12-31", departure: "2029-12-31" },
    { ...hourly, guests: 5 },
    { ...hourly, hours: 2 },
    { ...hourly, extras: [4] },
    { ...hourly, mode: "nightly", departure: "2030-01-02" },
  ]) assert.equal((await call(listing + "/quote", "POST", invalid)).status, 400);
  assert.equal((await call("/v1/stay/listings/stay_jinja_veranda/quote", "POST", hourly)).status, 400);
  const blocked = await call("/v1/stay/listings/stay_kololo_acacia/quote", "POST", {
    mode: "nightly", arrival: "2030-01-11", departure: "2030-01-12", guests: 1, extras: [],
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, "stay_unavailable");
});

test("Stay Practice uses the reviewed amount, retries one hold and rejects stale payments", async () => {
  const { call, setTime } = fixture();
  const create = (n: number, amount = 280_000, selection = hourly) =>
    call(listing + "/checkout", "POST", { requestKey: key(n), acceptedAmountUgx: amount, selection });
  assert.equal((await create(1, 1)).data.error, "stay_price_changed");
  const first = await create(1);
  assert.equal(first.status, 201);
  assert.match(first.data.checkout.id, /^staybk_[0-9a-f]{20}$/);
  assert.equal((await create(1)).data.checkout.id, first.data.checkout.id);
  assert.equal((await create(1, 1)).data.error, "stay_checkout_request_conflict");
  assert.equal((await create(2)).data.error, "stay_unavailable");
  const id = first.data.checkout.id;
  assert.equal((await call("/v1/stay/checkout/" + id)).data.checkout.status, "held");
  setTime(firstDay + 16 * 60_000);
  const expired = (await call("/v1/stay/checkout/" + id)).data.checkout;
  assert.equal(expired.status, "expired");
  assert.equal(expired.paymentAvailable, false);
  assert.equal((await call("/v1/spaces/checkout/" + id, "POST", { amount: 280_000 })).status, 409);
  assert.equal((await create(1)).data.checkout.id, id);
  const next = await create(2);
  assert.equal(next.status, 201);
  assert.notEqual(next.data.checkout.id, id);
  const nextId = next.data.checkout.id;
  assert.equal((await call("/v1/stay/checkout/" + nextId, "DELETE")).status, 200);
  assert.equal((await call("/v1/stay/checkout/" + nextId)).data.checkout.status, "released");
  assert.equal((await create(3)).status, 201);
});

test("Stay Practice confirms once, protects confirmed reservations from release and includes the cleaning buffer", async () => {
  const { call } = fixture();
  const first = await call(listing + "/checkout", "POST", { requestKey: key(1), acceptedAmountUgx: 280_000, selection: hourly });
  const id = first.data.checkout.id;
  const payment = "/v1/spaces/checkout/" + id;
  assert.equal((await call(payment, "POST", { amount: 279_999 })).status, 409);
  assert.equal((await call(payment, "POST", { amount: 280_000 })).status, 200);
  assert.equal((await call(payment, "POST", { amount: 280_000 })).status, 200);
  const stored = (await call("/v1/spaces/bookings")).data.filter((booking: { id: string }) => booking.id === id);
  assert.equal(stored.length, 1);
  assert.equal(stored[0].detail.environment, "practice");
  assert.equal(stored[0].events.length, 1);
  assert.equal((await call("/v1/stay/checkout/" + id, "DELETE")).status, 200);
  assert.equal((await call("/v1/stay/checkout/" + id)).data.checkout.status, "confirmed");
  assert.equal((await call(listing + "/quote", "POST", { ...hourly, time: "15:30" })).status, 409);
  assert.equal((await call(listing + "/quote", "POST", { ...hourly, time: "16:00" })).status, 200);
  assert.equal((await call(listing + "/quote", "POST", { ...hourly, arrival: "2030-01-04", departure: "2030-01-04" })).status, 200);
});
