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
test("on-site and virtual cohorts share one event; simultaneous capacity, room and learner overlap, frozen roster and cancellation",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  if(f==="0309_school_academic_timetable.sql"||f.startsWith("0334_"))continue;
  for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 }
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [id,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000007"+n,id,"synthetic",role,adminRole]});
  tokens[id]=await signToken({sub:id,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional School','fictional','school','sprouts,foundations,academy,compass'),('other_s','other','Other School','other','school','academy')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','sprouts,foundations,academy,compass','physical,virtual,rotating_hybrid',10,'pilot_approved','admin'),('other_s','sandbox',1,'UG','Other campus','academy','physical',10,'pilot_approved','admin')");
 await client.execute("INSERT INTO edu_classes(id,school_id,stream,kind,name,capacity) VALUES('c1','s','foundations','class','Primary class',10),('c2','s','foundations','class','Other subject',10),('c3','s','academy','class','Secondary class',10),('c4','s','compass','class','College class',10),('spr','s','sprouts','class','Nursery',10),('foreign','other_s','academy','class','Other',10)");
 for(const [id,ref,stage,mode] of [["a1","DEMO-A1","foundations","rotating_hybrid"],["a2","DEMO-A2","foundations","rotating_hybrid"],["b1","DEMO-B1","foundations","rotating_hybrid"],["b2","DEMO-B2","foundations","rotating_hybrid"],["v1","DEMO-V1","foundations","virtual"],["c1a","DEMO-C1","academy","physical"],["d1","DEMO-D1","compass","virtual"]]){
  await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,'s','sandbox',?,?,?,'Demo term','enrolled','owner')",args:[id,ref,stage,mode]});
 }
 const base="/schools/s/academic-timetable",admin="/admin/school-timetable/s/capacity";
 async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){
  const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json() as Record<string,any>};
 }
 assert.equal((await call(base,"owner")).json.ready,false);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0309_school_academic_timetable.sql"),"utf8")))await client.execute(q);
 resetSchemaCache();
 assert.equal((await call(base,"other")).status,404);
 assert.equal((await call(admin,"owner",{revision:0,onsiteLimit:2},"PUT")).status,403);
 assert.equal((await call(base+"/rooms","owner",{roomRef:"DEMO-ROOM1",capacity:2})).status,409);
 assert.equal((await call(admin,"admin",{revision:0,onsiteLimit:11},"PUT")).status,409);
 assert.equal((await call(admin,"admin",{revision:0,onsiteLimit:2},"PUT")).status,200);
 const r1=await call(base+"/rooms","owner",{roomRef:"DEMO-ROOM1",capacity:2});assert.equal(r1.status,201,JSON.stringify(r1.json));const room1=r1.json.id;
 const r2=await call(base+"/rooms","owner",{roomRef:"DEMO-ROOM2",capacity:2});assert.equal(r2.status,201);const room2=r2.json.id;
 assert.equal((await call(base+"/cohorts","owner",{classId:"spr",cohortRef:"DEMO-SPR",deliveryModel:"physical"})).status,409);
 assert.equal((await call(base+"/cohorts","owner",{classId:"foreign",cohortRef:"DEMO-FOREIGN",deliveryModel:"physical"})).status,409);
 async function cohort(classId:string,cohortRef:string,deliveryModel:string,admissionIds:string[]){
  const h=await call(base+"/cohorts","owner",{classId,cohortRef,deliveryModel});assert.equal(h.status,201,JSON.stringify(h.json));const hid=h.json.id;
  let revision=1;for(const a of admissionIds){const m=await call(base+"/cohorts/"+hid+"/members","owner",{admissionId:a,revision});assert.equal(m.status,201,JSON.stringify(m.json));revision++;}
  return {id:hid,revision,students:admissionIds.length};
 }
 const a=await cohort("c1","DEMO-A","rotating_hybrid",["a1","a2"]);
 const b=await cohort("c1","DEMO-B","rotating_hybrid",["b1","b2"]);
 const v=await cohort("c1","DEMO-V","virtual",["v1"]);
 const overlap=await cohort("c2","DEMO-OTHER-SUBJECT","rotating_hybrid",["a1"]);
 const sec=await cohort("c3","DEMO-SEC","physical",["c1a"]);
 const campus=await cohort("c4","DEMO-CAMPUS","virtual",["d1"]);
 assert.equal((await call(base+"/cohorts/"+b.id+"/members","owner",{admissionId:"a1",revision:b.revision})).status,409,"same learner cannot be in both rotations of same class");
 assert.equal((await call(base+"/cohorts/"+v.id+"/members","owner",{admissionId:"a1",revision:v.revision})).status,409,"group delivery model must match academic admission");
 const t0=new Date(Date.now()+86400000).toISOString(), t1=new Date(Date.parse(t0)+3600000).toISOString(), t2=new Date(Date.parse(t1)+3600000).toISOString(),t3=new Date(Date.parse(t2)+3600000).toISOString();
 const group=(h:{id:string;revision:number;students:number},attendance:"onsite"|"online")=>({cohortId:h.id,revision:h.revision,expectedStudents:h.students,attendance});
 const first={classId:"c1",sessionRef:"DEMO-LESSON1",kind:"lesson",startsAt:t0,endsAt:t1,roomId:room1,cohorts:[group(a,"onsite"),group(b,"online"),group(v,"online")]};
 assert.equal((await call(base+"/sessions","owner",{...first,cohorts:[{...group(a,"onsite"),expectedStudents:1},group(b,"online"),group(v,"online")]})).status,409,"current roster count must match the visible cohort snapshot");
 const booked=await call(base+"/sessions","owner",first);assert.equal(booked.status,201,JSON.stringify(booked.json));const sid=booked.json.id;
 let list=(await call(base,"owner")).json;
 assert.equal(list.sessions[0].onsiteSeats,2);assert.equal(list.sessions[0].onlineSeats,3);
 assert.equal((await call(base+"/sessions","owner",first)).status,409,"same class cannot be double scheduled");
 assert.equal((await call(base+"/sessions","owner",{classId:"c3",sessionRef:"DEMO-SECONDARY",kind:"lesson",startsAt:t0,endsAt:t1,roomId:room2,cohorts:[group(sec,"onsite")]})).status,409,"different classroom still cannot exceed total on-site capacity");
 assert.equal((await call(base+"/sessions","owner",{classId:"c2",sessionRef:"DEMO-CLASH",kind:"lesson",startsAt:t0,endsAt:t1,roomId:null,cohorts:[group(overlap,"online")]})).status,409,"same fictional learner cannot attend another class at the same time");
 assert.equal((await call(base+"/sessions","owner",{classId:"c4",sessionRef:"DEMO-CAMPUS",kind:"lesson",startsAt:t0,endsAt:t1,roomId:null,cohorts:[group(campus,"online")]})).status,201,"virtual-only campus can attend concurrently without consuming seats");
 const rotated=await call(base+"/sessions","owner",{...first,sessionRef:"DEMO-LESSON2",startsAt:t1,endsAt:t2,cohorts:[group(b,"onsite"),group(a,"online"),group(v,"online")]});assert.equal(rotated.status,201,JSON.stringify(rotated.json));
 assert.equal((await call(base+"/sessions","owner",{...first,sessionRef:"DEMO-VIRTUAL-ONSITE",startsAt:t2,endsAt:t3,cohorts:[group(v,"onsite")]})).status,409);
 assert.equal((await call(base+"/sessions","owner",{...first,kind:"exam",sessionRef:"DEMO-VIRTUAL-EXAM",startsAt:t2,endsAt:t3,cohorts:[group(v,"onsite")]})).status,201,"school-connected virtual learner may attend supervised exam");
 assert.equal((await call(base+"/rooms/"+room1+"/review","owner",{revision:1,capacity:2,status:"closed"})).status,409);
 // Repeating one shared session must validate every date before committing any.
 const week=604800000,seriesStart=new Date(Date.parse(t0)+2*week).toISOString(),seriesEnd=new Date(Date.parse(t1)+2*week).toISOString();
 const repeat={...first,sessionRef:"DEMO-WEEKLY",startsAt:seriesStart,endsAt:seriesEnd,weeks:3};
 const secondWeek={...first,sessionRef:"DEMO-BLOCK-WEEK2",startsAt:new Date(Date.parse(seriesStart)+week).toISOString(),endsAt:new Date(Date.parse(seriesEnd)+week).toISOString()};
 const beforeSeries=Number((await client.execute("SELECT COUNT(*) AS n FROM school_academic_sessions")).rows[0].n);
 assert.equal((await call(base+"/session-series/preview","other",repeat)).status,404);
 const initialPreview=await call(base+"/session-series/preview","owner",repeat);
 assert.equal(initialPreview.status,200,JSON.stringify(initialPreview.json));assert.equal(initialPreview.json.available,true);assert.equal(initialPreview.json.occurrences.length,3);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM school_academic_sessions")).rows[0].n),beforeSeries,"preview does not reserve");
 const blocker=await call(base+"/sessions","owner",secondWeek);assert.equal(blocker.status,201);
 const blockedPreview=await call(base+"/session-series/preview","owner",repeat);assert.deepEqual(blockedPreview.json.occurrences.map((x:{available:boolean})=>x.available),[true,false,true]);
 assert.equal((await call(base+"/session-series","owner",repeat)).status,409,"conflicting later date rejects all occasions");
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM school_academic_sessions")).rows[0].n),beforeSeries+1,"no partial batch");
 assert.equal((await call(base+"/sessions/"+blocker.json.id+"/cancel","owner",{revision:1})).status,200);
 const committed=await call(base+"/session-series","owner",repeat);assert.equal(committed.status,201,JSON.stringify(committed.json));assert.equal(committed.json.ids.length,3);
 assert.equal((await call(base+"/session-series","owner",repeat)).status,409,"retry cannot duplicate scheduled occurrences");
 const saved=(await client.execute("SELECT * FROM school_academic_sessions WHERE session_ref='DEMO-WEEKLY' ORDER BY starts_at")).rows;
 assert.equal(saved.length,3);assert.equal(saved.every(x=>Number(x.onsite_seats)===2&&JSON.parse(String(x.roster_json)).length===5),true);
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM school_timetable_audit WHERE object_id IN (SELECT id FROM school_academic_sessions WHERE session_ref='DEMO-WEEKLY')")).rows[0].n),3);
 const aMember=list.members.find((m:Record<string,unknown>)=>m.cohortId===a.id&&m.learnerRef==="DEMO-A1");
 assert.equal((await call(base+"/members/"+aMember.id+"/remove","owner",{revision:1})).status,200);
 const frozen=(await client.execute({sql:"SELECT roster_json,onsite_seats FROM school_academic_sessions WHERE id=?",args:[sid]})).rows[0];
 assert.equal(Number(frozen.onsite_seats),2);assert.equal(JSON.parse(String(frozen.roster_json)).length,5);
 assert.equal((await call(base+"/sessions","owner",{...first,sessionRef:"DEMO-STALE",startsAt:t3,endsAt:new Date(Date.parse(t3)+3600000).toISOString(),cohorts:[group(a,"onsite")]})).status,409,"stale roster revision denied");
 assert.equal((await call(base+"/sessions/"+sid+"/cancel","owner",{revision:1})).status,200);
 assert.equal((await call(base+"/sessions","owner",{classId:"c3",sessionRef:"DEMO-SECONDARY",kind:"lesson",startsAt:t0,endsAt:t1,roomId:room2,cohorts:[group(sec,"onsite")]})).status,201,"cancelled event releases planned capacity");
 assert.equal((await call(admin,"admin",{revision:1,onsiteLimit:1},"PUT")).status,409,"cannot shrink below existing room and session commitments");
 const t4=new Date(Date.parse(t3)+3600000).toISOString(),t5=new Date(Date.parse(t4)+3600000).toISOString();
 const race=await Promise.all([
  call(base+"/sessions","owner",{...first,sessionRef:"DEMO-LAST-A",startsAt:t4,endsAt:t5,cohorts:[group(b,"onsite")]}),
  call(base+"/sessions","owner",{classId:"c3",sessionRef:"DEMO-LAST-B",kind:"lesson",startsAt:t4,endsAt:t5,roomId:room2,cohorts:[group(sec,"onsite")]})
 ]);
 assert.deepEqual(race.map(x=>x.status).sort(),[201,409],"simultaneous conflicting reservations cannot exceed institutional physical capacity");

 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM edu_enrollments")).rows[0].n),0,"timetable never grants paid course enrolment");
 await setPlatformEnvironment("live");assert.equal((await call(base,"owner")).json.ready,false);assert.equal((await call(base+"/rooms","owner",{roomRef:"DEMO-BAD",capacity:1})).status,409);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
