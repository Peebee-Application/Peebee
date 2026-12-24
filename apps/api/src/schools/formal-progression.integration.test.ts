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
process.env.JWT_SECRET="fictional-progression-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{sql:string;args:InArgs}[]){return (await client.batch(st,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);
}
test("frozen school progression criteria, exact roster/evidence, independent decision and finalization, stage credit calculation and private completed student history",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0323_")).sort())for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [uid,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["examiner","customer",null,3],["learner","customer",null,4],["campus","customer",null,5],["outsider","customer",null,6],["teacher","customer",null,7]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role,phone_verified_at) VALUES(?,?,?,?,?,?,?)",args:[uid,"+25677000308"+n,uid,"synthetic",role,adminRole,"2026-01-01"]});tokens[uid]=await signToken({sub:uid,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional school','fictional','school','foundations,academy,compass'),('other','outsider','Other','other','school','academy')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','foundations,academy,compass','virtual,physical',20,'pilot_approved','admin'),('other','sandbox',1,'UG','Other','academy','physical',20,'pilot_approved','admin')");
 await client.execute("INSERT INTO edu_classes(id,school_id,stream,kind,name,capacity) VALUES('f','s','foundations','class','Foundations literacy',20),('a','s','academy','class','Academy mathematics',20),('a2','s','academy','class','Academy science',20),('c','s','compass','class','Campus research',20),('c2','s','compass','class','Campus practice',20)");
 const base="/schools/s/progression",policy="/admin/school-subscriptions/policy",staff="/schools/s/staff-appointments";
 async function call(p:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){const r=await app.request("/v1"+p,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json() as Record<string,any>};}
 assert.equal((await call(base,"owner")).json.ready,false);
 for(const sql of splitSqlStatements(readFileSync(join(dir,"0323_school_formal_progression.sql"),"utf8")))await client.execute(sql);
 resetSchemaCache();
 const initial=await call(policy,"admin",{revision:0,enabled:true,allowSchoolOverrides:false,allowStaffDesks:true,plans:[]},"PUT");assert.equal(initial.status,200);
 assert.equal((await call(base,"owner")).json.enabled,false);
 const enabled=await call(policy,"admin",{...initial.json.policy,allowSchoolProgression:true},"PUT");assert.equal(enabled.status,200);
 const inv=await call(staff,"owner",{accountId:"examiner",role:"examiner"});assert.equal(inv.status,201);
 assert.equal((await call("/school-staff/me/"+inv.json.id+"/accept","examiner",{revision:1})).status,200);
 assert.equal((await call(staff+"/"+inv.json.id+"/review","owner",{revision:2,status:"verified",identityConfirmed:true})).status,200);
 const day=(d:number)=>new Date(Date.now()+d*86400000).toISOString().slice(0,10);
 const future={stage:"foundations",periodKind:"term",periodRef:"Future fictional term",intakeLabel:"Future fictional intake",periodStart:day(5),periodEnd:day(20),applicationOpen:day(-1),applicationClose:day(10),reportingDate:day(5)};
 const cal=await call("/schools/s/academic-calendar/intakes","owner",future);assert.equal(cal.status,201);
 const pr={intakeId:cal.json.intake.id,minimumPercent:50,requireExamPass:true,minimumCredits:0,subjects:[{classId:"f",credits:0}]};
 assert.equal((await call(base+"/policies","examiner",pr)).status,404);
 assert.equal((await call(base+"/policies","owner",{...pr,subjects:[{classId:"c",credits:0}]})).status,409);
 assert.equal((await call(base+"/policies","owner",pr)).status,201);
 assert.equal((await call(base+"/policies","owner",pr)).status,409,"immutable criteria once per intake");
 assert.equal((await call("/schools/other/progression","examiner")).status,404);
 // Fictional closed-term fixtures simulate policies frozen before teaching and completed examinations.
 for(const [intake,stage,kind,policyid,subjects,mincredits,ad,person] of [
 ["intake-a","academy","term","policy-a",[{classId:"a",credits:0},{classId:"a2",credits:0}],0,"ad-a","learner"],
 ["intake-c","compass","semester","policy-c",[{classId:"c",credits:3},{classId:"c2",credits:4}],5,"ad-c","campus"]
 ] as const){
  await client.execute({sql:"INSERT INTO school_academic_calendar_intakes(id,school_id,environment,stage,period_kind,period_ref,intake_label,period_start,period_end,application_open,application_close,reporting_date,status,changed_by) VALUES(?,'s','sandbox',?,?,?,?,'2020-01-01','2020-12-30','2019-12-01','2020-01-15','2020-01-01','closed','owner')",args:[intake,stage,kind,intake,intake]});
  await client.execute({sql:"INSERT INTO school_progression_policies(id,school_id,environment,intake_id,stage,owner_id,minimum_percent,require_exam_pass,minimum_credits,subjects_json) VALUES(?,'s','sandbox',?,?,'owner',60,1,?,?)",args:[policyid,intake,stage,mincredits,JSON.stringify(subjects)]});
  await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,'s','sandbox',?,?,'virtual',?,'enrolled','owner')",args:[ad,"DEMO-"+ad.toUpperCase(),stage,intake]});
  await client.execute({sql:"INSERT INTO school_academic_account_roles(id,school_id,environment,owner_id,account_id,role,admission_id,status,changed_by) VALUES(?,'s','sandbox','owner',?,'student',?,'verified','owner')",args:["role-"+ad,person,ad]});
  for(const [ix,subject] of subjects.entries()){
   const eid="exam-"+ad+"-"+ix,cohort="cohort-"+ad+"-"+ix,roster=JSON.stringify([{admissionId:ad,learnerRef:"DEMO-"+ad.toUpperCase(),cohortId:cohort,attendance:"online"}]);
   await client.execute({sql:"INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by) VALUES(?,'s',?,'sandbox',?,'DEMO-EXAM','exam','2020-06-01 09:00:00','2020-06-01 10:00:00',0,1,'[]',?,'scheduled','owner')",args:[eid,subject.classId,stage,roster]});
   await client.execute({sql:"INSERT INTO school_exam_rules(session_id,school_id,environment,session_revision,owner_id,max_points,pass_points) VALUES(?,'s','sandbox',1,'owner',100,60)",args:[eid]});
   await client.execute({sql:"INSERT INTO school_academic_attendance(id,session_id,school_id,environment,admission_id,learner_ref,planned_mode,result,actual_mode,changed_by,action) VALUES(? ,?,'s','sandbox',?,?,'online','present','online','teacher','recorded')",args:["att-"+eid,eid,ad,"DEMO-"+ad.toUpperCase()]});
   // One Academy exam remains unresolved at first; one Campus subject is failed.
   if(ad==="ad-a"&&ix===1)continue;
   await client.execute({sql:"INSERT INTO school_exam_results(id,session_id,school_id,environment,admission_id,learner_ref,max_points,approved_points,changed_by,action) VALUES(?,?,'s','sandbox',?,?,100,?,'owner','released')",args:["res-"+eid,eid,ad,"DEMO-"+ad.toUpperCase(),ad==="ad-c"&&ix===1?40:80]});
  }
 }
 const a=base+"/ad-a",c=base+"/ad-c";
 assert.equal((await call("/schools/s/admissions/ad-a/transition","owner",{revision:1,status:"completed"})).status,409,"no bypass of policy-bound completion");
 await assert.rejects(()=>client.execute("UPDATE school_academic_admissions SET status='completed',revision=revision+1 WHERE id='ad-a'"),/formal progression decision required/);
 let view=await call(a,"owner");assert.equal(view.status,200,JSON.stringify(view.json));assert.equal(view.json.preview.complete,false);
 assert.equal((await call(a+"/propose","owner",{snapshot:view.json.snapshot,outcome:"progression_approved",rationale:"Reviewed all work.",reviewConfirmed:true})).status,409,"missing exam evidence blocks");
 await client.execute("INSERT INTO school_exam_results(id,session_id,school_id,environment,admission_id,learner_ref,max_points,approved_points,changed_by,action) VALUES('res-exam-ad-a-1','exam-ad-a-1','s','sandbox','ad-a','DEMO-AD-A',100,80,'owner','released')");
 view=await call(a,"owner");assert.equal(view.json.preview.complete,true);assert.equal(view.json.preview.passedSubjects,2);
 const cp=await call(c,"owner");assert.equal(cp.json.preview.reviewedCredits,3);assert.equal(cp.json.preview.minimumCredits,5);assert.equal(cp.json.preview.recommended,"credit_review_required");
 assert.equal((await call(c+"/propose","owner",{snapshot:cp.json.snapshot,outcome:"credit_requirements_met",rationale:"Attempt to invent credits.",overrideConfirmed:true,reviewConfirmed:true})).status,409);
 const proposed=await call(a+"/propose","owner",{snapshot:view.json.snapshot,outcome:"progression_approved",rationale:"Reviewed all fictional examination evidence.",reviewConfirmed:true});assert.equal(proposed.status,201,JSON.stringify(proposed.json));
 const did=proposed.json.id;
 assert.equal((await call(a+"/"+did+"/review","owner",{revision:1,approve:true,reviewConfirmed:true})).status,409);
 assert.equal((await call(a+"/"+did+"/review","outsider",{revision:1,approve:true,reviewConfirmed:true})).status,409);
 await client.execute("UPDATE school_exam_results SET approved_points=70,revision=revision+1,changed_by='owner' WHERE id='res-exam-ad-a-0'");
 assert.equal((await call(a+"/"+did+"/review","examiner",{revision:1,approve:true,reviewConfirmed:true})).status,409,"changed exact mark blocks approval");
 assert.equal((await call(a+"/"+did+"/review","examiner",{revision:1,approve:false,reviewConfirmed:true})).status,200);
 view=await call(a,"owner");
 const p2=await call(a+"/propose","owner",{snapshot:view.json.snapshot,outcome:"support_required",rationale:"Additional documented learner support is required.",reviewConfirmed:true});assert.equal(p2.status,409,"override requires explicit confirmation");
 const p3=await call(a+"/propose","owner",{snapshot:view.json.snapshot,outcome:"progression_approved",rationale:"Re-reviewed exact evidence.",reviewConfirmed:true});assert.equal(p3.status,201);
 assert.equal((await call(a+"/"+p3.json.id+"/review","examiner",{revision:1,approve:true,reviewConfirmed:true})).status,200);
 assert.equal((await call("/academic/me/progression","learner")).json.decisions.length,0,"student sees finalized record only");
 assert.equal((await call(a+"/"+p3.json.id+"/finalize","examiner",{revision:2,reviewConfirmed:true})).status,409);
 assert.equal((await call(a+"/"+p3.json.id+"/finalize","owner",{revision:2,reviewConfirmed:true})).status,200);
 assert.equal((await client.execute("SELECT status FROM school_academic_admissions WHERE id='ad-a'")).rows[0].status,"completed");
 assert.equal((await call(a+"/"+p3.json.id+"/finalize","owner",{revision:2,reviewConfirmed:true})).status,409);
 const hist=await call("/academic/me/progression","learner");assert.equal(hist.json.decisions.length,1);assert.equal(hist.json.decisions[0].outcome,"progression_approved");
 assert.equal((await call("/academic/me/progression","outsider")).json.decisions.length,0);
 assert.equal((await call("/academic/me","learner")).json.sessions.length,0,"record access never restores class access");
 const campusPropose=await call(c+"/propose","owner",{snapshot:cp.json.snapshot,outcome:"credit_review_required",rationale:"Only three of five required credits are supported by evidence.",reviewConfirmed:true});assert.equal(campusPropose.status,201,JSON.stringify(campusPropose.json));
 assert.equal((await call(c+"/"+campusPropose.json.id+"/review","examiner",{revision:1,approve:true,reviewConfirmed:true})).status,200);
 await client.execute("UPDATE school_exam_results SET approved_points=90,revision=revision+1,changed_by='owner' WHERE id='res-exam-ad-c-1'");
 assert.equal((await call(c+"/"+campusPropose.json.id+"/finalize","owner",{revision:2,reviewConfirmed:true})).status,409,"post-approval grade correction prevents completion");
 assert.equal((await client.execute("SELECT status FROM school_academic_admissions WHERE id='ad-c'")).rows[0].status,"enrolled","atomic finalization failure leaves admission unchanged");
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM wallet_ledger")).rows[0].n),0);
 await setPlatformEnvironment("live");assert.equal((await call(base,"owner")).json.ready,false);assert.equal((await call("/academic/me/progression","learner")).json.ready,false);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
