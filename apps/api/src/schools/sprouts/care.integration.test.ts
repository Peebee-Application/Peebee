import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createClient,type Client,type InArgs} from "@libsql/client/node";
import app from "../../app.js";
import {signToken} from "../../auth/jwt.js";
import {setD1Binding,type D1Database} from "../../db/client.js";
import {splitSqlStatements} from "../../db/split-sql.js";
import {resetSchemaCache} from "../../lib/schema.js";
import {invalidateSettingsCache,setPlatformEnvironment} from "../../lib/settings.js";

process.env.JWT_SECRET="synthetic-sprouts-care-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{all():Promise<unknown>}[]){const out=[];for(const s of st)out.push(await s.all());return out;}} as unknown as D1Database);
}
test("guardian approval, prior-day collector, separate occasion consent, atomic single-use pickup and supervised holds; no live or cross-child access",async()=>{
 const client=createClient({url:"file::memory:"});
 const dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  if(f==="0314_sprouts_incident_review.sql"||f==="0315_sprouts_roll_call_drill.sql"||f==="0317_sprouts_outing_rehearsals.sql"||f.startsWith("0328_")||f.startsWith("0338_"))continue;
  for(const q of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(q);
 }
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [uid,r,admin,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["guardian","customer",null,3],["other","customer",null,4],["caregiver","customer",null,5],["caregiver2","customer",null,6]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role,phone_verified_at) VALUES(?,?,?,?,?,?,datetime('now'))",args:[uid,"+25677000003"+n,uid,"synthetic",r,admin]});
  tokens[uid]=await signToken({sub:uid,role:r});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional care','fictional','school','sprouts'),('other_s','other','Other','other','school','sprouts')");
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo','sprouts','physical',10,'pilot_approved','admin'),('other_s','sandbox',1,'UG','Other','sprouts','physical',10,'pilot_approved','admin')");
 for(const [id,school,ref] of [["a1","s","DEMO-CHILD1"],["a2","s","DEMO-CHILD2"],["a3","other_s","DEMO-CHILD1"]]){
  await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,?,'sandbox',?,'sprouts','physical','Demo term','enrolled','owner')",args:[id,school,ref]});
 }
 const staff="/schools/s/sprouts",family="/sprouts/family";
 async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){
  const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json() as Record<string,any>};
 }
 assert.equal((await call(staff+"/incidents","owner")).json.ready,false,"unapplied migration is safe");
 assert.equal((await call(family+"/incidents","guardian")).json.ready,false);
 assert.equal((await call("/sprouts/staff/visits/fictional/incidents","caregiver",{})).status,409);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0314_sprouts_incident_review.sql"),"utf8")))await client.execute(q);
 assert.equal((await call(staff+"/roll-call","owner")).json.ready,false);
 assert.equal((await call(staff+"/roll-call","owner",{requestId:"77777777-7777-4777-8777-777777777777",drillConfirmed:true})).status,409);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0315_sprouts_roll_call_drill.sql"),"utf8")))await client.execute(q);
 assert.equal((await call(staff+"/outings","owner")).json.ready,false);
 assert.equal((await call(family+"/outings","guardian")).json.ready,false);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0317_sprouts_outing_rehearsals.sql"),"utf8")))await client.execute(q);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0328_sprouts_transport_manifests.sql"),"utf8")))await client.execute(q);
 for(const q of splitSqlStatements(readFileSync(join(dir,"0338_sprouts_home_transport.sql"),"utf8")))await client.execute(q);

 resetSchemaCache();
 assert.equal((await call("/admin/sprouts-safety","owner",{pickupMinutes:15},"PUT")).status,403);
 assert.equal((await call("/admin/sprouts-safety","admin",{pickupMinutes:15},"PUT")).status,200);
 assert.equal((await call(staff+"/guardians","other",{learnerRef:"DEMO-CHILD1",guardianId:"guardian"})).status,404);
 assert.equal((await call(staff+"/guardians","owner",{learnerRef:"DEMO-CHILD1",guardianId:"owner"})).status,409);
 const invite=await call(staff+"/guardians","owner",{learnerRef:"DEMO-CHILD1",guardianId:"guardian"});
 assert.equal(invite.status,201,JSON.stringify(invite.json));const gid=invite.json.id;
 assert.equal((await call(staff+"/guardians/"+gid+"/review","owner",{status:"verified",identityConfirmed:true})).status,409,"school cannot shortcut guardian acceptance");
 assert.equal((await call(family+"/guardians/"+gid+"/accept","other",{})).status,404);
 assert.equal((await call(family+"/guardians/"+gid+"/accept","guardian",{})).status,200);
 assert.equal((await call(staff+"/guardians/"+gid+"/review","owner",{status:"verified",identityConfirmed:false})).status,409);
 assert.equal((await call(staff+"/guardians/"+gid+"/review","owner",{status:"verified",identityConfirmed:true})).status,200);
 const collector=await call(family+"/collectors","guardian",{guardianLinkId:gid,collectorRef:"DEMO-COLLECTOR"});
 assert.equal(collector.status,201,JSON.stringify(collector.json)); const cid=collector.json.id;
 assert.equal((await call(staff+"/collectors/"+cid+"/review","owner",{status:"approved",identityConfirmed:true})).status,200);
 const arrival=await call(staff+"/arrival","owner",{learnerRef:"DEMO-CHILD1",dropoffRef:"DEMO-DROPOFF",identityConfirmed:true});
 assert.equal(arrival.status,201,JSON.stringify(arrival.json));const vid=arrival.json.id;
 assert.equal((await call(staff+"/arrival","owner",{learnerRef:"DEMO-CHILD1",dropoffRef:"DEMO-DROPOFF",identityConfirmed:true})).status,409);
 const hidden=await call(staff+"/arrival","owner",{learnerRef:"DEMO-CHILD2",dropoffRef:"DEMO-SECOND",identityConfirmed:true});
 assert.equal(hidden.status,201);

 // Verified staff membership is school-specific; the guardian and owner cannot act as delegated caregivers.
 const shift="/sprouts/staff",staffRoster=staff+"/staff";
 assert.equal((await call(staffRoster,"owner",{staffId:"guardian"})).status,409);
 assert.equal((await call(staffRoster,"other",{staffId:"caregiver"})).status,404);
 const invitation=await call(staffRoster,"owner",{staffId:"caregiver"});
 assert.equal(invitation.status,201,JSON.stringify(invitation.json));const mid=invitation.json.id;
 const invitation2=await call(staffRoster,"owner",{staffId:"caregiver2"});
 assert.equal(invitation2.status,201);const mid2=invitation2.json.id;
 assert.equal((await call(staffRoster+"/"+mid+"/review","owner",{revision:1,status:"verified",identityConfirmed:true})).status,409);
 assert.equal((await call(shift+"/"+mid+"/accept","other",{revision:1})).status,409);
 assert.equal((await call(shift+"/"+mid+"/accept","caregiver",{revision:1})).status,200);
 assert.equal((await call(staffRoster+"/"+mid+"/review","owner",{revision:2,status:"verified",identityConfirmed:false})).status,409);
 assert.equal((await call(staffRoster+"/"+mid+"/review","owner",{revision:2,status:"verified",identityConfirmed:true})).status,200);
 assert.equal((await call(shift+"/"+mid2+"/accept","caregiver2",{revision:1})).status,200);
 assert.equal((await call(staffRoster+"/"+mid2+"/review","owner",{revision:2,status:"verified",identityConfirmed:true})).status,200);
 const assign=staff+"/visits/"+vid+"/responsibility",care=shift+"/visits/"+vid;
 const roomBase=staff+"/rooms",place=staff+"/visits/"+vid+"/room",placeSecond=staff+"/visits/"+hidden.json.id+"/room";
 assert.equal((await call(roomBase,"other",{roomRef:"DEMO-NURSERY",kind:"indoor",capacity:1})).status,404);
 assert.equal((await call(roomBase,"owner",{roomRef:"DEMO-NURSERY",kind:"indoor",capacity:11})).status,409,"institution readiness ceiling constrains room capacity");
 const room=await call(roomBase,"owner",{roomRef:"DEMO-NURSERY",kind:"indoor",capacity:1});assert.equal(room.status,201);const rid=room.json.id;
 const play=await call(roomBase,"owner",{roomRef:"DEMO-PLAY",kind:"outdoor",capacity:2});assert.equal(play.status,201);const pid=play.json.id;
 const story=await call(roomBase,"owner",{roomRef:"DEMO-STORY",kind:"activity",capacity:2});assert.equal(story.status,201);const storyId=story.json.id;
 assert.equal((await call(place,"owner",{roomId:rid,revision:0})).status,200);
 assert.equal((await call(placeSecond,"owner",{roomId:rid,revision:0})).status,200);
 const confirm=(visit:string,who:string,revision:number)=>call("/sprouts/rooms/visits/"+visit+"/confirm",who,{revision,physicalLocationConfirmed:true});
 assert.equal((await confirm(vid,"caregiver",1)).status,409);
 const roomRace=await Promise.all([confirm(vid,"owner",1),confirm(hidden.json.id,"owner",1)]);
 assert.deepEqual(roomRace.map(o=>o.status).sort(),[200,409]);
 const winner=roomRace[0].status===200?vid:hidden.json.id,loser=winner===vid?hidden.json.id:vid;
 // Send whichever visit did not obtain the last place to the outdoor room.
 assert.equal((await call(staff+"/visits/"+loser+"/room","owner",{roomId:pid,revision:1})).status,200);
 assert.equal((await confirm(loser,"owner",2)).status,200);
 assert.equal((await call(roomBase+"/"+rid+"/review","owner",{revision:1,capacity:1,status:"closed"})).status,409,"occupied room cannot close");
 assert.equal((await call("/sprouts/family/rooms","guardian")).json.positions.length,1);
 assert.equal((await call("/sprouts/family/rooms","other")).json.positions.length,0);
 const roomView=await call(roomBase,"owner");assert.equal(roomView.json.rooms.find((r:Record<string,unknown>)=>r.id===rid).occupancy,1);

 assert.equal((await call(staffRoster,"caregiver")).status,404);
 assert.equal((await call(staff,"caregiver")).status,404);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Before accepted"})).status,409);
 assert.equal((await call(assign,"owner",{memberId:mid,revision:0})).status,200);
 assert.equal((await call(staffRoster,"owner")).json.visits.find((v:Record<string,unknown>)=>v.visitId===vid).currentMemberId,null);
 assert.equal((await call(shift,"caregiver")).json.visits.length,1);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid,revision:1})).status,409);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Before accepted"})).status,409);
 assert.equal((await call(care+"/accept","caregiver",{memberId:mid,revision:1})).status,200);
 const currentRoomView=(await call(roomBase,"owner")).json.positions.find((v:Record<string,unknown>)=>v.visitId===vid);
 // Only the current accountable caregiver may confirm the room movement.
 assert.equal((await call(place,"owner",{roomId:storyId,revision:currentRoomView.revision})).status,200);
 const storyPending=(await call(roomBase,"owner")).json.positions.find((v:Record<string,unknown>)=>v.visitId===vid);
 assert.equal((await confirm(vid,"owner",storyPending.revision)).status,409);
 assert.equal((await call("/sprouts/staff/rooms","caregiver")).json.positions.length,1);
 assert.equal((await call("/sprouts/staff/rooms","caregiver2")).json.positions.length,0);
 assert.equal((await confirm(vid,"caregiver",storyPending.revision)).status,200);
 assert.equal((await call("/sprouts/family/rooms","guardian")).json.positions[0].currentRoomRef,"DEMO-STORY");
 // A drill includes even a child without assigned responsibility. No owner shortcut.
 const drillPath=staff+"/roll-call",drillStaff="/sprouts/staff/roll-call";
 assert.equal((await call(drillPath,"other")).status,404);
 assert.equal((await call(drillPath,"guardian",{requestId:"77777777-7777-4777-8777-777777777777",drillConfirmed:true})).status,409);
 const drillReq={requestId:"77777777-7777-4777-8777-777777777777",drillConfirmed:true};
 const drillCreated=await call(drillPath,"owner",drillReq);
 assert.equal(drillCreated.status,201,JSON.stringify(drillCreated.json));const did=drillCreated.json.id;
 assert.equal((await call(drillPath,"owner",drillReq)).json.id,did);
 assert.equal((await call(drillPath,"owner")).json.roster.length,2);
 assert.equal((await call(drillStaff,"guardian")).json.roster.length,0);
 assert.equal((await call(drillStaff,"caregiver2")).json.roster.length,0);
 const check=(await call(drillStaff,"caregiver")).json.roster[0];
 assert.equal(check.visitId,vid);
 const checkPath=drillStaff+"/"+did+"/"+vid+"/check";
 const checkReq={responsibilityRevision:check.responsibilityRevision,physicallyConfirmed:true};
 assert.equal((await call(checkPath,"owner",checkReq)).status,409);
 assert.equal((await call(checkPath,"caregiver",{...checkReq,responsibilityRevision:check.responsibilityRevision+1})).status,409);
 assert.equal((await call(checkPath,"caregiver",checkReq)).status,201);
 assert.equal((await call(checkPath,"caregiver",checkReq)).status,200);
 const afterCheck=(await call(drillPath,"owner")).json.roster;
 assert.equal(afterCheck.filter((r:Record<string,unknown>)=>r.currentCheck).length,1);
 assert.equal((await call(drillPath+"/"+did+"/finish","owner",{outcome:"completed",reviewConfirmed:true})).status,409);
 assert.equal((await call(drillPath+"/"+did+"/finish","owner",{outcome:"abandoned",reviewConfirmed:true})).status,200);
 assert.equal((await call(drillPath,"owner")).json.drill.status,"abandoned");
 assert.equal((await call(checkPath,"caregiver",checkReq)).status,409);
 const assignSecond=staff+"/visits/"+hidden.json.id+"/responsibility";
 assert.equal((await call(assignSecond,"owner",{memberId:mid2,revision:0})).status,200);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/accept","caregiver2",{memberId:mid2,revision:1})).status,200);
 const nextDrill=await call(drillPath,"owner",{...drillReq,requestId:"88888888-8888-4888-8888-888888888888"});assert.equal(nextDrill.status,201);
 const nextId=nextDrill.json.id;
 for(const [who,child] of [["caregiver",vid],["caregiver2",hidden.json.id]]){
  const row=(await call(drillStaff,who)).json.roster.find((r:Record<string,unknown>)=>r.visitId===child);
  assert.equal((await call(drillStaff+"/"+nextId+"/"+child+"/check",who,{responsibilityRevision:row.responsibilityRevision,physicallyConfirmed:true})).status,201);
 }
 assert.equal((await call(drillPath+"/"+nextId+"/finish","owner",{outcome:"completed",reviewConfirmed:true})).status,200);
 assert.equal((await call(drillPath,"owner")).json.drill.status,"completed");
 const staleDrill=await call(drillPath,"owner",{...drillReq,requestId:"99999999-9999-4999-8999-999999999999"});assert.equal(staleDrill.status,201);
 const staleId=staleDrill.json.id;
 for(const [who,child] of [["caregiver",vid],["caregiver2",hidden.json.id]]){
  const row=(await call(drillStaff,who)).json.roster.find((r:Record<string,unknown>)=>r.visitId===child);
  assert.equal((await call(drillStaff+"/"+staleId+"/"+child+"/check",who,{responsibilityRevision:row.responsibilityRevision,physicallyConfirmed:true})).status,201);
 }
 assert.equal((await call(assignSecond,"owner",{memberId:null,revision:2})).status,200);
 assert.equal((await call(drillPath,"owner")).json.roster.filter((r:Record<string,unknown>)=>r.currentCheck).length,1);
 assert.equal((await call(drillPath+"/"+staleId+"/finish","owner",{outcome:"completed",reviewConfirmed:true})).status,409);
 assert.equal((await call(drillPath+"/"+staleId+"/finish","owner",{outcome:"abandoned",reviewConfirmed:true})).status,200);

 assert.equal((await client.execute({sql:"SELECT state FROM sprouts_care_visits WHERE id=?",args:[vid]})).rows[0].state,"in_care");
 // Outings require distinct guardian consent; pickup stays blocked until independently reviewed return.
 const outings=staff+"/outings",familyOut=family+"/outings",staffOut=shift+"/outings";
 assert.equal((await call(outings,"other")).status,404);
 const itinerary=(await call(outings,"owner")).json.visits.find((r:any)=>r.visitId===vid);
 const outingInput={visitId:vid,destinationRef:"DEMO-PLAYGROUND",responsibilityRevision:itinerary.responsibilityRevision};
 assert.equal((await call(outings,"owner",{...outingInput,destinationRef:"Actual place"})).status,400);
 assert.equal((await call(outings,"owner",{...outingInput,responsibilityRevision:999})).status,409);
 const proposed=await call(outings,"owner",outingInput);assert.equal(proposed.status,201,JSON.stringify(proposed.json));const oid=proposed.json.id;
 assert.equal((await call(outings,"owner",outingInput)).status,409);
 const decision=(n:number)=>({revision:n,confirmed:true});
 assert.equal((await call(familyOut,"other")).json.outings.length,0);
 assert.equal((await call(staffOut,"caregiver2")).json.outings.length,0);
 assert.equal((await call(staffOut+"/"+oid+"/depart","caregiver",decision(1))).status,409);
 assert.equal((await call(familyOut+"/"+oid+"/consent","other",decision(1))).status,409);
 assert.equal((await call(familyOut+"/"+oid+"/consent","guardian",decision(1))).status,200);
 assert.equal((await call(staffOut+"/"+oid+"/depart","caregiver",decision(1))).status,409);
 assert.equal((await call(staffOut+"/"+oid+"/depart","caregiver2",decision(2))).status,409);
 assert.equal((await call(staffOut+"/"+oid+"/depart","caregiver",decision(2))).status,200);
 assert.equal((await call(outings+"/"+oid+"/cancel","owner",decision(3))).status,409);
 assert.equal((await call(outings+"/"+oid+"/complete","owner",decision(3))).status,409);
 const awayDrill=await call(drillPath,"owner",{...drillReq,requestId:"12345678-1234-4234-8234-123456789012"});
 assert.equal(awayDrill.status,201);
 assert.equal((await client.execute({sql:"UPDATE sprouts_roll_call_drills SET status='completed',closed_by='owner',closed_at=datetime('now') WHERE id=?",args:[awayDrill.json.id]})).rowsAffected,0,"outbound learner blocks drill certification");
 assert.equal((await call(drillPath+"/"+awayDrill.json.id+"/finish","owner",{outcome:"abandoned",reviewConfirmed:true})).status,200);

 // Use a synthetic previously approved collector for exact pickup rejection; restore fixture afterwards.
 await client.execute({sql:"UPDATE sprouts_collectors SET approved_day='2000-01-01' WHERE id=?",args:[cid]});
 const outingPass=await call(family+"/pickup","guardian",{guardianLinkId:gid,collectorId:cid,visitId:vid});assert.equal(outingPass.status,201,JSON.stringify(outingPass.json));
 const outingRelease={collectorRef:"DEMO-COLLECTOR",token:outingPass.json.token,pickupId:outingPass.json.id,identityConfirmed:true};
 const releasePath=staff+"/visits/"+vid+"/release";
 assert.equal((await call(releasePath,"owner",outingRelease)).status,409);
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_pickup_authorizations WHERE id=?",args:[outingPass.json.id]})).rows[0].status,"authorized");
 assert.equal((await call(familyOut+"/"+oid+"/revoke","guardian",decision(3))).status,200);
 assert.equal((await call(staffOut+"/"+oid+"/return","caregiver",decision(3))).status,409);
 assert.equal((await call(staffOut+"/"+oid+"/return","caregiver",decision(4))).status,200,"revocation never blocks safe return");
 assert.equal((await call(releasePath,"owner",outingRelease)).status,409,"return needs school review before pickup");
 assert.equal((await call(outings+"/"+oid+"/complete","caregiver",decision(5))).status,409);
 assert.equal((await call(outings+"/"+oid+"/complete","owner",decision(5))).status,200);
 assert.equal((await call(familyOut,"guardian")).json.outings[0].status,"completed");
 assert.equal((await call(familyOut,"guardian")).json.outings[0].escortMemberId,undefined);
 assert.equal((await client.execute({sql:"SELECT count(*) n FROM sprouts_outing_events WHERE outing_id=?",args:[oid]})).rows[0].n,6);
 assert.equal((await call(family+"/pickup/"+outingPass.json.id+"/revoke","guardian",{})).status,200);
 // Restore the fictional collector to the same Kampala school day, not the UTC date.
 await client.execute({sql:"UPDATE sprouts_collectors SET approved_day=? WHERE id=?",args:[(await call(family,"guardian")).json.day,cid]});
 // Structured daily care is a separate, immutable, own-child projection.
 const diary="/sprouts/staff/diary",familyDiary="/sprouts/family/diary",schoolDiary=staff+"/diary",rec=care+"/diary";
 const eligibleDiary=(await call(diary,"caregiver")).json.visits[0];
 assert.equal(eligibleDiary.visitId,vid);assert.equal(eligibleDiary.roomRef,"DEMO-STORY");
 const routine={requestId:"22222222-2222-4222-8222-222222222222",responsibilityRevision:eligibleDiary.responsibilityRevision,roomId:eligibleDiary.roomId,category:"meal",outcome:"some"};
 assert.equal((await call(rec,"caregiver2",routine)).status,409);
 assert.equal((await call(rec,"guardian",routine)).status,409);
 assert.equal((await call(rec,"caregiver",{...routine,outcome:"injected private data"})).status,400);
 assert.equal((await call(rec,"caregiver",{...routine,roomId:pid})).status,409);
 const recorded=await call(rec,"caregiver",routine);assert.equal(recorded.status,201,JSON.stringify(recorded.json));
 assert.equal((await call(rec,"caregiver",routine)).json.id,recorded.json.id);
 assert.equal((await call(rec,"caregiver",{...routine,outcome:"all"})).status,409);
 assert.equal((await call(familyDiary,"guardian")).json.entries[0].outcome,"some");
 assert.equal((await call(familyDiary,"other")).json.entries.length,0);
 assert.equal((await call(schoolDiary,"other")).status,404);
 assert.equal((await call(schoolDiary+"/"+recorded.json.id+"/correct","caregiver",{reason:"entry_error"})).status,409);
 assert.equal((await call(schoolDiary+"/"+recorded.json.id+"/correct","owner",{reason:"entry_error"})).status,200);
 const corrected=(await call(familyDiary,"guardian")).json.entries[0];
 assert.equal(corrected.outcome,null);assert.ok(corrected.correctedAt);assert.equal(corrected.memberId,undefined);
 assert.equal((await client.execute("SELECT outcome FROM sprouts_daily_diary")).rows[0].outcome,"some");
 assert.equal((await call(rec,"caregiver",{...routine,requestId:"33333333-3333-4333-8333-333333333333",category:"nap",outcome:"started"})).status,201);
 assert.equal((await call(place,"owner",{roomId:pid,revision:storyPending.revision+1})).status,200);
 const pendingRoom=(await call(roomBase,"owner")).json.positions.find((v:Record<string,unknown>)=>v.visitId===vid);
 // Separate restricted health/safety observations: only current caregiver, independent owner review,
 // no confidential details or current disputed custody disclosure to family.
 const incidentStaff="/sprouts/staff/incidents",incidentFamily="/sprouts/family/incidents",incidentSchool=staff+"/incidents",incidentPost=care+"/incidents";
 const activeIncidentVisit=(await call(incidentStaff,"caregiver")).json.visits.find((v:Record<string,unknown>)=>v.visitId===vid);
 const incidentInput={requestId:"55555555-5555-4555-8555-555555555555",responsibilityRevision:activeIncidentVisit.responsibilityRevision,roomId:activeIncidentVisit.roomId,category:"unwell_observed",priority:"attention"};
 assert.equal((await call(incidentPost,"caregiver2",incidentInput)).status,409);
 assert.equal((await call(incidentPost,"guardian",incidentInput)).status,409);
 assert.equal((await call(incidentPost,"caregiver",{...incidentInput,roomId:pid})).status,409);
 assert.equal((await call(incidentPost,"caregiver",{...incidentInput,description:"Sensitive details"})).status,400);
 const incident=await call(incidentPost,"caregiver",incidentInput);assert.equal(incident.status,201,JSON.stringify(incident.json));
 assert.equal((await call(incidentPost,"caregiver",incidentInput)).json.id,incident.json.id);
 assert.equal((await call(incidentPost,"caregiver",{...incidentInput,priority:"immediate_attention"})).status,409);
 const confidential=await call(incidentPost,"caregiver",{...incidentInput,requestId:"66666666-6666-4666-8666-666666666666",category:"confidential_safeguarding",priority:"immediate_attention"});
 assert.equal(confidential.status,201);
 assert.equal((await call(incidentFamily,"guardian")).json.notices.length,0,"unreviewed reports never visible");
 assert.equal((await call(incidentSchool,"other")).status,404);
 assert.equal((await call(incidentStaff,"caregiver2")).json.reports.length,0);
 assert.equal((await call(incidentSchool,"owner")).json.reports[0].id,confidential.json.id,"immediate concern prioritized");
 const reviewIncident=incidentSchool+"/"+incident.json.id+"/review",completeIncident=incidentSchool+"/"+incident.json.id+"/complete",reviewConfidential=incidentSchool+"/"+confidential.json.id+"/review";
 assert.equal((await call(completeIncident,"owner",{outcome:"followup_documented",followupConfirmed:true})).status,409);
 assert.equal((await call(reviewIncident,"caregiver",{familyNotice:true,reviewConfirmed:true})).status,409);
 assert.equal((await call(reviewIncident,"owner",{familyNotice:true,reviewConfirmed:false})).status,400);
 assert.equal((await call(reviewConfidential,"owner",{familyNotice:true,reviewConfirmed:true})).status,409);
 assert.equal((await call(reviewConfidential,"owner",{familyNotice:false,reviewConfirmed:true})).status,200);
 assert.equal((await call(reviewIncident,"owner",{familyNotice:true,reviewConfirmed:true})).status,200);
 const familyIncident=(await call(incidentFamily,"guardian")).json.notices;
 assert.equal(familyIncident.length,1);assert.equal(familyIncident[0].category,"unwell_observed");
 assert.equal(familyIncident[0].priority,undefined);assert.equal(familyIncident[0].roomId,undefined);assert.equal(familyIncident[0].reportedBy,undefined);
 assert.equal((await call(incidentFamily,"other")).json.notices.length,0);
 assert.equal((await call(reviewIncident,"owner",{familyNotice:false,reviewConfirmed:true})).status,409,"review cannot be silently rewritten");


 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Fictional nap"})).status,200);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/note","caregiver",{kind:"nap",note:"Other child"})).status,409);
 assert.equal((await call(assign,"owner",{memberId:mid2,revision:2})).status,200);
 assert.equal((await confirm(vid,"caregiver",pendingRoom.revision)).status,409,"responsibility revision changed; room transfer must be reproposed");
 assert.equal((await call(care+"/note","caregiver",{kind:"meal",note:"Prior caregiver remains"})).status,200);
 assert.equal((await call(care+"/note","caregiver2",{kind:"meal",note:"Pending caregiver denied"})).status,409);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid2,revision:2})).status,409);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid2,revision:3})).status,200);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Previous caregiver denied"})).status,409);
 assert.equal((await call(rec,"caregiver",{...routine,requestId:"44444444-4444-4444-8444-444444444444"})).status,409);
 assert.equal((await call(diary,"caregiver")).json.entries.length,0);
 assert.equal((await call(incidentStaff,"caregiver")).json.reports.length,0);
 assert.equal((await call(incidentStaff,"caregiver2")).json.reports.length,0,"successor does not see confidential report detail");
 assert.equal((await call(incidentPost,"caregiver",{...incidentInput,requestId:"77777777-7777-4777-8777-777777777777"})).status,409);


 assert.equal((await call(care+"/note","caregiver2",{kind:"nap",note:"New caregiver"})).status,200);
 assert.equal((await call(staffRoster+"/"+mid2+"/review","owner",{revision:3,status:"revoked",identityConfirmed:false})).status,200);
 const escalation=(await call(staffRoster,"owner")).json.visits.find((v:Record<string,unknown>)=>v.visitId===vid);
 assert.equal(escalation.currentMemberId,mid2);
 assert.equal(escalation.staffEligible,false,"Revoked worker remains an explicit escalation, not a hidden responsibility gap");
 assert.equal((await call(care+"/note","caregiver2",{kind:"nap",note:"Revoked caregiver denied"})).status,409);
 assert.equal((await call(assign,"owner",{memberId:null,revision:4})).status,200);
 assert.equal((await call(staffRoster,"owner")).json.visits.find((v:Record<string,unknown>)=>v.visitId===vid).currentMemberId,null);
 assert.equal(Number((await client.execute({sql:"SELECT COUNT(*) AS n FROM sprouts_staff_audit WHERE object_id=? AND action='responsibility_accepted'",args:[vid]})).rows[0].n),2);
 assert.equal((await call(family,"guardian")).json.visits.length,1,"family may not see another child's visits");
 assert.equal((await call(family,"other")).json.visits.length,0);
 const auth={guardianLinkId:gid,collectorId:cid,visitId:vid};
 assert.equal((await call(family+"/pickup","guardian",auth)).status,409,"same-day new collector is not eligible");
 // Simulate a previously approved fictional collector without changing the server clock or backdating a real record.
 await client.execute({sql:"UPDATE sprouts_collectors SET approved_day='2000-01-01' WHERE id=?",args:[cid]});
 assert.equal((await call(family+"/pickup","other",auth)).status,404);
 const pass=await call(family+"/pickup","guardian",auth);
 assert.equal(pass.status,201,JSON.stringify(pass.json));const aid=pass.json.id,token=pass.json.token;
 assert.equal((await call(family+"/pickup","guardian",auth)).status,409,"one open authorization at a time");
 assert.equal((await call(family,"guardian")).json.pickups.some((p:Record<string,unknown>)=>p.token||p.pass_hash),false);
 const release=(input:{collectorRef:string;token:string;pickupId:string;identityConfirmed:boolean})=>call(staff+"/visits/"+vid+"/release","owner",input);
 const input={collectorRef:"DEMO-COLLECTOR",token,pickupId:aid,identityConfirmed:true};
 assert.equal((await release({...input,identityConfirmed:false})).status,400);
 assert.equal((await release({...input,collectorRef:"DEMO-RANDOM"})).status,409);
 assert.equal((await release({...input,token:"f".repeat(64)})).status,409);
 assert.equal((await call(family+"/pickup/"+aid+"/revoke","guardian",{})).status,200);
 assert.equal((await release(input)).status,409);
 const pass2=await call(family+"/pickup","guardian",auth);
 assert.equal(pass2.status,201);
 await client.execute({sql:"UPDATE sprouts_pickup_authorizations SET expires_at='2000-01-01 00:00:00' WHERE id=?",args:[pass2.json.id]});
 assert.equal((await release({...input,token:pass2.json.token,pickupId:pass2.json.id})).status,409);
 assert.equal((await call(family+"/pickup/"+pass2.json.id+"/revoke","guardian",{})).status,200);
 const blockedPass=await call(family+"/pickup","guardian",auth);
 assert.equal(blockedPass.status,201);
 assert.equal((await call(family+"/custody","other",{guardianLinkId:gid,reason:"custody_conflict"})).status,409);
 const restriction=await call(family+"/custody","guardian",{guardianLinkId:gid,reason:"suspected_coercion"});
 assert.equal(restriction.status,201,JSON.stringify(restriction.json));const caseId=restriction.json.id;
 assert.equal((await call(family+"/custody","guardian")).json.restrictions.length,1);
 assert.equal((await call(familyDiary,"guardian")).json.entries.length,0,"no diary projection during disputed authority");
 assert.equal((await call(incidentFamily,"guardian")).json.notices.length,0,"no incident notice during disputed authority");
 assert.equal((await call(completeIncident,"owner",{outcome:"followup_documented",followupConfirmed:true})).status,200);
 assert.equal((await call(completeIncident,"owner",{outcome:"school_procedure_completed",followupConfirmed:true})).status,409);
 assert.equal((await call(family+"/custody","guardian")).json.restrictions.length,1,"incident completion does not clear pickup restriction");

 assert.equal((await call(family+"/custody","other")).json.restrictions.length,0);
 assert.equal((await call(staff+"/custody","caregiver")).status,404);
 assert.equal((await call(staff+"/custody","owner")).json.cases[0].id,caseId);
 assert.equal((await call("/admin/sprouts-custody","admin")).json.cases[0].id,caseId);
 assert.equal((await call("/admin/sprouts-custody","owner")).status,403);
 assert.equal((await call(staff+"/custody","owner",{learnerRef:"DEMO-CHILD1",reason:"authority_uncertain"})).status,409);
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_pickup_authorizations WHERE id=?",args:[blockedPass.json.id]})).rows[0].status,"revoked");
 assert.equal((await release({...input,token:blockedPass.json.token,pickupId:blockedPass.json.id})).status,409);
 assert.equal((await call(family+"/pickup","guardian",auth)).status,409);
 // Even stale pilot code cannot issue a new pass or release a child while the case is open.
 assert.equal((await client.execute({sql:"INSERT INTO sprouts_pickup_authorizations(id,visit_id,school_id,environment,guardian_link_id,collector_id,pass_hash,approved_day,expires_at,status) SELECT 'stale-worker',visit_id,school_id,environment,guardian_link_id,collector_id,'stale-worker-hash',approved_day,expires_at,'authorized' FROM sprouts_pickup_authorizations WHERE id=?",args:[blockedPass.json.id]})).rowsAffected,0);
 assert.equal((await client.execute({sql:"UPDATE sprouts_care_visits SET state='released',pickup_authorization_id=?,released_by='owner',released_at=datetime('now') WHERE id=?",args:[blockedPass.json.id,vid]})).rowsAffected,0);
 const review="/admin/sprouts-custody/"+caseId+"/review",request=staff+"/custody/"+caseId+"/request-review";
 assert.equal((await call(review,"admin",{revision:1,decision:"clear",independentEvidenceConfirmed:true})).status,409,"admin cannot clear without school review request");
 assert.equal((await call(request,"guardian",{revision:1,evidenceReviewed:true})).status,404);
 assert.equal((await call(request,"owner",{revision:1,evidenceReviewed:true})).status,200);
 assert.equal((await call(review,"owner",{revision:2,decision:"clear",independentEvidenceConfirmed:true})).status,403);
 assert.equal((await call(review,"admin",{revision:2,decision:"retain",independentEvidenceConfirmed:true})).status,200);
 assert.equal((await call(family+"/pickup","guardian",auth)).status,409,"retaining the concern still blocks issuance");
 assert.equal((await call(request,"owner",{revision:3,evidenceReviewed:true})).status,200);
 assert.equal((await call(review,"admin",{revision:2,decision:"clear",independentEvidenceConfirmed:true})).status,409);
 assert.equal((await call(review,"admin",{revision:4,decision:"clear",independentEvidenceConfirmed:true})).status,200);
 assert.equal((await call(family+"/custody","guardian")).json.restrictions.length,0);
 assert.equal((await release({...input,token:blockedPass.json.token,pickupId:blockedPass.json.id})).status,409,"clearance never restores old pass");
 assert.equal(Number((await client.execute({sql:"SELECT COUNT(*) AS n FROM sprouts_custody_audit WHERE case_id=?",args:[caseId]})).rows[0].n),5);
 const pass3=await call(family+"/pickup","guardian",auth);
 assert.equal(pass3.status,201);
 assert.equal((await call(staff+"/visits/"+vid+"/note","owner",{kind:"meal",note:"Fictional lunch"})).status,200);
 const valid={...input,token:pass3.json.token,pickupId:pass3.json.id};
 const outcomes=await Promise.all([release(valid),release(valid)]);
 assert.deepEqual(outcomes.map(o=>o.status).sort(),[200,409],"only one release can succeed");
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_pickup_authorizations WHERE id=?",args:[pass3.json.id]})).rows[0].status,"consumed");
 assert.equal(Number((await client.execute({sql:"SELECT COUNT(*) AS n FROM sprouts_care_events WHERE visit_id=? AND kind='release'",args:[vid]})).rows[0].n),1);
 assert.equal((await call(family,"guardian")).json.visits[0].state,"released");
 assert.equal((await call(familyDiary,"guardian")).json.entries.length,2,"history visible after safe release");
 assert.ok((await call(incidentFamily,"guardian")).json.notices[0].completedAt);
 assert.equal((await call(incidentFamily,"guardian")).json.notices.length,1);
 assert.equal((await call(incidentPost,"caregiver",incidentInput)).status,409);

 assert.equal((await call(rec,"caregiver",routine)).status,409);
 assert.equal((await call(roomBase,"owner")).json.rooms.find((r:Record<string,unknown>)=>r.id===storyId).occupancy,0,"release frees room occupancy without erasing assignment history");
 assert.equal((await call("/sprouts/family/rooms","guardian")).json.positions.length,0);
 assert.equal((await call(family+"/collectors/"+cid+"/revoke","other",{})).status,404);
 assert.equal((await call(family+"/collectors/"+cid+"/revoke","guardian",{})).status,200);
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_collectors WHERE id=?",args:[cid]})).rows[0].status,"revoked");
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/responsibility","owner",{memberId:mid,revision:3})).status,200);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/accept","caregiver",{memberId:mid,revision:4})).status,200);
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/release","caregiver",valid)).status,404);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/hold","caregiver",{reason:"custody_conflict"})).status,200);
 assert.equal((await client.execute({sql:"SELECT note FROM sprouts_care_events WHERE visit_id=? AND kind='hold'",args:[hidden.json.id]})).rows[0].note,"custody_conflict");
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/release","owner",valid)).status,409);
 assert.equal((await call(staff+"/visits/"+vid+"/note","owner",{kind:"meal"})).status,409);
 await setPlatformEnvironment("live");
 assert.equal((await call(outings,"owner")).json.ready,false);
 assert.equal((await call(familyOut,"guardian")).json.ready,false);
 assert.equal((await call(outings,"owner",outingInput)).status,409);
 assert.equal((await call(drillPath,"owner")).json.ready,false);
 assert.equal((await call(drillStaff,"caregiver")).json.roster.length,0);
 assert.equal((await call(drillPath,"owner",drillReq)).status,409);
 assert.equal((await call(staff,"owner")).json.ready,false);
 assert.equal((await call(family,"guardian")).json.visits.length,0);
 assert.equal((await release(valid)).status,409);
 assert.equal((await call(shift,"caregiver")).json.ready,false);
 assert.equal((await call(incidentSchool,"owner")).json.ready,false);
 assert.equal((await call(incidentFamily,"guardian")).json.notices.length,0);
 assert.equal((await call(incidentPost,"caregiver",incidentInput)).status,409);
 assert.equal((await call(reviewIncident,"owner",{familyNotice:true,reviewConfirmed:true})).status,409);

 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Live denied"})).status,409);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM wallet_ledger")).rows[0].n),0);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
