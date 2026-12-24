import test from "node:test";
import assert from "node:assert/strict";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {setAiBinding} from "../ai/binding.js";
import {ensureLearnUser} from "./service.js";
import {privateOrUnsafeText,validateBlockRewrite} from "./block-rewrite.js";

test("block rewrite accepts text only and preserves card identity and order",()=>{
  const original={title:"Water cycle",subtitle:"Rain and evaporation",items:[{id:"a",title:"Evaporation",subtitle:"Water becomes vapor"},{id:"b",title:"Condensation",subtitle:"Water vapor forms droplets"}]};
  assert.equal(validateBlockRewrite(original,{...original,items:[...original.items].reverse()}),null);
  assert.equal(validateBlockRewrite(original,{...original,subtitle:"https://unknown.example"}),null);
  assert.equal(validateBlockRewrite(original,{...original,items:[]}),null);
  const candidate=validateBlockRewrite(original,{...original,subtitle:"Water changes form",media:{url:"unsafe"},grade:100});
  assert.equal(candidate?.subtitle,"Water changes form");
  assert.ok(!candidate||!("media" in candidate));
  assert.ok(privateOrUnsafeText("student ID 12345"));
});

test("provider-only preview bound to current revision, confirmation and daily model budget",async()=>{
  const db=await freshDatabase();invalidateSettingsCache();
  const owner=await addUser(db,"rewrite_owner"),learner=await addUser(db,"rewrite_learner");
  const admin=await addAdmin(db,"rewrite_admin");
  await ensureLearnUser("rewrite_owner");await ensureLearnUser("rewrite_learner");
  await db.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams,status) VALUES ('rewrite_school','rewrite_owner','Rewrite School','rewrite-school','academy','skills','active')");
  await db.execute("INSERT INTO learn_courses(id,creator_id,title,slug,prompt_topic,origin_mode,visibility,status,current_revision,review_status) VALUES ('rewrite_course','rewrite_owner','Water cycle','rewrite-course','Water cycle','provider','private','draft',3,'draft')");
  await db.execute("INSERT INTO learn_modules(id,course_id,title) VALUES ('rewrite_mod','rewrite_course','Water')");
  const original=JSON.stringify({slides:[{id:"original",heading:"Water cycle",bullets:["Water changes forms"],takeaway:"Water changes forms"}],studyNotes:"Original notes"});
  await db.execute({sql:"INSERT INTO learn_lessons(id,module_id,course_id,title,content_json) VALUES ('rewrite_les','rewrite_mod','rewrite_course','Water cycle',?)",args:[original]});
  const copy={title:"Water cycle",subtitle:"Water changes forms",items:[{id:"a",title:"Evaporation",subtitle:"Water becomes vapor"}]};
  const body={revision:3,blockId:"existing_block",instruction:"clarify",confirmEducationalText:true,copy};
  const send=(token:string,payload:object=body,lessonId="rewrite_les")=>app.request(`/v1/learn/studio/courses/rewrite_course/lessons/${lessonId}/rewrite-block`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});
  let calls=0;
  setAiBinding({run:async(_model,payload)=>{calls++;assert.ok(JSON.stringify(payload).includes("Water becomes vapor"));return {response:JSON.stringify({...copy,subtitle:"Water changes its form"})};}});
  try{
    assert.equal((await send(learner)).status,403);
    assert.equal((await send(owner)).status,403,"default off, no paid call");
    assert.equal(calls,0);
    await admin.setOptions({learn_studio_block_rewrite_enabled:true,learn_studio_block_rewrite_per_day:1,learn_studio_block_rewrite_global_per_day:5});
    assert.equal((await send(owner,{...body,revision:2})).status,409);
    assert.equal((await send(owner,{...body,confirmEducationalText:false})).status,400);
    assert.equal((await send(owner,{...body,copy:{...copy,subtitle:"Contact me at someone@example.com"}})).status,400);
    assert.equal((await send(owner,body,"unrelated")).status,404);
    assert.equal(calls,0);
    const response=await send(owner);const data=await response.json() as any;
    assert.equal(response.status,200,JSON.stringify(data));
    assert.equal(data.applied,false);assert.equal(data.proposal.subtitle,"Water changes its form");assert.equal(data.blockId,"existing_block");
    assert.equal(calls,1);
    assert.equal((await send(owner)).status,429);assert.equal(calls,1);
    const stored=await db.execute("SELECT current_revision,review_status FROM learn_courses WHERE id='rewrite_course'");
    assert.equal(Number(stored.rows[0].current_revision),3);assert.equal(stored.rows[0].review_status,"draft");
    assert.equal((await db.execute("SELECT content_json FROM learn_lessons WHERE id='rewrite_les'")).rows[0].content_json,original);
  }finally{setAiBinding(undefined);}
});
