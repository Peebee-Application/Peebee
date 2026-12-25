import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { runInPractice } from "../db/practice-context.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { clarionProjectsRoutes } from "./routes.js";
import { projectFinanceRoutes } from "./finance-routes.js";

// Real route code and migrated in-memory database; no production account or finance operation.
test("restricted live pilot: schema readiness, private real-route lifecycle, two actors and fail-closed gates",async()=>{
 process.env.JWT_SECRET="synthetic-private-project-pilot-test";
 const client=createClient({url:"file::memory:"}),folder=new URL("../db/migrations/",import.meta.url),migration="0358_clarion_projects_live_pilot.sql";
 const migrate=async(file:string)=>{for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8")))await client.execute(sql);};
 for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")&&f!==migration).sort())await migrate(file);
 setD1Binding({
  prepare(sql:string){return{bind(...args:unknown[]){return{sql,args,async all(){const r=await client.execute({sql,args:args as InArgs});return{results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}}}}},
  async batch(statements:{sql:string;args:InArgs}[]){const rows=await client.batch(statements,"write");return rows.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}
 } as unknown as D1Database);
 resetSchemaCache();invalidateSettingsCache();
 const users=["pilot-owner","pilot-member","pilot-not-invited","pilot-excluded","pilot-marked-demo"],tokens:Record<string,string>={};
 for(const [i,u] of users.entries()){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,email,email_verified_at,is_demo) VALUES(?,?,?,?,?,?,?,?)",args:[u,"+25670022200"+i,u,"h","customer",u+"@example.test",i===2?null:"2026-12-25",i===4?1:0]});tokens[u]=await signToken({sub:u,role:"customer"});
 }
 await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('pilot-admin','+25670022299','Synthetic administrator','h','admin','super_admin')");tokens["pilot-admin"]=await signToken({sub:"pilot-admin",role:"admin"});
 const app=new Hono().route("/v1",clarionProjectsRoutes).route("/v1",projectFinanceRoutes);
 const call=(path:string,method="GET",user?:string,body?:unknown)=>app.request("/v1/clarion/projects"+path,{method,headers:{...(user?{Authorization:"Bearer "+tokens[user]}:{}),"Content-Type":"application/json"},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const post=(path:string,user:string,body:unknown)=>call(path,"POST",user,body);
 const resolve=(identifier:string,user?:string)=>app.request("/v1/admin/clarion/projects/pilot-account/resolve",{method:"POST",headers:{...(user?{Authorization:"Bearer "+tokens[user]}:{}),"Content-Type":"application/json"},body:JSON.stringify({identifier})});
 const result=async(res:Response,status:number)=>{const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data;};
 const input={title:"Pilot operational acceptance",objective:"Coordinate materials",audience:"private",financeMode:"none",complexity:"collaborative"};
 const owner="pilot-owner",member="pilot-member",uninvited="pilot-not-invited",excluded="pilot-excluded",ids=[owner,member,uninvited].join(",");
 try{
  await setPlatformEnvironment("live");await result(await call("","GET",owner),404);
  assert.equal((await resolve("pilot-owner@example.test")).status,401);
  assert.equal((await resolve("pilot-owner@example.test",owner)).status,403);
  const resolved=await result(await resolve("PILOT-OWNER@example.test","pilot-admin"),200);assert.deepEqual(resolved.account,{id:owner,name:owner});
  assert.deepEqual((await result(await resolve(member,"pilot-admin"),200)).account,{id:member,name:member});
  await result(await resolve("pilot-not-invited@example.test","pilot-admin"),404);await result(await resolve("pilot-marked-demo@example.test","pilot-admin"),404);
  await result(await resolve("pilot-marked-demo","pilot-admin"),404);
  // Broad mode is unchanged pre-migration; the pilot itself fails closed.
  await saveChannelsConfig({projects:{livePlanningEnabled:true}});
  const existing=(await result(await post("",owner,{...input,audience:"public",publicSummary:"Separate pre-pilot project"}),201)).id;
  await result(await post("/"+existing+"/state",owner,{status:"active",reason:"Open"}),200);await result(await call("/"+existing),200);
  await saveChannelsConfig({projects:{livePilotEnabled:true,livePilotAccountIds:ids,livePlanningEnabled:true,guestResourcesEnabled:true}});
  await result(await call("","GET",owner),404);
  await migrate(migration);resetSchemaCache();
  await result(await call(""),404);await result(await call("","GET",excluded),404);
  await saveChannelsConfig({projects:{livePilotAccountIds:ids+",pilot-marked-demo"}});await result(await call("","GET","pilot-marked-demo"),404);
  await saveChannelsConfig({projects:{livePilotAccountIds:ids}});
  await result(await runInPractice(()=>call("","GET",owner)),404);
  await result(await call("/"+existing,"GET",owner),404);
  const directory=await result(await call("","GET",owner),200);assert.equal(directory.sandbox,false);assert.equal(directory.privatePilot,true);assert.deepEqual(directory.projects,[]);assert.equal(directory.canCreate,true);assert.ok(!JSON.stringify(directory).includes(member));
  await result(await post("",excluded,input),404);
  for(const rejected of [{...input,audience:"public",publicSummary:"Must not publish"},{...input,audience:"members"},{...input,financeMode:"pooled"},{...input,groupId:"group"}])await result(await post("",owner,rejected),404);
  const pid=(await result(await post("",owner,input),201)).id,p="/"+pid;
  assert.deepEqual((await client.execute({sql:"SELECT live_pilot,audience,finance_mode,environment FROM clarion_projects WHERE id=?",args:[pid]})).rows[0],{live_pilot:1,audience:"private",finance_mode:"none",environment:"live"});
  await result(await call(p),404);await result(await call(p,"GET",uninvited),404);await result(await call(p,"GET",excluded),404);
  await result(await post(p+"/draft",owner,{...input,audience:"public",publicSummary:"No"}),404);
  await result(await post(p+"/draft",owner,{...input,title:"Pilot operational acceptance revised"}),200);
  assert.deepEqual((await result(await call("/eligible-owning-groups/list","GET",owner),200)).groups,[]);
  await result(await post(p+"/invite",owner,{userId:excluded,role:"member"}),404);
  await result(await post(p+"/invite",owner,{userId:member,role:"treasurer"}),404);
  await result(await post(p+"/invite",owner,{userId:member,role:"member"}),200);
  assert.equal((await result(await call("","GET",member),200)).projects[0].invited,true);
  await result(await call(p,"GET",member),404);await result(await post(p+"/invite/accept",uninvited,{}),404);
  await result(await post(p+"/invite/accept",member,{}),200);
  assert.equal((await result(await call(p,"GET",member),200)).project.role,"member");
  assert.equal((await result(await call("/portfolio","GET",member),200)).items[0].id,pid);
  await result(await post(p+"/state",owner,{status:"active",reason:"Activate privately"}),200);
  const mile=(await result(await post(p+"/milestones",owner,{title:"Materials delivered"}),201)).id;
  await result(await post(p+"/resources",owner,{title:"Materials",unit:"units",target:10,audience:"public"}),404);
  const resource=(await result(await post(p+"/resources",owner,{title:"Materials",unit:"units",target:10,audience:"members"}),201)).id;
  await result(await post(p+"/resources/"+resource+"/offer",uninvited,{quantity:4,requestId:"no-access-offer"}),404);
  await result(await post(p+"/resources/"+resource+"/offer",member,{quantity:4,requestId:"pilot-offer"}),201);
  await result(await post(p+"/resources/"+resource+"/offer",member,{quantity:4,requestId:"pilot-offer"}),200);
  await result(await post(p+"/offers/pilot-offer",member,{action:"deliver",received:3}),404);
  await result(await post(p+"/state",owner,{status:"completed",reason:"Too early"}),409);
  await result(await post(p+"/offers/pilot-offer",owner,{action:"deliver",received:3}),200);
  await result(await post(p+"/milestones/"+mile,member,{status:"done",evidence:"Not authorized"}),404);
  await result(await post(p+"/milestones/"+mile,owner,{status:"done",evidence:"3 delivered"}),200);
  await result(await post(p+"/updates",owner,{kind:"progress",audience:"public",body:"Should not publish"}),404);
  await result(await post(p+"/updates",owner,{kind:"progress",audience:"members",body:"Confirmed handover"}),201);
  for(const suffix of ["/guest-resources","/finance","/report?audience=public"])await result(await call(p+suffix,"GET",owner),404);
  await result(await call("/guest-resource/offer","POST",owner,{projectId:pid,resourceId:resource,quantity:1,secret:"a".repeat(64)}),404);
  await result(await post(p+"/expenses",owner,{purpose:"Must not record live money"}),404);
  await result(await post(p+"/state",owner,{status:"completed",reason:"Close private pilot"}),200);
  const detail=await result(await call(p,"GET",member),200);assert.equal(detail.project.status,"completed");assert.equal(detail.project.privatePilot,true);assert.equal(detail.resources[0].committed,0);assert.equal(detail.resources[0].delivered,3);
  assert.equal((await result(await call(p+"/report?audience=members","GET",member),200)).financial,null);
  const reused=(await result(await post(p+"/reuse",owner,{title:"Next plan",objective:"Reuse safely",includeMilestones:true,confirm:true}),201)).id;
  assert.equal((await result(await call("/"+reused,"GET",owner),200)).project.privatePilot,true);
  // Removal of an approved account immediately revokes their project access even without changing membership.
  await saveChannelsConfig({projects:{livePilotAccountIds:[owner,uninvited].join(",")}});
  await result(await call(p,"GET",member),404);await result(await call("/portfolio","GET",member),404);
  await saveChannelsConfig({projects:{livePilotAccountIds:ids}});
  await setPlatformEnvironment("sandbox");await saveChannelsConfig({projects:{sandboxEnabled:true}});await result(await call(p,"GET",owner),404);await result(await resolve(member,"pilot-admin"),404);
  await setPlatformEnvironment("live");await saveChannelsConfig({projects:{livePilotEnabled:false}});await result(await call("","GET",owner),404);
  // Broad release must be explicitly set again and may not convert pilot data to public.
  await saveChannelsConfig({projects:{livePlanningEnabled:true}});await result(await call("/"+existing),200);await result(await call(p),404);
  await result(await post("/"+reused+"/draft",owner,{...input,audience:"public",publicSummary:"Do not convert pilot data"}),404);
  await assert.rejects(client.execute({sql:"UPDATE clarion_projects SET audience='public' WHERE id=?",args:[reused]}));
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_project_audit WHERE action='live_pilot_created'")).rows[0].n),1);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
