import assert from "node:assert/strict";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { hasColumn, hasTable, resetSchemaCache, tableExistsCheap, tablesExist } from "./schema.js";

test("schema probes are remembered on the isolate, and a missing table is noticed after the cache is cleared", async () => {
  const client = createClient({ url: "file::memory:" });
  let reads = 0;
  try {
    await client.execute("CREATE TABLE widgets (id TEXT PRIMARY KEY, name TEXT)");
    const prepare = (sql: string) => ({
      sql, args: [] as unknown[],
      bind(...args: unknown[]) { this.args = args; return this; },
      async all() {
        reads++;
        const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
        return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
      },
    });
    setD1Binding({ prepare } as unknown as D1Database);
    resetSchemaCache();

    assert.equal(await hasTable("widgets"), true);
    assert.equal(await tableExistsCheap("widgets"), true);
    assert.equal(await tablesExist(["widgets", "widgets"]), true);
    assert.equal(await hasColumn("widgets", "name"), true);
    assert.equal(await hasColumn("widgets", "name"), true);
    assert.equal(reads, 2, "a present table and one of its columns are each read once");

    assert.equal(await hasTable("missing"), false);
    const afterMiss = reads;
    assert.equal(await tableExistsCheap("missing"), false);
    assert.equal(reads, afterMiss, "a fresh miss is reused by the other helpers");

    await client.execute("CREATE TABLE missing (id TEXT)");
    assert.equal(await hasTable("missing"), false, "a hand-applied table stays hidden until the miss expires or the cache is cleared");
    resetSchemaCache();
    assert.equal(await hasTable("missing"), true);
  } finally {
    setD1Binding(undefined);
    resetSchemaCache();
    client.close();
  }
});
