import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync,readdirSync } from "node:fs";
import { createClient,type Client,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache } from "../lib/settings.js";
import { signToken } from "../auth/jwt.js";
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
