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
test("academic account bindings require independent acceptance and review; session visibility follows current school and memberships",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  if(f.startsWith("0304_")||f==="0316_school_interim_academic_reports.sql"||f.startsWith("0324_"))continue;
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
 assert.equal((await call(base,'owner')).json.ready,false);
 const interim='/schools/s/admissions/a1/interim-report',myReports='/academic/me/interim-reports';
 assert.equal((await call(interim,'owner')).json.ready,false);
 assert.equal((await call(myReports,'student')).json.ready,false);
 for(const q of splitSqlStatements(readFileSync(join(dir,'0316_school_interim_academic_reports.sql'),'utf8')))await client.execute(q);

 for(const q of splitSqlStatements(readFileSync(join(dir,'0304_school_academic_account_roles.sql'),'utf8')))await client.execute(q);
 for(const q of splitSqlStatements(readFileSync(join(dir,'0324_school_guardian_continuity.sql'),'utf8')))await client.execute(q);resetSchemaCache();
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
 const joinedAccount=await call(me,'student');assert.equal(joinedAccount.json.environment,'sandbox');assert.equal(joinedAccount.json.roles.length,1);assert.equal((await call(me,'peer')).json.roles.length,0);
 await client.execute("INSERT INTO school_academic_cohorts(id,school_id,class_id,environment,stage,delivery_model,cohort_ref,created_by) VALUES('h','s','c1','sandbox','foundations','rotating_hybrid','DEMO-H','owner')");
 await client.execute("INSERT INTO school_academic_cohort_members(id,cohort_id,school_id,class_id,environment,admission_id,learner_ref,status,changed_by) VALUES('m','h','s','c1','sandbox','a1','DEMO-A1','active','owner')");
 const roster=JSON.stringify([{admissionId:'a1',cohortId:'h',learnerRef:'DEMO-A1',attendance:'online'},{admissionId:'a2',cohortId:'h',learnerRef:'DEMO-A2',attendance:'online'}]);
 for(const [sid,classId] of [['lesson','c1'],['foreign-class','c2']])await client.execute({sql:"INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by) VALUES(?,'s',?,'sandbox','foundations','DEMO-LESSON','lesson','2030-01-01 10:00:00','2030-01-01 11:00:00',0,2,'[]',?,'scheduled','owner')",args:[sid,classId,roster]});
 const studentView=(await call(me,'student')).json;assert.equal(studentView.sessions.length,1);assert.equal(studentView.sessions[0].attendance,'online');assert.ok(!JSON.stringify(studentView).includes('DEMO-A2'));
 const teacherView=(await call(me,'teacher')).json;assert.equal(teacherView.sessions.length,1);assert.equal(teacherView.sessions[0].classId,'c1');assert.ok(!JSON.stringify(teacherView).includes('DEMO-A1'));
 // Formal institutional exams use the same frozen roster independent of AI quizzes.
 for(const [eid,start,end] of [['exam-future','2030-02-01 10:00:00','2030-02-01 11:00:00'],['exam-past','2020-02-01 10:00:00','2020-02-01 11:00:00']]){
  await client.execute({sql:"INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by) VALUES(?,'s','c1','sandbox','foundations','DEMO-EXAM','exam',?,?,0,2,'[]',?,'scheduled','owner')",args:[eid,start,end,roster]});
 }
 const future='/academic/sessions/exam-future/formal-results',marks='/academic/sessions/exam-past/formal-results';
 assert.equal((await call(future+'/rules','teacher',{maxPoints:100,passPoints:50})).status,409);
 assert.equal((await call(future+'/rules','owner',{maxPoints:100,passPoints:101})).status,400);
 assert.equal((await call(future+'/rules','owner',{maxPoints:100,passPoints:50})).status,200);
 assert.equal((await call(future+'/rules','owner',{maxPoints:90,passPoints:40})).status,409);
 assert.equal((await call(marks+'/rules','owner',{maxPoints:100,passPoints:50})).status,409,"cannot change exam rules after start");
 await client.execute("INSERT INTO school_exam_rules(session_id,school_id,environment,session_revision,owner_id,max_points,pass_points) VALUES('exam-past','s','sandbox',1,'owner',100,50)");
 const firstMark={admissionId:'a1',revision:0,points:75,reason:'initial_mark'};
 assert.equal((await call(future+'/submit','teacher',firstMark)).status,409,"no grading before exam ends");
 assert.equal((await call(marks+'/submit','teacher',firstMark)).status,409,"requires actual participation");
 assert.equal((await call('/academic/sessions/exam-past/attendance','teacher',{admissionId:'a1',result:'present',actualMode:'online'})).status,201);
 assert.equal((await call(marks+'/submit','teacher',{...firstMark,points:101})).status,409);
 assert.equal((await call(marks+'/submit','owner',firstMark)).status,409);
 assert.equal((await call(marks+'/submit','teacher',firstMark)).status,200);
 assert.equal((await call(marks+'/submit','teacher',firstMark)).status,409);
 const pending=(await call(marks,'owner')).json.rows[0];assert.equal(pending.pendingPoints,75);
 assert.deepEqual((await call(marks,'student')).json.rows,[],"unreleased mark not visible");
 assert.equal((await call(marks,'peer')).status,404);
 assert.equal((await call(interim,'teacher')).status,404);
 assert.equal((await call(interim,'peer')).status,404);
 assert.equal((await call('/schools/s/admissions/c1a/interim-report','owner')).json.preview.stage,'academy');
 assert.equal((await call('/schools/s/admissions/d1/interim-report','owner')).json.preview.stage,'compass');
 const notReady=(await call(interim,'owner')).json.preview;
 assert.equal(notReady.dueCount,1);assert.equal(notReady.releasedCount,0);
 const issue=(p:any,who='owner')=>call(interim,who,{admissionRevision:p.admissionRevision,snapshot:p.snapshot,reviewConfirmed:true});
 assert.equal((await issue(notReady)).status,409);
 assert.equal((await call(myReports,'student')).json.reports.length,0);

 assert.equal((await call(marks+'/'+pending.id+'/review','teacher',{revision:1,approve:true})).status,409);
 assert.equal((await call(marks+'/'+pending.id+'/review','owner',{revision:1,approve:true})).status,200);
 assert.deepEqual((await call(marks,'student')).json.rows,[{approvedPoints:75}]);
 const firstPreview=(await call(interim,'owner')).json.preview;
 assert.equal(firstPreview.rows[0].points,75);
 assert.equal(firstPreview.dueCount,1);assert.equal(firstPreview.releasedCount,1);
 assert.equal((await issue(firstPreview,'teacher')).status,409);
 const firstReport=await issue(firstPreview);assert.equal(firstReport.status,201,JSON.stringify(firstReport.json));
 assert.equal((await issue(firstPreview)).json.id,firstReport.json.id,"exact repeat does not mint another report");
 assert.equal((await call(myReports,'student')).json.reports[0].rows[0].points,75);
 assert.equal((await call(myReports,'peer')).json.reports.length,0);
 assert.equal((await call(myReports,'teacher')).json.reports.length,0);

 assert.equal((await call(marks+'/submit','teacher',{...firstMark,revision:2,points:80,reason:'moderated_mark'})).status,200);
 assert.deepEqual((await call(marks,'student')).json.rows,[{approvedPoints:75}],"pending correction leaves old result intact");
 assert.equal((await issue(firstPreview)).status,409,"pending correction blocks new reports");
 assert.equal((await call(myReports,'student')).json.reports[0].rows[0].points,75,"historical issued version stays intact");

 assert.equal((await call(marks+'/'+pending.id+'/review','owner',{revision:3,approve:false})).status,200);
 assert.deepEqual((await call(marks,'student')).json.rows,[{approvedPoints:75}]);
 assert.equal((await call(marks+'/submit','teacher',{...firstMark,revision:4,points:80,reason:'appeal_review'})).status,200);
 await client.execute("UPDATE users SET status='suspended' WHERE id='teacher'");
 assert.equal((await call(marks+'/'+pending.id+'/review','owner',{revision:5,approve:true})).status,409,"revoked current teaching authority blocks release");
 await client.execute("UPDATE users SET status='active' WHERE id='teacher'");
 assert.equal((await call(marks+'/'+pending.id+'/review','owner',{revision:5,approve:true})).status,200);
 assert.deepEqual((await call(marks,'student')).json.rows,[{approvedPoints:80}]);
 assert.equal((await issue(firstPreview)).status,409,"stale reviewed snapshot cannot be issued");
 const updatedPreview=(await call(interim,'owner')).json.preview;
 const updatedReport=await issue(updatedPreview);assert.equal(updatedReport.status,201,JSON.stringify(updatedReport.json));
 const history=(await call(myReports,'student')).json.reports;
 assert.deepEqual(history.map((r:any)=>[r.version,r.rows[0].points]),[[2,80],[1,75]]);
 assert.equal(history[0].issuedBy,undefined);

 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM school_exam_result_audit")).rows[0].n),6);
 // Classroom readiness is deliberately separate from attendance, streaming and paid access.
 const priorLiveRooms=Number((await client.execute("SELECT COUNT(*) n FROM edu_live_sessions")).rows[0].n);
 const room='/academic/sessions/lesson/classroom-readiness',foreign='/academic/sessions/foreign-class/classroom-readiness';
 const proposal={teacherRoleId:tc.json.id,captureMode:'portable_outdoor',revision:0};
 assert.equal((await call(room,'other')).status,404);
 assert.equal((await call(room+'/propose','teacher',proposal)).status,409);
 assert.equal((await call(foreign+'/propose','owner',proposal)).status,409);
 assert.equal((await call(room+'/propose','owner',proposal)).status,200);
 assert.equal((await call(room+'/propose','owner',proposal)).status,409,"stale creation cannot replace a plan");
 const allChecks={revision:1,audioChecked:true,videoChecked:true,backupChecked:true,safeguardingChecked:true};
 assert.equal((await call(room+'/review','owner',{revision:1,approve:true})).status,409,"owner cannot skip educator checks");
 assert.equal((await call(room+'/check','owner',allChecks)).status,409);
 assert.equal((await call(room+'/check','teacher',{...allChecks,backupChecked:false})).status,400);
 assert.equal((await call(room+'/check','teacher',allChecks)).status,200);
 assert.equal((await call(room,'student')).json.plan,null,"draft checks not visible to student");
 assert.equal((await call(room+'/review','teacher',{revision:2,approve:true})).status,409);
 assert.equal((await call(room+'/review','owner',{revision:2,approve:true})).status,200);
 const studentReadiness=(await call(room,'student')).json;
 assert.equal(studentReadiness.plan.status,'approved');assert.equal(studentReadiness.mediaAvailable,false);
 assert.equal(studentReadiness.plan.teacherRoleId,undefined);assert.equal(studentReadiness.teacherRoles.length,0);
 assert.equal((await call(room,'peer')).status,404);
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM edu_live_sessions")).rows[0].n),priorLiveRooms,"readiness creates neither a public room nor media credentials");
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM school_classroom_readiness_audit")).rows[0].n),3);
 await client.execute("UPDATE users SET status='suspended' WHERE id='teacher'");
 assert.equal((await call(room,'student')).json.plan,null,"teacher suspension immediately invalidates approval");
 assert.equal((await call(room,'owner')).json.plan.status,'stale');
 await client.execute("UPDATE users SET status='active' WHERE id='teacher'");
 await client.execute("UPDATE school_academic_sessions SET status='cancelled',revision=revision+1 WHERE id='lesson'");
 assert.equal((await call(room,'student')).status,404,"cancelled lesson cannot expose readiness");
 await client.execute("UPDATE school_academic_cohort_members SET status='removed',revision=2 WHERE id='m'");assert.equal((await call(me,'student')).json.sessions.length,0);assert.equal((await call(room,'student')).status,404);assert.equal((await call(marks,'student')).status,404);
 await client.execute("UPDATE users SET status='suspended' WHERE id='teacher'");assert.equal((await call(me,'teacher')).status,403);await client.execute("UPDATE users SET status='active' WHERE id='teacher'");
 await client.execute("UPDATE edu_schools SET owner_id='other' WHERE id='s'");assert.equal((await call(me,'teacher')).json.roles.length,0);assert.equal((await call(base,'other')).json.roles.length,2);assert.equal((await call(myReports,'student')).json.reports.length,0);assert.equal((await call(interim,'owner')).status,404);
 assert.equal((await call(base+'/'+tc.json.id+'/review','other',{revision:3,status:'revoked',identityConfirmed:false})).status,200);
 assert.equal(Number((await client.execute('SELECT COUNT(*) n FROM school_academic_account_audit')).rows[0].n),7);
 await setPlatformEnvironment('live');assert.equal((await call(myReports,'student')).json.ready,false);assert.equal((await issue(updatedPreview)).status,409);assert.equal((await call(me,'student')).json.ready,false);assert.equal((await call(room,'owner')).json.ready,false);
 client.close();
});
