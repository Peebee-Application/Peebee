import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@libsql/client/node";
import { roleCountSelect } from "./role-count.js";

const demo = "u.id NOT LIKE 'prac\\_%' ESCAPE '\\'";

function legacy(role: "customer" | "rider"): string {
  return `SELECT COUNT(*) AS n FROM users u WHERE (
      EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = '${role}')
      OR (u.role = '${role}' AND NOT EXISTS (SELECT 1 FROM user_roles any_role WHERE any_role.user_id = u.id))
    ) AND ${demo}`;
}

test("overview role counts match the old predicate, including legacy rows and demo ids", async () => {
  const client = createClient({ url: "file::memory:" });
  try {
    await client.execute("CREATE TABLE users (id TEXT PRIMARY KEY, role TEXT NOT NULL)");
    await client.execute("CREATE TABLE user_roles (user_id TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (user_id, role))");
    await client.execute(`INSERT INTO users (id, role) VALUES
      ('legacy_customer', 'customer'),
      ('legacy_rider', 'rider'),
      ('prac_hidden', 'customer'),
      ('roles_customer', 'rider'),
      ('roles_rider_only', 'customer'),
      ('both', 'customer'),
      ('admin', 'admin')`);
    await client.execute(`INSERT INTO user_roles (user_id, role) VALUES
      ('roles_customer', 'customer'),
      ('roles_rider_only', 'rider'),
      ('both', 'customer'),
      ('both', 'rider')`);

    for (const role of ["customer", "rider"] as const) {
      const before = Number((await client.execute(legacy(role))).rows[0]!.n);
      const after = Number((await client.execute(roleCountSelect(role, demo, true))).rows[0]!.n);
      assert.equal(after, before, role);
    }
    assert.equal(Number((await client.execute(roleCountSelect("customer", demo, true))).rows[0]!.n), 3);
    assert.equal(Number((await client.execute(roleCountSelect("rider", demo, true))).rows[0]!.n), 3);
    assert.match(roleCountSelect("customer", demo, false), /u\.role = 'customer'/);
    assert.doesNotMatch(roleCountSelect("customer", demo, false), /user_roles/);
  } finally {
    client.close();
  }
});
