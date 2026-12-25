import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createClient,type Client,type InArgs} from "@libsql/client/node";
import app from "../app.js";
import {signToken} from "../auth/jwt.js";
import {setD1Binding,type D1Database} from "../db/client.js";
import {splitSqlStatements} from "../db/split-sql.js";
import {resetSchemaCache} from "../lib/schema.js";
import {invalidateSettingsCache,setPlatformEnvironment} from "../lib/settings.js";
process.env.JWT_SECRET="fictional-school-session-lessons-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{sql:string;args:InArgs}[]){return (await client.batch(st,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);
}
test("stage-specific teacher-authored school lesson, independent review, private learner worksheet and response, immutable release and revocation",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")&&!x.startsWith("0321_")).sort())for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [uid,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["teacher","customer",null,3],["one","customer",null,4],["two","customer",null,5],["outsider","customer",null,6]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role,phone_verified_at) VALUES(?,?,?,?,?,?,?)",args:[uid,"+25677000208"+n,uid,"synthetic",role,adminRole,"2026-01-01"]});tokens[uid]=await signToken({sub:uid,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional Foundations','fictional','school','foundations')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','foundations','virtual,physical',20,'pilot_approved','admin')");
 await client.execute("INSERT INTO edu_classes(id,school_id,stream,kind,name,capacity) VALUES('cls','s','foundations','class','Fictional class',20)");
 await client.execute("INSERT INTO school_academic_cohorts(id,school_id,class_id,environment,stage,delivery_model,cohort_ref,created_by) VALUES('h','s','cls','sandbox','foundations','virtual','DEMO-H','owner')");
 for(const [a,u] of [["a1","one"],["a2","two"],["a3","outsider"]]){
  await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,'s','sandbox',?,'foundations','virtual','Fictional term','enrolled','owner')",args:[a,"DEMO-"+a.toUpperCase()]});
  await client.execute({sql:"INSERT INTO school_academic_account_roles(id,school_id,environment,owner_id,account_id,role,admission_id,status,changed_by) VALUES(?,'s','sandbox','owner',?,'student',?,'verified','owner')",args:["r"+a,u,a]});
  if(a!=="a3")await client.execute({sql:"INSERT INTO school_academic_cohort_members(id,cohort_id,school_id,class_id,environment,admission_id,learner_ref,status,changed_by) VALUES(?,'h','s','cls','sandbox',?,?,'active','owner')",args:["m"+a,a,"DEMO-"+a.toUpperCase()]});
 }
 await client.execute("INSERT INTO school_academic_account_roles(id,school_id,environment,owner_id,account_id,role,class_id,status,changed_by) VALUES('teacher-role','s','sandbox','owner','teacher','teacher','cls','verified','owner')");
 const roster=JSON.stringify([{admissionId:"a1",learnerRef:"DEMO-A1",cohortId:"h",attendance:"online"},{admissionId:"a2",learnerRef:"DEMO-A2",cohortId:"h",attendance:"online"}]);
 await client.execute({sql:"INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by) VALUES('lesson','s','cls','sandbox','foundations','DEMO-LESSON','lesson','2030-02-01 09:00:00','2030-02-01 10:00:00',0,2,'[]',?,'scheduled','owner')",args:[roster]});
 const path="/academic/sessions/lesson/lesson-workspace",policy="/admin/school-subscriptions/policy";
 async function call(p:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){const r=await app.request("/v1"+p,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json() as Record<string,any>};}
 assert.equal((await call(path,"teacher")).json.ready,false);
 for(const sql of splitSqlStatements(readFileSync(join(dir,"0321_school_session_lessons.sql"),"utf8")))await client.execute(sql);
 resetSchemaCache();
 const initial=await call(policy,"admin",{revision:0,enabled:true,allowSchoolOverrides:false,plans:[]},"PUT");assert.equal(initial.status,200);
 const content={template:"practice_sheet",title:"Fictional counting worksheet",objective:"Count groups",explanation:"Count and compare familiar objects.",activity:"Count three sets of pretend objects.",homePractice:"Print the pretend worksheet.",sourceReference:"Fictional teacher example",teacherNotes:"Private adult preparation"};
 assert.equal((await call(path,"teacher")).json.enabled,false);
 assert.equal((await call(path+"/draft","teacher",{revision:0,content})).status,404);
 const enabled=await call(policy,"admin",{...initial.json.policy,allowSchoolLessonWorkspace:true},"PUT");assert.equal(enabled.status,200);
 assert.equal((await call(path,"outsider")).status,404,"enrolled but not frozen roster");
 assert.equal((await call(path+"/draft","owner",{revision:0,content})).status,404,"owner reviews, teacher authors");
 assert.equal((await call(path+"/draft","teacher",{revision:0,content:{...content,template:"seminar"}})).status,400);
 assert.equal((await call(path+"/draft","teacher",{revision:0,content})).status,200);
 assert.equal((await call(path,"one")).json.draft,null);
 assert.equal((await call(path,"two")).json.published,null);
 assert.equal((await call(path+"/review","owner",{revision:1,decision:"publish"})).status,409);
 assert.equal((await call(path+"/submit","teacher",{revision:1})).status,200);
 assert.equal((await call(path+"/review","teacher",{revision:2,decision:"publish"})).status,409);
 assert.equal((await call(path+"/review","owner",{revision:2,decision:"publish"})).status,200);
 const student=await call(path,"one");assert.equal(student.json.published.content.title,content.title);assert.equal(student.json.published.version,3);assert.equal(student.json.draft,null);assert.equal(JSON.stringify(student.json).includes("Private adult preparation"),false);
 assert.equal((await call(path+"/respond","outsider",{version:3,response:"Not in group"})).status,409);
 assert.equal((await call(path+"/respond","one",{version:3,response:"I counted three groups."})).status,201);
 assert.equal((await call(path+"/respond","one",{version:3,response:"I counted three groups."})).status,200);
 assert.equal((await call(path+"/respond","one",{version:3,response:"Different answer"})).status,409);
 assert.equal((await call(path,"two")).json.ownResponse,null);assert.equal((await call(path,"two")).json.responses.length,0);
 const teacher=await call(path,"teacher");assert.equal(teacher.json.responses.length,1);assert.equal(teacher.json.responses[0].learnerRef,"DEMO-A1");
 const rid=teacher.json.responses[0].id;
 assert.equal((await call(path+"/responses/"+rid+"/feedback","two",{revision:1,feedback:"Not my feedback"})).status,409);
 assert.equal((await call(path+"/responses/"+rid+"/feedback","teacher",{revision:1,feedback:"Good counting; explain how you grouped objects."})).status,200);
 assert.equal((await call(path,"one")).json.ownResponse.feedback,"Good counting; explain how you grouped objects.");
 assert.equal((await call(path,"two")).json.ownResponse,null);
 assert.equal((await call(path+"/draft","teacher",{revision:3,content:{...content,title:"Revised worksheet"}})).status,200);
 assert.equal((await call(path,"one")).json.published.content.title,content.title,"unapproved revision cannot replace previous lesson");
 assert.equal((await call(path+"/submit","teacher",{revision:4})).status,200);
 assert.equal((await call(path+"/review","owner",{revision:5,decision:"reject"})).status,200);
 assert.equal((await call(path,"one")).json.published.version,3);
 assert.equal((await call(path+"/review","owner",{revision:6,decision:"withdraw"})).status,200);
 assert.equal((await call(path,"one")).json.published,null);
 assert.equal((await call(path+"/respond","two",{version:3,response:"Stale publication"})).status,409);
 assert.equal((await call(path+"/draft","teacher",{revision:7,content})).status,200);
 assert.equal((await call(path+"/submit","teacher",{revision:8})).status,200);
 await client.execute("UPDATE school_academic_account_roles SET status='revoked',revision=2,changed_by='owner' WHERE id='teacher-role'");
 assert.equal((await call(path+"/review","owner",{revision:9,decision:"publish"})).status,409,"revoked teacher invalidates pending publish");
 assert.equal((await call(path+"/review","owner",{revision:9,decision:"reject"})).status,200,"owner can safely return stale draft");
 assert.equal((await call(path,"teacher")).status,404);
 await client.execute("UPDATE school_academic_cohort_members SET status='removed',revision=2,changed_by='owner' WHERE id='ma1'");
 assert.equal((await call(path,"one")).status,404,"current membership required even with former roster");
 await assert.rejects(()=>client.execute("UPDATE school_session_lesson_versions SET content_json='{}'"),/immutable school lesson publication/);
 const financial=await client.execute("SELECT COUNT(*) AS n FROM wallet_ledger");assert.equal(Number(financial.rows[0].n),0);
 await setPlatformEnvironment("live");assert.equal((await call(path,"owner")).json.ready,false);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
