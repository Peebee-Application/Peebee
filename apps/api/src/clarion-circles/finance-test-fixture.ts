import { readFileSync,readdirSync } from "node:fs";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { clarionCirclesRoutes } from "./routes.js";
import { circleFinanceRoutes } from "./finance-routes.js";
import { circleLedgerRoutes } from "../clarion-circle-ledger/routes.js";

export async function setupTestDb() {
  process.env.JWT_SECRET = "test-clarion-circle-meetings-jwt-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) {
      await client.execute(sql);
    }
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
    `INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES
      ('u_admin', '+256700000001', 'Amina Admin', 'h', 'customer', NULL),
      ('u_host', '+256700000002', 'Grace Host', 'h', 'customer', NULL),
      ('u_member', '+256700000003', 'Peter Member', 'h', 'customer', NULL),
      ('u_outsider', '+256700000004', 'External User', 'h', 'customer', NULL),
      ('u_removed', '+256700000005', 'Removed Member', 'h', 'customer', NULL),
      ('u_platform_admin', '+256700000099', 'Platform Admin', 'h', 'admin', 'super_admin')`,
  );

  await client.execute("UPDATE users SET account_code='PB-'||upper(id)");
  const [tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin] = await Promise.all([
    signToken({ sub: "u_admin", role: "customer" }),
    signToken({ sub: "u_host", role: "customer" }),
    signToken({ sub: "u_member", role: "customer" }),
    signToken({ sub: "u_outsider", role: "customer" }),
    signToken({ sub: "u_removed", role: "customer" }),
    signToken({ sub: "u_platform_admin", role: "admin" }),
  ]);

  const app = new Hono().route("/v1", clarionCirclesRoutes).route("/v1",circleFinanceRoutes).route("/v1",circleLedgerRoutes);
  const call = (path: string, method = "GET", token?: string, body?: unknown) =>
    app.request(`/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  return {
    client,
    call,
    tokens: { tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin },
  };
}
