import { seedSyntheticAuthorization } from "../sacco-live/test-fixtures.js";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import test from "node:test";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { signToken } from "../auth/jwt.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { runInPractice } from "../db/practice-context.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setSetting } from "../lib/settings.js";
import { clarionCirclesRoutes } from "./routes.js";
import { getPaymentAdapter,checkPaymentStatus } from "../payments/service.js";
import { circleFinanceRoutes } from "./finance-routes.js";
import { saccoCheckoutAdmin } from "../sacco-checkout/admin.js";
import { circleLedgerRoutes } from "../clarion-circle-ledger/routes.js";

async function setupTestDb(upgrade = false) {
  process.env.JWT_SECRET = "test-clarion-circle-meetings-jwt-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql") && (!upgrade || !f.startsWith("0337_")))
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
  const app = upgrade?(await import("../app.js")).default:new Hono().route("/v1", clarionCirclesRoutes).route("/v1",circleFinanceRoutes).route("/v1",circleLedgerRoutes).route("/v1",saccoCheckoutAdmin);
  const password="isolated-regression-only";
  if(upgrade)await client.execute({sql:"UPDATE users SET email=id||'@example.test',password_hash=?",args:[await bcrypt.hash(password,4)]});
  const token=async(sub:string,role:"customer"|"admin")=>{
    if(!upgrade)return signToken({sub,role});
    const res=await app.request("/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier:sub+"@example.test",password,role})});
    assert.equal(res.status,200,await res.clone().text());return String((await res.json()).token);
  };
  const [tAdmin,tHost,tMember,tOutsider,tRemoved,tPlatformAdmin]=await Promise.all([
    token("u_admin","customer"),token("u_host","customer"),token("u_member","customer"),
    token("u_outsider","customer"),token("u_removed","customer"),token("u_platform_admin","admin"),
  ]);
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


for(const upgrade of [false,true])test("physical cash and digital Circle balances remain separate, with retry and independent closeout ("+(upgrade?"upgrade existing cycle":"fresh schema")+")",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider,tPlatformAdmin}}=await setupTestDb(upgrade);
 try{
 await setSetting("platform_environment","sandbox");
 await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_invites_enabled","1");
 await setSetting("clarion_circle_cash_config",JSON.stringify({enabled:true,maxCashUgx:100000,allowCorrections:true}));
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member')");
 const created=await call("/clarion/circles","POST",tAdmin,{name:"Synthetic cash/digital compatibility"});assert.ok(created.ok);const circleId=(await created.json()).circle.id;
 const root="/clarion/circles/"+circleId,cash=root+"/cash",finance=root+"/finance";
 assert.ok((await call(root+"/members","POST",tAdmin,{userId:"u_member"})).ok);
 const invite=await call(root+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"});assert.ok(invite.ok);
 assert.ok((await call("/clarion/circle-invitations/"+(await invite.json()).id+"/respond","POST",tHost,{accept:true})).ok);
 const proposed=await call(finance,"POST",tAdmin,{name:"Digital only cycle",sharePrice:1000,maxLoanMultiple:10,reserveAmount:0});assert.ok(proposed.ok);const cy=(await proposed.json()).id,cycle=finance+"/"+cy;
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/open/vote","POST",token)).ok);
 assert.ok((await call(cycle+"/open","POST",tAdmin)).ok);assert.ok((await call(cycle+"/accept","POST",tMember)).ok);
 const physical={amountUgx:10000,handoverReference:"CASH-001",idempotencyKey:"physical-reconnect-001",note:"Synthetic cash handover, not wallet funds"};
 const entries=await Promise.all([call(cash+"/records","POST",tMember,physical),call(cash+"/records","POST",tMember,physical)]);
 for(const response of entries)assert.ok(response.ok,await response.clone().text());
 const one=await entries[0].json(),two=await entries[1].json();assert.equal(one.id,two.id);
 const replay=await call(cash+"/records","POST",tMember,physical);assert.ok(replay.ok);assert.equal((await replay.json()).id,one.id);
 assert.equal((await call(cash+"/entries/"+one.id+"/review","POST",tMember,{decision:"confirmed",note:"Synthetic evidence checked"})).status,403);
 const review=await call(cash+"/entries/"+one.id+"/review","POST",tAdmin,{decision:"confirmed",note:"Synthetic evidence checked"});assert.ok(review.ok,await review.clone().text());
 assert.equal((await call(cash+"/entries/"+one.id+"/review","POST",tHost,{decision:"confirmed",note:"Synthetic evidence checked"})).status,409);
 const cashStatement=await (await call(cash+"/statement","GET",tMember)).json();
 assert.equal(cashStatement.confirmedTotalUgx,10000);assert.equal(cashStatement.recordedPendingUgx,0);assert.equal(cashStatement.entries.length,1);assert.match(cashStatement.label,/not spendable wallet funds/);
 assert.equal((await call(cash+"/statement","GET",tOutsider)).status,403);
 const cashOnly=await (await call(cycle,"GET",tMember)).json();assert.equal(cashOnly.cycle.pool_balance,0);assert.equal(cashOnly.holdings.length,0);assert.equal(cashOnly.journal.length,0);
 const balance=async()=>Number((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n);
 assert.equal(await balance(),100000);
 const policy="/admin/sacco-checkout/circle";
 if(upgrade){
   assert.equal((await (await call(policy,"GET",tPlatformAdmin)).json()).ready,false);
   for(const sql of splitSqlStatements(readFileSync(new URL("../db/migrations/0337_sacco_checkout_policy.sql",import.meta.url),"utf8")))await client.execute(sql);
   const preserved=await (await call(cash+"/statement","GET",tMember)).json();
   assert.equal(preserved.confirmedTotalUgx,10000);assert.equal(preserved.entries[0].id,one.id);assert.equal(await balance(),100000);
   assert.equal((await (await call(cycle,"GET",tMember)).json()).checkoutPolicy.mode,null);
 }
 assert.equal((await call(policy,"PUT",tMember,{scopeId:"*",mode:"both"})).status,403);
 assert.ok((await call(policy,"PUT",tPlatformAdmin,{scopeId:"*",mode:"both"})).ok);
 assert.ok((await call(policy,"PUT",tPlatformAdmin,{scopeId:circleId,mode:"cash"})).ok);
 assert.ok((await call(policy,"PUT",tPlatformAdmin,{scopeId:"cycle:"+cy,mode:"digital"})).ok);
 assert.equal((await call(cycle+"/collections","POST",tMember,{kind:"shares",shares:1,method:"wallet",requestKey:"blocked-digital-001"})).status,403);
 assert.ok((await call(policy,"PUT",tPlatformAdmin,{scopeId:circleId,mode:"both"})).ok);
 const paymentPolicy=(await (await call(cycle,"GET",tMember)).json()).checkoutPolicy;
 assert.equal(paymentPolicy.mode,"digital");
 const payment={kind:"shares",shares:1,method:"wallet",requestKey:"digital-reconnect-001"};
 assert.equal((await call(cycle+"/collections","POST",tMember,payment)).status,409);
 assert.equal((await call(cycle+"/collections","POST",tMember,{...payment,policyVersion:"0:0:0"})).status,409);
 const digital={...payment,policyVersion:paymentPolicy.version};
 const responses=await Promise.all([call(cycle+"/collections","POST",tMember,digital),call(cycle+"/collections","POST",tMember,digital)]);
 assert.ok(responses.some(r=>r.ok));
 const retried=await call(cycle+"/collections","POST",tMember,digital);assert.ok(retried.ok,await retried.clone().text());assert.equal((await retried.json()).status,"confirmed");
 assert.equal(await balance(),99000);
 assert.equal((await client.execute("SELECT COUNT(*) n FROM sacco_checkout_acceptances WHERE product='circle'")).rows[0].n,1);
 assert.ok((await call(policy,"PUT",tPlatformAdmin,{scopeId:"cycle:"+cy,mode:"off"})).ok);
 assert.equal((await call(cycle+"/collections","POST",tMember,{...digital,requestKey:"new-after-pause"})).status,403);
 assert.ok((await call(cycle+"/collections","POST",tMember,digital)).ok);
 const after=await (await call(cycle,"GET",tMember)).json();
 assert.equal(after.cycle.pool_balance,1000);assert.equal(after.holdings[0].shares,1);assert.equal(after.holdings[0].paid,1000);assert.equal(after.journal.length,1);assert.equal(after.reconciliation.balanced,true);
 assert.equal((await client.execute("SELECT COUNT(*) n FROM clarion_circle_collections WHERE status='confirmed'")).rows[0].n,1);
 assert.equal((await call(cycle+"/loans","POST",tMember,{amount:5000,reason:"Cannot spend physical records",requestKey:"invalid-loan-001"})).status,409);
 const request=await call(cycle+"/loans","POST",tMember,{amount:500,reason:"Controlled digital loan",requestKey:"valid-loan-001"});assert.ok(request.ok,await request.clone().text());const loan=(await request.json()).id;
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/loans/"+loan+"/vote","POST",token,{decision:"approve"})).ok);
 assert.ok((await call(cycle+"/loans/"+loan+"/release","POST",tHost)).ok);assert.equal(await balance(),99500);
 const openReport=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Outstanding loan"});assert.ok(openReport.ok,await openReport.clone().text());const outstanding=await openReport.json();assert.equal(outstanding.pool_balance,500);assert.equal(outstanding.ledger_balance,500);assert.equal(outstanding.journal_balance,500);assert.equal(outstanding.outstanding_principal,500);
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/close/vote","POST",token)).ok);
 assert.equal((await call(cycle+"/close","POST",tAdmin)).status,409);
 assert.equal((await (await call(cycle,"GET",tMember)).json()).cycle.status,"open");
 const stillCash=await (await call(cash+"/statement","GET",tMember)).json();assert.equal(stillCash.confirmedTotalUgx,10000);
 const repayment=await call(cycle+"/collections","POST",tMember,{kind:"repayment",amount:500,loanId:loan,method:"wallet",requestKey:"repay-001"});assert.ok(repayment.ok);assert.equal(await balance(),99000);
 // Record an unrelated pending physical statement to prove digital close does
 // not close, claim settlement of, or discard physical handovers.
 assert.ok((await call(cash+"/records","POST",tMember,{amountUgx:500,handoverReference:"CASH-002",idempotencyKey:"unreviewed-physical-002",note:"Synthetic pending physical record"})).ok);
 const clean=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Digital reconciled, physical ledger separate"});assert.ok(clean.ok);const rec=await clean.json();assert.equal(rec.pool_balance,1000);assert.equal(rec.ledger_balance,1000);assert.equal(rec.journal_balance,1000);assert.equal(rec.pending_collections,0);assert.equal(rec.open_loans,0);
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/close/vote","POST",token)).ok);
 const close=await call(cycle+"/close","POST",tHost);assert.ok(close.ok,await close.clone().text());assert.equal((await close.json()).total,1000);
 assert.ok((await call(cycle+"/payouts/u_member/release","POST",tHost)).ok);
 assert.equal(await balance(),100000);
 const finalDigital=await (await call(cycle,"GET",tMember)).json();assert.equal(finalDigital.cycle.status,"closed");assert.equal(finalDigital.cycle.pool_balance,0);assert.equal(finalDigital.payouts[0].amount,1000);
 const finalCash=await (await call(cash+"/statement","GET",tMember)).json();assert.equal(finalCash.confirmedTotalUgx,10000);assert.equal(finalCash.recordedPendingUgx,500);assert.equal(finalCash.entries.length,2);
 const liveBalance=(await client.execute("SELECT wallet_balance FROM users WHERE id='u_member'")).rows[0].wallet_balance;assert.equal(liveBalance,0);
 console.log("Combined proof: cash confirmed 10000/pending500 isolated; only 1000 wallet shares spendable, 500 loan blocked close until repaid, 1000 digital shareout, physical records unchanged. Concurrent/reconnect retries with same durable key counted once; wallet statuses",responses.map(r=>r.status));
 const snapshot=await call(cash+"/reconciliation","POST",tAdmin,{period:"2026-12",countedCashUgx:10000,note:"Synthetic count"});assert.ok(snapshot.ok,await snapshot.clone().text());const snap=(await snapshot.json()).snapshot;assert.equal(snap.confirmed_records_ugx,10000);assert.equal(snap.pending_records_ugx,500);assert.equal(snap.discrepancy_ugx,0);
 const newKey=await call(cash+"/records","POST",tMember,{...physical,idempotencyKey:"physical-hard-reload-002"});assert.ok(newKey.ok);assert.equal((await newKey.json()).id,one.id);
 const practiceCash=await runInPractice(()=>call(cash+"/statement","GET",tMember));assert.equal(practiceCash.status,409);
 await setSetting("platform_environment","live");
 assert.equal((await call(cash+"/statement","GET",tMember)).status,503);
 assert.equal((await call(cycle,"GET",tMember)).status,503);
 await setSetting("clarion_circle_cash_live_enabled","1");
 assert.equal((await call(cash+"/statement","GET",tMember)).status,503);
 await seedSyntheticAuthorization(client,"circle_cash");
 const isolated=await call(cash+"/statement","GET",tMember);assert.ok(isolated.ok);assert.equal((await isolated.json()).confirmedTotalUgx,0);
 await setSetting("platform_environment","sandbox");
 const saved=await (await call(cash+"/statement","GET",tMember)).json();assert.equal(saved.confirmedTotalUgx,10000);assert.equal(saved.recordedPendingUgx,500);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
