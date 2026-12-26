import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import test from "node:test";
import { readFileSync,readdirSync } from "node:fs";
import { createClient,type Client,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { signToken } from "../auth/jwt.js";
import api from "../app.js";
import { sandboxMayCall } from "./sandbox-scope.js";
import { saccoLiveAdmin } from "./admin.js";
import { hasLiveAuthorization } from "./authorization.js";

function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},
  async all(){const r=await client.execute({sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected}};}});
 setD1Binding({prepare,async batch(st:ReturnType<typeof prepare>[]){
  return (await client.batch(st.map(({sql,args})=>({sql,args:args as InArgs})),"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected}}));
 }} as unknown as D1Database);resetSchemaCache();invalidateSettingsCache();
}

test("live authorization requires independent super admins and revocation closes the gate",async()=>{
 process.env.JWT_SECRET="synthetic-sacco-authorization-test";
 const client=createClient({url:"file::memory:"});
 try {
  const folder=new URL("../db/migrations/",import.meta.url);
  for(const f of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())
   for(const sql of splitSqlStatements(readFileSync(new URL(f,folder),"utf8")))await client.execute(sql);
  bind(client);
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES ('a','+256700000011','A','h','admin','super_admin'),('b','+256700000012','B','h','admin','super_admin'),('c','+256700000013','C','h','customer',NULL)");
  const tokens=await Promise.all(["a","b","c"].map(sub=>signToken({sub,role:sub==="c"?"customer":"admin"})));
  const app=new Hono().route("/v1",saccoLiveAdmin);
  const post=(path:string,who:number,body?:unknown)=>app.request("/v1/admin/sacco-live/authorizations"+path,{method:"POST",headers:{Authorization:"Bearer "+tokens[who],"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const evidence=Object.fromEntries(["operatingAuthorization","providerSafeguards","custodySeparation","sandboxAcceptance","productionSchema","recoveryProcedure"].map(k=>[k,"synthetic-test-reference"]));
  assert.equal(await hasLiveAuthorization("circle_finance"),false);
  assert.equal((await post("",2,{product:"circle_finance",evidence})).status,403);
  assert.equal((await post("",0,{product:"circle_finance",evidence:{}})).status,400);
  const created=await post("",0,{product:"circle_finance",evidence});assert.equal(created.status,201,await created.clone().text());
  const {id}=await created.json();
  assert.equal(await hasLiveAuthorization("circle_finance"),false);
  assert.equal((await post("/"+id+"/approve",0)).status,409);
  assert.equal((await post("/"+id+"/approve",1)).status,200);
  assert.equal(await hasLiveAuthorization("circle_finance"),true);
  assert.equal(await hasLiveAuthorization("circle_cash"),false);
  assert.equal((await post("/"+id+"/revoke",0)).status,200);
  assert.equal(await hasLiveAuthorization("circle_finance"),false);
 } finally {setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});

test("sandbox identities can rehearse approvals but cannot access production admin routes",async()=>{
 process.env.JWT_SECRET="synthetic-sacco-sandbox-test";
 const client=createClient({url:"file::memory:"});
 try{
  const folder=new URL("../db/migrations/",import.meta.url);
  for(const f of readdirSync(folder).filter(f=>f.endsWith(".sql")&&!f.startsWith("0360_")).sort())
   for(const sql of splitSqlStatements(readFileSync(new URL(f,folder),"utf8")))await client.execute(sql);
  bind(client);
  const finance="sacco_test_finance_test",accounting="sacco_test_accounting_test",otherFinance="sacco_test_finance_other";
  const password="Synthetic-Only-Test-Password-1";
  const hash=await bcrypt.hash(password,4);
  for(const [id,email,role,adminRole] of [[finance,"finance@example.test","admin",null],[accounting,"accounting@example.test","admin",null],[otherFinance,"other@example.test","admin",null],["synthetic-super","super@example.test","admin","super_admin"]]){
    await client.execute({sql:"INSERT INTO users(id,name,email,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,id,email,hash,role,adminRole]});
  }
  const app=api;
  const login=async(identifier:string,role="admin")=>app.request("/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier,password,role})});
  const tokens:string[]=[];
  for(const email of ["finance@example.test","accounting@example.test","other@example.test","super@example.test"]){
    const r=await login(email);assert.equal(r.status,200,await r.clone().text());
    const payload=await r.json();tokens.push(payload.token);
  }
  assert.equal((await login("finance@example.test","customer")).status,403);
  const call=(path:string,who:number,method="POST",body?:unknown)=>app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens[who],"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const base="/admin/sacco-sandbox/records";
  assert.equal((await call(base,0,"GET")).status,503);
  assert.equal((await call(base,0,"POST",{product:"circle_finance"})).status,503);
  // Upgrade a database with existing users by applying only the new migration.
  for(const sql of splitSqlStatements(readFileSync(new URL("0360_sacco_sandbox_approvals.sql",folder),"utf8")))await client.execute(sql);
  resetSchemaCache();
  assert.equal((await call("/admin/staff",0,"GET")).status,403);
  assert.equal((await call(base,3,"GET")).status,403);
  assert.equal((await call("/admin/staff/"+finance+"/role",3,"POST",{adminRole:"super_admin"})).status,403);
  assert.equal((await call("/admin/staff/"+finance+"/financial-access",3,"PUT",{enabled:true})).status,403);
  assert.equal((await call("/admin/sacco-live/authorizations",0,"GET")).status,403);
  assert.equal((await call(base,1,"POST",{product:"circle_finance"})).status,403);
  const r=await call(base,0,"POST",{product:"circle_finance"});assert.equal(r.status,201,await r.clone().text());
  const {id}=await r.json();
  assert.equal((await (await call(base,2,"GET")).json()).records.length,0);
  assert.equal((await (await call(base,1,"GET")).json()).records.length,1);
  assert.equal((await call(base+"/"+id+"/approve",0)).status,403);
  assert.equal((await call(base+"/"+id+"/approve",1)).status,200);
  assert.equal((await call(base+"/"+id+"/approve",1)).status,409);
  assert.equal((await call("/wallet",0,"GET")).status,403);
  const pending=await call(base,0,"POST",{product:"circle_cash"});
  assert.equal(pending.status,201,await pending.clone().text());
  const pendingId=(await pending.json()).id;
  await client.execute({sql:"UPDATE users SET status='suspended' WHERE id=?",args:[finance]});
  assert.equal((await call(base+"/"+pendingId+"/approve",1)).status,409);
  assert.equal((await call(base,0,"GET")).status,403);
  await assert.rejects(client.execute({sql:"UPDATE sacco_sandbox_approvals SET product='stage_digital' WHERE id=?",args:[id]}));
  await assert.rejects(client.execute({sql:"DELETE FROM sacco_sandbox_approvals WHERE id=?",args:[id]}));
  assert.equal(await hasLiveAuthorization("circle_finance"),false);
  assert.equal((await client.execute("SELECT COUNT(*) AS n FROM sacco_live_authorizations")).rows[0].n,0);
  assert.equal(sandboxMayCall(finance,"customer","GET","/v1/auth/me"),false);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
