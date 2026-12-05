import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import app from "./app.js";
import { signToken } from "./auth/jwt.js";
import { setD1Binding, type D1Database } from "./db/client.js";
import { splitSqlStatements } from "./db/split-sql.js";
import { resetSchemaCache } from "./lib/schema.js";

test("a server error tells an active signed-in admin what failed, and hides details from revoked admins and everyone else", async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "app-error-test-secret";
  const client = createClient({ url: "file::memory:" });
  try {
    for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
      for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) {
        await client.execute(sql);
      }
    }
    resetSchemaCache();
    const prepare = (sql: string) => ({
      sql,
      args: [] as unknown[],
      bind(...args: unknown[]) {
        this.args = args;
        return this;
      },
      async all() {
        const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
        return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
      },
    });
    setD1Binding({
      prepare,
      async batch(statements: ReturnType<typeof prepare>[]) {
        const queries = statements.map(({ sql, args }) => ({ sql, args: args as InArgs }));
        return (await client.batch(queries, "write")).map((r) => ({
          results: r.rows,
          success: true,
          meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) },
        }));
      },
    } as unknown as D1Database);

    await client.execute(
      "INSERT INTO users (id, phone, name, password_hash, role, admin_role, status) VALUES ('err-admin', '+256700999001', 'Admin', 'hash', 'admin', 'super_admin', 'active')",
    );
    // Drop a non-auth table so an admin route throws a 500 after auth passes
    await client.execute("DROP TABLE orders");

    const activeToken = await signToken({ sub: "err-admin", role: "admin" });
    const admin = await app.request("/v1/admin/stats", { headers: { Authorization: `Bearer ${activeToken}` } });
    const adminBody = (await admin.json()) as { error: string; message: string };
    assert.equal(admin.status, 500);
    assert.equal(adminBody.error, "internal_error");
    assert.match(adminBody.message, /^Server error \(admin only\):.*\/v1\/admin\/stats/);

    // Revoking the admin's session must hide internal error details too
    await client.execute("UPDATE users SET status = 'suspended' WHERE id = 'err-admin'");
    const suspended = await app.request("/v1/admin/stats", { headers: { Authorization: `Bearer ${activeToken}` } });
    assert.equal(suspended.status, 403);

    const anon = await app.request("/v1/admin/stats");
    assert.ok(anon.status === 401 || anon.status === 500);
    if (anon.status === 500) assert.equal(((await anon.json()) as { message: string }).message, "Something went wrong on our end. Please try again in a moment.");
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
