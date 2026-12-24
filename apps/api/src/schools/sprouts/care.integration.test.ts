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
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")).sort()){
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
 assert.equal((await call(staffRoster,"caregiver")).status,404);
 assert.equal((await call(staff,"caregiver")).status,404);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Before accepted"})).status,409);
 assert.equal((await call(assign,"owner",{memberId:mid,revision:0})).status,200);
 assert.equal((await call(staffRoster,"owner")).json.visits.find((v:Record<string,unknown>)=>v.visitId===vid).currentMemberId,null);
 assert.equal((await call(shift,"caregiver")).json.visits.length,1);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid,revision:1})).status,409);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Before accepted"})).status,409);
 assert.equal((await call(care+"/accept","caregiver",{memberId:mid,revision:1})).status,200);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Fictional nap"})).status,200);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/note","caregiver",{kind:"nap",note:"Other child"})).status,409);
 assert.equal((await call(assign,"owner",{memberId:mid2,revision:2})).status,200);
 assert.equal((await call(care+"/note","caregiver",{kind:"meal",note:"Prior caregiver remains"})).status,200);
 assert.equal((await call(care+"/note","caregiver2",{kind:"meal",note:"Pending caregiver denied"})).status,409);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid2,revision:2})).status,409);
 assert.equal((await call(care+"/accept","caregiver2",{memberId:mid2,revision:3})).status,200);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Previous caregiver denied"})).status,409);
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
 const pass3=await call(family+"/pickup","guardian",auth);
 assert.equal(pass3.status,201);
 assert.equal((await call(staff+"/visits/"+vid+"/note","owner",{kind:"meal",note:"Fictional lunch"})).status,200);
 const valid={...input,token:pass3.json.token,pickupId:pass3.json.id};
 const outcomes=await Promise.all([release(valid),release(valid)]);
 assert.deepEqual(outcomes.map(o=>o.status).sort(),[200,409],"only one release can succeed");
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_pickup_authorizations WHERE id=?",args:[pass3.json.id]})).rows[0].status,"consumed");
 assert.equal(Number((await client.execute({sql:"SELECT COUNT(*) AS n FROM sprouts_care_events WHERE visit_id=? AND kind='release'",args:[vid]})).rows[0].n),1);
 assert.equal((await call(family,"guardian")).json.visits[0].state,"released");
 assert.equal((await call(family+"/collectors/"+cid+"/revoke","other",{})).status,404);
 assert.equal((await call(family+"/collectors/"+cid+"/revoke","guardian",{})).status,200);
 assert.equal((await client.execute({sql:"SELECT status FROM sprouts_collectors WHERE id=?",args:[cid]})).rows[0].status,"revoked");
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/responsibility","owner",{memberId:mid,revision:0})).status,200);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/accept","caregiver",{memberId:mid,revision:1})).status,200);
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/release","caregiver",valid)).status,404);
 assert.equal((await call(shift+"/visits/"+hidden.json.id+"/hold","caregiver",{reason:"custody_conflict"})).status,200);
 assert.equal((await client.execute({sql:"SELECT note FROM sprouts_care_events WHERE visit_id=? AND kind='hold'",args:[hidden.json.id]})).rows[0].note,"custody_conflict");
 assert.equal((await call(staff+"/visits/"+hidden.json.id+"/release","owner",valid)).status,409);
 assert.equal((await call(staff+"/visits/"+vid+"/note","owner",{kind:"meal"})).status,409);
 await setPlatformEnvironment("live");
 assert.equal((await call(staff,"owner")).json.ready,false);
 assert.equal((await call(family,"guardian")).json.visits.length,0);
 assert.equal((await release(valid)).status,409);
 assert.equal((await call(shift,"caregiver")).json.ready,false);
 assert.equal((await call(care+"/note","caregiver",{kind:"nap",note:"Live denied"})).status,409);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM wallet_ledger")).rows[0].n),0);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
