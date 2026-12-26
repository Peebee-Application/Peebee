import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setCarSettings, setMatchingModesEnabled, setPlatformEnvironment } from "../lib/settings.js";
import { orderRoutes } from "../orders/routes.js";
import { carAdminRoutes } from "./admin-routes.js";
import { carpoolRoutes } from "./carpool.js";
import { rideshareRouteRoutes } from "./rideshare-routes.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

test("RideShare P0/P1 audit remediation: trip-linked lifecycle, permit revalidation, safe cancellation, world isolation, overlap, stops, replay, follows, earnings & admin disruption", async () => {
  process.env.JWT_SECRET = "local-rideshare-hardening-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await turnOffIncentives();
  await setPlatformEnvironment("live");
  await setMatchingModesEnabled(["first_to_claim", "customer_selects"]);
  await setCarSettings({
    enabled: true,
    onDemandEnabled: true,
    matchingMode: "customer_selects",
    shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 20,
    withdrawalsEnabled: false,
    withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 15, boardingLeadMinutes: 60, departureEarlyMinutes: 60 },
    selfDrive: { enabled: false, platformPercent: 10, maxDays: 7, minDeposit: 50_000, approveWithinHours: 12, overtimeGraceHours: 3, inspectionsRequired: true },
    vehiclePhotos: { max: 8, minRequired: 0 },
    kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: true },
    deals: { enabled: false, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  let phoneIdx = 10;
  for (const [id, role, name, adminRole] of [
    ["p1", "customer", "Passenger One", null],
    ["p2", "customer", "Passenger Two", null],
    ["p3", "customer", "Passenger Three", null],
    ["drv", "customer", "Route Driver", null],
    ["own", "customer", "Car Owner", null],
    ["adm", "admin", "Ops Admin", "super_admin"],
  ] as const) {
    phoneIdx += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, admin_role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, 100000, 100000)",
      args: [id, `+2567010000${phoneIdx}`, name, role, adminRole],
    });
  }
  await client.execute("INSERT OR IGNORE INTO personal_wallets (user_id) VALUES ('p1'), ('p2'), ('p3'), ('drv'), ('own')");
  await client.execute("INSERT OR IGNORE INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare) VALUES ('rs-cat', 'passenger', 'Sedan', 5, 2000, 8000)");
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('own', 'approved', 'none', NULL)");
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('drv', 'none', 'approved', '2030-12-31')");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, colour, status) VALUES ('veh1', 'own', 'rs-cat', 'UAA 123A', 'Toyota', 'Premio', 'Silver', 'approved')");
  await client.execute("INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status, environment) VALUES ('vasg1', 'veh1', 'drv', 'active', 'live')");
  await client.execute("INSERT INTO car_driver_state (driver_id, vehicle_id, online) VALUES ('drv', 'veh1', 1)");

  const app = new Hono()
    .route("/v1", orderRoutes)
    .route("/v1", carpoolRoutes)
    .route("/v1", rideshareRouteRoutes)
    .route("/v1", carAdminRoutes);

  const tokens: Record<string, string> = {};
  for (const [id, role, adminRole] of [
    ["p1", "customer", undefined],
    ["p2", "customer", undefined],
    ["p3", "customer", undefined],
    ["drv", "customer", undefined],
    ["adm", "admin", "super_admin"],
  ] as const) {
    tokens[id] = await signToken({ sub: id, role, ...(adminRole ? { adminRole } : {}) });
  }

  const call = async (method: string, path: string, actor: string, body?: unknown) => {
    const res = await app.request(`http://local/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${tokens[actor]}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data: data as Record<string, any> };
  };

  // Publish a daily recurring Entebbe -> Kampala route with intermediate stops Kajjansi & Freedom City.
  const routePayload = {
    originLabel: "Entebbe", originLat: 0.0512, originLng: 32.4637,
    destLabel: "Kampala", destLat: 0.3136, destLng: 32.5811,
    stops: ["Kajjansi", "Freedom City"],
    days: [0, 1, 2, 3, 4, 5, 6],
    departTime: "12:00",
    seats: 3,
    seatPrice: 15_000,
    insuranceConfirmed: true,
    termsAccepted: true,
  };
  const pub1 = await call("POST", "/car/rideshare/my-routes", "drv", routePayload);
  assert.equal(pub1.status, 201, "valid recurring route publishes");
  const routeId = String(pub1.data.id);
  assert.ok(pub1.data.trips >= 10, "materializes upcoming trips");

  // P1-1: Overlapping route at 12:01 Kampala for the same driver/car MUST be rejected 409!
  const overlap1201 = await call("POST", "/car/rideshare/my-routes", "drv", { ...routePayload, departTime: "12:01" });
  assert.equal(overlap1201.status, 409, "12:01 overlapping route must be rejected with schedule_conflict");
  assert.equal(overlap1201.data.error, "schedule_conflict");

  // Pick a trip departing tomorrow (more than 12 hours away).
  const myTrips = await call("GET", "/car/carpool/my-trips", "drv");
  assert.equal(myTrips.status, 200);
  const tomorrowTrip = (myTrips.data.trips as Array<Record<string, any>>).find((t) => Date.parse(String(t.depart_at)) - Date.now() > 6 * 3600_000)!;
  assert.ok(tomorrowTrip, "found tomorrow trip");
  const tripId = String(tomorrowTrip.id);

  // P1-2: Arbitrary pickup/dropoff labels rejected; valid intermediate stop gets actual coordinates!
  const badStop = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Not on the route", dropoffLabel: "Completely unrelated", expectedSeatPrice: 15_000,
  });
  assert.equal(badStop.status, 400, "arbitrary pickup/dropoff labels must be rejected");
  assert.equal(badStop.data.error, "invalid_stop");

  const reverseStop = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Freedom City", dropoffLabel: "Kajjansi", expectedSeatPrice: 15_000,
  });
  assert.equal(reverseStop.status, 400, "reverse stop order must be rejected");
  assert.equal(reverseStop.data.error, "invalid_stop_order");

  const bookP1 = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Freedom City", dropoffLabel: "Kampala", expectedSeatPrice: 15_000,
  });
  assert.equal(bookP1.status, 201, "valid intermediate stop accepted");
  const orderP1Id = String(bookP1.data.order.id);
  const p1OrderRow = (await client.execute({ sql: "SELECT pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng FROM orders WHERE id = ?", args: [orderP1Id] })).rows[0] as Record<string, any>;
  assert.equal(p1OrderRow.pickup_address, "Freedom City");
  assert.ok(Math.abs(Number(p1OrderRow.pickup_lat) - 0.2683) < 0.01, "pickup GPS reflects Freedom City, not Entebbe origin");

  // P1-3: Same-seat replay with same intent -> 200 repeated; changed pickup or expectedSeatPrice -> 409!
  const replaySame = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Freedom City", dropoffLabel: "Kampala", expectedSeatPrice: 15_000,
  });
  assert.equal(replaySame.status, 200);
  assert.equal(replaySame.data.repeated, true);

  const replayChangedPrice = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Freedom City", dropoffLabel: "Kampala", expectedSeatPrice: 99_999,
  });
  assert.equal(replayChangedPrice.status, 409, "changed expectedSeatPrice on same seat must be rejected");
  assert.equal(replayChangedPrice.data.error, "booking_intent_changed");

  const replayChangedStop = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p1", {
    seats: 1, pickupLabel: "Kajjansi", dropoffLabel: "Kampala", expectedSeatPrice: 15_000,
  });
  assert.equal(replayChangedStop.status, 409, "changed pickup stop on same seat must be rejected");
  assert.equal(replayChangedStop.data.error, "booking_intent_changed");

  // Fund p1 from wallet (live environment).
  const fundP1 = await call("POST", `/orders/${orderP1Id}/fund`, "p1", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 15_000 });
  assert.equal(fundP1.status, 200, "p1 funds seat from wallet");

  // P0-4: Switch to sandbox and try customer-cancel / customer-delete on live booking -> MUST fail 404!
  await setPlatformEnvironment("sandbox");
  const crossCancel = await call("POST", `/orders/${orderP1Id}/customer-cancel`, "p1", { acceptedFee: 0 });
  assert.equal(crossCancel.status, 404, "sandbox customer cannot cancel live booking");
  const crossDelete = await call("POST", `/orders/${orderP1Id}/customer-delete`, "p1", {});
  assert.equal(crossDelete.status, 404, "sandbox customer cannot delete live booking");
  const liveOrderAfterCross = (await client.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [orderP1Id] })).rows[0] as Record<string, any>;
  assert.equal(liveOrderAfterCross.stage, "Shop", "live order remains untouched after sandbox cancel attempt");
  await setPlatformEnvironment("live");

  // P0-1: Tomorrow's funded booking CANNOT be started/delivered/arrived/picked-up/settled while trip is open & far ahead!
  const earlyDeliver = await call("POST", `/orders/${orderP1Id}/deliver`, "drv", {});
  assert.equal(earlyDeliver.status, 409, "cannot deliver/board RideShare passenger a day early");
  assert.equal(earlyDeliver.data.error, "too_early");

  // Even if trip departure is moved inside boarding lead window, handover & settle MUST still block until trip is departed!
  await client.execute({ sql: "UPDATE carpool_trips SET depart_at = datetime('now', '+20 minutes') WHERE id = ?", args: [tripId] });
  assert.equal((await call("POST", `/orders/${orderP1Id}/deliver`, "drv", {})).status, 200, "deliver allowed within boarding window");
  assert.equal((await call("POST", `/orders/${orderP1Id}/arrived`, "drv", {})).status, 200, "arrived allowed within boarding window");
  assert.equal((await call("POST", `/orders/${orderP1Id}/picked-up`, "drv", {})).status, 200, "picked-up allowed within boarding window");
  const pinRow = (await client.execute({ sql: "SELECT pin_code FROM orders WHERE id = ?", args: [orderP1Id] })).rows[0] as Record<string, any>;
  const handoverBeforeDepart = await call("POST", `/orders/${orderP1Id}/handover`, "p1", { pin: String(pinRow.pin_code) });
  assert.equal(handoverBeforeDepart.status, 409, "handover blocked while trip is still open (not departed)");
  assert.equal(handoverBeforeDepart.data.error, "trip_not_departed");

  // P0-2: Expire driver permit after publishing -> new passenger booking MUST be rejected!
  await client.execute("UPDATE car_partners SET licence_expiry = '2020-01-01' WHERE user_id = 'drv'");
  const expiredBook = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p2", { seats: 1, expectedSeatPrice: 15_000 });
  assert.equal(expiredBook.status, 409, "expired driver permit blocks new seat booking");
  // Restore valid permit.
  await client.execute("UPDATE car_partners SET licence_expiry = '2030-12-31' WHERE user_id = 'drv'");

  // P0-3: Second passenger books & pays; driver generic /orders/:id/cancel MUST fail 409 (never detach to Match/rider_id=NULL)!
  const bookP2 = await call("POST", `/car/carpool/trips/${tripId}/seats`, "p2", { seats: 1, expectedSeatPrice: 15_000 });
  assert.equal(bookP2.status, 201);
  const orderP2Id = String(bookP2.data.order.id);
  assert.equal((await call("POST", `/orders/${orderP2Id}/fund`, "p2", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 15_000 })).status, 200);
  const badDriverCancel = await call("POST", `/orders/${orderP2Id}/cancel`, "drv", {});
  assert.equal(badDriverCancel.status, 409, "generic driver cancel blocked on paid RideShare seat");
  assert.equal(badDriverCancel.data.error, "rideshare_paid_cancel_blocked");

  // Dedicated RideShare passenger cancel refunds p2 atomically and releases seat!
  const goodDriverCancel = await call("POST", `/car/carpool/trips/${tripId}/passengers/${orderP2Id}/cancel`, "drv", { reason: "Vehicle seat unavailable" });
  assert.equal(goodDriverCancel.status, 200);
  assert.equal(goodDriverCancel.data.refunded, true);
  const p2WalletAfter = (await client.execute("SELECT wallet_balance FROM users WHERE id = 'p2'")).rows[0] as Record<string, any>;
  assert.equal(Number(p2WalletAfter.wallet_balance), 100_000, "p2 wallet fully refunded to 100,000");

  // Now trip can legitimately depart, then p1 completes handover + settles!
  assert.equal((await call("POST", `/car/carpool/trips/${tripId}/status`, "drv", { status: "departed" })).status, 200);
  assert.equal((await call("POST", `/orders/${orderP1Id}/handover`, "p1", { pin: String(pinRow.pin_code) })).status, 200);
  assert.equal((await call("POST", `/orders/${orderP1Id}/settle`, "drv", {})).status, 200);
  assert.equal((await call("POST", `/car/carpool/trips/${tripId}/status`, "drv", { status: "completed" })).status, 200);

  // P1-5: Driver /my-routes stats report truthful settled earnings (4,500 = 30% of 15,000), NOT gross 30,000!
  const myRoutes = await call("GET", "/car/rideshare/my-routes", "drv");
  assert.equal(myRoutes.status, 200);
  assert.equal(myRoutes.data.stats.earnedWeek, 4_500, "earnedWeek equals actual settled driver share (4,500), not gross fares");
  assert.equal(myRoutes.data.stats.seatsBooked, 1, "cancelled p2 seat is excluded from active seatsBooked");

  // P1-4: Paused route is immediately hidden from discovery; route follows are isolated per environment!
  assert.equal((await call("POST", "/car/rideshare/follows", "p1", { from: "Entebbe", to: "Kampala" })).status, 200);
  await setPlatformEnvironment("sandbox");
  const sandboxRoute = await call("GET", "/car/rideshare/route?from=Entebbe&to=Kampala", "p1");
  assert.equal(sandboxRoute.status, 200);
  assert.equal(sandboxRoute.data.following, false, "live follow must not leak into sandbox");
  await setPlatformEnvironment("live");

  // Deliberately cancel one future trip, then pause & resume route -> deliberately cancelled trip stays cancelled!
  const futureTrips = ((await call("GET", "/car/carpool/my-trips", "drv")).data.trips as Array<Record<string, any>>).filter((t) => t.status === "open" && Number(t.seats_taken) === 0);
  assert.ok(futureTrips.length >= 2);
  const deliberatelyCancelledId = String(futureTrips[0]!.id);
  const pauseTargetId = String(futureTrips[1]!.id);
  assert.equal((await call("POST", `/car/carpool/trips/${deliberatelyCancelledId}/status`, "drv", { status: "cancelled" })).status, 200);
  assert.equal((await call("POST", `/car/rideshare/my-routes/${routeId}/status`, "drv", { status: "paused" })).status, 200);
  const pausedDiscovery = await call("GET", "/car/rideshare/routes", "p1");
  assert.equal(pausedDiscovery.data.routes.length, 0, "paused route is not advertised in discovery");
  assert.equal((await call("POST", `/car/rideshare/my-routes/${routeId}/status`, "drv", { status: "live" })).status, 200);
  const checkCancelled = (await client.execute({ sql: "SELECT status FROM carpool_trips WHERE id = ?", args: [deliberatelyCancelledId] })).rows[0] as Record<string, any>;
  const checkResumed = (await client.execute({ sql: "SELECT status FROM carpool_trips WHERE id = ?", args: [pauseTargetId] })).rows[0] as Record<string, any>;
  assert.equal(checkCancelled.status, "cancelled", "deliberately cancelled trip is NOT resurrected on route resume");
  assert.equal(checkResumed.status, "open", "route_paused trip IS reopened on route resume");

  // Admin oversight & disruption cancel: refunds paid passengers and cancels trip cleanly.
  const adminTripId = pauseTargetId;
  const bookP3 = await call("POST", `/car/carpool/trips/${adminTripId}/seats`, "p3", { seats: 1, expectedSeatPrice: 15_000 });
  assert.equal(bookP3.status, 201);
  const orderP3Id = String(bookP3.data.order.id);
  assert.equal((await call("POST", `/orders/${orderP3Id}/fund`, "p3", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 15_000 })).status, 200);
  const adminList = await call("GET", "/admin/car/rideshare/trips", "adm");
  assert.equal(adminList.status, 200);
  assert.ok((adminList.data.trips as Array<Record<string, any>>).some((t) => t.id === adminTripId));
  const adminCancel = await call("POST", `/admin/car/rideshare/trips/${adminTripId}/cancel`, "adm", { reason: "Safety recall" });
  assert.equal(adminCancel.status, 200);
  assert.equal(adminCancel.data.refundedCount, 1);
  const p3WalletAfter = (await client.execute("SELECT wallet_balance FROM users WHERE id = 'p3'")).rows[0] as Record<string, any>;
  assert.equal(Number(p3WalletAfter.wallet_balance), 100_000, "admin trip cancellation refunds paid passenger wallet");
});
