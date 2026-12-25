import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setPlatformEnvironment } from "../lib/settings.js";
import { runInPractice } from "../db/practice-context.js";
import { checkoutAllowed, checkoutPolicy } from "./policy.js";

function bind(client:Client) {
  const prepare=(sql:string)=>({
    sql,args:[] as unknown[],
    bind(...args:unknown[]){this.args=args;return this;},
    async all(){const r=await client.execute({sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected}};},
  });
  setD1Binding({prepare,async batch(statements:ReturnType<typeof prepare>[]){
    return (await client.batch(statements.map(({sql,args})=>({sql,args:args as InArgs})),"write"))
      .map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected}}));
  }} as unknown as D1Database);
  resetSchemaCache();invalidateSettingsCache();
}

test("sandbox policies inherit per group and never activate in live or Practice",async()=>{
  const client=createClient({url:"file::memory:"});
  try {
    await client.execute("CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT,updated_at TEXT)");
    bind(client);
    await setPlatformEnvironment("sandbox");
    assert.equal(await checkoutPolicy("circle","a"),null);
    await client.execute(readFileSync("src/db/migrations/0337_sacco_checkout_policy.sql","utf8"));
    resetSchemaCache();
    await client.execute("INSERT INTO sacco_checkout_policy(product,scope_id,mode,updated_by) VALUES ('circle','*','digital','admin'),('circle','a','cash','admin'),('stage','*','cash','admin')");
    assert.equal(await checkoutPolicy("circle","a"),"cash");
    assert.equal(await checkoutPolicy("circle","b"),"digital");
    assert.equal(await checkoutAllowed("circle","a","digital"),false);
    assert.equal(await checkoutAllowed("circle","b","digital"),true);
    assert.equal(await checkoutPolicy("stage","a"),"cash");
    assert.equal(await runInPractice(()=>checkoutPolicy("circle","a")),null);
    await setPlatformEnvironment("live");
    assert.equal(await checkoutPolicy("circle","a"),null);
  } finally {
    setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();
  }
});
