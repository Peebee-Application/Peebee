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
import { getCarSettings, setCarSettings, setSetting } from "../lib/settings.js";
import { carRoutes } from "./routes.js";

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

test("Audit 07 Ambulance: AMB-DA02 distinguishes operator-configured emergency number from default and AMB-DA03 marks clinical quotes provisional", async (t) => {
  process.env.JWT_SECRET = "local-ambulance-audit07-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  t.after(() => client.close());
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await setSetting("platform_environment", "live");
  await setCarSettings({ ...(await getCarSettings()), enabled: true });
  // Ensure car_emergency_number is not explicitly stored in settings initially
  await client.execute("DELETE FROM settings WHERE key = 'car_emergency_number'");

  await client.execute({
    sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES ('cust1', 'cust1', 'cust1', 'h', 'customer')",
    args: [],
  });
  const app = new Hono().route("/v1", carRoutes);
  const custToken = await signToken({ sub: "cust1", role: "customer" });

  // Before explicit operator configuration, emergencyNumberConfigured is false
  const s1 = await app.request("/v1/car/config", { headers: { Authorization: `Bearer ${custToken}` } });
  assert.equal(s1.status, 200);
  const b1 = (await s1.json()) as { emergencyNumber: string; emergencyNumberConfigured: boolean };
  assert.equal(b1.emergencyNumber, "999");
  assert.equal(b1.emergencyNumberConfigured, false);

  // After explicit operator configuration, emergencyNumberConfigured is true
  await setSetting("car_emergency_number", "112");
  const s2 = await app.request("/v1/car/config", { headers: { Authorization: `Bearer ${custToken}` } });
  assert.equal(s2.status, 200);
  const b2 = (await s2.json()) as { emergencyNumber: string; emergencyNumberConfigured: boolean };
  assert.equal(b2.emergencyNumber, "112");
  assert.equal(b2.emergencyNumberConfigured, true);

  // AMB-DA03: ambulance quote is explicitly flagged as provisionalClinicalQuote with fareNote
  const ambCat = await client.execute("SELECT id FROM vehicle_categories WHERE service_group = 'ambulance' LIMIT 1");
  const ambCatId = String(ambCat.rows[0]?.id);
  assert.ok(ambCatId);

  const qRes = await app.request("/v1/car/quote", {
    method: "POST",
    headers: { Authorization: `Bearer ${custToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      categoryId: ambCatId,
      pickupLat: 0.3136,
      pickupLng: 32.5811,
      destinationLat: 0.3476,
      destinationLng: 32.6,
    }),
  });
  assert.equal(qRes.status, 200);
  const qBody = (await qRes.json()) as { fare: number; provisionalClinicalQuote?: boolean; fareNote?: string };
  assert.ok(qBody.fare > 0);
  assert.equal(qBody.provisionalClinicalQuote, true);
  assert.match(String(qBody.fareNote ?? ""), /Indicative straight-line transport estimate/);
});
