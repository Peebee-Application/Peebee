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

test("RideShare Phase 2 hardening (P0-1..P1-5): per-vehicle capacity, insurance, verified stops, segment discovery, stop-level no-show grace, cross-service overlap, mixed onboard disruption, finance auth & disabled recovery", async () => {
  process.env.JWT_SECRET = "local-rideshare-phase2-test-secret";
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
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 15, boardingLeadMinutes: 60, departureEarlyMinutes: 60, noShowGraceMinutes: 10 },
    selfDrive: { enabled: true, platformPercent: 10, maxDays: 7, minDeposit: 50_000, approveWithinHours: 12, overtimeGraceHours: 3, inspectionsRequired: true },
    vehiclePhotos: { max: 8, minRequired: 0 },
    kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: true, vehicleInsuranceRequired: true },
    deals: { enabled: false, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  let idx = 30;
  for (const [id, role, name, adminRole] of [
    ["pa", "customer", "Alice Pax", null],
    ["pb", "customer", "Bob Pax", null],
    ["pc", "customer", "Cara Pax", null],
    ["drv2", "customer", "Route Driver 2", null],
    ["own2", "customer", "Car Owner 2", null],
    ["support_adm", "admin", "Support Only", "support_manager"],
    ["finance_adm", "admin", "Finance Admin", "finance_manager"],
    ["super_adm", "admin", "Super Admin", "super_admin"],
  ] as const) {
    idx += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, admin_role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, 100000, 100000)",
      args: [id, `+2567020000${idx}`, name, role, adminRole],
    });
  }
  await client.execute("INSERT OR IGNORE INTO personal_wallets (user_id) VALUES ('pa'), ('pb'), ('pc'), ('drv2'), ('own2')");
  // Category says 7 seats, but actual vehicle seat_capacity is 4 (so max 3 passenger seats after driver!).
  await client.execute("INSERT OR IGNORE INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare) VALUES ('rs2-cat', 'passenger', 'MPV', 7, 2000, 8000)");
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('own2', 'approved', 'none', NULL)");
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('drv2', 'none', 'approved', '2030-12-31')");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, colour, status, seat_capacity, insurance_expiry) VALUES ('veh2', 'own2', 'rs2-cat', 'UBB 456B', 'Suzuki', 'Alto', 'Blue', 'approved', 4, NULL)");
  await client.execute("INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status, environment) VALUES ('vasg2', 'veh2', 'drv2', 'active', 'live')");
  await client.execute("INSERT INTO car_driver_state (driver_id, vehicle_id, online) VALUES ('drv2', 'veh2', 1)");

  const app = new Hono()
    .route("/v1", orderRoutes)
    .route("/v1", carpoolRoutes)
    .route("/v1", rideshareRouteRoutes)
    .route("/v1", carAdminRoutes);

  const tokens: Record<string, string> = {};
  for (const [id, role, adminRole] of [
    ["pa", "customer", undefined],
    ["pb", "customer", undefined],
    ["pc", "customer", undefined],
    ["drv2", "customer", undefined],
    ["support_adm", "admin", "support_manager"],
    ["finance_adm", "admin", "finance_manager"],
    ["super_adm", "admin", "super_admin"],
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

  const baseRoute = {
    originLabel: "Entebbe", originLat: 0.0512, originLng: 32.4637,
    destLabel: "Kampala", destLat: 0.3136, destLng: 32.5811,
    stops: ["Kajjansi", "Freedom City"],
    days: [0, 1, 2, 3, 4, 5, 6],
    departTime: "10:00",
    seats: 3,
    seatPrice: 12_000,
    insuranceConfirmed: true,
    termsAccepted: true,
  };

  // P0-1a / RS2-01: Missing OR unverified vehicle insurance when vehicleInsuranceRequired=true -> rejected 403!
  const noIns = await call("POST", "/car/rideshare/my-routes", "drv2", baseRoute);
  assert.equal(noIns.status, 403, "missing vehicle insurance must fail closed when required");
  assert.equal(noIns.data.error, "insurance_expired");

  // Bare self-set expiry without independent Admin verification must STILL fail closed!
  await client.execute("UPDATE vehicles SET insurance_expiry = '2030-12-31', insurance_verified_at = NULL WHERE id = 'veh2'");
  const unverifiedIns = await call("POST", "/car/rideshare/my-routes", "drv2", baseRoute);
  assert.equal(unverifiedIns.status, 403, "unverified bare insurance expiry date must fail closed");
  assert.equal(unverifiedIns.data.error, "insurance_expired");

  // Independent Admin insurance verification via /admin/car/vehicles/:id/insurance-verify unlocks publish!
  assert.equal((await call("POST", "/admin/car/vehicles/veh2/insurance-verify", "support_adm", { insuranceExpiry: "2030-12-31" })).status, 403, "support admin without car.manage cannot verify vehicle insurance");
  const verifyIns = await call("POST", "/admin/car/vehicles/veh2/insurance-verify", "super_adm", { insuranceExpiry: "2030-12-31", insuranceDocKey: "docs/veh2-ins.pdf", seatCapacity: 4 });
  assert.equal(verifyIns.status, 200, "authorized admin verifies vehicle insurance document");

  // P0-1b: Actual per-vehicle seat_capacity=4 (max 3 passenger seats) overrides category seats=7!
  const tooMany = await call("POST", "/car/rideshare/my-routes", "drv2", { ...baseRoute, seats: 4 });
  assert.equal(tooMany.status, 400, "cannot exceed actual vehicle seat_capacity - 1 (3)");
  assert.equal(tooMany.data.error, "too_many_seats");

  // P0-2a: Unverified text-only stop without coordinates -> rejected 400 (no fabricated pins)!
  const badStopRoute = await call("POST", "/car/rideshare/my-routes", "drv2", { ...baseRoute, stops: ["Mystery Dirt Road"] });
  assert.equal(badStopRoute.status, 400, "unverified text-only stop without coordinates must be rejected");
  assert.equal(badStopRoute.data.error, "unverified_stop_location");

  // Publish valid route with verified stops.
  const pub = await call("POST", "/car/rideshare/my-routes", "drv2", baseRoute);
  assert.equal(pub.status, 201);
  const routeId = String(pub.data.id);

  // P0-2b: Intermediate segment search (from=Kajjansi -> to=Kampala) finds the Entebbe -> Kampala trip!
  const myTripsRes = await call("GET", "/car/carpool/my-trips", "drv2");
  const firstTrip = (myTripsRes.data.trips as Array<Record<string, any>>)[0]!;
  const tripId = String(firstTrip.id);
  const tripDate = String(firstTrip.depart_at).slice(0, 10);
  const segSearch = await call("GET", `/car/rideshare/route?from=Kajjansi&to=Kampala&date=${tripDate}`, "pa");
  assert.equal(segSearch.status, 200);
  assert.ok((segSearch.data.trips as Array<Record<string, any>>).some((t) => t.tripId === tripId), "intermediate stop segment search matches trip");

  // P0-3a: Cross-service overlap: an active Self-drive rental on veh2 blocks one-off RideShare trip at same time!
  const overlapDepart = new Date(Date.now() + 72 * 3_600_000);
  await client.execute({
    sql: `INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, status, environment)
          VALUES ('rnt-overlap', 'veh2', 'own2', 'pc', ?, ?, 1, 80000, 80000, 50000, 10, 'UG-DL-999', '2030-12-31', 'active', 'live')`,
    args: [new Date(overlapDepart.getTime() - 3_600_000).toISOString().slice(0, 19).replace("T", " "), new Date(overlapDepart.getTime() + 6 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")],
  });
  const conflictWithRental = await call("POST", "/car/carpool/trips", "drv2", {
    originLabel: "Entebbe", originLat: 0.0512, originLng: 32.4637,
    destLabel: "Kampala", destLat: 0.3136, destLng: 32.5811,
    departAt: overlapDepart.toISOString(), seats: 2, seatPrice: 12_000,
  });
  assert.equal(conflictWithRental.status, 409, "RideShare trip overlapping active self-drive rental on same vehicle is rejected");
  assert.equal(conflictWithRental.data.error, "schedule_conflict");
  // This rental exists solely for the overlap scenario above. Clear that isolated
  // fixture so the later daily route tests are not blocked by its clock-relative dates.
  assert.equal((await client.execute("DELETE FROM rentals WHERE id = 'rnt-overlap'")).rowsAffected, 1);

  // P0-1c: Reducing actual vehicle seat_capacity below trip seats_total blocks new bookings immediately!
  await client.execute("UPDATE vehicles SET seat_capacity = 3 WHERE id = 'veh2'");
  const reducedCapBook = await call("POST", `/car/carpool/trips/${tripId}/seats`, "pa", { seats: 1, pickupLabel: "Kajjansi", dropoffLabel: "Kampala", expectedSeatPrice: 12_000 });
  assert.equal(reducedCapBook.status, 409, "reduced actual vehicle capacity invalidates over-capacity trip for new bookings");
  await client.execute("UPDATE vehicles SET seat_capacity = 4 WHERE id = 'veh2'");

  // Book two passengers: pa at origin (Entebbe -> Kampala), pb at intermediate stop (Kajjansi -> Kampala).
  const bookPa = await call("POST", `/car/carpool/trips/${tripId}/seats`, "pa", { seats: 1, pickupLabel: "Entebbe", dropoffLabel: "Kampala", expectedSeatPrice: 12_000 });
  assert.equal(bookPa.status, 201);
  const orderPa = String(bookPa.data.order.id);
  const snapRow = (await client.execute({ sql: "SELECT terms_snapshot_json FROM carpool_seats WHERE order_id = ?", args: [orderPa] })).rows[0] as Record<string, any>;
  assert.ok(snapRow?.terms_snapshot_json && JSON.parse(String(snapRow.terms_snapshot_json)).unitPrice === 12_000, "immutable terms_snapshot_json stored");
  assert.equal((await call("POST", `/orders/${orderPa}/fund`, "pa", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 12_000 })).status, 200);

  const bookPb = await call("POST", `/car/carpool/trips/${tripId}/seats`, "pb", { seats: 1, pickupLabel: "Kajjansi", dropoffLabel: "Kampala", expectedSeatPrice: 12_000 });
  assert.equal(bookPb.status, 201);
  const orderPb = String(bookPb.data.order.id);
  assert.equal((await call("POST", `/orders/${orderPb}/fund`, "pb", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 12_000 })).status, 200);

  // Move trip into active departure window; board pa at origin & depart trip!
  await client.execute({ sql: "UPDATE carpool_trips SET depart_at = datetime('now', '+15 minutes') WHERE id = ?", args: [tripId] });
  assert.equal((await call("POST", `/orders/${orderPa}/deliver`, "drv2", {})).status, 200);
  assert.equal((await call("POST", `/orders/${orderPa}/arrived`, "drv2", {})).status, 200);
  assert.equal((await call("POST", `/orders/${orderPa}/picked-up`, "drv2", {})).status, 200);
  assert.equal((await call("POST", `/car/carpool/trips/${tripId}/status`, "drv2", { status: "departed" })).status, 200);

  // P0-2c: Stop-specific no-show gate for intermediate stop passenger (pb at Kajjansi):
  // 1) Before arriving at Kajjansi -> 409 stop_not_arrived
  const noShowBeforeStop = await call("POST", `/car/carpool/trips/${tripId}/passengers/${orderPb}/no-show`, "drv2", {});
  assert.equal(noShowBeforeStop.status, 409);
  assert.equal(noShowBeforeStop.data.error, "stop_not_arrived");

  // 2) RS2-02: Out-of-range GPS without offlineFallback -> 409 stop_location_mismatch!
  const kajjansiStop = (firstTrip.stops as Array<{ id: string; label: string }>).find((s) => s.label === "Kajjansi")!;
  const badGpsArrive = await call("POST", `/car/carpool/trips/${tripId}/stops/${kajjansiStop.id}/arrive`, "drv2", { lat: 0.5, lng: 33.0 });
  assert.equal(badGpsArrive.status, 409, "out-of-range GPS arrival rejected unless explicit offlineFallback");
  assert.equal(badGpsArrive.data.error, "stop_location_mismatch");

  // 3) Verified GPS arrival at Kajjansi -> 200 gps_verified, then trying backwards jump to origin -> 409 non_monotonic_stop!
  const gpsArrive = await call("POST", `/car/carpool/trips/${tripId}/stops/${kajjansiStop.id}/arrive`, "drv2", { lat: 0.2147, lng: 32.5489, accuracyMeters: 15 });
  assert.equal(gpsArrive.status, 200);
  assert.equal(gpsArrive.data.evidenceSource, "gps_verified");
  assert.equal(gpsArrive.data.distanceMeters, 0);

  const backwardStop = await call("POST", `/car/carpool/trips/${tripId}/stops/origin/arrive`, "drv2", { offlineFallback: true });
  assert.equal(backwardStop.status, 409, "monotonic stop progression blocks jumping backwards");
  assert.equal(backwardStop.data.error, "non_monotonic_stop");

  const noShowTooSoon = await call("POST", `/car/carpool/trips/${tripId}/passengers/${orderPb}/no-show`, "drv2", {});
  assert.equal(noShowTooSoon.status, 409);
  assert.equal(noShowTooSoon.data.error, "grace_period_active");

  // P0-3b & P0-4: Mixed onboard + unboarded Admin disruption + independent Finance permission!
  // Support admin (no payments.manage) MUST be rejected 403!
  const supportDenied = await call("POST", `/admin/car/rideshare/trips/${tripId}/cancel`, "support_adm", { reason: "Breakdown" });
  assert.equal(supportDenied.status, 403, "non-finance admin cannot trigger financial RideShare refunds");

  // Finance admin disrupts trip: unboarded pb is refunded, onboard pa is PRESERVED (needs_attention)!
  const finDisrupt = await call("POST", `/admin/car/rideshare/trips/${tripId}/cancel`, "finance_adm", { reason: "Vehicle breakdown" });
  assert.equal(finDisrupt.status, 200);
  assert.equal(finDisrupt.data.status, "needs_attention", "onboard passenger prevents abrupt trip cancellation");
  assert.deepEqual(finDisrupt.data.onboardOrders, [orderPa]);
  assert.equal(finDisrupt.data.refundedCount, 1);

  // RS2-03: Retrying Admin disruption reuses the SAME canonical disruptionId (no duplicates)!
  const finRetry = await call("POST", `/admin/car/rideshare/trips/${tripId}/cancel`, "finance_adm", { reason: "Vehicle breakdown retry" });
  assert.equal(finRetry.status, 200);
  assert.equal(finRetry.data.disruptionId, finDisrupt.data.disruptionId, "resumed disruption reuses canonical disruptionId");
  assert.equal(finRetry.data.refundedCount, 0, "no duplicate refunds on retry");

  const pbWallet = (await client.execute("SELECT wallet_balance FROM users WHERE id = 'pb'")).rows[0] as Record<string, any>;
  assert.equal(Number(pbWallet.wallet_balance), 100_000, "unboarded pb refunded atomically");

  // RS2-04: Mutate global car share settings (driver 30% -> 50%) AFTER booking — settlement MUST honor frozen 30% snapshot (3,600)!
  await client.execute("UPDATE settings SET value = '40' WHERE key = 'car_share_owner_percent'");
  await client.execute("UPDATE settings SET value = '50' WHERE key = 'car_share_driver_percent'");

  // P1-5: Disabling Carpool module blocks new bookings (403) while keeping active onboard recovery/my-trips working!
  await client.execute("UPDATE settings SET value = '0' WHERE key = 'car_carpool_enabled'");
  const disabledBook = await call("POST", `/car/carpool/trips/${tripId}/seats`, "pc", { seats: 1 });
  assert.equal(disabledBook.status, 403, "new booking blocked when carpool disabled");
  const recoveryMyTrips = await call("GET", "/car/carpool/my-trips", "drv2");
  assert.equal(recoveryMyTrips.status, 200, "driver manifest remains recoverable when carpool disabled");
  // Complete onboard pa handover + settle cleanly even while module is disabled!
  const paPin = (await client.execute({ sql: "SELECT pin_code FROM orders WHERE id = ?", args: [orderPa] })).rows[0] as Record<string, any>;
  assert.equal((await call("POST", `/orders/${orderPa}/handover`, "pa", { pin: String(paPin.pin_code) })).status, 200);
  assert.equal((await call("POST", `/orders/${orderPa}/settle`, "drv2", {})).status, 200);
  const settledBooking = (await client.execute({ sql: "SELECT driver_amount, owner_amount, platform_amount FROM car_bookings WHERE order_id = ?", args: [orderPa] })).rows[0] as Record<string, any>;
  assert.equal(Number(settledBooking.driver_amount), 3_600, "settlement honors immutable booked 30% driver share (3,600), not mutated 50% (6,000)");
  assert.equal(Number(settledBooking.owner_amount), 7_200, "settlement honors immutable booked 60% owner share (7,200)");
  assert.equal((await call("POST", `/car/carpool/trips/${tripId}/status`, "drv2", { status: "completed" })).status, 200);

  // Re-enable carpool for RS2R-01..RS2R-04 verification checks.
  await client.execute("UPDATE settings SET value = '1' WHERE key = 'car_carpool_enabled'");

  // RS2R-01: Insurance verify requires doc key, non-expired date, separation of duties, and supports revocation.
  await client.execute({
    sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, seat_capacity, status) VALUES ('veh3', 'super_adm', 'rs2-cat', 'UZZ 333Z', 'Toyota', 'Premio', 5, 'approved')",
    args: [],
  });
  const selfVerify = await call("POST", "/admin/car/vehicles/veh3/insurance-verify", "super_adm", {
    insuranceExpiry: "2028-12-31",
    insuranceDocKey: "docs/ins-veh3.pdf",
  });
  assert.equal(selfVerify.status, 403, "owner-admin cannot self-verify own vehicle insurance");
  assert.equal(selfVerify.data.error, "self_verification_forbidden");

  await client.execute("UPDATE vehicles SET owner_id = 'drv2' WHERE id = 'veh3'");
  const missingDocVerify = await call("POST", "/admin/car/vehicles/veh3/insurance-verify", "super_adm", {
    insuranceExpiry: "2028-12-31",
  });
  assert.equal(missingDocVerify.status, 400, "insurance verification requires document key");
  assert.equal(missingDocVerify.data.error, "insurance_doc_required");

  const expiredVerify = await call("POST", "/admin/car/vehicles/veh3/insurance-verify", "super_adm", {
    insuranceExpiry: "2020-01-01",
    insuranceDocKey: "docs/ins-veh3.pdf",
  });
  assert.equal(expiredVerify.status, 400, "cannot verify an already-expired insurance policy");
  assert.equal(expiredVerify.data.error, "insurance_already_expired");

  // Revoke veh2 insurance -> immediately blocks new live trip publishing!
  const revokeRes = await call("POST", "/admin/car/vehicles/veh2/insurance-verify", "super_adm", {
    action: "revoke",
    reason: "Policy cancelled by insurer",
  });
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.data.revoked, true);
  const blockedAfterRevoke = await call("POST", "/car/carpool/trips", "drv2", {
    originLabel: "Kampala", originLat: 0.3136, originLng: 32.5811,
    destLabel: "Entebbe", destLat: 0.0612, destLng: 32.4637,
    departAt: new Date(Date.now() + 72 * 3_600_000).toISOString(),
    seats: 2, seatPrice: 12_000,
  });
  assert.equal(blockedAfterRevoke.status, 403, "revoked insurance immediately gates new live sales");
  assert.equal(blockedAfterRevoke.data.error, "insurance_expired");

  // Re-verify veh2 for RS2R-02, RS2R-03, RS2R-04 checks.
  assert.equal((await call("POST", "/admin/car/vehicles/veh2/insurance-verify", "super_adm", {
    insuranceExpiry: "2028-12-31",
    insuranceDocKey: "docs/ins-veh2-renewed.pdf",
    seatCapacity: 5,
  })).status, 200);

  // RS2R-02: Poor GPS accuracy rejected without offlineFallback; manual offline no-show requires explicit reason.
  const depRs2r = new Date(Date.now() + 35 * 60_000).toISOString();
  const rs2rTrip = await call("POST", "/car/carpool/trips", "drv2", {
    originLabel: "Kampala", originLat: 0.3136, originLng: 32.5811,
    destLabel: "Entebbe", destLat: 0.0612, destLng: 32.4637,
    departAt: depRs2r, seats: 2, seatPrice: 10_000,
  });
  assert.equal(rs2rTrip.status, 201);
  const rs2rTripId = rs2rTrip.data.ids[0] as string;
  const lowAccArrive = await call("POST", `/car/carpool/trips/${rs2rTripId}/stops/origin/arrive`, "drv2", {
    lat: 0.3136, lng: 32.5811, accuracyMeters: 850,
  });
  assert.equal(lowAccArrive.status, 409, "low GPS accuracy rejected without explicit offlineFallback");
  assert.equal(lowAccArrive.data.error, "stop_gps_accuracy_low");

  const bookPc = await call("POST", `/car/carpool/trips/${rs2rTripId}/seats`, "pc", { seats: 1, expectedSeatPrice: 10_000 });
  assert.equal(bookPc.status, 201);
  const orderPc = String(bookPc.data.order.id);
  // RS2R-04: Corrupted terms_snapshot_json fails closed on funding!
  await client.execute({ sql: "UPDATE carpool_seats SET terms_snapshot_json = '{bad-json' WHERE order_id = ?", args: [orderPc] });
  const badSnapFund = await call("POST", `/orders/${orderPc}/fund`, "pc", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 10_000 });
  assert.equal(badSnapFund.status, 409, "corrupted terms_snapshot_json fails closed on funding");
  assert.equal(badSnapFund.data.error, "invalid_terms_snapshot");
  // Restore valid snapshot and fund cleanly.
  await client.execute({
    sql: "UPDATE carpool_seats SET terms_snapshot_json = ? WHERE order_id = ?",
    args: [JSON.stringify({ total: 10_000, shares: { owner: 55, driver: 35, platform: 10 } }), orderPc],
  });
  assert.equal((await call("POST", `/orders/${orderPc}/fund`, "pc", { paymentMethod: "wallet", useWallet: true, acceptedAmount: 10_000 })).status, 200);

  // Explicit offline fallback arrival -> no-show requires explicit reason (>= 5 chars).
  const offlineArrive = await call("POST", `/car/carpool/trips/${rs2rTripId}/stops/origin/arrive`, "drv2", {
    lat: 0.3136, lng: 32.5811, accuracyMeters: 850, offlineFallback: true,
  });
  assert.equal(offlineArrive.status, 200);
  assert.equal(offlineArrive.data.evidenceSource, "manual_offline_fallback");
  await client.execute({ sql: "UPDATE carpool_seats SET pickup_arrived_at = datetime('now', '-15 minutes') WHERE order_id = ?", args: [orderPc] });
  const noReasonNoShow = await call("POST", `/car/carpool/trips/${rs2rTripId}/passengers/${orderPc}/no-show`, "drv2", {});
  assert.equal(noReasonNoShow.status, 409, "manual offline arrival requires explicit reason for no-show");
  assert.equal(noReasonNoShow.data.error, "manual_evidence_reason_required");
  const validOfflineNoShow = await call("POST", `/car/carpool/trips/${rs2rTripId}/passengers/${orderPc}/no-show`, "drv2", {
    reason: "Passenger unreachable by phone after 15m wait",
  });
  assert.equal(validOfflineNoShow.status, 200);
  assert.equal(validOfflineNoShow.data.arrivalEvidence, "manual_offline_fallback");
  assert.equal((await call("POST", `/car/carpool/trips/${rs2rTripId}/status`, "drv2", { status: "cancelled" })).status, 200);

  // RS2R-03: Recurring route materialization acquires atomic carpool_schedule_slots, pause releases them (no orphans), resume re-acquires them!
  const routeCreate = await call("POST", "/car/rideshare/my-routes", "drv2", {
    originLabel: "Kampala", originLat: 0.3136, originLng: 32.5811,
    destLabel: "Entebbe", destLat: 0.0612, destLng: 32.4637,
    days: [0, 1, 2, 3, 4, 5, 6], departTime: "07:00", seats: 2, seatPrice: 12_000,
    insuranceConfirmed: true, termsAccepted: true,
  });
  assert.equal(routeCreate.status, 201, "ordinary nonoverlapping recurring schedule should publish");
  const rs2rRouteId = String(routeCreate.data.id);
  const slotsAfterCreate = (await client.execute({
    sql: "SELECT COUNT(*) AS n FROM carpool_schedule_slots WHERE trip_id IN (SELECT id FROM carpool_trips WHERE route_id = ?)",
    args: [rs2rRouteId],
  })).rows[0] as Record<string, any>;
  assert.ok(Number(slotsAfterCreate.n) > 0, "recurring materialized trips acquire atomic carpool_schedule_slots locks");

  assert.equal((await call("POST", `/car/rideshare/my-routes/${rs2rRouteId}/status`, "drv2", { status: "paused" })).status, 200);
  const slotsAfterPause = (await client.execute({
    sql: "SELECT COUNT(*) AS n FROM carpool_schedule_slots WHERE trip_id IN (SELECT id FROM carpool_trips WHERE route_id = ?)",
    args: [rs2rRouteId],
  })).rows[0] as Record<string, any>;
  assert.equal(Number(slotsAfterPause.n), 0, "pausing route releases all schedule slot locks (zero orphans)");

  assert.equal((await call("POST", `/car/rideshare/my-routes/${rs2rRouteId}/status`, "drv2", { status: "live" })).status, 200);
  const slotsAfterResume = (await client.execute({
    sql: "SELECT COUNT(*) AS n FROM carpool_schedule_slots WHERE trip_id IN (SELECT id FROM carpool_trips WHERE route_id = ?)",
    args: [rs2rRouteId],
  })).rows[0] as Record<string, any>;
  assert.ok(Number(slotsAfterResume.n) > 0, "resuming route re-acquires schedule slot locks cleanly");
});
