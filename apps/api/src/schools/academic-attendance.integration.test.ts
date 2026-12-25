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
process.env.JWT_SECRET="synthetic-school-timetable-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{all():Promise<unknown>}[]){const out=[];for(const s of st)out.push(await s.all());return out;}} as unknown as D1Database);
}
test("teacher attendance needs a current assignment and frozen roster; independent review and private student results",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  if(f==="0310_school_academic_attendance.sql")continue;
  for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 }
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [id,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3],["student","customer",null,4],["teacher","customer",null,5],["unverified","customer",null,6],["peer","customer",null,7]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000007"+n,id,"synthetic",role,adminRole]});
  tokens[id]=await signToken({sub:id,role});
  if(id!=="unverified")await client.execute({sql:"UPDATE users SET phone_verified_at=datetime('now') WHERE id=?",args:[id]});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional School','fictional','school','sprouts,foundations,academy,compass'),('other_s','other','Other School','other','school','academy')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','sprouts,foundations,academy,compass','physical,virtual,rotating_hybrid',10,'pilot_approved','admin'),('other_s','sandbox',1,'UG','Other campus','academy','physical',10,'pilot_approved','admin')");
 await client.execute("INSERT INTO edu_classes(id,school_id,stream,kind,name,capacity) VALUES('c1','s','foundations','class','Primary class',10),('c2','s','foundations','class','Other subject',10),('c3','s','academy','class','Secondary class',10),('c4','s','compass','class','College class',10),('spr','s','sprouts','class','Nursery',10),('foreign','other_s','academy','class','Other',10)");
 for(const [id,ref,stage,mode] of [["a1","DEMO-A1","foundations","rotating_hybrid"],["a2","DEMO-A2","foundations","rotating_hybrid"],["b1","DEMO-B1","foundations","rotating_hybrid"],["b2","DEMO-B2","foundations","rotating_hybrid"],["v1","DEMO-V1","foundations","virtual"],["c1a","DEMO-C1","academy","physical"],["d1","DEMO-D1","compass","virtual"]]){
  await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,'s','sandbox',?,?,?,'Demo term','enrolled','owner')",args:[id,ref,stage,mode]});
 }
 const base='/schools/s/academic-accounts',me='/academic/me';
 async function call(path:string,who:string,body?:unknown){const r=await app.request('/v1'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,json:await r.json() as Record<string,any>};}
 assert.equal((await call('/academic/me/attendance','owner')).json.ready,false);
 for(const q of splitSqlStatements(readFileSync(join(dir,'0310_school_academic_attendance.sql'),'utf8')))await client.execute(q);resetSchemaCache();
 assert.equal((await call(base,'other')).status,404);
 assert.equal((await call(base,'owner',{role:'student',accountId:'unverified',admissionId:'a1'})).status,409);
 assert.equal((await call(base,'owner',{role:'teacher',accountId:'owner',classId:'c1'})).status,409);
 assert.equal((await call(base,'owner',{role:'teacher',accountId:'teacher',classId:'foreign'})).status,409);
 const st=await call(base,'owner',{role:'student',accountId:'student',admissionId:'a1'});assert.equal(st.status,201,JSON.stringify(st.json));
 const tc=await call(base,'owner',{role:'teacher',accountId:'teacher',classId:'c1'});assert.equal(tc.status,201,JSON.stringify(tc.json));
 assert.equal((await call(base,'owner',{role:'teacher',accountId:'student',classId:'c1'})).status,409);
 assert.equal((await call(base,'owner',{role:'student',accountId:'peer',admissionId:'a1'})).status,409);
 const review=(r:any,revision:number,status='verified',identityConfirmed=true)=>call(base+'/'+r.json.id+'/review','owner',{revision,status,identityConfirmed});
 assert.equal((await review(st,1)).status,409);
 assert.equal((await call(me+'/'+st.json.id+'/accept','peer',{revision:1})).status,409);
 for(const [binding,who] of [[st,'student'],[tc,'teacher']] as const){assert.equal((await call(me+'/'+binding.json.id+'/accept',who,{revision:1})).status,200);assert.equal((await review(binding,2,'verified',false)).status,409);assert.equal((await review(binding,2)).status,200);}
 assert.equal((await call(me,'student')).json.roles.length,1);assert.equal((await call(me,'peer')).json.roles.length,0);
 await client.execute("INSERT INTO school_academic_cohorts(id,school_id,class_id,environment,stage,delivery_model,cohort_ref,created_by) VALUES('h','s','c1','sandbox','foundations','rotating_hybrid','DEMO-H','owner')");
 await client.execute("INSERT INTO school_academic_cohort_members(id,cohort_id,school_id,class_id,environment,admission_id,learner_ref,status,changed_by) VALUES('m','h','s','c1','sandbox','a1','DEMO-A1','active','owner')");
 await client.execute("INSERT INTO school_timetable_rooms(id,school_id,environment,room_ref,capacity,created_by,changed_by) VALUES('r','s','sandbox','DEMO-R',2,'owner','owner')");
 const roster=JSON.stringify([{admissionId:'a1',cohortId:'h',learnerRef:'DEMO-A1',attendance:'onsite'},{admissionId:'a2',cohortId:'h',learnerRef:'DEMO-A2',attendance:'online'}]);
 for(const [sid,classId] of [['lesson','c1'],['foreign-class','c2']])await client.execute({sql:"INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,room_id,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by) VALUES(?,'s',?,'sandbox','foundations','DEMO-LESSON','lesson','2025-01-01 10:00:00','2025-01-01 11:00:00','r',1,1,'[]',?,'scheduled','owner')",args:[sid,classId,roster]});
 const att='/academic/sessions/lesson/attendance',mine='/academic/me/attendance';
 assert.equal((await call(att,'student')).status,404);
 assert.equal((await call(att,'peer')).status,404);
 assert.equal((await call('/academic/sessions/foreign-class/attendance','teacher')).status,404);
 const before=await call(att,'teacher');assert.equal(before.status,200,JSON.stringify(before.json));assert.equal(before.json.rows.length,1);assert.equal(before.json.rows[0].result,null);assert.equal(before.json.rows[0].plannedMode,'onsite');
 assert.equal((await call(mine,'student')).json.rows.length,0,'merely being scheduled never marks attendance');
 assert.equal((await call(att,'teacher',{admissionId:'a2',result:'present',actualMode:'online'})).status,409,'frozen snapshot alone without active matching cohort is insufficient');
 assert.equal((await call(att,'owner',{admissionId:'a1',result:'present',actualMode:'online'})).status,409,'owner is not an independently assigned educator');
 assert.equal((await call(att,'teacher',{admissionId:'a1',result:'absent',actualMode:'online'})).status,400);
 const mark=await call(att,'teacher',{admissionId:'a1',result:'late',actualMode:'online'});assert.equal(mark.status,201,JSON.stringify(mark.json));const mid=mark.json.id;
 assert.equal((await call(att,'teacher',{admissionId:'a1',result:'present',actualMode:'online'})).status,409,'no repeated replacement');
 const row=(await call(mine,'student')).json.rows[0];assert.equal(row.result,'late');assert.equal(row.actualMode,'online');assert.equal(row.plannedMode,'onsite');assert.equal((await call(mine,'peer')).json.rows.length,0);
 const request=await call(att+'/'+mid+'/correct','teacher',{revision:1,result:'present',actualMode:'onsite',reason:'entry_error'});assert.equal(request.status,200,JSON.stringify(request.json));assert.equal((await call(mine,'student')).json.rows[0].result,'late');
 assert.equal((await call(att+'/'+mid+'/review','teacher',{revision:2,approve:true})).status,409);
 assert.equal((await call(att+'/'+mid+'/review','owner',{revision:1,approve:true})).status,409);
 assert.equal((await call(att+'/'+mid+'/review','owner',{revision:2,approve:true})).status,200);
 assert.equal((await call(mine,'student')).json.rows[0].result,'present');
 assert.equal((await call(att+'/'+mid+'/correct','teacher',{revision:3,result:'absent',actualMode:null,reason:'entry_error'})).status,200);
 assert.equal((await call(att+'/'+mid+'/review','owner',{revision:4,approve:false})).status,200);
 assert.equal((await call(mine,'student')).json.rows[0].result,'present');
 assert.equal(Number((await client.execute('SELECT COUNT(*) n FROM school_academic_attendance_audit')).rows[0].n),5);
 await client.execute("UPDATE school_academic_cohort_members SET status='removed',revision=2 WHERE id='m'");assert.equal((await call(mine,'student')).json.rows.length,0);
 assert.equal((await call(att+'/'+mid+'/correct','teacher',{revision:5,result:'absent',actualMode:null,reason:'entry_error'})).status,409);
 await setPlatformEnvironment('live');assert.equal((await call(mine,'student')).json.ready,false);
 client.close();
});
