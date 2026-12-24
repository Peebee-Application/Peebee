import test from "node:test";
import assert from "node:assert/strict";
import {addUser,addAdmin,app,freshDatabase} from "../test-support/db.js";
import {ensureLearnUser,getCourseDetail} from "./service.js";
import {invalidateSettingsCache} from "../lib/settings.js";

test("shared learner identity, hidden full stage snapshot and formal answer keys remain private",async()=>{
  const db=await freshDatabase();
  invalidateSettingsCache();
  const owner=await addUser(db,"privacy_owner");
  const buyer=await addUser(db,"privacy_buyer");
  const visitor=await addUser(db,"privacy_visitor");
  const admin=await addAdmin(db,"privacy_admin");
  await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
  for(const id of ["privacy_owner","privacy_buyer","privacy_visitor"])await ensureLearnUser(id);
  const call=(token:string|null,path:string)=>app.request("/v1/learn"+path,{headers:token?{Authorization:`Bearer ${token}`}:{}});
  await db.execute("INSERT INTO learn_courses(id,creator_id,title,slug,prompt_topic,audience,origin_mode,visibility,status,monetization_type,price_amount,review_status) VALUES ('paid_stages','privacy_owner','Public preview','paid-stages','private raw prompt','Private audience','provider','public','published','paid',5000,'approved')");
  await db.execute("INSERT INTO learn_modules(id,course_id,title) VALUES ('pmod','paid_stages','Module')");
  const stageData=[
    {stageNumber:1,moduleNumber:1,moduleTitle:"Intro",title:"Preview",shortTitle:"Intro",slides:[{id:"ps1",template:"hero_cover",title:"Allowed preview"}]},
    {stageNumber:2,moduleNumber:1,moduleTitle:"Paid",title:"Paid lesson",shortTitle:"Paid",slides:[{id:"ps2",template:"pointers_grid",title:"PAID_STUDIO_SECRET"}]},
    {stageNumber:3,moduleNumber:1,moduleTitle:"Exam",title:"Exam",shortTitle:"Exam",assessmentWeight:60,slides:[{id:"ps3",template:"scenario_quiz",title:"Exam",quiz:[{id:"q",correctOptionId:"PRIVATE_ANSWER_KEY"}]}]}
  ];
  await db.execute({sql:"INSERT INTO learn_lessons(id,module_id,course_id,title,is_free_preview,content_json) VALUES ('pl1','pmod','paid_stages','Preview',1,?)",args:[JSON.stringify({slides:[{id:"preview_block",heading:"Allowed preview",bullets:["Public"],takeaway:"Public"}],studyNotes:"Free preview",stageData})]});
  const snap=await getCourseDetail("paid_stages","privacy_owner",false,"customer");
  await db.execute({sql:"UPDATE learn_courses SET live_snapshot_json=? WHERE id='paid_stages'",args:[JSON.stringify(snap)]});
  const publicPreview=await call(visitor,"/courses/paid_stages");
  assert.equal(publicPreview.status,200);
  const preview=await publicPreview.json() as any;
  assert.equal(preview.course.modules[0].lessons[0].content.stageData,undefined);
  assert.ok(!JSON.stringify(preview).includes("PAID_STUDIO_SECRET"));
  await db.execute("INSERT INTO learn_enrollments(id,user_id,course_id,has_paid_course) VALUES ('privacy_enrol','privacy_buyer','paid_stages',1)");
  const buyerDetail=await (await call(buyer,"/courses/paid_stages")).json() as any;
  assert.ok(JSON.stringify(buyerDetail).includes("PAID_STUDIO_SECRET"),"authorized reader receives approved teaching slides");
  assert.ok(!JSON.stringify(buyerDetail).includes("PRIVATE_ANSWER_KEY"),"formal answer keys are never stage data for readers");
  assert.ok((await (await call(owner,"/courses/paid_stages")).text()).includes("PRIVATE_ANSWER_KEY"),"author can still inspect draft");

  await db.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams,status) VALUES ('privacy_school','privacy_owner','Private school','privacy-school','academy','skills','active')");
  const edit=(token:string,body:object)=>app.request("/v1/learn/courses/paid_stages",{method:"PATCH",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await edit(owner,{visibility:"public",status:"published",priceAmount:1000})).status,403,"generic patch cannot publish unreviewed professional changes");
  const current=await getCourseDetail("paid_stages","privacy_owner",false,"customer");
  const staged=stageData.map(st=>({...st,slides:st.slides.map(sl=>({...sl,tag:"TEACH",audioScript:"",captions:[],...("quiz" in sl?{quiz:[{id:"question",prompt:"Question",options:[{id:"a",label:"A",text:"A"},{id:"b",label:"B",text:"B"}],correctOptionId:"a",explanation:"Explanation",remediationStage:1,remediationLabel:"Review"}]}:{lessonId:"pl1"})}))}));
  const draft={expectedRevision:current.currentRevision,description:"NEW_PRIVATE_DRAFT",modules:[{id:"pmod",title:"Module",orderIndex:0,lessons:[{id:"pl1",title:"Preview",orderIndex:0,content:{slides:[{id:"preview_block",heading:"Allowed preview",bullets:["Public"],takeaway:"Public"}],studyNotes:"Free preview",stageData:staged}}]}]};
  assert.equal((await edit(visitor,draft)).status,403);
  const saved=await edit(owner,draft);assert.equal(saved.status,200,await saved.text());
  const edited=await getCourseDetail("paid_stages","privacy_owner",false,"customer");
  assert.equal(edited.reviewStatus,"draft");
  assert.equal(edited.currentRevision,Number(current.currentRevision)+1);
  assert.equal((await edit(owner,draft)).status,409,"old revision cannot overwrite the current draft");
  assert.ok(!(await (await call(buyer,"/courses/paid_stages")).text()).includes("NEW_PRIVATE_DRAFT"),"approved live edition remains available");
  await db.execute("INSERT INTO learn_courses(id,creator_id,title,slug,prompt_topic,audience,origin_mode,visibility,status) VALUES ('shared_stages','privacy_owner','French history','shared-stages','UNIQUE_PRIVATE_RAW_PROMPT','UNIQUE_PRIVATE_AUDIENCE','explorer','public','published')");
  await db.execute("INSERT INTO learn_assessments(id,course_id,type,title) VALUES ('foreign_assess','shared_stages','final_exam','Foreign assessment')");
  await db.execute({sql:"INSERT INTO learn_questions(id,assessment_id,prompt,options_json,correct_index) VALUES ('foreign_question','foreign_assess','Private question',?,0)",args:[JSON.stringify(["A","B"])]});
  const invalidAssessment=await app.request("/v1/learn/studio/courses/paid_stages/assessments/foreign_assess/questions",{method:"PUT",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json"},body:JSON.stringify({questions:[]})});
  assert.equal(invalidAssessment.status,404);
  assert.equal((await db.execute("SELECT id FROM learn_questions WHERE id='foreign_question'")).rows.length,1);
  const cannotAssist=await app.request("/v1/learn/studio/courses/shared_stages/lessons/anything/assist",{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json"},body:JSON.stringify({prompt:"Draft a lesson"})});
  assert.equal(cannotAssist.status,403);
  const shared=await (await call(visitor,"/courses/shared_stages")).json() as any;
  assert.equal(shared.course.promptTopic,"French history");
  assert.equal(shared.course.creatorId,"shared-learner");
  assert.ok(!JSON.stringify(shared).includes("UNIQUE_PRIVATE"));
  await db.execute("INSERT INTO learn_enrollments(id,user_id,course_id) VALUES ('shared_enrol','privacy_visitor','shared_stages')");
  const list=await call(visitor,"/courses");assert.equal(list.status,200);
  const my=await list.json() as any;
  assert.ok(my.enrolled.some((c:any)=>c.id==="shared_stages"));
  assert.ok(!JSON.stringify(my.enrolled).includes("UNIQUE_PRIVATE"));
  const catalog=await (await call(null,"/marketplace/courses")).json() as any;
  assert.ok(catalog.courses.some((c:any)=>c.id==="shared_stages"));
  assert.ok(!JSON.stringify(catalog).includes("UNIQUE_PRIVATE"));
  const search=await (await call(null,"/marketplace/courses?q=UNIQUE_PRIVATE_RAW_PROMPT")).json() as any;
  assert.ok(!search.courses.some((c:any)=>c.id==="shared_stages"));
});
