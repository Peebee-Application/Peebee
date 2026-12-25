import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync,readdirSync} from 'node:fs';import {join} from 'node:path';import {createClient,type Client,type InArgs} from '@libsql/client/node';import app from '../../app.js';import {signToken} from '../../auth/jwt.js';import {setD1Binding,type D1Database} from '../../db/client.js';import {splitSqlStatements} from '../../db/split-sql.js';import {resetSchemaCache} from '../../lib/schema.js';import {invalidateSettingsCache,setPlatformEnvironment} from '../../lib/settings.js';
process.env.JWT_SECRET='fictional-home-transport-only';
function bind(client:Client){const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});setD1Binding({prepare,async batch(st:{sql:string;args:InArgs}[]){return (await client.batch(st,'write')).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);}
test('home route: consent, stationary stop, atomic existing pass, safe campus recovery and reconciliation',async()=>{
 const client=createClient({url:'file::memory:'}),dir=join(process.cwd(),'src/db/migrations');for(const f of readdirSync(dir).filter(x=>x.endsWith('.sql')&&!x.startsWith('0338_')).sort())for(const q of splitSqlStatements(readFileSync(join(dir,f),'utf8')))await client.execute(q);
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment('sandbox');const tokens:Record<string,string>={};for(const [uid,role,adminRole,n] of [['admin','admin','super_admin',1],['owner','customer',null,2],['parent','customer',null,3],['parent2','customer',null,4],['driver','customer',null,5],['attendant','customer',null,6],['outsider','customer',null,7],['recovery','customer',null,8]] as const){await client.execute({sql:'INSERT INTO users(id,phone,name,password_hash,role,admin_role,phone_verified_at) VALUES(?,?,?,?,?,?,?)',args:[uid,'+25677000328'+n,uid,'synthetic',role,adminRole,'2026-01-01']});tokens[uid]=await signToken({sub:uid,role});}
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional care','fictional','school','sprouts'),('foreign','outsider','Other school','foreign','school','sprouts')");await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('s','sandbox',1,'UG','Demo campus','sprouts','physical',30,'pilot_approved','admin'),('foreign','sandbox',1,'UG','Other campus','sprouts','physical',30,'pilot_approved','admin')");
 for(const [id,ref,guardian] of [['1','DEMO-CHILD1','parent'],['2','DEMO-CHILD2','parent2']]){await client.execute({sql:"INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES(?,'s','sandbox',?,'sprouts','physical','Care period','enrolled','owner')",args:['a'+id,ref]});await client.execute({sql:"INSERT INTO sprouts_guardians(id,school_id,learner_ref,environment,guardian_id,status,invited_by,accepted_at,verified_by,verified_at) VALUES(?,'s',?,'sandbox',?,'verified','owner',datetime('now'),'owner',datetime('now'))",args:['g'+id,ref,guardian]});await client.execute({sql:"INSERT INTO sprouts_care_visits(id,school_id,learner_ref,environment,care_day,state,dropoff_ref,received_by) VALUES(?,'s',?,'sandbox',date('now','+3 hours'),'in_care','DEMO-DROP','owner')",args:['visit'+id,ref]});}
 await client.execute("INSERT INTO sprouts_staff_memberships(id,school_id,environment,staff_id,owner_id,role,status,revision,decision_by) VALUES('d','s','sandbox','driver','owner','caregiver','verified',3,'owner'),('n','s','sandbox','attendant','owner','caregiver','verified',3,'owner'),('r','s','sandbox','recovery','owner','caregiver','verified',3,'owner')");await client.execute("INSERT INTO sprouts_responsibility(visit_id,school_id,environment,current_member_id,revision,changed_by) VALUES('visit1','s','sandbox','n',1,'attendant'),('visit2','s','sandbox','n',1,'attendant')");await client.execute("INSERT INTO sprouts_rooms(id,school_id,environment,room_ref,kind,capacity,status,changed_by) VALUES('room','s','sandbox','DEMO-ROOM','indoor',10,'active','owner')");await client.execute("INSERT INTO sprouts_room_positions(visit_id,school_id,environment,current_room_id,responsibility_revision,changed_by) VALUES('visit1','s','sandbox','room',1,'owner'),('visit2','s','sandbox','room',1,'owner')");
 const own='/schools/s/sprouts/home-transport',staff='/sprouts/staff/home-transport',family='/sprouts/family/home-transport',policy='/admin/school-subscriptions/policy';
 async function call(path:string,who:string,body?:unknown,method=body===undefined?'GET':'POST'){const r=await app.request('/v1'+path,{method,headers:{'Content-Type':'application/json','Authorization':'Bearer '+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();return {status:r.status,json:JSON.parse(raw)}}
 assert.equal((await call(own,'owner')).json.ready,false);
 for(const q of splitSqlStatements(readFileSync(join(dir,'0338_sprouts_home_transport.sql'),'utf8')))await client.execute(q);resetSchemaCache();
 await client.execute("INSERT INTO sprouts_collectors(id,school_id,learner_ref,environment,guardian_link_id,collector_ref,status,approved_by,approved_at,approved_day) VALUES('col1','s','DEMO-CHILD1','sandbox','g1','DEMO-KNOWN1','approved','owner',datetime('now','-1 day'),date('now','+3 hours','-1 day')),('col2','s','DEMO-CHILD2','sandbox','g2','DEMO-KNOWN2','approved','owner',datetime('now','-1 day'),date('now','+3 hours','-1 day'))");
 const initial=await call(policy,'admin',{revision:0,enabled:true,allowSchoolOverrides:false,plans:[]},'PUT');assert.equal(initial.status,200);
 const create={vehicleRef:'DEMO-VAN',driverMemberId:'d',attendantMemberId:'n',capacity:2,children:[{visitId:'visit1',responsibilityRevision:1,stopRef:'DEMO-STOP1'},{visitId:'visit2',responsibilityRevision:1,stopRef:'DEMO-STOP2'}],confirmed:true};
 assert.equal((await call(own,'owner',create)).status,409);
 const en=await call(policy,'admin',{...initial.json.policy,allowSproutsHomeTransport:true,allowSproutsTransport:true,sproutsTransportMaxChildren:2},'PUT');assert.equal(en.status,200);
 assert.equal((await call(own,'owner',{...create,capacity:3})).status,409);assert.equal((await call(own,'outsider',create)).status,409);
 const created=await call(own,'owner',create);assert.equal(created.status,201,JSON.stringify(created.json));const tid=created.json.id;
 assert.equal((await call('/schools/s/sprouts/outings','owner',{visitId:'visit1',destinationRef:'DEMO-PARK',responsibilityRevision:1})).status,409);
 assert.equal((await call('/schools/s/sprouts/transport','owner',{vehicleRef:'DEMO-VAN',destinationRef:'DEMO-PARK',driverMemberId:'d',attendantMemberId:'n',capacity:2,visits:[{visitId:'visit1',responsibilityRevision:1},{visitId:'visit2',responsibilityRevision:1}],schoolChecksConfirmed:true})).status,409);
 const manifest=()=>call(own,'owner').then(x=>x.json.routes.find((r:any)=>r.id===tid));let t=await manifest();assert.equal(t.children.length,2);
 const c1=t.children.find((x:any)=>x.visitId==='visit1'),c2=t.children.find((x:any)=>x.visitId==='visit2');
 assert.equal((await call(staff,'outsider')).json.routes.length,0);
 const f=await call(family,'parent');assert.equal(f.json.children.length,1);assert.ok(!JSON.stringify(f.json).includes('DEMO-CHILD2'));
 const consent=(id:string,who:string,guardianLinkId:string)=>call(family+'/'+id+'/consent',who,{revision:1,guardianLinkId,confirmed:true});
 assert.equal((await consent(c1.id,'parent2','g2')).status,409);assert.equal((await consent(c1.id,'parent','g1')).status,200);assert.equal((await consent(c2.id,'parent2','g2')).status,200);
 const accept=(who:string,role:string,revision:number)=>call(staff+'/'+tid+'/accept',who,{role,revision,confirmed:true});
 assert.equal((await accept('attendant','driver',1)).status,409);assert.equal((await accept('driver','driver',1)).status,200);assert.equal((await accept('attendant','attendant',2)).status,200);
 const mark=(who:string,id:string,step:string,revision:number)=>call(staff+'/'+tid+'/children/'+id+'/'+step,who,{revision,confirmed:true});
 const depart=(revision:number)=>call(staff+'/'+tid+'/depart','attendant',{revision,confirmed:true});
 assert.equal((await depart(3)).status,409);assert.equal((await mark('driver',c1.id,'board',2)).status,409);
 assert.equal((await mark('attendant',c1.id,'board',2)).status,200);assert.equal((await mark('attendant',c2.id,'board',2)).status,200);
 const pickup=await call('/sprouts/family/pickup','parent',{guardianLinkId:'g1',collectorId:'col1',visitId:'visit1'});assert.equal(pickup.status,201,JSON.stringify(pickup.json));
 const payload={pickupId:pickup.json.id,collectorRef:'DEMO-KNOWN1',token:pickup.json.token,identityConfirmed:true};
 assert.equal((await call('/schools/s/sprouts/visits/visit1/release','owner',payload)).status,409);
 const release=(who:string,routeRevision:number,childRevision:number,extra={})=>call(staff+'/'+tid+'/release',who,{...payload,routeRevision,childRevision,childId:c1.id,...extra});
 assert.equal((await depart(3)).status,200);
 assert.equal((await release('attendant',4,3)).status,409,'while moving');
 const stop=(who:string,revision:number,childId:string)=>call(staff+'/'+tid+'/stop',who,{revision,childId,confirmed:true});
 assert.equal((await stop('attendant',4,c1.id)).status,409);assert.equal((await stop('driver',4,c1.id)).status,200);
 assert.equal((await release('driver',5,3)).status,409);assert.equal((await release('attendant',5,3,{collectorRef:'DEMO-UNKNOWN'})).status,409);
 assert.equal((await release('attendant',5,3,{token:'0'.repeat(64)})).status,409);
 assert.equal((await release('attendant',5,3)).status,200);assert.equal((await release('attendant',5,3)).status,409);
 assert.equal((await client.execute("SELECT status FROM sprouts_pickup_authorizations WHERE id='"+pickup.json.id+"'")).rows[0].status,'consumed');
 t=await manifest();assert.equal(t.children.find((x:any)=>x.id===c1.id).state,'released');
 assert.equal((await call(staff+'/'+tid+'/resume','driver',{revision:5,confirmed:true})).status,200);
 // Revocation after departure means no stop or release; safely reconcile back to campus.
 assert.equal((await call(family+'/'+c2.id+'/revoke','parent2',{revision:3,guardianLinkId:'g2',confirmed:true})).status,200);
 assert.equal((await stop('driver',6,c2.id)).status,409);
 assert.equal((await call(policy,'admin',{...en.json.policy,allowSproutsHomeTransport:false},'PUT')).status,200);
 await client.execute("UPDATE sprouts_staff_memberships SET status='revoked',revision=revision+1,decision_by='owner' WHERE id='n'");
 assert.equal((await call(own+'/'+tid+'/request-campus','owner',{revision:6,recoveryMemberId:'n',confirmed:true})).status,409);
 assert.equal((await call(own+'/'+tid+'/request-campus','owner',{revision:6,recoveryMemberId:'r',confirmed:true})).status,200);
 assert.equal((await call(staff,'attendant')).json.routes.length,0);
 await client.execute("UPDATE edu_schools SET status='suspended' WHERE id='s'");
 assert.equal((await call(staff+'/'+tid+'/campus','driver',{revision:7,confirmed:true})).status,409);
 assert.equal((await call(staff+'/'+tid+'/campus','recovery',{revision:7,confirmed:true})).status,200);
 assert.equal((await call(own+'/'+tid+'/complete','owner',{revision:8,confirmed:true})).status,409);
 assert.equal((await mark('recovery',c2.id,'return',4)).status,200);
 assert.equal((await call(own+'/'+tid+'/complete','owner',{revision:8,confirmed:true})).status,200);
 t=await manifest();assert.equal(t.status,'completed');assert.equal(t.children.find((x:any)=>x.id===c2.id).state,'returned');
 assert.equal((await client.execute("SELECT state FROM sprouts_care_visits WHERE id='visit2'")).rows[0].state,'in_care');
 assert.equal((await client.execute("SELECT current_member_id FROM sprouts_responsibility WHERE visit_id='visit2'")).rows[0].current_member_id,'r');
 await setPlatformEnvironment('live');assert.equal((await call(own,'owner')).json.ready,false);assert.equal((await call(own,'owner',create)).status,409);
 client.close();
});
