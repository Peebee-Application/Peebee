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
import { setCarSettings, setMatchingModesEnabled, setPlatformEnvironment, setSetting } from "../lib/settings.js";
import { orderRoutes } from "./routes.js";
import { tripRoutes } from "../passengers/trips.js";
import { carRoutes } from "../car/routes.js";
import { carAdminRoutes } from "../car/admin-routes.js";
import { carpoolRoutes } from "../car/carpool.js";
import { rideshareRouteRoutes } from "../car/rideshare-routes.js";
import { selfDriveRoutes } from "../car/selfdrive.js";
import { dealRoutes } from "../car/deals.js";
import { taxipressRoutes } from "../taxipress/routes.js";
import { removeFromLine } from "../taxipress/queue.js";
import { confirmBoarding } from "../taxipress/settlement.js";
import { cancelBooking } from "../taxipress/cancellation.js";
import { sendTicket } from "../taxipress/ticket-share.js";
import { customerFutureTickets } from "../taxipress/scheduled.js";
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

const pickup = { pickupLat: 0.3136, pickupLng: 32.5811, pickupArea: "Kololo", pickupAddress: "Plot 12 Kololo Hill" };
const destination = { destinationLat: 0.3476, destinationLng: 32.6, destinationArea: "Ntinda", destinationAddress: "Plot 88 Ntinda Road" };

test("Rides P0/P1 remediation suite: shared world/auth/lifecycle/settlement + Ambulance/VIP/RideShare/TaxiPress/Selfdrive/Deals", async (t) => {
  process.env.JWT_SECRET = "local-rides-remediation-test-secret";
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
  await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('module_ride_boda', '1'), ('module_ride_luxury', '1'), ('module_ride_ambulance', '1')");
  await setCarSettings({
    enabled: true,
    onDemandEnabled: true,
    matchingMode: "customer_selects",
    shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 20,
    withdrawalsEnabled: false,
    withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 4, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 15 },
    selfDrive: { enabled: true, platformPercent: 10, maxDays: 7, minDeposit: 50_000, approveWithinHours: 12, overtimeGraceHours: 3, inspectionsRequired: true },
    vehiclePhotos: { max: 8, minRequired: 0 },
    kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: true, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  for (const [id, role, name, adminRole] of [
    ["cust", "customer", "Jane Customer", null],
    ["cust2", "customer", "Alex Other", null],
    ["r1", "rider", "Boda Rider", null],
    ["drv", "customer", "Car Driver", null],
    ["own", "customer", "Car Owner", null],
    ["support_adm", "admin", "Support Agent", "support_manager"],
    ["finance_adm", "admin", "Finance Manager", "finance_manager"],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, admin_role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, 500000, 500000)",
      args: [id, `+25670000000${id.length}${id.charCodeAt(0) % 10}`, name, role, adminRole],
    });
  }
  await client.execute("UPDATE users SET created_at = datetime('now', '-200 days')");
  await client.execute("INSERT OR IGNORE INTO personal_wallets (user_id) VALUES ('cust'), ('cust2')");
  await client.execute("INSERT INTO riders (user_id, verified, is_online, wallet_balance, wallet_balance_sandbox) VALUES ('r1', 1, 1, 100, 500)");

  const app = new Hono()
    .route("/v1/trips", tripRoutes)
    .route("/v1", orderRoutes)
    .route("/v1", carRoutes)
    .route("/v1", carAdminRoutes)
    .route("/v1", carpoolRoutes)
    .route("/v1", rideshareRouteRoutes)
    .route("/v1", selfDriveRoutes)
    .route("/v1", dealRoutes)
    .route("/v1", taxipressRoutes);

  const tokens: Record<string, string> = {};
  for (const [id, role] of [
    ["cust", "customer"],
    ["cust2", "customer"],
    ["r1", "rider"],
    ["drv", "customer"],
    ["own", "customer"],
    ["support_adm", "admin"],
    ["finance_adm", "admin"],
  ] as const) {
    tokens[id] = await signToken({ sub: id, role });
  }

  const call = async (method: string, path: string, who: string, body?: unknown, extraHeaders: Record<string, string> = {}) => {
    const res = await app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json", ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> };
  };

  await t.test("R0-1..R0-4 + Boda: world isolation, trip lifecycle, support denied, atomic settlement, null pins & share revocation", async () => {
    await setPlatformEnvironment("live");
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_live', 'cust', 'ride', 'live')");
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_sbx', 'cust', 'ride', 'sandbox')");

    // Cross-world list rejected in live mode
    const crossList = await call("POST", "/orders", "cust", { listId: "l_sbx", type: "parcel", isRide: true, ...pickup, ...destination });
    assert.equal(crossList.status, 404);

    // Null pins rejected for Boda ride
    const nullPins = await call("POST", "/orders", "cust", { listId: "l_live", type: "parcel", isRide: true, estimatedTotal: 2500 });
    assert.equal(nullPins.status, 400);
    assert.equal(nullPins.body.error, "invalid_coordinates");

    // Disabled ride-for-other rejected instead of silently booking for self
    await setSetting("ride_for_other_enabled", "0");
    const rfoDenied = await call("POST", "/orders", "cust", {
      listId: "l_live", type: "parcel", isRide: true, ...pickup, ...destination,
      passenger: { name: "Grace", phone: "+256701234567" },
    });
    assert.equal(rfoDenied.status, 409);

    // Create legitimate live ride with share token
    await setSetting("ride_for_other_enabled", "1");
    const created = await call("POST", "/orders", "cust", {
      listId: "l_live", type: "parcel", isRide: true, ...pickup, ...destination,
      passenger: { name: "Grace", phone: "+256701234567" },
    }, { "Idempotency-Key": "idem-world-key-1" });
    assert.equal(created.status, 201);
    const orderId = String(created.body.order.id);
    const shareToken = String(created.body.order.share_token);

    // R0-1: Switch to sandbox -> direct GET on live order denied (404)
    await setPlatformEnvironment("sandbox");
    const crossGet = await call("GET", `/orders/${orderId}`, "cust");
    assert.equal(crossGet.status, 404);
    const crossTrip = await app.request(`/v1/trips/${shareToken}`);
    assert.equal(crossTrip.status, 404);

    // Back to live -> claim, fund, deliver
    await setPlatformEnvironment("live");
    assert.equal((await call("POST", `/orders/${orderId}/claim`, "r1")).status, 200);
    await client.execute({ sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay_r0', ?, 'collection', 'wallet', 8000, 'UGX', 'successful')", args: [orderId] });
    await client.execute({ sql: "UPDATE orders SET stage = 'Shop', payment_rail = 'escrow', estimated_total = 8000, final_total = 8000 WHERE id = ?", args: [orderId] });
    const deliv = await call("POST", `/orders/${orderId}/deliver`, "r1", {});
    assert.equal(deliv.status, 200);
    const pin = String((await client.execute({ sql: "SELECT pin_code FROM orders WHERE id = ?", args: [orderId] })).rows[0].pin_code);

    // R0-2: Handover from Deliver (before Arrived & PickedUp) denied (409)
    const earlyHandover1 = await call("POST", `/orders/${orderId}/handover`, "cust", { pin });
    assert.equal(earlyHandover1.status, 409);

    // Arrived -> Handover still denied before PickedUp
    assert.equal((await call("POST", `/orders/${orderId}/arrived`, "r1")).status, 200);
    const earlyHandover2 = await call("POST", `/orders/${orderId}/handover`, "cust", { pin });
    assert.equal(earlyHandover2.status, 409);

    // PickedUp -> Handover succeeds
    assert.equal((await call("POST", `/orders/${orderId}/picked-up`, "r1")).status, 200);
    assert.equal((await call("POST", `/orders/${orderId}/handover`, "cust", { pin })).status, 200);

    // R0-3: Support-only admin denied on /settle (403)
    const supportSettle = await call("POST", `/orders/${orderId}/settle`, "support_adm");
    assert.equal(supportSettle.status, 403);

    // R0-4: Injected DB trigger aborts rider wallet credit -> settle returns 500 AND order stays Handover (NOT Settle)
    await client.execute("CREATE TRIGGER fail_rider_credit BEFORE UPDATE ON riders BEGIN SELECT RAISE(ABORT, 'injected_wallet_failure'); END;");
    const failedSettle = await app.request(`/v1/orders/${orderId}/settle`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokens.r1}`, "Content-Type": "application/json" },
    });
    assert.equal(failedSettle.status, 500);
    const stageAfterFail = (await client.execute({ sql: "SELECT stage FROM orders WHERE id = ?", args: [orderId] })).rows[0].stage;
    assert.equal(stageAfterFail, "Handover", "atomic rollback must leave order in Handover, not Settle");
    const balAfterFail = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'r1'")).rows[0].wallet_balance);
    assert.equal(balAfterFail, 100);

    // Drop trigger and retry -> succeeds and credits rider wallet exactly once
    await client.execute("DROP TRIGGER fail_rider_credit");
    const retrySettle = await call("POST", `/orders/${orderId}/settle`, "r1");
    assert.equal(retrySettle.status, 200);
    const balAfterSuccess = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'r1'")).rows[0].wallet_balance);
    assert.equal(balAfterSuccess, 8100);

    // Share link revoked after Settle
    const shareAfterSettle = await app.request(`/v1/trips/${shareToken}`);
    assert.equal(shareAfterSettle.status, 404);
  });

  await t.test("Ambulance & VIP: expired licence/stale location blocked, genuine crew /claim works, VIP zero-rate & UUID conflict rejected", async () => {
    await setPlatformEnvironment("live");
    await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('own', 'approved', 'none', NULL)");
    await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status, licence_expiry) VALUES ('drv', 'none', 'approved', '2020-01-01')");
    await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES ('v_amb', 'own', 'peebee-ambulance-basic', 'UAA 999A', 'Toyota', 'HiAce', 'approved')");
    await client.execute("INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, assigned_by, status) VALUES ('vasg_amb', 'v_amb', 'drv', 'own', 'active')");
    // Stale 2020 location + expired 2020 licence -> nearby count must be 0
    await client.execute("INSERT INTO car_driver_state (driver_id, vehicle_id, online, lat, lng, updated_at) VALUES ('drv', 'v_amb', 1, 0.3136, 32.5811, '2020-01-01 00:00:00')");
    const staleNearby = await call("GET", "/car/category-nearby?categoryId=peebee-ambulance-basic&lat=0.3136&lng=32.5811", "cust");
    assert.equal(staleNearby.body.nearby, 0, "expired licence and stale 2020 location must not count as available");

    // Renew licence and refresh location -> now available
    await client.execute("UPDATE car_partners SET licence_expiry = '2030-12-31' WHERE user_id = 'drv'");
    await client.execute("UPDATE car_driver_state SET updated_at = datetime('now') WHERE driver_id = 'drv'");
    const freshNearby = await call("GET", "/car/category-nearby?categoryId=peebee-ambulance-basic&lat=0.3136&lng=32.5811", "cust");
    assert.equal(freshNearby.body.nearby, 1);

    // Book ambulance -> match must NOT auto-assign even when autoAssignWithoutAcceptance is on
    await setSetting("auto_assign_without_acceptance", "1");
    const ambBook = await call("POST", "/car/bookings", "cust", {
      categoryId: "peebee-ambulance-basic", ...pickup, ...destination, note: "Patient private note",
    });
    assert.equal(ambBook.status, 201);
    const ambOrderId = String(ambBook.body.order.id);
    const autoMatch = await call("POST", `/orders/${ambOrderId}/match`, "cust");
    assert.equal(autoMatch.status, 200);
    assert.equal(autoMatch.body.order.rider_id, null, "live ambulance must never auto-assign without crew acceptance");

    // Unassigned job feed redacts full customer name to first name and exact street address to area
    const jobs = await call("GET", "/car/driver/jobs", "drv");
    const poolJob = jobs.body.jobs.find((j: any) => j.id === ambOrderId);
    assert.ok(poolJob);
    assert.equal(poolJob.customerName, "Jane");
    assert.equal(poolJob.pickupAddress, "Kololo");
    assert.equal(poolJob.tripNote, null);

    // Genuine independent crew acceptance via POST /car/orders/:id/claim
    const claimed = await call("POST", `/car/orders/${ambOrderId}/claim`, "drv");
    assert.equal(claimed.status, 200);
    const active = await call("GET", "/car/driver/active", "drv");
    assert.equal(active.body.active?.id, ambOrderId);
    assert.equal(active.body.active?.trip_note, "Patient private note");
    await client.execute({ sql: "UPDATE orders SET stage = 'Cancelled' WHERE id = ?", args: [ambOrderId] });

    // VIP: zero hourly rate rejected in preview, and changed itinerary rejected even when the fare does not change.
    await client.execute("UPDATE vehicle_categories SET rate_per_hour = 0 WHERE id = 'peebee-luxury-sedan'");
    const zeroRateQuote = await call("POST", "/car/quote", "cust", { categoryId: "peebee-luxury-sedan", hireHours: 3, ...pickup, ...destination });
    assert.equal(zeroRateQuote.status, 400);
    assert.equal(zeroRateQuote.body.error, "hire_not_offered");

    await client.execute("UPDATE vehicle_categories SET rate_per_hour = 40000 WHERE id = 'peebee-luxury-sedan'");
    await setSetting("car_vip_live_booking_enabled", "1");
    await client.execute("UPDATE car_partners SET licence_key='vip-test',licence_expiry='2100-01-01' WHERE user_id='drv'");
    await client.execute("INSERT INTO vehicles (id,owner_id,category_id,plate,status) VALUES ('vip-test-sedan','own','peebee-luxury-sedan','VIP 100','approved')");
    await client.execute("INSERT INTO vehicle_assignments (id,vehicle_id,driver_id) VALUES ('vip-test-assign','vip-test-sedan','drv')");
    await client.execute("INSERT INTO vip_vehicle_inventory (vehicle_id,environment,passenger_seats,luggage_pieces,wheelchair_accessible,extras_json,verified_by,verification_expires_at) VALUES ('vip-test-sedan','live',4,2,0,'[]','own','2100-01-01T00:00:00.000Z')");
    const sched = new Date(Date.now() + 4 * 3600_000).toISOString();
    const input = { categoryId: "peebee-luxury-sedan", scheduledFor: sched, note: "First note", ...pickup, ...destination };
    const vipQuote = await call("POST", "/car/vip/quote", "cust", input);
    assert.equal(vipQuote.status, 200, JSON.stringify(vipQuote.body));
    const payload = { ...input, vipQuoteId: vipQuote.body.quoteId, vipExpectedFare: vipQuote.body.fare };
    const vip1 = await call("POST", "/car/bookings", "cust", payload);
    assert.equal(vip1.status, 201);
    const vipSame = await call("POST", "/car/bookings", "cust", payload);
    assert.equal(vipSame.status, 200);
    assert.equal(vipSame.body.order.id, vip1.body.order.id);
    const vipChanged = await call("POST", "/car/bookings", "cust", { ...payload, note: "Changed note" });
    assert.equal(vipChanged.status, 409);
    await setSetting("car_vip_live_booking_enabled", "0");
  });

  await t.test("Ride Share: expired permit, unknown capacity, conflict, pause/resume, cash block, early departure", async () => {
    await setPlatformEnvironment("live");
    await client.execute("INSERT INTO vehicle_categories (id, name, kind, seats, rate_per_km, minimum_fare, active) VALUES ('cat_null_seats', 'Unknown Seats', 'passenger', NULL, 2000, 5000, 1)");
    await client.execute("INSERT INTO vehicle_categories (id, name, kind, seats, rate_per_km, minimum_fare, active) VALUES ('cat_4seat', 'Sedan 4', 'passenger', 4, 2000, 5000, 1)");
    await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES ('v_rs', 'own', 'cat_null_seats', 'UBB 123R', 'Toyota', 'Premio', 'approved')");
    await client.execute("UPDATE vehicle_assignments SET status = 'ended' WHERE driver_id = 'drv'");
    await client.execute("INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, assigned_by, status) VALUES ('vasg_rs', 'v_rs', 'drv', 'own', 'active')");
    await client.execute("UPDATE car_driver_state SET vehicle_id = 'v_rs', updated_at = datetime('now') WHERE driver_id = 'drv'");

    const routePayload = {
      originLabel: "Entebbe", originLat: 0.06, originLng: 32.46, destLabel: "Kampala", destLat: 0.31, destLng: 32.58,
      stops: ["Kajjansi"], days: [1, 2, 3, 4, 5], departTime: "08:00", seats: 3, seatPrice: 15000, insuranceConfirmed: true, termsAccepted: true,
    };

    // Unknown capacity (NULL) rejected
    const nullCap = await call("POST", "/car/rideshare/my-routes", "drv", routePayload);
    assert.equal(nullCap.status, 400);
    assert.equal(nullCap.body.error, "unknown_capacity");

    // Expired permit rejected
    await client.execute("UPDATE vehicles SET category_id = 'cat_4seat' WHERE id = 'v_rs'");
    await client.execute("UPDATE car_partners SET licence_expiry = '2020-01-01' WHERE user_id = 'drv'");
    const expPermit = await call("POST", "/car/rideshare/my-routes", "drv", routePayload);
    assert.equal(expPermit.status, 403);
    assert.equal(expPermit.body.error, "licence_expired");

    // Valid permit publishes route; conflicting route rejected (409)
    await client.execute("UPDATE car_partners SET licence_expiry = '2030-12-31' WHERE user_id = 'drv'");
    const pub = await call("POST", "/car/rideshare/my-routes", "drv", routePayload);
    assert.equal(pub.status, 201);
    const routeId = String(pub.body.id);
    const conflict = await call("POST", "/car/rideshare/my-routes", "drv", { ...routePayload, destLabel: "Jinja" });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error, "schedule_conflict");

    // Cross-world pause denied
    await setPlatformEnvironment("sandbox");
    assert.equal((await call("POST", `/car/rideshare/my-routes/${routeId}/status`, "drv", { status: "paused" })).status, 404);
    await setPlatformEnvironment("live");

    // Book a seat with chosen intermediate pickup -> cash fund rejected (409)
    const tripRow = (await client.execute({ sql: "SELECT id FROM carpool_trips WHERE route_id = ? ORDER BY depart_at ASC LIMIT 1", args: [routeId] })).rows[0];
    const tripId = String(tripRow.id);
    const booked = await call("POST", `/car/carpool/trips/${tripId}/seats`, "cust", { seats: 1, pickupLabel: "Kajjansi", dropoffLabel: "Kampala" });
    assert.equal(booked.status, 201);
    assert.equal(booked.body.order.pickup_address, "Kajjansi");
    const seatOrderId = String(booked.body.order.id);
    const cashFund = await call("POST", `/orders/${seatOrderId}/fund`, "cust", { paymentMethod: "cash" });
    assert.equal(cashFund.status, 409);

    // Pausing route blocks NEW bookings on partly-booked trip
    assert.equal((await call("POST", `/car/rideshare/my-routes/${routeId}/status`, "drv", { status: "paused" })).status, 200);
    const blockedBook = await call("POST", `/car/carpool/trips/${tripId}/seats`, "cust2", { seats: 1 });
    assert.equal(blockedBook.status, 409);

    // Resuming route reopens cancelled empty trips
    assert.equal((await call("POST", `/car/rideshare/my-routes/${routeId}/status`, "drv", { status: "live" })).status, 200);
    const openCount = Number((await client.execute({ sql: "SELECT COUNT(*) AS n FROM carpool_trips WHERE route_id = ? AND status = 'open'", args: [routeId] })).rows[0].n);
    assert.ok(openCount > 0, "resuming a paused route must reopen withdrawn empty trips");

    // Early departure (>3h ahead, e.g. tomorrow's trip today) rejected
    const futureTrip = (await client.execute({ sql: "SELECT id FROM carpool_trips WHERE route_id = ? AND depart_at > datetime('now', '+4 hours') LIMIT 1", args: [routeId] })).rows[0];
    if (futureTrip) {
      const earlyDep = await call("POST", `/car/carpool/trips/${String(futureTrip.id)}/status`, "drv", { status: "departed" });
      assert.equal(earlyDep.status, 409);
      assert.equal(earlyDep.body.error, "too_early");
    }
  });

  await t.test("Selfdrive & Owner-driver deals: licence date, inspection photos/lock, deposit rollback, finance resolve, per-world rent", async () => {
    await setPlatformEnvironment("live");
    // A fully reviewed synthetic renter and listing match the current live-mode booking contract.
    // This suite binds an isolated in-memory database; no actual identity, documents or funds are used.
    // The rental scenario has its own opening balance; preceding ride scenarios may spend their own wallets.
    await client.execute("INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, wallet_balance_sandbox, created_at) VALUES ('rental_cust', '+256700000014', 'Rental Fixture Customer', 'h', 'customer', 500000, 500000, datetime('now', '-200 days'))");
    await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('rental_cust')");
    tokens.rental_cust = await signToken({ sub: 'rental_cust', role: 'customer' });
    // It also has its own rental vehicle; the preceding RideShare fixture retains its recurring route.
    // Keep independent legitimate rental availability deterministic across clock/date boundaries.
    await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES ('v_rental_fixture', 'own', 'cat_4seat', 'UBB 124R', 'Toyota', 'Premio', 'approved')");
    const verifiedThrough = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
    await client.execute({
      sql: `INSERT INTO selfdrive_renter_kyc (
        user_id, nin, national_id_key, residential_address, residence_method, residence_bill_key,
        permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at,
        permit_verified, permit_verified_by, permit_verified_at, status
      ) VALUES ('rental_cust', 'CM900001234567', 'kyc/cust-id.jpg', 'Kololo Plot 1', 'bill', 'kyc/cust-bill.jpg',
        'UG123456', ?, 'kyc/cust-permit.jpg', '1990-01-01', ?, 1, 'finance_adm', datetime('now'), 'approved')`,
      args: [verifiedThrough, verifiedThrough],
    });
    await client.execute({
      sql: `INSERT INTO rental_listings (
        vehicle_id, daily_price, deposit_amount, active, environment,
        insurance_expires_on, roadworthy_expires_on, insurance_verified, insurance_verified_by,
        insurance_verified_at, roadworthy_verified, roadworthy_verified_by, roadworthy_verified_at
      ) VALUES ('v_rental_fixture', 90000, 50000, 1, 'live', ?, ?, 1, 'finance_adm', datetime('now'),
        1, 'finance_adm', datetime('now'))`,
      args: [verifiedThrough, verifiedThrough],
    });

    const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
    const endsAt = new Date(new Date(startsAt).getTime() + 24 * 3600_000).toISOString();
    const quote = await call("POST", "/car/rentals/quote", "rental_cust", {
      vehicleId: "v_rental_fixture", startsAt, endsAt, periodType: "full_day",
    });
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    assert.ok(quote.body.quoteId);
    assert.equal(quote.body.total, 140000);
    const acceptedBooking = {
      vehicleId: "v_rental_fixture", startsAt, endsAt, licenceNumber: "UG123456", periodType: "full_day",
      termsAccepted: true, termsVersion: quote.body.termsVersion, ageConfirmed: true,
      quoteId: quote.body.quoteId, expectedTotal: quote.body.total, quoteVersion: quote.body.quoteVersion,
    };

    // Impossible licence expiry 2099-99-99 rejected (400), after meeting earlier consent prerequisites.
    const badLic = await call("POST", "/car/rentals", "rental_cust", {
      ...acceptedBooking, licenceExpiry: "2099-99-99", requestIdempotencyKey: "rides-selfdrive-invalid-licence",
    });
    assert.equal(badLic.status, 400);
    assert.equal(badLic.body.error, "invalid_licence_expiry");

    // Valid booking through the same reviewed quote, with accepted terms and distinct request intent.
    const rnt = await call("POST", "/car/rentals", "rental_cust", {
      ...acceptedBooking, licenceExpiry: verifiedThrough, requestIdempotencyKey: "rides-selfdrive-valid-booking",
    });
    assert.equal(rnt.status, 201, JSON.stringify(rnt.body));
    const rentalId = String(rnt.body.id);
    assert.equal(Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'rental_cust'")).rows[0].wallet_balance), 500000 - quote.body.total);

    // Cross-world decision denied
    await setPlatformEnvironment("sandbox");
    assert.equal((await call("POST", `/car/rentals/${rentalId}/decision`, "own", { approve: true })).status, 404);
    await setPlatformEnvironment("live");

    assert.equal((await call("POST", `/car/rentals/${rentalId}/decision`, "own", { approve: true })).status, 200);

    // Empty inspection with 0 photos rejected (400), and handover without photo rejected (409)
    const emptyInsp = await call("POST", `/car/rentals/${rentalId}/inspections`, "own", { phase: "pickup" });
    assert.equal(emptyInsp.status, 400);
    assert.equal(emptyInsp.body.error, "photos_required");
    const noPhotoHandover = await call("POST", `/car/rentals/${rentalId}/handover`, "own");
    assert.equal(noPhotoHandover.status, 409);

    // Admin damage resolution requires payments.manage (support denied 403)
    await client.execute({ sql: "UPDATE rentals SET status = 'disputed', damage_claim = 10000 WHERE id = ?", args: [rentalId] });
    const supportResolve = await call("POST", `/admin/car/rentals/${rentalId}/resolve`, "support_adm", { damageAmount: 5000 });
    assert.equal(supportResolve.status, 403);

    // Owner-driver deals: sandbox rent payment does NOT discharge live rent obligation
    await client.execute("UPDATE vehicle_assignments SET status = 'ended' WHERE driver_id = 'drv'");
    await client.execute("INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, assigned_by, status, fee_type, rent_amount, rent_period, environment, rent_paid_total, rent_paid_total_sandbox) VALUES ('vasg_rent_sbx', 'v_rs', 'drv', 'own', 'active', 'rent', 10000, 'day', 'sandbox', 0, 0)");
    await client.execute("INSERT OR REPLACE INTO provider_wallets (provider_type, provider_id, environment, balance) VALUES ('car', 'drv', 'sandbox', 50000), ('car', 'own', 'sandbox', 0), ('car', 'drv', 'live', 50000), ('car', 'own', 'live', 0)");
    await setPlatformEnvironment("sandbox");
    const paySbx = await call("POST", "/car/deals/rent/pay", "drv", { assignmentId: "vasg_rent_sbx" });
    assert.equal(paySbx.status, 200, JSON.stringify(paySbx.body));
    // Live rent_paid_total stayed 0, only rent_paid_total_sandbox updated
    const rentRow = (await client.execute("SELECT rent_paid_total, rent_paid_total_sandbox FROM vehicle_assignments WHERE id = 'vasg_rent_sbx'")).rows[0];
    assert.equal(Number(rentRow.rent_paid_total), 0);
    assert.equal(Number(rentRow.rent_paid_total_sandbox), 10000);
    // Switching to live -> sandbox assignment cannot be paid in live (404)
    await setPlatformEnvironment("live");
    assert.equal((await call("POST", "/car/deals/rent/pay", "drv", { assignmentId: "vasg_rent_sbx" })).status, 404);
  });

  await t.test("TaxiPress: atomic boarding/cancellation rollback on wallet failure, recipient send denied, on-road removal blocked, future expiry fixed", async () => {
    await setPlatformEnvironment("live");
    await client.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('taxipress_enabled', '1'), ('taxipress_scheduled_departures_enabled', '1'), ('taxipress_ticket_sharing_enabled', '1')");
    await client.execute("INSERT INTO relay_routes (id, name, stage_a_name, stage_a_lat, stage_a_lng, stage_b_name, stage_b_lat, stage_b_lng, parcel_fare, active) VALUES ('rr_1', 'Kampala-Entebbe', 'Kampala', 0.31, 32.58, 'Entebbe', 0.06, 32.46, 5000, 1)");
    await client.execute("INSERT INTO taxipress_routes (id, relay_route_id, direction, fare_per_seat, active) VALUES ('tpr_1', 'rr_1', 'a_to_b', 5000, 1)");
    await client.execute("INSERT INTO taxipress_taxis (id, user_id, relay_route_id, plate, seats, seat_layout, status, passengers_enabled) VALUES ('tpx_1', 'r1', 'rr_1', 'UBC 100T', 14, '14', 'approved', 1)");
    await client.execute("INSERT INTO taxipress_queue (id, taxipress_route_id, taxi_id, driver_id, status, seats_total, seats_booked, boarding_at) VALUES ('tpq_1', 'tpr_1', 'tpx_1', 'r1', 'boarding', 14, 2, datetime('now'))");

    // Booking 1: test atomic cancellation rollback on injected users wallet failure
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_tp1', 'cust', 'tp1', 'live')");
    await client.execute("INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, environment, is_ride) VALUES ('ord_tp1', 'l_tp1', 'cust', 'r1', 'Shop', 'parcel', 'escrow', 5000, 'live', 1)");
    await client.execute("INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay_tp1', 'ord_tp1', 'collection', 'wallet', 5000, 'UGX', 'successful')");
    await client.execute("INSERT INTO taxipress_bookings (id, order_id, queue_id, taxipress_route_id, passenger_id, driver_id, seats, fare_per_seat, amount, payment_method, ticket_code, status, environment) VALUES ('tpb_1', 'ord_tp1', 'tpq_1', 'tpr_1', 'cust', 'r1', 1, 5000, 5000, 'app', 'TXP-CANCEL1', 'booked', 'live')");

    // Recipient cannot redirect buyer's ticket (denied as not_found to avoid disclosing ticket existence)
    const badSend = await sendTicket("tpb_1", "cust2", { name: "Hijack", phone: "+256701111111" });
    assert.ok("error" in badSend && badSend.status === 404);

    // Injected wallet refund failure rolls back cancellation cleanly
    const custBalBefore = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
    await client.execute("CREATE TRIGGER fail_cust_refund BEFORE UPDATE ON users BEGIN SELECT RAISE(ABORT, 'injected_refund_fail'); END;");
    await assert.rejects(() => cancelBooking("cust", "tpb_1"));
    assert.equal((await client.execute("SELECT status FROM taxipress_bookings WHERE id = 'tpb_1'")).rows[0].status, "booked");
    assert.equal((await client.execute("SELECT COUNT(*) AS n FROM taxipress_refunds WHERE booking_id = 'tpb_1'")).rows[0].n, 0);
    await client.execute("DROP TRIGGER fail_cust_refund");
    const cancelled = await cancelBooking("cust", "tpb_1");
    assert.equal(cancelled.refunded, 5000);
    const custBalAfter = Number((await client.execute("SELECT wallet_balance FROM users WHERE id = 'cust'")).rows[0].wallet_balance);
    assert.equal(custBalAfter, custBalBefore + 5000);

    // Booking 2: test atomic boarding rollback on injected riders wallet failure
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_tp2', 'cust', 'tp2', 'live')");
    await client.execute("INSERT INTO orders (id, list_id, customer_id, rider_id, stage, type, payment_rail, estimated_total, environment, is_ride) VALUES ('ord_tp2', 'l_tp2', 'cust', 'r1', 'Shop', 'parcel', 'escrow', 5000, 'live', 1)");
    await client.execute("INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES ('pay_tp2', 'ord_tp2', 'collection', 'wallet', 5000, 'UGX', 'successful')");
    await client.execute("INSERT INTO taxipress_bookings (id, order_id, queue_id, taxipress_route_id, passenger_id, driver_id, seats, fare_per_seat, amount, payment_method, ticket_code, status, environment) VALUES ('tpb_2', 'ord_tp2', 'tpq_1', 'tpr_1', 'cust', 'r1', 1, 5000, 5000, 'app', 'TXP-BOARD2', 'booked', 'live')");

    const riderBalBefore = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'r1'")).rows[0].wallet_balance);
    await client.execute("CREATE TRIGGER fail_tp_board BEFORE UPDATE ON riders BEGIN SELECT RAISE(ABORT, 'injected_board_fail'); END;");
    await assert.rejects(() => confirmBoarding("r1", "TXP-BOARD2"));
    assert.equal((await client.execute("SELECT status FROM taxipress_bookings WHERE id = 'tpb_2'")).rows[0].status, "booked");
    assert.equal((await client.execute("SELECT stage FROM orders WHERE id = 'ord_tp2'")).rows[0].stage, "Shop");
    await client.execute("DROP TRIGGER fail_tp_board");
    const boarded = await confirmBoarding("r1", "TXP-BOARD2");
    assert.ok(boarded.driverAmount > 0);
    const riderBalAfter = Number((await client.execute("SELECT wallet_balance FROM riders WHERE user_id = 'r1'")).rows[0].wallet_balance);
    assert.equal(riderBalAfter, riderBalBefore + boarded.driverAmount);

    // Staff removeFromLine blocked while boarded passenger is on taxi
    await assert.rejects(() => removeFromLine("tpq_1"), (err: any) => err?.status === 409 && err?.code === "passengers_on_board");

    // Expired unpaid future ticket expires even when unrelated successful payments exist in payments table
    await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l_tpf', 'cust', 'tpf', 'live')");
    await client.execute("INSERT INTO orders (id, list_id, customer_id, stage, type, payment_rail, estimated_total, environment, is_ride) VALUES ('ord_tpf', 'l_tpf', 'cust', 'Match', 'parcel', 'escrow', 5000, 'live', 1)");
    await client.execute("INSERT INTO taxipress_departures (id, taxipress_route_id, taxi_id, environment, departs_at, capacity, fare_per_seat, cutoff_minutes, checkin_minutes, grace_minutes, spacing_minutes, free_cancel_minutes, retention_percent, fee_to, created_by) VALUES ('tpd_1', 'tpr_1', 'tpx_1', 'live', datetime('now', '+2 hours'), 14, 5000, 15, 30, 15, 30, 60, 10, 'platform', 'finance_adm')");
    await client.execute("INSERT INTO taxipress_future_tickets (id, departure_id, passenger_id, environment, order_id, seats, fare_per_seat, amount, details_json, pay_by, ticket_code, request_id, state) VALUES ('tpf_exp', 'tpd_1', 'cust', 'live', 'ord_tpf', 1, 5000, 5000, '{}', datetime('now', '-30 minutes'), 'TPF-EXP1', 'req-exp-1', 'reserved')");
    await customerFutureTickets("cust");
    const expState = (await client.execute("SELECT state FROM taxipress_future_tickets WHERE id = 'tpf_exp'")).rows[0].state;
    assert.equal(expState, "cancelled", "unpaid expired future ticket must expire despite unrelated payments in payments table");
  });
});
