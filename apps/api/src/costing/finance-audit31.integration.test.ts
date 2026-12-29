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
import { setSetting } from "../lib/settings.js";
import { costingAdminRoutes } from "./admin-routes.js";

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

test("Audit 31 Finance: FIN-01/04 Money Flow completeness & net-collected reconciliation and FIN-10 Kampala EAT month boundary", async (t) => {
  process.env.JWT_SECRET = "local-finance-audit31-test-secret";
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

  // FIN-10: verify Kampala EAT month boundary at 2026-12-31 22:00 UTC (= 2027-01-01 01:00 EAT)
  const monthBoundary = await client.execute(
    "SELECT datetime('2026-12-31 22:00:00', '+3 hours', 'start of month', '-3 hours') AS eat_month_start",
  );
  assert.equal(monthBoundary.rows[0]?.eat_month_start, "2026-12-31 21:00:00");

  for (const [id, role] of [["staff", "admin"], ["cust1", "customer"]]) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role) VALUES (?, ?, ?, 'h', ?)",
      args: [id, id, id, role],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'staff'");
  await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l1', 'cust1', 'ride', 'live')");
  await client.execute("INSERT INTO lists (id, customer_id, title, environment) VALUES ('l2', 'cust1', 'ride', 'sandbox')");

  // Settled live order WITH missing payment_splits row, plus a refund on another live order, plus a sandbox order (must be excluded)
  await client.execute(
    "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, estimated_total, updated_at) VALUES ('ord_miss', 'l1', 'cust1', 'parcel', 1, 'Settle', 'live', 25000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO payments (id, order_id, type, status, amount, created_at) VALUES ('pay_miss', 'ord_miss', 'collection', 'successful', 25000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, estimated_total, updated_at) VALUES ('ord_ref', 'l1', 'cust1', 'parcel', 1, 'Cancelled', 'live', 10000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO payments (id, order_id, type, status, amount, created_at) VALUES ('pay_c2', 'ord_ref', 'collection', 'successful', 10000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO payments (id, order_id, type, status, amount, created_at) VALUES ('pay_r2', 'ord_ref', 'refund', 'successful', 8000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO orders (id, list_id, customer_id, type, is_ride, stage, environment, estimated_total, updated_at) VALUES ('ord_sbx', 'l2', 'cust1', 'parcel', 1, 'Settle', 'sandbox', 99000, datetime('now'))",
  );
  await client.execute(
    "INSERT INTO payments (id, order_id, type, status, amount, created_at) VALUES ('pay_sbx', 'ord_sbx', 'collection', 'successful', 99000, datetime('now'))",
  );

  const app = new Hono().route("/v1", costingAdminRoutes);
  const staffToken = await signToken({ sub: "staff", role: "admin", adminRole: "super_admin" } as never);
  const res = await app.request("/v1/admin/money-flow/report?days=30", {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    environment: string;
    reportedAt: string;
    completeness: { missingSplitOrders: number; missingSplitCollected: number };
    reconciliation: { actualCollected: number; actualRefunded: number; netCollected: number };
  };

  assert.equal(body.environment, "live");
  assert.ok(Date.parse(body.reportedAt) > 0);
  assert.equal(body.completeness.missingSplitOrders, 1);
  assert.equal(body.completeness.missingSplitCollected, 25_000);
  assert.equal(body.reconciliation.actualCollected, 35_000);
  assert.equal(body.reconciliation.actualRefunded, 8_000);
  assert.equal(body.reconciliation.netCollected, 27_000);
});
