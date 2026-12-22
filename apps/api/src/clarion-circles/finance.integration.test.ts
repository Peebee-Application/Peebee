import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import test from "node:test";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setSetting } from "../lib/settings.js";
import { clarionCirclesRoutes } from "./routes.js";
import { circleFinanceRoutes } from "./finance-routes.js";

async function setupTestDb() {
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

  const [tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin] = await Promise.all([
    signToken({ sub: "u_admin", role: "customer" }),
    signToken({ sub: "u_host", role: "customer" }),
    signToken({ sub: "u_member", role: "customer" }),
    signToken({ sub: "u_outsider", role: "customer" }),
    signToken({ sub: "u_removed", role: "customer" }),
    signToken({ sub: "u_platform_admin", role: "admin" }),
  ]);

  const app = new Hono().route("/v1", clarionCirclesRoutes).route("/v1",circleFinanceRoutes);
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


test("SACCO wallet lifecycle is atomic, private, isolated, and idempotent",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider}}=await setupTestDb();
 try {
 await setSetting("platform_environment","sandbox");
 await setSetting("clarion_circle_finance_enabled","1");
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id IN ('u_member','u_admin','u_host')");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member'),('u_admin','u_admin'),('u_host','u_host')");
 const res=await call("/clarion/circles","POST",tAdmin,{name:"Test savings circle"});
 assert.equal(res.status,201,await res.clone().text());const id=(await res.json()).circle.id;
 for(const [userId,role] of [["u_host","admin"],["u_member","member"]]){
  const r=await call("/clarion/circles/"+id+"/members","POST",tAdmin,{userId,role});assert.ok(r.ok,await r.text());
 }
 const base="/clarion/circles/"+id+"/finance";
 const c=await call(base,"POST",tAdmin,{name:"Test cycle",sharePrice:1000,maxLoanMultiple:3,reserveAmount:1000});
 assert.ok(c.ok,await c.clone().text());const cycle=base+"/"+(await c.json()).id;
 const outsider=await call(cycle,"GET",tOutsider);assert.equal(outsider.status,403);
 assert.equal((await call(cycle+"/collections","POST",tMember,{kind:"shares",shares:1,method:"wallet",requestKey:"before_acceptance"})).status,409);
 for(const token of [tMember,tAdmin,tHost])assert.ok((await call(cycle+"/accept","POST",token)).ok);
 const pay={kind:"shares",shares:10,method:"wallet",requestKey:"shares_member_001"};
 const p=await call(cycle+"/collections","POST",tMember,pay);assert.ok(p.ok,await p.clone().text()); assert.equal((await p.json()).status,"confirmed");
 const retry=await call(cycle+"/collections","POST",tMember,pay);assert.ok(retry.ok,await retry.clone().text());
 const p2=await call(cycle+"/collections","POST",tAdmin,{...pay,requestKey:"shares_admin_001"});
 assert.ok(p2.ok,await p2.clone().text());
 const bal=async(id:string)=>Number((await client.execute({sql:"SELECT wallet_balance_sandbox FROM users WHERE id=?",args:[id]})).rows[0].wallet_balance_sandbox);
 assert.equal(await bal("u_member"),90000);
 const l=await call(cycle+"/loans","POST",tMember,{amount:5000,reason:"Synthetic equipment",requestKey:"loan_001"});assert.ok(l.ok,await l.clone().text());
 const loan=cycle+"/loans/"+(await l.json()).id;
 assert.equal((await call(loan+"/vote","POST",tMember,{decision:"approve"})).status,403);
 assert.ok((await call(loan+"/vote","POST",tAdmin,{decision:"approve"})).ok);
 assert.equal((await call(loan+"/release","POST",tAdmin)).status,409);
 assert.ok((await call(loan+"/vote","POST",tHost,{decision:"approve"})).ok);
 const release=await call(loan+"/release","POST",tAdmin);assert.ok(release.ok,await release.clone().text());assert.equal(await bal("u_member"),95000);
 assert.ok((await call(loan+"/release","POST",tAdmin)).ok);assert.equal(await bal("u_member"),95000);
 const repayment=await call(cycle+"/collections","POST",tMember,{kind:"repayment",amount:5000,loanId:loan.split("/").at(-1),method:"wallet",requestKey:"repay_001"});
 assert.ok(repayment.ok,await repayment.clone().text());assert.equal(await bal("u_member"),90000);
 const recon=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Synthetic month end"});assert.ok(recon.ok,await recon.clone().text());
 const memberView=await (await call(cycle,"GET",tMember)).json();assert.equal(memberView.holdings.length,1);assert.equal(memberView.reconciliation.balanced,true);
 const corr=await call(cycle+"/corrections","POST",tMember,{referenceId:memberView.journal[0].id,note:"Review this receipt"});assert.ok(corr.ok,await corr.clone().text());
 const corrId=(await corr.json()).id;
 assert.ok((await call(cycle+"/close/vote","POST",tAdmin)).ok);
 assert.equal((await call(cycle+"/close","POST",tAdmin)).status,409);
 assert.ok((await call(cycle+"/close/vote","POST",tHost)).ok);
 assert.equal((await call(cycle+"/close","POST",tAdmin)).status,409);
 assert.ok((await call(cycle+"/corrections/"+corrId+"/resolve","POST",tAdmin,{note:"Verified statement; no balance correction required"})).ok);
 const close=await call(cycle+"/close","POST",tAdmin);assert.ok(close.ok,await close.clone().text());
 for(const id of ["u_member","u_admin"]){const release=await call(cycle+"/payouts/"+id+"/release","POST",tHost);assert.ok(release.ok,await release.clone().text());}
 assert.equal(await bal("u_member"),100000);assert.equal(await bal("u_admin"),100000);
 const final=await (await call(cycle,"GET",tAdmin)).json();assert.equal(final.cycle.status,"closed");assert.equal(final.reconciliation.balanced,true);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) s FROM users")).rows[0].s,0);
 await setSetting("platform_environment","live");assert.equal((await call(cycle,"GET",tMember)).status,503);
 await setSetting("clarion_circle_finance_live_enabled","1");assert.equal((await call(cycle,"GET",tMember)).status,404);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
test("sandbox external payment stays unconfirmed without provider proof, then settles exactly once", async()=>{
 const {client,call,tokens:{tAdmin,tMember}}=await setupTestDb();
 try{
 await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");
 const circle=(await (await call("/clarion/circles","POST",tAdmin,{name:"Sandbox external"})).json()).circle.id;
 assert.ok((await call("/clarion/circles/"+circle+"/members","POST",tAdmin,{userId:"u_member"})).ok);
 const base="/clarion/circles/"+circle+"/finance";
 const created=await call(base,"POST",tAdmin,{name:"External",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0});assert.ok(created.ok,await created.clone().text());
 const cycle=base+"/"+(await created.json()).id;
 assert.ok((await call(cycle+"/accept","POST",tMember)).ok);
 const input={kind:"shares",shares:2,method:"mobile_money",msisdn:"+256770000001",requestKey:"mobile_001"};
 const payment=await call(cycle+"/collections","POST",tMember,input);assert.ok(payment.ok,await payment.clone().text());const p=await payment.json();assert.equal(p.status,"pending");
 const initial=await (await call(cycle,"GET",tMember)).json();assert.equal(initial.holdings.length,0);assert.equal(initial.cycle.pool_balance,0);
 const second=await call(cycle+"/collections","POST",tMember,{...input,requestKey:"mobile_002"});assert.equal(second.status,409);
 // The existing deterministic mock adapter settles successful references after its elapsed interval.
 const row=(await client.execute({sql:"SELECT provider,provider_ref FROM clarion_circle_collections WHERE id=?",args:[p.id]})).rows[0];
 assert.ok(String(row.provider).endsWith("_mock"));assert.ok(row.provider_ref);
 await client.execute({sql:"UPDATE clarion_circle_collections SET created_at=datetime('now','-10 minutes') WHERE id=?",args:[p.id]});
 const result=await call(cycle+"/collections/"+p.id+"/check","POST",tMember);assert.ok(result.ok,await result.clone().text());const status=(await result.json()).status;
 assert.ok(status==="failed"||status==="confirmed");
 assert.ok((await call(cycle+"/collections/"+p.id+"/check","POST",tMember)).ok);
 const final=await (await call(cycle,"GET",tMember)).json();assert.equal(final.cycle.pool_balance,status==="confirmed"?2000:0);assert.equal(final.reconciliation.balanced,true);
 assert.equal(final.journal.length,status==="confirmed"?1:0);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
