import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { setCarSettings, setPlatformEnvironment, setSetting } from "../lib/settings.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";
import { resetSchemaCache } from "../lib/schema.js";
import { orderRoutes } from "../orders/routes.js";
import { carAdminRoutes } from "./admin-routes.js";
import { adminRoutes } from "../admin/routes.js";
import { carRoutes } from "./routes.js";
import { categoryFare } from "./service.js";
import { hasTripScheduleConflict } from "./carpool.js";

const SCHEDULED = { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 };
const CARPOOL = { enabled: false, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 };
const SELFDRIVE = { enabled: false, platformPercent: 10, maxDays: 7, minDeposit: 50000, approveWithinHours: 12, overtimeGraceHours: 3, inspectionsRequired: false };
const DEALS = { enabled: false, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 };
const BASE_SETTINGS = {
  enabled: true, onDemandEnabled: true, matchingMode: "customer_selects" as const, shares: { owner: 60, driver: 30, platform: 10 }, maxPickupKm: 10,
  withdrawalsEnabled: true, withdrawalMinAmount: 1000, scheduled: SCHEDULED, carpool: CARPOOL, selfDrive: SELFDRIVE,
  vehiclePhotos: { max: 8, minRequired: 0 }, kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false }, deals: DEALS,
};

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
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

async function setup() {
  process.env.JWT_SECRET = "local-car-special-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await setPlatformEnvironment("sandbox");
  await setCarSettings({ ...BASE_SETTINGS, sandboxDemo: false });
  await turnOffIncentives();
  for (const [id, role] of [["cust", "customer"], ["lux_owner", "customer"], ["lux_drv", "customer"], ["amb_owner", "customer"], ["amb_drv", "customer"], ["admin", "admin"]]) {
    await client.execute({ sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'h', ?)", args: [id, id, id, role] });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'admin'");
  const app = new Hono().route("/v1", orderRoutes).route("/v1", carRoutes).route("/v1", carAdminRoutes).route("/v1", adminRoutes);
  const tokens: Record<string, string> = {};
  for (const [id, role] of [["cust", "customer"], ["lux_drv", "customer"], ["amb_drv", "customer"], ["admin", "admin"]] as const) tokens[id] = await signToken({ sub: id, role });
  const call = (method: string, path: string, who: string, body?: unknown) =>
    app.request(`/v1${path}`, { method, headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async (res: Response) => (await res.json()) as Record<string, any>;
  /** An approved, online driver with an approved vehicle of this category, standing at the pickup point. */
  const driverOnline = async (owner: string, driver: string, categoryId: string, plate: string, at = { lat: 0.3, lng: 32.58 }) => {
    await client.execute({ sql: "INSERT OR IGNORE INTO car_partners (user_id, owner_status, driver_status) VALUES (?, 'approved', 'none')", args: [owner] });
    await client.execute({ sql: "INSERT OR IGNORE INTO car_partners (user_id, owner_status, driver_status, licence_key, licence_expiry) VALUES (?, 'none', 'approved', 'test-licence', '2100-01-01')", args: [driver] });
    await client.execute({ sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES (?, ?, ?, ?, 'Test', 'Car', 'approved')", args: [`veh_${plate}`, owner, categoryId, plate] });
    await client.execute({ sql: "INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, status) VALUES (?, ?, ?, 'active')", args: [`asg_${plate}`, `veh_${plate}`, driver] });
    await client.execute({ sql: "INSERT OR REPLACE INTO car_driver_state (driver_id, vehicle_id, online, lat, lng) VALUES (?, ?, 1, ?, ?)", args: [driver, `veh_${plate}`, at.lat, at.lng] });
    await client.execute({
      sql: `INSERT INTO vip_vehicle_inventory (vehicle_id, environment, passenger_seats, luggage_pieces, wheelchair_accessible, extras_json, verification_expires_at, verified_by)
            SELECT ?, 'sandbox', seats, 4, 1, ?, '2100-01-01T00:00:00.000Z', 'admin' FROM vehicle_categories WHERE id = ? AND service_group = 'luxury'`,
      args: [`veh_${plate}`, JSON.stringify([{kind:"child_seat",quantity:1,unitPrice:15000},{kind:"flowers",quantity:1,unitPrice:10000},{kind:"airport_meet",quantity:1,unitPrice:3000},{kind:"water",quantity:8,unitPrice:0}]), categoryId],
    });
  };
  return { client, call, json, driverOnline };
}

const trip = { pickupLat: 0.3, pickupLng: 32.58, destinationLat: 0.35, destinationLng: 32.58, pickupAddress: "A", destinationAddress: "B" };

test("car categories: Luxury and Ambulance are added without touching what was there", async () => {
  const { client } = await setup();
  const rows = (await client.execute("SELECT id, kind, service_group, active, rate_per_km, rate_per_hour FROM vehicle_categories ORDER BY sort, id")).rows;
  const byId = Object.fromEntries(rows.map((r) => [String(r.id), r]));
  assert.equal(byId["peebee-cargo-van"].kind, "cargo");
  assert.equal(byId["peebee-cargo-van"].service_group, "standard", "existing categories are ordinary");
  assert.equal(rows.filter((r) => r.service_group === "luxury").length, 3);
  assert.ok(rows.filter((r) => r.service_group === "luxury").every((r) => r.kind === "passenger" && r.active === 1 && Number(r.rate_per_hour) > 0));
  assert.equal(rows.filter((r) => r.service_group === "ambulance").length, 2);
  assert.ok(rows.filter((r) => r.service_group === "ambulance").every((r) => r.active === 1), "owners can register ambulances");
  await assert.rejects(() => client.execute("UPDATE vehicle_categories SET service_group = 'spaceship' WHERE id = 'peebee-cargo-van'"), "other groups are refused");
});

test("luxury: priced by the trip plus hours of hire, offered only where a car is near, and the note reaches the driver", async () => {
  const { client, call, json, driverOnline } = await setup();
  const config = await json(await call("GET", "/car/config", "cust"));
  const luxury = config.categories.filter((c: any) => c.service_group === "luxury");
  assert.equal(luxury.length, 3);
  assert.ok(luxury.every((c: any) => c.rate_per_hour > 0 && c.description));
  assert.ok(luxury.every((c: any) => Number(c.has_vehicles) === 0), "no approved luxury car yet");
  const ambulances = config.categories.filter((c: any) => c.service_group === "ambulance");
  assert.equal(ambulances.length, 2, "owners can see the ambulance types to register one");
  assert.ok(ambulances.every((c: any) => Number(c.has_vehicles) === 0), "customers are not shown an ambulance until one is approved");
  assert.equal(config.emergencyNumber, "999");
  assert.equal(config.maxHireHours, 24);

  const sedan = "peebee-luxury-sedan";
  const base = await json(await call("POST", "/car/quote", "cust", { categoryId: sedan, ...trip }));
  const hired = await json(await call("POST", "/car/quote", "cust", { categoryId: sedan, hireHours: 3, ...trip }));
  assert.equal(hired.fare - base.fare, 3 * 40000, "three hours at the hourly rate on top of the trip");
  assert.equal((await call("POST", "/car/quote", "cust", { categoryId: "peebee-cargo-van", hireHours: 2, ...trip })).status, 400, "only Luxury is hired by the hour");
  assert.equal((await call("POST", "/car/quote", "cust", { categoryId: sedan, hireHours: 25, ...trip })).status, 400, "no more than 24 hours");
  assert.equal(categoryFare({ service_group: "luxury", rate_per_km: 5000, minimum_fare: 60000, rate_per_hour: 40000 }, 2, 2), 60000 + 80000);

  const noCar = await call("POST", "/car/vip/quote", "cust", { categoryId: sedan, hireHours: 2, note: "Wedding procession", ...trip });
  assert.equal(noCar.status, 409);
  assert.equal((await json(noCar)).error, "no_nearby_car");

  await driverOnline("lux_owner", "lux_drv", sedan, "UBA 001L");
  const withCar = (await json(await call("GET", "/car/config", "cust"))).categories.find((c: any) => c.id === sedan);
  assert.equal(Number(withCar.has_vehicles), 1, "an approved vehicle makes it available to customers");
  const input = { categoryId: sedan, hireHours: 2, note: "Wedding procession", ...trip };
  const quote = await json(await call("POST", "/car/vip/quote", "cust", input));
  const booked = await call("POST", "/car/bookings", "cust", { ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare });
  assert.equal(booked.status, 201, JSON.stringify(await booked.clone().json()));
  const order = (await json(booked)).order;
  assert.equal(order.estimated_total, base.fare + 2 * 40000);
  assert.equal(order.matching_mode, "first_to_claim", "VIP requires explicit acceptance by the offered chauffeur");
  const row = (await client.execute({ sql: "SELECT trip_note, hire_hours, category_id FROM car_bookings WHERE order_id = ?", args: [order.id] })).rows[0];
  assert.deepEqual({ note: row.trip_note, hours: Number(row.hire_hours), cat: row.category_id }, { note: "Wedding procession", hours: 2, cat: sedan });

  const jobs = await json(await call("GET", "/car/driver/jobs", "lux_drv"));
  assert.equal(jobs.jobs.length, 1);
  assert.equal(jobs.jobs[0].tripNote, null, "private event instructions stay out of the unassigned preview");
  assert.equal(jobs.jobs[0].customerName, null);
  assert.equal(jobs.jobs[0].hireHours, 2);
  assert.equal(jobs.jobs[0].categoryKind, "luxury");

  const later = { categoryId: sedan, scheduledFor: new Date(Date.now() + 5 * 3600_000).toISOString(), note: "Red carpet arrival", ...trip };
  const scheduledQuote = await json(await call("POST", "/car/vip/quote", "cust", later));
  assert.equal((await call("POST", "/car/bookings", "cust", { ...later, vipQuoteId: scheduledQuote.quoteId, vipExpectedFare: scheduledQuote.fare })).status, 201);
  const accepted = await call("POST", `/car/orders/${order.id}/claim`, "lux_drv");
  assert.equal(accepted.status, 200, await accepted.clone().text());
  const active = await json(await call("GET", "/car/driver/active", "lux_drv"));
  assert.equal(active.active.trip_note, "Wedding procession");

  await client.execute({ sql: "UPDATE orders SET stage='Arrived',pin_code='4826' WHERE id=?", args: [order.id] });
  assert.equal((await call("POST", `/orders/${order.id}/picked-up`, "lux_drv", { pin: "1111" })).status, 409);
  assert.equal((await call("POST", `/orders/${order.id}/picked-up`, "lux_drv", { pin: "4826" })).status, 200);
  assert.equal((await call("POST", `/orders/${order.id}/handover`, "cust", { pin: "4826" })).status, 409, "unfunded service cannot start");
  await client.execute({ sql: "INSERT INTO payments (id, order_id, type, amount, status) VALUES ('vip-test-paid', ?, 'collection', ?, 'successful')", args: [order.id, quote.fare] });
  const start = await json(await call("POST", `/orders/${order.id}/handover`, "cust", { pin: "4826" }));
  assert.equal(start.order.stage, "PickedUp", "trip arrival cannot complete the retained service");
  assert.equal(Date.parse(start.hire.endsAt) - Date.parse(start.hire.startedAt), 7_200_000);
  assert.equal((await call("POST", `/orders/${order.id}/settle`, "lux_drv")).status, 409);
  assert.equal((await call("POST", `/orders/${order.id}/chauffeur-completion`, "lux_drv")).status, 409);
  await client.execute({ sql: "UPDATE order_events SET created_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-121 minutes') WHERE id=?", args: [`chauffeur-start:${order.id}`] });
  assert.equal((await call("POST", `/orders/${order.id}/chauffeur-completion`, "amb_drv")).status, 403);
  assert.equal((await call("POST", `/orders/${order.id}/chauffeur-completion`, "lux_drv")).status, 200);
  assert.equal((await json(await call("POST", `/orders/${order.id}/handover`, "cust", { pin: "4826" }))).order.stage, "PickedUp", "retrying arrival is never final acknowledgment");
  const handover = await call("POST", `/orders/${order.id}/handover`, "cust", { pin: "4826", confirmChauffeurService: true });
  assert.equal(handover.status, 200, await handover.clone().text());
  assert.equal((await json(handover)).order.stage, "Handover");
});

test("retained hire wallet extension, approved early refund and immutable settlement run once", async () => {
  const { client, call, json, driverOnline } = await setup();
  const categoryId = "peebee-luxury-sedan";
  await client.execute("UPDATE users SET wallet_balance_sandbox=500000 WHERE id='cust'");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('cust')");
  await driverOnline("lux_owner", "lux_drv", categoryId, "VIP FIN");
  const input = { categoryId, hireHours: 2, ...trip };
  const quote = await json(await call("POST", "/car/vip/quote", "cust", input));
  const booked = await call("POST", "/car/bookings", "cust", { ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare });
  assert.equal(booked.status, 201, await booked.clone().text());
  const { order } = await json(booked);
  const id = String(order.id);
  assert.equal((await call("POST", `/car/orders/${id}/claim`, "lux_drv")).status, 200);
  const checkout = await json(await call("GET", `/orders/${id}/checkout`, "cust"));
  const fund = await call("POST", `/orders/${id}/fund`, "cust", { paymentMethod:"wallet", useWallet:true, acceptedAmount:checkout.wallet });
  assert.equal(fund.status, 200, await fund.clone().text());
  assert.equal((await json(fund)).payment.status, "successful");
  const depart = await call("POST", `/orders/${id}/deliver`, "lux_drv");
  assert.equal(depart.status, 200, await depart.clone().text());
  const info = await json(await call("GET", `/orders/${id}`, "cust"));
  const pin = info.order.pin_code;
  assert.equal((await call("POST", `/orders/${id}/arrived`, "lux_drv")).status, 200);
  assert.equal((await call("POST", `/orders/${id}/picked-up`, "lux_drv", { pin })).status, 200);
  assert.equal((await call("POST", `/orders/${id}/handover`, "cust", { pin })).status, 200);
  const extension = await call("POST", `/orders/${id}/vip-adjustments/propose`, "lux_drv", { kind: "extension", hours: 1, reason: "Extended event" });
  assert.equal(extension.status, 201, await extension.clone().text());
  const extensionId = (await json(extension)).adjustmentId;
  const decision = `/orders/${id}/vip-adjustments/${extensionId}/decision`;
  assert.equal((await call("POST", decision, "amb_drv", { approve: true, amount: 40_000 })).status, 404);
  assert.equal((await call("POST", decision, "cust", { approve: true, amount: 1 })).status, 409);
  for (let attempt = 0; attempt < 2; attempt++) {
    const approved = await call("POST", decision, "cust", { approve: true, amount: 40_000 });
    assert.equal(approved.status, 200, await approved.clone().text());
  }
  assert.equal(Number((await client.execute({ sql: "SELECT COUNT(*) AS n FROM payments WHERE order_id=? AND type='collection'", args: [id] })).rows[0].n), 2);
  const pause = await call("POST", `/orders/${id}/vip-adjustments/propose`, "lux_drv", { kind:"break", minutes:15, reason:"Agreed break" });
  assert.equal(pause.status, 201, await pause.clone().text());
  const pauseId = (await json(pause)).adjustmentId;
  const paused = await call("POST", `/orders/${id}/vip-adjustments/${pauseId}/decision`, "cust", { approve:true, amount:0 });
  assert.equal(paused.status, 200, await paused.clone().text());
  const pausedInfo = await json(await call("GET", `/car/bookings/${id}/info`, "cust"));
  assert.ok(Date.parse(pausedInfo.hire.pausedUntil) > Date.now());
  assert.equal(Number((await client.execute({ sql:"SELECT COUNT(*) AS n FROM payments WHERE order_id=? AND type='collection'",args:[id] })).rows[0].n), 2);
  await client.execute({ sql:"UPDATE vip_hire_adjustments SET decided_at=strftime('%Y-%m-%dT%H:%M:%fZ','now','-16 minutes'),proposed_end_at=strftime('%Y-%m-%dT%H:%M:%fZ',proposed_end_at,'-16 minutes') WHERE id=?",args:[pauseId] });
  const end = await call("POST", `/orders/${id}/vip-adjustments/propose`, "lux_drv", { kind: "early_end", reason: "Guest released the car" });
  assert.equal(end.status, 201, await end.clone().text());
  const endId = (await json(end)).adjustmentId;
  const amount = Number((await client.execute({ sql: "SELECT amount FROM vip_hire_adjustments WHERE id=?", args: [endId] })).rows[0].amount);
  assert.ok(amount > 0 && amount <= 120_000);
  const agreed = await call("POST", `/orders/${id}/vip-adjustments/${endId}/decision`, "cust", { approve:true, amount });
  assert.equal(agreed.status, 200, await agreed.clone().text());
  assert.equal((await call("POST", `/orders/${id}/handover`, "cust", { pin, confirmChauffeurService:true })).status, 409);
  const review = `/admin/car/vip-adjustments/${endId}/review`;
  assert.equal((await call("POST", review, "cust", { approve:true, reason:"unauthorized" })).status, 403);
  for (let attempt = 0; attempt < 2; attempt++) {
    const reviewed = await call("POST", review, "admin", { approve:true, reason:"Verified early release in synthetic fixture" });
    assert.equal(reviewed.status, 200, await reviewed.clone().text());
  }
  assert.deepEqual((await client.execute({sql:"SELECT count(*) AS n, SUM(amount) AS total FROM payments WHERE order_id=? AND type='refund'",args:[id]})).rows.map((r) => [Number(r.n),Number(r.total)]), [[1,amount]]);
  await client.execute("UPDATE vehicle_categories SET owner_share_percent=0,driver_share_percent=0,platform_share_percent=100 WHERE id='peebee-luxury-sedan'");
  assert.equal((await call("POST", `/orders/${id}/handover`, "cust", { pin, confirmChauffeurService:true })).status, 200);
  assert.equal((await call("POST", `/orders/${id}/settle`, "lux_drv")).status, 200);
  assert.equal((await call("POST", `/orders/${id}/settle`, "lux_drv")).status, 200);
  assert.equal((await call("POST", `/admin/orders/${id}/refund-to-wallet`, "admin")).status, 409);
  const split = (await client.execute({ sql:"SELECT owner_amount,driver_amount,platform_amount,pool_amount FROM car_bookings WHERE order_id=?",args:[id] })).rows[0];
  assert.ok(Number(split.owner_amount) > 0 && Number(split.driver_amount) > 0);
  assert.equal(Number(split.owner_amount) + Number(split.driver_amount) + Number(split.platform_amount), Number(split.pool_amount));
});

test("one reservation wins an overlapping confirmed interval and declined VIP can be replaced explicitly", async () => {
  const { call, json, driverOnline } = await setup();
  const categoryId = "peebee-luxury-sedan";
  await driverOnline("lux_owner", "lux_drv", categoryId, "VIP A");
  await driverOnline("amb_owner", "amb_drv", categoryId, "VIP B");
  const when = new Date(Date.now() + 86_400_000).toISOString();
  async function book(scheduledFor: string, note: string) {
    const input = { categoryId, ...trip, scheduledFor, hireHours:2, note };
    const quote = await json(await call("POST","/car/vip/quote","cust",input));
    const booking = await call("POST","/car/bookings","cust",{...input,vipQuoteId:quote.quoteId,vipExpectedFare:quote.fare});
    assert.equal(booking.status, 201, await booking.clone().text());
    return String((await json(booking)).order.id);
  }
  const first = await book(when, "First request");
  const second = await book(when, "Second request");
  const firstClaim = await call("POST", `/car/orders/${first}/claim`, "lux_drv");
  assert.equal(firstClaim.status, 200, await firstClaim.clone().text());
  assert.equal(await hasTripScheduleConflict({
    environment: "sandbox", driverId: "lux_drv", vehicleId: "veh_VIP A",
    departAt: new Date(Date.parse(when) + 2 * 3_600_000), distanceKm: 5,
  }), true, "RideShare sees the retained interval beyond the transfer");
  assert.equal((await call("POST", `/car/orders/${second}/claim`, "lux_drv")).status, 409);
  assert.equal((await call("POST", `/car/vip/recovery/${first}/decline`, "lux_drv")).status, 200);
  assert.equal((await json(await call("GET", `/car/vip/recovery/${first}`, "cust"))).available, true);
  const offered = await call("POST", `/car/vip/recovery/${first}/offer`, "cust");
  assert.equal(offered.status, 200, await offered.clone().text());
  const offerId = (await json(offered)).offerId;
  const approval = await call("POST", `/car/vip/recovery/${first}/approve`, "cust", { offerId });
  assert.equal(approval.status, 200, await approval.clone().text());
  assert.equal((await call("POST", `/car/orders/${first}/claim`, "amb_drv")).status, 200);
});

test("VIP reviewed contracts cover each class, both modes, exact capacity, extras and durable replay", async () => {
  const { client, call, json, driverOnline } = await setup();
  for (const [suffix, seats] of [["sedan", 4], ["suv", 6], ["limo", 8]] as const) {
    const categoryId = `peebee-luxury-${suffix}`;
    await driverOnline("lux_owner", "lux_drv", categoryId, `VIP ${suffix}`);
    const schedule = new Date(Date.now() + 86_400_000).toISOString();
    const base = { categoryId, ...trip, scheduledFor: schedule, vipRequirements: {
      passengers: seats, luggage: 4, wheelchairAccessible: true,
      extras: [{kind:"child_seat",quantity:1},{kind:"flowers",quantity:1},{kind:"airport_meet",quantity:1},{kind:"water",quantity:1}],
    } };
    assert.equal((await call("POST", "/car/vip/quote", "cust", { ...base, vipRequirements: { ...base.vipRequirements, passengers: seats + 1 } })).status, 409);
    for (const hireHours of [undefined, 2]) {
      const input = { ...base, hireHours };
      const review = await call("POST", "/car/vip/quote", "cust", input);
      assert.equal(review.status, 200, await review.clone().text());
      const quote = await json(review);
      assert.equal(quote.passengerCapacity, seats);
      assert.equal(quote.hireHours, hireHours ?? 0);
      assert.equal(quote.fare, quote.tripAmount + quote.hireAmount + 28_000);
      const payload = { ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare };
      assert.equal((await call("POST", "/car/bookings", "cust", { ...payload, destinationLat: 0.34 })).status, 409);
      assert.equal((await call("POST", "/car/bookings", "amb_drv", payload)).status, 409);
      const [first, second] = await Promise.all([call("POST", "/car/bookings", "cust", payload), call("POST", "/car/bookings", "cust", payload)]);
      assert.equal(first.ok, true, await first.clone().text());
      assert.equal(second.ok, true, await second.clone().text());
      const booking = (await json(first)).order;
      assert.equal((await json(second)).order.id, booking.id);
      const info = await json(await call("GET", `/car/bookings/${booking.id}/info`, "cust"));
      assert.equal(info.vip.reserved, false);
      assert.equal(info.vip.vehicleId, null);
      const listed = await json(await call("GET", "/car/vip/bookings", "cust"));
      assert.ok(listed.bookings.some((b: any) => b.order_id === booking.id));
      await setPlatformEnvironment("live");
      assert.equal((await call("GET", `/car/bookings/${booking.id}/info`, "cust")).status, 404);
      assert.equal((await call("POST", "/car/vip/quote", "cust", input)).status, 403);
      await setPlatformEnvironment("sandbox");
    }
  }
  assert.equal((await client.execute("SELECT COUNT(*) AS count FROM vip_booking_quotes WHERE order_id IS NOT NULL")).rows[0].count, 6);
});

test("a custom premium class honours guest consent, credential validity, maintenance and quote expiry", async () => {
  const { client, call, json, driverOnline } = await setup();
  const categoryId = "vip-test-class";
  await client.execute("INSERT INTO vehicle_categories(id,kind,service_group,name,seats,rate_per_km,minimum_fare,rate_per_hour) VALUES ('vip-test-class','passenger','luxury','Event touring car',3,3500,82000,50000)");
  await driverOnline("lux_owner","lux_drv",categoryId,"VIP CUSTOM");
  await setSetting("ride_for_other_enabled","1");
  const scheduledFor = new Date(Date.now() + 86_400_000).toISOString();
  const input = { categoryId, ...trip, scheduledFor, passenger:{name:"Consenting fixture passenger",phone:"+256777555333"} };
  assert.equal((await call("POST","/car/vip/quote","cust",input)).status,409);
  const consenting = {...input,guestConsent:true};
  await client.execute("UPDATE car_partners SET licence_expiry='2000-01-01' WHERE user_id='lux_drv'");
  assert.equal((await call("POST","/car/vip/quote","cust",consenting)).status,409);
  await client.execute("UPDATE car_partners SET licence_expiry='2100-01-01' WHERE user_id='lux_drv'");
  await client.execute({sql:"INSERT INTO vip_vehicle_blackouts (id,vehicle_id,environment,starts_at,ends_at,reason) VALUES ('maintenance','veh_VIP CUSTOM','sandbox',?,?,'Maintenance')",args:[scheduledFor,new Date(Date.parse(scheduledFor)+3_600_000).toISOString()]});
  assert.equal((await call("POST","/car/vip/quote","cust",consenting)).status,409);
  await client.execute("DELETE FROM vip_vehicle_blackouts WHERE id='maintenance'");
  const quote = await json(await call("POST","/car/vip/quote","cust",consenting));
  assert.equal(quote.fare,82000);
  assert.equal(quote.passengerCapacity,3);
  await client.execute({sql:"UPDATE vip_booking_quotes SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?",args:[quote.quoteId]});
  assert.equal((await call("POST","/car/bookings","cust",{...consenting,vipQuoteId:quote.quoteId,vipExpectedFare:quote.fare})).status,409);
  assert.equal((await client.execute("SELECT count(*) AS n FROM car_bookings")).rows[0].n,0);
});

test("ambulance: now only, crew acceptance, private notes and safe request replay", async () => {
  const { client, call, json, driverOnline } = await setup();
  const ambulance = "peebee-ambulance-basic";
  await setCarSettings({ ...BASE_SETTINGS, emergencyNumber: "112" });
  assert.equal((await json(await call("GET", "/car/config", "cust"))).emergencyNumber, "112");

  const none = await call("POST", "/car/bookings", "cust", { categoryId: ambulance, note: "Chest pain", ...trip });
  assert.equal(none.status, 409);
  const noneBody = await json(none);
  assert.equal(noneBody.error, "no_nearby_car");
  assert.match(noneBody.message, /call 112/);

  assert.equal((await call("POST", "/car/bookings", "cust", { categoryId: ambulance, scheduledFor: new Date(Date.now() + 5 * 3600_000).toISOString(), ...trip })).status, 400, "no booking for later");

  await driverOnline("amb_owner", "amb_drv", ambulance, "UBA 999A");
  assert.equal(Number((await json(await call("GET", "/car/config", "cust"))).categories.find((c: any) => c.id === ambulance).has_vehicles), 1);
  // Even with on-demand taxi booking switched off, an ambulance can still be requested.
  await setCarSettings({ ...BASE_SETTINGS, onDemandEnabled: false });
  const note = "Fictional pickup instructions for the assigned crew";
  const input = { categoryId: ambulance, note, ...trip, ambulanceRequestId: "a03071a9-2eec-4388-b6d0-ac3a7ee02481" };
  const res = await call("POST", "/car/bookings", "cust", input);
  assert.equal(res.status, 201, JSON.stringify(await res.clone().json()));
  const order = (await json(res)).order;
  assert.equal(order.matching_mode, "first_to_claim");
  assert.equal(order.rider_id, null, "receiving a request is not crew acceptance");
  assert.equal(order.estimated_total, (await json(await call("POST", "/car/quote", "cust", { categoryId: ambulance, ...trip }))).fare);
  const replay = await call("POST", "/car/bookings", "cust", input);
  assert.equal(replay.status, 200);
  assert.equal((await json(replay)).order.id, order.id);
  const pool = (await json(await call("GET", "/car/driver/jobs", "amb_drv"))).jobs.find((j: any) => j.id === order.id);
  assert.ok(pool);
  assert.equal(pool.tripNote, null, "eligible but unassigned drivers cannot see patient notes");
  const row = (await client.execute({ sql: "SELECT trip_note FROM car_bookings WHERE order_id = ?", args: [order.id] })).rows[0];
  assert.equal(row.trip_note, note);
  const title = (await client.execute({ sql: "SELECT l.title FROM lists l JOIN orders o ON o.list_id = l.id WHERE o.id = ?", args: [order.id] })).rows[0].title;
  assert.equal(title, "Ambulance request");
  await client.execute({ sql: "UPDATE orders SET rider_id=?,stage='Match' WHERE id=?", args: ["amb_drv", order.id] });
  const assigned = (await json(await call("GET", "/car/driver/active", "amb_drv"))).active;
  assert.equal(assigned.trip_note, note);
  assert.equal((await json(await call("GET", "/car/driver/active", "lux_drv"))).active, null);

});

test("ambulance and luxury cars never count as ordinary taxis", async () => {
  const { call, json, driverOnline } = await setup();
  await driverOnline("lux_owner", "lux_drv", "peebee-luxury-sedan", "UBA 002L");
  await driverOnline("amb_owner", "amb_drv", "peebee-ambulance-basic", "UBA 998A");
  const options = await json(await call("GET", `/car/service-options?pickupLat=0.3&pickupLng=32.58&destinationLat=0.35&destinationLng=32.58`, "cust"));
  assert.ok(options.options.length > 0);
  assert.ok(options.options.every((o: any) => o.nearby === 0), "taxi availability ignores luxury and ambulance vehicles");
  const nearby = await json(await call("GET", "/car/category-nearby?categoryId=peebee-luxury-sedan&lat=0.3&lng=32.58", "cust"));
  assert.equal(nearby.nearby, 1);
  assert.equal((await json(await call("GET", "/car/category-nearby?categoryId=peebee-luxury-sedan&lat=10&lng=40", "cust"))).nearby, 0);
});

test("admin: categories carry the new kinds, the hourly rate and the description", async () => {
  const { client, call, json } = await setup();
  const made = await call("POST", "/admin/car/categories", "admin", { kind: "passenger", serviceGroup: "luxury", name: "Vintage wedding car", seats: 4, ratePerKm: 9000, minimumFare: 150000, ratePerHour: 90000, description: "1960s classic", active: true, sort: 25 });
  assert.equal(made.status, 201);
  const id = (await json(made)).id;
  const row = (await client.execute({ sql: "SELECT service_group, rate_per_hour, description FROM vehicle_categories WHERE id = ?", args: [id] })).rows[0];
  assert.deepEqual({ group: row.service_group, hourly: Number(row.rate_per_hour), description: row.description }, { group: "luxury", hourly: 90000, description: "1960s classic" });
  assert.equal((await call("POST", "/admin/car/categories", "admin", { kind: "spaceship", name: "x", ratePerKm: 1, minimumFare: 1 })).status, 400);
  assert.equal((await call("POST", "/admin/car/categories", "admin", { kind: "cargo", serviceGroup: "luxury", name: "x", ratePerKm: 1, minimumFare: 1 })).status, 400, "Luxury carries passengers");
});

test("ambulance transport display retains the requested Basic or ICU category in ordinary booking records", async () => {
  // Disposable synthetic Sandbox, no clinical claims, calls, dispatch or payment.
  const { client, call, json, driverOnline } = await setup();
  for (const [categoryId, categoryName, owner, driver, plate] of [
    ["peebee-ambulance-basic", "Ambulance", "amb_owner", "amb_drv", "TEST-BASIC"],
    ["peebee-ambulance-icu", "ICU ambulance", "lux_owner", "lux_drv", "TEST-ICU"],
  ]) {
    await driverOnline(owner, driver, categoryId, plate);
    const booked = await call("POST", "/car/bookings", "cust", { categoryId, ...trip });
    assert.equal(booked.status, 201, JSON.stringify(await booked.clone().json()));
    const { order } = await json(booked);
    const info = await json(await call("GET", `/car/bookings/${order.id}/info`, "cust"));
    assert.equal(info.categoryName, categoryName);
    assert.equal(info.serviceGroup, "ambulance");
    const job = (await json(await call("GET", "/car/driver/jobs", driver))).jobs.find((row: any) => row.id === order.id);
    assert.equal(job.requestedCategoryName, categoryName);
    // A mock assignment record is a transport status only.
    await client.execute({ sql: "UPDATE orders SET rider_id=?,stage='Match' WHERE id=?", args: [driver, order.id] });
    const active = (await json(await call("GET", "/car/driver/active", driver))).active;
    assert.equal(active.category_name, categoryName);
    assert.equal(active.category_kind, "ambulance");
    // Retire this disposable fixture before constructing the next ordinary request.
    await client.execute({ sql: "UPDATE orders SET stage='Cancelled' WHERE id=?", args: [order.id] });
    await client.execute({ sql: "UPDATE car_bookings SET status='cancelled' WHERE order_id=?", args: [order.id] });
  }
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM payments")).rows[0].n), 0);
  client.close();
});
