import { spacesDefaults } from "@peebee/shared";
import { spacesRoutes } from "../spaces/routes.js";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import type { StayListingInput } from "@peebee/shared";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { runInPractice } from "../db/practice-context.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { stayPayout, stayQuote } from "./engine.js";
import { stayRoutes } from "./routes.js";

const listing: StayListingInput = {
  title: "Lake Studio",
  area: "Entebbe",
  capacity: 3,
  hourlyUgx: 15_000,
  nightlyUgx: 100_000,
  minimumHours: 3,
  checkIn: "14:00",
  checkOut: "11:00",
  bufferMinutes: 60,
  weeklyDiscountPercent: 10,
  monthlyDiscountPercent: 15,
  extras: [{ label: "Breakfast", priceUgx: 10_000, unit: "guest" }],
};
const hourly = {
  mode: "hourly" as const,
  arrival: "2030-04-05",
  departure: "2030-04-05",
  time: "12:00",
  hours: 3,
  guests: 2,
  extras: [0],
};
const overnight = {
  mode: "nightly" as const,
  arrival: "2030-04-05",
  departure: "2030-04-12",
  guests: 2,
  extras: [0, 0],
};

test("hourly and nightly quote in EAT; discounts and extras stay itemised, and fee is host-only", () => {
  const first = stayQuote(listing, hourly, 0)!;
  assert.equal(first.totalUgx, 65_000);
  assert.equal(first.startsAt, Date.parse("2030-04-05T09:00Z"));
  assert.equal(first.endsAt, Date.parse("2030-04-05T12:00Z"));
  const weekly = stayQuote(listing, overnight, 0)!;
  assert.deepEqual(
    weekly.lines.map((x) => x.amountUgx),
    [700_000, -70_000, 20_000],
  );
  assert.equal(weekly.totalUgx, 650_000);
  assert.equal(weekly.endsAt, Date.parse("2030-04-12T08:00Z"));
  assert.deepEqual(stayPayout(weekly.totalUgx, 700), { hostFeeBps: 700, feeUgx: 45_500, hostNetUgx: 604_500 });
  assert.equal(stayQuote(listing, { ...hourly, hours: 2 }, 0), null);
  assert.equal(stayQuote(listing, { ...overnight, arrival: "2030-02-31" }, 0), null);
  assert.equal(stayQuote(listing, { ...hourly, extras: [12] }, 0), null);
  assert.equal(stayQuote(listing, { ...hourly, guests: 4 }, 0), null);
  assert.equal(stayQuote(listing, hourly, first.startsAt), null);
});

test("catalogue stays off until enabled, staff publish, addresses stay private, and mixed bookings cannot overlap", async () => {
  process.env.JWT_SECRET = "test-stay-only-local-signing-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  try {
    for (const file of readdirSync(folder)
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
    }
    setD1Binding({
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              sql,
              args,
              async all() {
                const result = await client.execute({ sql, args: args as InArgs });
                return {
                  results: result.rows,
                  success: true,
                  meta: { changes: result.rowsAffected, last_row_id: 0 },
                };
              },
            };
          },
        };
      },
      async batch(statements: { sql: string; args: InArgs }[]) {
        const results = await client.batch(statements, "write");
        return results.map((result) => ({
          results: result.rows,
          success: true,
          meta: { changes: result.rowsAffected, last_row_id: 0 },
        }));
      },
    } as unknown as D1Database);
    resetSchemaCache();
    invalidateSettingsCache();
    await client.execute(
      "INSERT INTO users (id,phone,name,password_hash,role,admin_role) VALUES ('host','stay-host','Host','h','customer',NULL),('other','stay-other','Other','h','customer',NULL),('rival','stay-rival','Rival','h','customer',NULL),('admin','stay-admin','Admin','h','admin','super_admin')",
    );
    const [host, other, admin, rival] = await Promise.all([
      signToken({ sub: "host", role: "customer" }),
      signToken({ sub: "other", role: "customer" }),
      signToken({ sub: "admin", role: "admin" }),
      signToken({ sub: "rival", role: "customer" }),
    ]);
    const app = new Hono().route("/v1/stay", stayRoutes).route("/v1/spaces", spacesRoutes);
    const call = (path: string, method = "GET", token?: string, body?: unknown) =>
      app.request(`/v1/stay${path}`, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });

    assert.equal((await call("/listings")).status, 503);
    await setSetting("stay_config", JSON.stringify({ catalogueEnabled: true, hostFeeBps: 700 }));
    assert.equal((await call("/host/listings", "POST", undefined, listing)).status, 401);
    const requested = await call("/host/listings", "POST", host, {
      ...listing,
      arrivalInstructions: "Private arrival at gate 117.",
    });
    assert.equal(requested.status, 201);
    const { listing: liveDraft, ratePreview } = await requested.json();
    const draft = liveDraft;
    assert.equal(ratePreview.feeUgx, 7000);
    assert.equal(ratePreview.hostNetUgx, 93000);
    assert.equal(draft.status, "draft");
    assert.equal(draft.arrivalInstructions, undefined);
    assert.deepEqual(await (await call("/host/listings", "GET", other)).json(), { listings: [], hostFeeBps: 700 });
    assert.deepEqual(await (await call("/listings")).json(), { listings: [] });
    assert.equal((await call(`/admin/listings/${draft.id}`, "PATCH", other, { status: "published" })).status, 403);
    assert.equal((await call(`/admin/listings/${liveDraft.id}`, "PATCH", admin, { status: "published" })).status, 409, "paused live listings cannot bypass verification");
    await setSetting("platform_environment","sandbox");
    const fixture = (await (await call("/host/listings","POST",host,{...listing,arrivalInstructions:"Private sandbox arrival"})).json()).listing;
    assert.equal((await call(`/admin/listings/${fixture.id}`, "PATCH", admin, { status: "published" })).status, 200);
    const feed = await (await call("/listings?area=Entebbe")).text();
    assert.match(feed, /Lake Studio/);
    assert.doesNotMatch(feed, /gate 117|owner_id|arrivalInstructions/);
    const quote = (data: unknown) => call(`/listings/${fixture.id}/quote`, "POST", undefined, data);
    assert.equal((await quote(hourly)).status, 200);

    const blockPath = `/host/listings/${fixture.id}/blocks`;
    const blockInput = {
      startDate: hourly.arrival,
      startTime: "12:00",
      endDate: hourly.arrival,
      endTime: "13:00",
    };
    assert.equal((await call(blockPath, "POST", other, blockInput)).status, 404);
    const createdBlock = await call(blockPath, "POST", host, blockInput);
    assert.equal(createdBlock.status, 201);
    const { block } = await createdBlock.json();
    assert.equal((await quote(hourly)).status, 409);
    assert.equal((await call(`${blockPath}/${block.id}`, "DELETE", other)).status, 404);
    assert.equal((await call(`${blockPath}/${block.id}`, "DELETE", host)).status, 200);
    assert.equal((await quote(hourly)).status, 200);

    const booked = stayQuote(listing, overnight, Date.now())!;
    const reserve = (
      id: string,
      start: number,
      end: number,
      until: number,
      status = "confirmed",
      expires: number | null = null,
    ) =>
      client.execute({
        sql: "INSERT INTO stay_intervals (id, listing_id, start_ms, end_ms, blocked_until_ms, status, hold_until_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
        args: [id, fixture.id, start, end, until, status, expires],
      });
    await reserve("overnight", booked.startsAt, booked.endsAt, booked.endsAt + 3_600_000);
    assert.equal((await quote(hourly)).status, 409);
    assert.equal((await quote({ ...hourly, arrival: "2030-04-12", time: "11:00" })).status, 409);
    assert.equal((await quote({ ...hourly, arrival: "2030-04-12", time: "12:00" })).status, 200);
    await assert.rejects(
      reserve("conflict", booked.startsAt, booked.startsAt + 1, booked.startsAt + 1),
      /stay_interval_unavailable/,
    );
    const next = booked.endsAt + 3_600_000;
    await reserve("expired", next, next + 1, next + 1, "held", 10);
    await reserve("new", next, next + 1, next + 1);
    await assert.rejects(
      client.execute("UPDATE stay_intervals SET status='confirmed' WHERE id='expired'"),
      /stay_hold_expired/,
    );
    assert.equal((await runInPractice(() => call("/listings"))).status, 503);

    // Even with the setting on, the live API does not create holds or checkout targets.
    const settings = {
      catalogueEnabled: true,
      hostFeeBps: 700,
      sandboxCheckoutEnabled: true,
      checkoutHoldMinutes: 10,
    };
    await setSetting("platform_environment","live");
    await setSetting("stay_config", JSON.stringify(settings));
    const input = { requestKey: crypto.randomUUID(), acceptedAmountUgx: 65_000, selection: hourly };
    assert.deepEqual(await (await call("/checkout-capabilities")).json(), { checkoutReviewEnabled: false });
    assert.equal((await call(`/listings/${draft.id}/checkout`, "POST", other, input)).status, 503);
    await setSetting("platform_environment", "sandbox");
    assert.equal((await (await call("/listings")).json()).listings[0].id,fixture.id);

    const sandbox = await (
      await call("/host/listings", "POST", host, { ...listing, arrivalInstructions: "Private check-in detail." })
    ).json();
    const sandboxListing = sandbox.listing.id;
    assert.equal(
      (await call(`/admin/listings/${sandboxListing}`, "PATCH", admin, { status: "published" })).status,
      200,
    );
    assert.deepEqual(await (await call("/checkout-capabilities")).json(), { checkoutReviewEnabled: true });
    const holdPath = `/listings/${sandboxListing}/checkout`;
    assert.equal((await call(holdPath, "POST", host, input)).status, 409, "no self-booking");
    assert.equal(
      (await call(holdPath, "POST", other, { ...input, acceptedAmountUgx: 1 })).status,
      409,
      "reject edited prices",
    );
    const held = await call(holdPath, "POST", other, input);
    assert.equal(held.status, 201);
    const { checkout } = await held.json();
    assert.equal(checkout.status, "held");
    assert.equal(checkout.paymentAvailable, false);
    assert.equal(checkout.quote.totalUgx, 65_000);
    assert.doesNotMatch(JSON.stringify(checkout), /Private check-in|host_fee|guest_id/);
    assert.equal(
      (await call(holdPath, "POST", rival, { ...input, requestKey: crypto.randomUUID() })).status,
      409,
      "another guest cannot reserve an overlapping window",
    );
    const differentTime = { ...input, requestKey: crypto.randomUUID(), selection: { ...hourly, time: "20:00" } };
    assert.equal(
      (await call(holdPath, "POST", other, differentTime)).status,
      409,
      "only one active checkout per guest",
    );
    assert.equal((await call(`/checkout/${checkout.id}`, "GET", rival)).status, 404);
    assert.equal((await call(`/checkout/${checkout.id}`, "DELETE", rival)).status, 404);
    assert.equal(
      (await call(`/checkout/${checkout.id}/fund`, "POST", other, {})).status,
      404,
      "no collection route",
    );
    assert.equal(
      (await call(holdPath, "POST", other, { ...input, acceptedAmountUgx: 70000 })).status,
      409,
      "same key cannot mean a different request",
    );

    await setSetting("stay_config", JSON.stringify({ ...settings, hostFeeBps: 250 }));
    const replay = await call(holdPath, "POST", other, input);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).checkout.id, checkout.id);
    assert.deepEqual(
      (
        await client.execute({
          sql: "SELECT host_fee_bps, host_fee_ugx FROM stay_checkout_intents WHERE id = ?",
          args: [checkout.id],
        })
      ).rows.map((r) => [r.host_fee_bps, r.host_fee_ugx]),
      [[700, 4550]],
    );
    await assert.rejects(
      client.execute("UPDATE stay_checkout_intents SET host_fee_bps = 1"),
      /stay_checkout_snapshot_immutable/,
    );

    // Expiry releases the slot for someone else without allowing late success to confirm the first hold.
    await client.execute({ sql: "UPDATE stay_intervals SET hold_until_ms = 1 WHERE id = ?", args: [checkout.id] });
    const expired = await (await call(`/checkout/${checkout.id}`, "GET", other)).json();
    assert.equal(expired.checkout.status, "expired");
    const nextGuest = await call(holdPath, "POST", rival, { ...input, requestKey: crypto.randomUUID() });
    assert.equal(nextGuest.status, 201);
    const { checkout: replacement } = await nextGuest.json();
    await assert.rejects(
      client.execute({ sql: "UPDATE stay_intervals SET status='confirmed' WHERE id=?", args: [checkout.id] }),
      /stay_hold_expired/,
    );
    assert.equal((await call(`/checkout/${replacement.id}`, "DELETE", rival)).status, 200);
    await assert.rejects(
      client.execute({ sql: "UPDATE stay_intervals SET status='confirmed' WHERE id=?", args: [replacement.id] }),
      /stay_hold_expired/,
    );

    const retry = { ...input, requestKey: crypto.randomUUID() };
    const pair = await Promise.all([call(holdPath, "POST", other, retry), call(holdPath, "POST", other, retry)]);
    assert.deepEqual(pair.map((r) => r.status).sort(), [200, 201]);
    const ids = await Promise.all(pair.map(async (r) => (await r.json()).checkout.id));
    assert.equal(ids[0], ids[1], "simultaneous duplicate creates one hold");

    await setSetting("platform_environment", "live");
    await setSetting("spaces_config", JSON.stringify({ ...spacesDefaults, enabled: true }));
    const adminListing = "/admin/listings/" + draft.id;
    assert.equal((await call(adminListing, "PATCH", admin, { status: "draft" })).status, 200);
    const unverified = await call(adminListing, "PATCH", admin, { status: "published" });
    assert.equal(unverified.status, 409, "Admin cannot report a successful publish for a hidden, unverified Stay");
    assert.equal((await unverified.json()).error, "stay_verification_required");
    assert.equal((await client.execute({ sql: "SELECT status FROM stay_listings WHERE id = ?", args: [draft.id] })).rows[0].status, "draft");
    assert.deepEqual(await (await call("/listings")).json(), { listings: [] });
    await client.execute("INSERT OR IGNORE INTO personal_wallets(user_id) VALUES ('other'),('host')");
    await client.execute("UPDATE users SET wallet_balance=100000 WHERE id='other'");
    await client.execute({
      sql: "INSERT INTO spaces(id,owner_id,environment,cluster,status,public_json,private_json,expires) VALUES (?,'host','live','stay','verified_active','{}',?,unixepoch()+86400)",
      args: [draft.id, JSON.stringify({ access_notes: "Private gate", plot_unit: "Unit A" })],
    });
    assert.equal((await call(adminListing, "PATCH", admin, { status: "published" })).status, 200);
    assert.equal((await (await call("/listings")).json()).listings[0].id, draft.id);
    const live = await call("/listings/" + draft.id + "/checkout", "POST", other, {
      ...input,
      requestKey: crypto.randomUUID(),
      selection: { ...hourly, arrival: "2032-04-05", departure: "2032-04-05" },
    });
    const stay = await live.json();
    assert.equal(live.status, 201, JSON.stringify(stay));
    assert.equal(stay.checkout.paymentAvailable, true);
    const payStay = () =>
      app.request("/v1/spaces/checkout/" + stay.checkout.id, {
        method: "POST",
        headers: { Authorization: "Bearer " + other, "Content-Type": "application/json" },
        body: JSON.stringify({ item: "initial", amount: 65000 }),
      });
    assert.equal((await payStay()).status, 200);
    assert.equal((await payStay()).status, 200);
    assert.equal(
      (await client.execute("SELECT wallet_balance FROM users WHERE id='other'")).rows[0].wallet_balance,
      35000,
    );
    assert.equal(
      (await (await call("/checkout/" + stay.checkout.id, "GET", other)).json()).checkout.status,
      "confirmed",
    );
    const refund = () => app.request("/v1/spaces/checkout/"+stay.checkout.id+"/resolve",{
      method:"POST",headers:{Authorization:"Bearer "+host,"Content-Type":"application/json"},
      body:JSON.stringify({receipt:"receipt_"+stay.checkout.id,action:"refund"})
    });
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:false}));
    assert.equal((await refund()).status,200,"paused module permits safe refund");
    assert.equal((await refund()).status,200);
    assert.equal((await (await call("/checkout/"+stay.checkout.id,"GET",other)).json()).checkout.status,"released");
    assert.equal((await client.execute("SELECT wallet_balance FROM users WHERE id='other'")).rows[0].wallet_balance,100000);
    // Reproduce the old persisted bug, then prove the additive migration repairs
    // exactly the cancelled refunded interval, idempotently.
    await client.execute("DROP TRIGGER stay_interval_no_stale_confirmation");
    await client.execute({sql:"UPDATE stay_intervals SET status='confirmed' WHERE id=?",args:[stay.checkout.id]});
    for (let pass=0;pass<2;pass++) for(const sql of splitSqlStatements(readFileSync(new URL("0370_spaces_recovery_guards.sql",folder),"utf8"))) await client.execute(sql);
    assert.equal((await client.execute({sql:"SELECT status FROM stay_intervals WHERE id=?",args:[stay.checkout.id]})).rows[0].status,"released");
    await setSetting("spaces_config",JSON.stringify({...spacesDefaults,enabled:true}));
    const rebook=await call("/listings/"+draft.id+"/checkout","POST",rival,{
      ...input,requestKey:crypto.randomUUID(),selection:{...hourly,arrival:"2032-04-05",departure:"2032-04-05"}
    });
    assert.equal(rebook.status,201,await rebook.text());
  } finally {
    setD1Binding(undefined);
    resetSchemaCache();
    invalidateSettingsCache();
    client.close();
  }
});
