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
process.env.JWT_SECRET="fictional-calendar-test-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{sql:string;args:InArgs}[]){return (await client.batch(st,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);
}
test("school-specific age-stage calendar, staggered intakes, admission guard, atomic term timetable and independent Admin policy",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 // A legacy admission must be created on the genuine pre-calendar schema. Applying
 // later progression/Campus triggers before the calendar breaks the migration dependency order.
 const migrations=readdirSync(dir).filter(x=>x.endsWith(".sql")).sort();
 for(const f of migrations.filter(x=>x<"0319_"))for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [id,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000008"+n,id,"synthetic",role,adminRole]});tokens[id]=await signToken({sub:id,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional School','fictional','school','sprouts,foundations,academy,compass'),('other_s','other','Other School','other','school','academy')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','sprouts,foundations,academy,compass','physical,virtual,rotating_hybrid',20,'pilot_approved','admin'),('other_s','sandbox',1,'UG','Other campus','academy','physical',10,'pilot_approved','admin')");
 await client.execute("INSERT INTO edu_classes(id,school_id,stream,kind,name,capacity) VALUES('cls','s','academy','class','Fictional Academy',20)");
 const cal="/schools/s/academic-calendar",admin="/admin/school-calendars/s",ad="/schools/s/admissions",tt="/schools/s/academic-timetable",sub="/admin/school-subscriptions";
 async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json() as Record<string,any>};}
 assert.equal((await call(cal,"owner")).json.ready,false);
 const application={learnerRef:"DEMO-LEGACY",stage:"academy",deliveryModel:"virtual",termLabel:"Fictional late intake"};
 const old=await call(ad,"owner",application);assert.equal(old.status,201);
 // Upgrade in order after the legacy admission exists. Keep later guards in this
 // sandbox suite; the separate live-core/bootstrap migrations have their own coverage.
 for(const f of migrations.filter(x=>x>="0319_"&&!x.startsWith("0347_")&&!x.startsWith("0348_")))for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 resetSchemaCache();
 assert.equal((await call(cal,"other")).status,404);
 assert.equal((await call(admin,"owner",{revision:0,required:true},"PUT")).status,403);
 assert.equal((await call(admin,"admin",{revision:0,required:true},"PUT")).status,409,"unmapped admissions prevent activation");
 const date=(offset:number)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
 const base={stage:"academy",periodKind:"term",periodRef:"Fictional Term 1",intakeLabel:"Fictional early intake",periodStart:date(1),periodEnd:date(35),applicationOpen:date(-5),applicationClose:date(10),reportingDate:date(1)};
 assert.equal((await call(cal+"/intakes","other",base)).status,404);
 assert.equal((await call(cal+"/intakes","owner",{...base,periodKind:"semester"})).status,400,"Academy is not Campus");
 assert.equal((await call(cal+"/intakes","owner",{...base,reportingDate:date(36)})).status,400);
 const early=await call(cal+"/intakes","owner",base);assert.equal(early.status,201,JSON.stringify(early.json));
 assert.equal((await call(cal+"/intakes","owner",base)).json.intake.id,early.json.intake.id);
 assert.equal((await call(cal+"/intakes","owner",{...base,intakeLabel:"Bad conflict",periodEnd:date(40)})).status,409);
 const late=await call(cal+"/intakes","owner",{...base,intakeLabel:application.termLabel,reportingDate:date(14)});assert.equal(late.status,201,JSON.stringify(late.json));
 const nursery=await call(cal+"/intakes","owner",{...base,stage:"sprouts",periodKind:"care_cycle",periodRef:"Fictional rolling care",intakeLabel:"Fictional daycare"});assert.equal(nursery.status,201);
 const primary=await call(cal+"/intakes","owner",{...base,stage:"foundations",periodKind:"term",periodRef:"Fictional primary term",intakeLabel:"Fictional Foundations"});assert.equal(primary.status,201);
 const uni=await call(cal+"/intakes","owner",{...base,stage:"compass",periodKind:"semester",periodRef:"Fictional semester",intakeLabel:"Fictional Campus"});assert.equal(uni.status,201);
 assert.equal((await call(admin,"admin",{revision:0,required:true},"PUT")).status,200);
 assert.equal((await call(admin,"admin",{revision:0,required:false},"PUT")).status,409,"Admin compare-and-set");
 assert.equal((await call(ad,"owner",{...application,learnerRef:"DEMO-BYPASS",termLabel:"Random label"})).status,409);
 assert.equal((await call(ad,"owner",{...application,learnerRef:"DEMO-WRONG-STAGE",stage:"foundations"})).status,409);
 const plan={id:"school",name:"Calendar pilot",stages:["academy"],deliveryModels:["virtual"],mode:"institution",periodDays:30,trialDays:0,graceDays:7,baseUgx:0,perStudentUgx:0,includedStudents:0,minimumUgx:0,maximumUgx:null,maxStudents:20,enabled:true};
 assert.equal((await call(sub+"/policy","admin",{revision:0,enabled:true,allowSchoolOverrides:false,plans:[plan]},"PUT")).status,200);
 const offer=await call(sub+"/offers","admin",{schoolId:"s",policyRevision:1,expectedOfferRevision:0,planId:"school",stage:"academy",deliveryModel:"virtual",estimatedStudents:1});assert.equal(offer.status,201);
 assert.equal((await call("/schools/s/subscription/"+offer.json.offer.id+"/accept","owner",{})).status,200);
 const transition=ad+"/"+old.json.admission.id+"/transition";
 assert.equal((await call(cal+"/intakes/"+late.json.intake.id+"/status","owner",{revision:1,status:"closed"})).status,200);
 assert.equal((await call(transition,"owner",{revision:1,status:"enrolled"})).status,409,"closed intake cannot enrol");
 assert.equal((await call(cal+"/intakes/"+late.json.intake.id+"/status","owner",{revision:2,status:"open"})).status,200);
 assert.equal((await call(transition,"owner",{revision:1,status:"enrolled"})).status,200);
 assert.equal((await call(transition,"owner",{revision:2,status:"completed"})).status,409,"term has not ended");
 const earlyApp=await call(ad,"owner",{...application,learnerRef:"DEMO-EARLY",termLabel:base.intakeLabel});assert.equal(earlyApp.status,201);
 assert.equal((await call(ad+"/"+earlyApp.json.admission.id+"/transition","owner",{revision:1,status:"enrolled"})).status,200);
 const c=await call(tt+"/cohorts","owner",{classId:"cls",cohortRef:"DEMO-LATE",deliveryModel:"virtual"});assert.equal(c.status,201);
 assert.equal((await call(tt+"/cohorts/"+c.json.id+"/members","owner",{admissionId:old.json.admission.id,revision:1})).status,201);
 const event=(offset:number)=>({classId:"cls",sessionRef:"DEMO-CLASS",kind:"lesson",startsAt:date(offset)+"T09:00:00Z",endsAt:date(offset)+"T10:00:00Z",roomId:null,cohorts:[{cohortId:c.json.id,revision:2,expectedStudents:1,attendance:"online"}]});
 assert.equal((await call(tt+"/sessions","owner",event(3))).status,409,"late cohort has not reported");
 assert.equal((await call(tt+"/sessions","owner",event(14))).status,201);
 assert.equal((await call(tt+"/sessions","owner",event(36))).status,409,"term ended");
 const series={...event(28),sessionRef:"DEMO-SERIES",weeks:3};
 const preview=await call(tt+"/session-series/preview","owner",series);assert.deepEqual(preview.json.occurrences.map((x:{available:boolean})=>x.available),[true,true,false]);
 assert.equal((await call(tt+"/session-series","owner",series)).status,409,"no partial series beyond period");
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM school_academic_sessions")).rows[0].n),1);
 assert.equal((await call(admin,"admin",{revision:1,required:false},"PUT")).status,200);
 assert.equal((await call(tt+"/sessions","owner",event(36))).status,409,"turning requirement off does not alter existing mapped terms");
 assert.equal((await call(ad,"owner",{...application,learnerRef:"DEMO-LEGACY2",termLabel:"Legacy unmatched"})).status,201);
 assert.equal((await call(admin,"admin",{revision:2,required:true},"PUT")).status,409,"cannot enable over unmatched existing applications");
 const view=await call(cal,"owner");assert.equal(view.json.intakes.length,5);assert.equal(view.json.unmatchedActiveAdmissions,1);
 assert.equal((await call(ad,"owner")).json.calendar.intakes.length,5);
 await assert.rejects(()=>client.execute({sql:"UPDATE school_academic_calendar_intakes SET period_start=? WHERE id=?",args:[date(2),late.json.intake.id]}),/immutable academic intake dates/);
 await setPlatformEnvironment("live");assert.equal((await call(cal,"owner")).json.ready,false);assert.equal((await call(cal+"/intakes","owner",base)).status,409);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
