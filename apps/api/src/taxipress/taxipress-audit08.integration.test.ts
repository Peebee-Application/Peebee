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
import { orderRoutes } from "../orders/routes.js";
import { relayRoutes } from "../relay/routes.js";
import { cancelTermsFor, freeCancelUntilIso } from "./cancel-terms.js";
import { taxipressRoutes } from "./routes.js";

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
      return {
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
}

const KAMPALA = { lat: 0.3136, lng: 32.5811 };
const ENTEBBE = { lat: 0.0512, lng: 32.4637 };

test("TP-DA05: free cancellation uses exact millisecond deadline instead of completed-minute floor", () => {
  const settings = { freeCancelMinutes: 5, cancelRetentionPercent: 20 };
  const base = {
    status: "booked",
    queueStatus: "in_line",
    method: "app" as const,
    amount: 10_000,
    collected: 10_000,
    createdAt: "2026-12-29 10:00:00",
  };
  assert.equal(freeCancelUntilIso(base.createdAt, 5), "2026-12-29T10:05:00.000Z");

  const atDeadline = cancelTermsFor(base, settings, Date.parse("2026-12-29T10:05:00.000Z"));
  assert.equal(atDeadline.free, true);
  assert.equal(atDeadline.fee, 0);
  assert.equal(atDeadline.refund, 10_000);

  const oneSecPast = cancelTermsFor(base, settings, Date.parse("2026-12-29T10:05:01.000Z"));
  assert.equal(oneSecPast.free, false);
  assert.equal(oneSecPast.fee, 2_000);
  assert.equal(oneSecPast.refund, 8_000);

  const fiftyNinePast = cancelTermsFor(base, settings, Date.parse("2026-12-29T10:05:59.000Z"));
  assert.equal(fiftyNinePast.free, false);
  assert.equal(fiftyNinePast.fee, 2_000);
  assert.equal(fiftyNinePast.refund, 8_000);
});

test("TP-DA01: TaxiPress booking snapshots commission rules so later settings changes do not alter boarding settlement", async (t) => {
  const client = createClient({ url: "file::memory:" });
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "taxipress-audit08-tests-only";
  t.after(() => {
    process.env.JWT_SECRET = previousSecret;
    client.close();
  });
  for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  resetSchemaCache();

  const people: Array<[string, string]> = [["staff", "admin"], ["d1", "customer"], ["p1", "customer"]];
  for (const [id, role] of people) {
    await client.execute({ sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'hash', ?)", args: [id, id, id, role] });
  }
  await client.execute("INSERT INTO personal_wallets (user_id) SELECT id FROM users WHERE role='customer'");
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'staff'");
  await client.execute("UPDATE users SET wallet_balance = 50000 WHERE id = 'p1'");

  const app = new Hono().route("/v1", orderRoutes).route("/v1", relayRoutes).route("/v1", taxipressRoutes);
  const tokens = Object.fromEntries(await Promise.all(people.map(async ([sub, role]) => [sub, await signToken({ sub, role } as never)] as const)));
  const call = (who: string, path: string, body?: object, method?: string) => app.request(`/v1/${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = async <T = Record<string, unknown>>(res: Response) => (await res.json()) as T;

  const relay = await json<{ id: string }>(await call("staff", "admin/relay/routes", {
    name: "Kampala - Entebbe", stageAName: "Kampala Stage", stageALat: KAMPALA.lat, stageALng: KAMPALA.lng,
    stageBName: "Entebbe Stage", stageBLat: ENTEBBE.lat, stageBLng: ENTEBBE.lng, parcelFare: 5000,
  }));
  const route = await json<{ id: string }>(await call("staff", "admin/taxipress/routes", { relayRouteId: relay.id, direction: "a_to_b", farePerSeat: 10000, active: true }));
  assert.equal((await call("staff", "admin/taxipress/settings", { enabled: true, commissionType: "percent", commissionDigitalPercent: 10, commissionCashPercent: 10, maxCashBookings: 5 }, "PUT")).status, 200);

  assert.equal((await call("d1", "taxipress/taxi/apply", { relayRouteId: relay.id, plate: "UBA 808A", seatLayout: "14" })).status, 201);
  const taxis = await json<{ taxis: Array<{ id: string }> }>(await call("staff", "admin/taxipress/taxis"));
  assert.equal((await call("staff", `admin/taxipress/taxis/${taxis.taxis[0]!.id}`, { status: "approved" })).status, 200);
  assert.equal((await call("d1", "taxipress/driver/join", { routeId: route.id, ...KAMPALA })).status, 201);
  const { line } = await json<{ line: Array<{ id: string }> }>(await call("p1", `taxipress/routes/${route.id}/queue`));

  // Book 1 seat at 10% commission and fund via wallet
  const booked = await json<{ booking: { id: string; orderId: string; ticketCode: string }; order: { id: string } }>(
    await call("p1", "taxipress/bookings", { queueId: line[0]!.id, seats: 1, payment: "app" }),
  );
  assert.ok(booked.booking?.ticketCode);
  assert.equal((await call("p1", `orders/${booked.order.id}/fund`, { paymentMethod: "wallet", useWallet: true })).status, 200);

  // Admin raises commission to 25% AFTER booking and BEFORE boarding
  assert.equal((await call("staff", "admin/taxipress/settings", { enabled: true, commissionType: "percent", commissionDigitalPercent: 25, commissionCashPercent: 25, maxCashBookings: 5 }, "PUT")).status, 200);

  assert.equal((await call("d1", "taxipress/driver/boarding", {})).status, 200);
  const boardRes = await call("d1", "taxipress/driver/board", { code: booked.booking.ticketCode });
  assert.equal(boardRes.status, 200);
  const boardBody = await json<{ commission: number; driverAmount: number }>(boardRes);
  assert.equal(boardBody.commission, 1_000, "boarding settlement must use booked 10% snapshot, not post-booking 25%");
  assert.equal(boardBody.driverAmount, 9_000);
});
