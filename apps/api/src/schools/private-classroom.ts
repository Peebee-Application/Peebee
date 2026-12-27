import {Hono,type Context} from 'hono';
import {z} from 'zod';
import {requireAuth} from '../auth/middleware.js';

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment,isSchoolLiveAuthorized,stageToLiveScope} from "./live-authorization.js";
const db=createSchoolDb(["private_classroom"]);
import {inPractice} from '../db/practice-context.js';
import {hasTable} from '../lib/schema.js';
import {getPlatformEnvironment} from '../lib/settings.js';
import {newId} from '../lib/ids.js';
import {academicAccountCurrentSQL} from './academic-account-roles.js';
import {readPolicy} from './subscription-routes.js';
import type {PrivateSchoolClassroomView,PrivateSchoolQuestion,PrivateSchoolPoll,SchoolClassroomDeliveryProvider} from '@peebee/shared';
const tables=['school_private_classrooms','school_private_classroom_participants','school_private_classroom_questions','school_private_classroom_polls','school_private_classroom_votes','school_private_classroom_audit','school_classroom_commissioning','school_classroom_readiness','school_academic_account_roles','school_academic_sessions','school_academic_admissions','school_academic_cohort_members','school_pilot_profiles','school_subscription_offers','edu_classes'];
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(tables.map(hasTable))).every(Boolean);
const empty=():PrivateSchoolClassroomView=>({ready:false,enabled:false,refreshSeconds:5,role:null,canOpen:false,canClose:false,readinessRevision:null,room:null,questions:[],polls:[],media:{available:false,reason:'pilot_media_locked'}});
const denied=(c:Context)=>c.json({error:'not_found',message:'Private school classroom unavailable.'},404);
const stale=(c:Context)=>c.json({error:'private_classroom_changed',message:'Classroom, school, policy, readiness, roster or revision changed. Refresh your school schedule.'},409);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Check the classroom interaction details.'},400);
const id=z.string().min(1).max(160),revision=z.number().int().min(1);
const settings=(key:string,def:number)=>`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${key}') ELSE NULL END FROM settings WHERE key='school_subscription_sandbox_policy'),${def})`;
const enabled=`${settings('allowPrivateSchoolClassroom',0)}=1 AND ${settings('enabled',0)}=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const early=settings('schoolClassroomEarlyMinutes',10),maxSeats=settings('schoolClassroomMaxParticipants',1000),questionsLimit=settings('schoolClassroomQuestionLimit',5),pollLimit=settings('schoolClassroomPollLimit',20);
const scope=`x.environment='sandbox' AND x.kind='lesson' AND x.stage IN ('foundations','academy','compass') AND x.online_seats>0`;
const school=`s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved' AND instr(','||p.stages||',',','||x.stage||',')>0`;
const windowSQL=`x.status='scheduled' AND julianday(x.starts_at)<=julianday('now')+(${early}/1440.0) AND julianday(x.ends_at)>julianday('now')`;
const owner=`s.owner_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=s.owner_id AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))`;
const teacher=`m.role='teacher' AND m.status='verified' AND m.school_id=x.school_id AND m.class_id=x.class_id AND ${academicAccountCurrentSQL}`;
const approved=`q.school_id=x.school_id AND q.environment=x.environment AND q.session_revision=x.revision AND q.owner_id=s.owner_id AND q.status='approved' AND q.audio_checked=1 AND q.video_checked=1 AND q.backup_checked=1 AND q.safeguarding_checked=1 AND m.id=q.teacher_role_id AND m.revision=q.teacher_role_revision AND m.owner_id=q.owner_id AND ${teacher}`;
const student=`m.role='student' AND m.status='verified' AND m.school_id=x.school_id AND ${academicAccountCurrentSQL} AND EXISTS(SELECT 1 FROM json_each(x.roster_json) j JOIN school_academic_cohort_members n ON n.admission_id=m.admission_id AND n.school_id=m.school_id AND n.environment=m.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active' WHERE json_extract(j.value,'$.admissionId')=m.admission_id AND json_extract(j.value,'$.attendance')='online')`;
const member=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.account_id=? AND ${student})`;
const participantScope=(alias:string)=>`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=${alias}.student_role_id AND m.revision=${alias}.student_role_revision AND m.account_id=${alias}.account_id AND m.admission_id=${alias}.admission_id AND ${student})`;
const joined=`EXISTS(SELECT 1 FROM school_private_classroom_participants a WHERE a.room_id=r.id AND a.school_id=x.school_id AND a.environment=x.environment AND a.account_id=? AND ${participantScope('a')})`;
const currentOffer=`(SELECT o.id FROM school_subscription_offers o WHERE o.school_id=x.school_id AND o.environment=x.environment AND o.status='accepted' AND o.accepted_by=s.owner_id ORDER BY o.revision DESC LIMIT 1)`;
const offerValid=`o.id=${currentOffer} AND json_valid(o.plan_json) AND EXISTS(SELECT 1 FROM json_each(o.plan_json,'$.stages') j WHERE j.value=x.stage) AND EXISTS(SELECT 1 FROM json_each(o.plan_json,'$.deliveryModels') j WHERE j.value IN ('virtual','rotating_hybrid')) AND (COALESCE(json_extract(o.plan_json,'$.classroomProvider'),'interactive_only')!='private_cloudflare' OR (json_type(o.plan_json,'$.classroomRecordingRetentionDays')='integer' AND json_extract(o.plan_json,'$.classroomRecordingRetentionDays') BETWEEN 30 AND 1096))`;
const delivery=`CASE json_extract(o.plan_json,'$.classroomProvider') WHEN 'private_cloudflare' THEN 'private_cloudflare' WHEN 'licensed_education_player' THEN 'licensed_education_player' WHEN 'private_conference' THEN 'private_conference' ELSE 'interactive_only' END`;
const contextJoin=`FROM school_academic_sessions x JOIN edu_schools s ON s.id=x.school_id JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment=x.environment LEFT JOIN school_classroom_readiness q ON q.session_id=x.id AND q.school_id=x.school_id AND q.environment=x.environment LEFT JOIN school_academic_account_roles m ON m.id=q.teacher_role_id LEFT JOIN school_subscription_offers o ON o.id=${currentOffer}`;
const commissioningRequired=settings('requireSchoolClassroomCommissioning',0);
const commissioning=`(SELECT c.id FROM school_classroom_commissioning c WHERE c.school_id=s.id AND c.environment=x.environment AND c.owner_id=s.owner_id AND c.offer_id=o.id AND c.profile_revision=p.revision AND c.delivery_provider=(${delivery}) AND c.status='approved' AND c.expires_at>datetime('now') AND c.version=(SELECT MAX(n.version) FROM school_classroom_commissioning n WHERE n.school_id=s.id AND n.environment=x.environment AND n.owner_id=s.owner_id) AND EXISTS(SELECT 1 FROM json_each(c.capture_modes_json) j WHERE j.value=q.capture_mode))`;
const eligibility=`${scope} AND ${school} AND ${windowSQL} AND ${enabled} AND ${approved} AND ${offerValid} AND x.online_seats<=${maxSeats} AND (${commissioningRequired}=0 OR ${commissioning} IS NOT NULL)`;
const roomJoin=`${contextJoin} JOIN school_private_classrooms r ON r.session_id=x.id AND r.school_id=x.school_id AND r.environment=x.environment`;
const current=`${eligibility} AND r.status='open' AND r.owner_id=s.owner_id AND r.teacher_role_id=q.teacher_role_id AND r.teacher_role_revision=q.teacher_role_revision AND r.session_revision=x.revision AND r.readiness_revision=q.revision AND r.offer_id=o.id AND r.delivery_provider=(${delivery}) AND ((r.commissioning_id IS NULL AND ${commissioningRequired}=0) OR r.commissioning_id=${commissioning})`;
const roleTeacher=`m.account_id=? AND ${teacher}`;
const teacherGuard=`EXISTS(SELECT 1 ${roomJoin} WHERE r.id=? AND x.id=? AND ${current} AND ${roleTeacher})`;
const questionShape=(q:Record<string,unknown>):PrivateSchoolQuestion=>({id:String(q.id),body:String(q.body),status:q.status as PrivateSchoolQuestion['status'],revision:Number(q.revision),answer:q.answer?String(q.answer):null,createdAt:String(q.created_at)});
export const schoolPrivateClassroomRoutes=new Hono();const routes=schoolPrivateClassroomRoutes;
for(const path of ['/academic/sessions/:sessionId/private-classroom','/academic/sessions/:sessionId/private-classroom/*'])routes.use(path,async(c,next)=>{c.header('Cache-Control','private, no-store');await next()});
routes.get('/academic/sessions/:sessionId/private-classroom',requireAuth,async c=>{
 if(!await ready())return c.json(empty());const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',{policy}=await readPolicy();
 const context=(await db.execute({sql:`SELECT x.id,x.environment,x.stage,(${owner}) AS owner,(${roleTeacher}) AS teacher,(${member}) AS student,q.revision AS readiness_revision,(${eligibility}) AS eligible ${contextJoin} WHERE x.id=? AND ${scope}`,args:[actor,actor,actor,sid]})).rows[0];if(!context||(!Number(context.owner)&&!Number(context.teacher)&&!Number(context.student)))return denied(c);
 const role:number=Number(context.owner)?1:Number(context.teacher)?2:3;
 const t=role===2,owns=role===1;
 const result:PrivateSchoolClassroomView={...empty(),ready:true,environment:context.environment==="live"?"live":"sandbox",enabled:policy.allowPrivateSchoolClassroom===true&&policy.enabled,refreshSeconds:policy.schoolClassroomRefreshSeconds??5,role:owns?'owner':t?'teacher':'student',canOpen:false,canClose:false,readinessRevision:context.readiness_revision?Number(context.readiness_revision):null};
 const r=(await db.execute({sql:`SELECT r.*,(${current}) AS current,(${joined}) AS joined ${roomJoin} WHERE x.id=? AND ${scope} AND ((${owner}) OR (${roleTeacher}) OR (${member})) ORDER BY (r.status='open') DESC,r.readiness_revision DESC LIMIT 1`,args:[actor,sid,actor,actor,actor]})).rows[0];
 const existingCurrent=!!r&&Number(r.current)===1,existingOpen=!!r&&r.status==='open';
 result.canOpen=t&&Number(context.eligible)===1&&!existingOpen&&(!r||r.readiness_revision!==context.readiness_revision);
 result.canClose=existingOpen&&(owns||t&&String(r.opened_by)===actor);
 if(!r||!existingCurrent&&!owns&&!t)return c.json(result);
 const rid=String(r.id);const hasJoined=existingCurrent&&Number(r.joined)===1;
 const joinedCount=existingCurrent&&(owns||t)?Number((await db.execute({sql:`SELECT COUNT(*) AS n ${roomJoin} JOIN school_private_classroom_participants a ON a.room_id=r.id WHERE r.id=? AND x.id=? AND ${current} AND ${participantScope('a')} AND ((${owner}) OR (${roleTeacher}) OR (${member}))`,args:[rid,sid,actor,actor,actor]})).rows[0]?.n??0):null;
 result.room={id:rid,revision:Number(r.revision),status:existingCurrent?'open':existingOpen?'stale':'closed',provider:r.delivery_provider as SchoolClassroomDeliveryProvider,recordingRetentionDays:r.recording_retention_days===null?null:Number(r.recording_retention_days),capacity:Number(r.online_capacity),joinedCount,hasJoined,questionLimit:Number(r.question_limit),pollLimit:Number(r.poll_limit)};
 // Project only an availability hint (never a provider input or viewer token).
 // A stopped/revoked provider is removed from the client on its next room
 // refresh. Token issuance remains a separate, fresh provider/roster check.
 if(result.environment==='live'){
  result.media={available:false,reason:'live_media_unavailable'};
  if(existingCurrent&&(t||hasJoined)&&r.delivery_provider==='private_cloudflare'&&
    await hasTable('school_classroom_media_sessions')&&await hasTable('school_classroom_media_providers')&&
    await isSchoolLiveAuthorized(String(r.school_id),'classroom_recording','live')&&
    await isSchoolLiveAuthorized(String(r.school_id),stageToLiveScope(String(context.stage) as Parameters<typeof stageToLiveScope>[0]),'live')){
   const media=(await db.execute({sql:`SELECT 1 FROM school_classroom_media_sessions ms
     JOIN school_classroom_media_providers mp ON mp.id=ms.provider_config_id AND mp.environment=ms.environment AND mp.provider=ms.provider
     WHERE ms.room_id=? AND ms.session_id=? AND ms.school_id=? AND ms.environment='live'
     AND ms.commissioning_id=? AND ms.provider='private_cloudflare' AND ms.status='broadcasting' AND mp.status='approved'
     AND ms.recording_enabled=1 AND ms.recording_consent_verified=1 AND ms.low_bandwidth_mode!='interactive_only'`,
     args:[rid,sid,String(r.school_id),r.commissioning_id]})).rows[0];
   if(media)result.media={available:true,reason:'private_media_candidate'};
  }
 }
 // Owner can stop a room, but cannot inspect private learner questions or responses.
 if(existingCurrent&&(t||hasJoined)){
  const qs=await db.execute({sql:`SELECT b.* ${roomJoin} JOIN school_private_classroom_questions b ON b.room_id=r.id JOIN school_private_classroom_participants a ON a.id=b.participant_id AND a.room_id=r.id WHERE r.id=? AND x.id=? AND ${current} AND ${participantScope('a')} AND (${t?roleTeacher:`a.account_id=? AND ${joined}`}) ORDER BY (b.status='pending') DESC,b.created_at DESC,b.id LIMIT 150`,args:[rid,sid,...(t?[actor]:[actor,actor])]});result.questions=qs.rows.map(questionShape);
  const ownVote=t?"NULL":`(SELECT v.choice FROM school_private_classroom_votes v JOIN school_private_classroom_participants a ON a.id=v.participant_id AND a.room_id=r.id WHERE v.poll_id=b.id AND a.account_id=? AND ${participantScope('a')})`;
  const polls=await db.execute({sql:`SELECT b.*,${ownVote} AS own_choice ${roomJoin} JOIN school_private_classroom_polls b ON b.room_id=r.id WHERE r.id=? AND x.id=? AND ${current} AND (${t?roleTeacher:joined}) ORDER BY (b.status='open') DESC,b.opened_at DESC,b.id LIMIT 30`,args:[...(t?[]:[actor]),rid,sid,actor]});
  // One aggregate query, not one query per poll; an open poll's peer totals are never calculated for students.
  const counted=polls.rows.filter(b=>t||b.status==='closed').map(b=>String(b.id));
  const aggregates=counted.length?(await db.execute({sql:`SELECT b.id AS poll_id,v.choice,COUNT(*) AS n ${roomJoin} JOIN school_private_classroom_polls b ON b.room_id=r.id JOIN school_private_classroom_votes v ON v.poll_id=b.id JOIN school_private_classroom_participants a ON a.id=v.participant_id AND a.room_id=r.id WHERE x.id=? AND r.id=? AND b.id IN (SELECT value FROM json_each(?)) AND ${current} AND ${participantScope('a')} AND (${t?roleTeacher:`b.status='closed' AND ${joined}`}) GROUP BY b.id,v.choice`,args:[sid,rid,JSON.stringify(counted),actor]})).rows:[];
  result.polls=polls.rows.map(b=>{const options=JSON.parse(String(b.options_json)) as string[],pid=String(b.id);return {id:pid,prompt:String(b.prompt),options,status:b.status as PrivateSchoolPoll['status'],revision:Number(b.revision),ownChoice:b.own_choice===null||b.own_choice===undefined?null:Number(b.own_choice),counts:t||b.status==='closed'?options.map((_,i)=>Number(aggregates.find(v=>v.poll_id===pid&&Number(v.choice)===i)?.n??0)):null};});
  // Recheck current access after assembling sensitive data. Never return a stale peer/question payload.
  const still=(await db.execute({sql:`SELECT 1 ${roomJoin} WHERE r.id=? AND x.id=? AND ${current} AND (${t?roleTeacher:joined})`,args:[rid,sid,actor]})).rows[0];if(!still)return denied(c);
 }
 return c.json(result);
});
routes.post('/academic/sessions/:sessionId/private-classroom/open',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',p=z.object({readinessRevision:revision,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const rid=newId('scr');
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_private_classrooms(id,session_id,school_id,environment,owner_id,teacher_role_id,teacher_role_revision,session_revision,readiness_revision,offer_id,delivery_provider,recording_retention_days,commissioning_id,online_capacity,question_limit,poll_limit,status,opened_by) SELECT ?,x.id,x.school_id,x.environment,s.owner_id,m.id,m.revision,x.revision,q.revision,o.id,${delivery},CASE WHEN (${delivery})='private_cloudflare' THEN json_extract(o.plan_json,'$.classroomRecordingRetentionDays') ELSE NULL END,${commissioning},x.online_seats,${questionsLimit},${pollLimit},'open',m.account_id ${contextJoin} WHERE x.id=? AND q.revision=? AND ${eligibility} AND ${roleTeacher}`,args:[rid,sid,p.data.readinessRevision,actor]});return w.rowsAffected===1?c.json({ok:true,id:rid},201):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/close',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',p=z.object({revision,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Closing remains available to the verified current owner even if the room or Admin setting is stale.
 const w=await db.execute({sql:`UPDATE school_private_classrooms AS r SET status='closed',revision=revision+1,closed_at=datetime('now'),closed_by=? WHERE r.id=? AND r.session_id=? AND r.environment='sandbox' AND r.status='open' AND r.revision=? AND EXISTS(SELECT 1 ${contextJoin} WHERE x.id=r.session_id AND x.school_id=r.school_id AND x.environment=r.environment AND ((${owner}) OR (r.opened_by=? AND ${roleTeacher})))`,args:[actor,rid,sid,p.data.revision,actor,actor,actor]});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/join',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',p=z.object({revision}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_private_classroom_participants(id,room_id,school_id,environment,student_role_id,student_role_revision,admission_id,account_id) SELECT ?,r.id,x.school_id,x.environment,ar.id,ar.revision,ar.admission_id,ar.account_id ${roomJoin} JOIN school_academic_account_roles ar ON ar.account_id=? AND ar.school_id=x.school_id WHERE x.id=? AND r.id=? AND r.revision=? AND ${current} AND EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=ar.id AND ${student}) AND (SELECT COUNT(*) FROM school_private_classroom_participants a WHERE a.room_id=r.id)<r.online_capacity LIMIT 1`,args:[newId('scp'),actor,sid,rid,p.data.revision]});if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT 1 ${roomJoin} WHERE x.id=? AND r.id=? AND r.revision=? AND ${current} AND ${joined}`,args:[sid,rid,p.data.revision,actor]})).rows[0];return prior?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/questions',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',p=z.object({requestId:z.string().uuid(),body:z.string().trim().min(1).max(500)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_private_classroom_questions(id,room_id,participant_id,request_id,body,status) SELECT ?,r.id,a.id,?,?,'pending' ${roomJoin} JOIN school_private_classroom_participants a ON a.room_id=r.id AND a.school_id=x.school_id AND a.environment=x.environment WHERE x.id=? AND r.id=? AND ${current} AND a.account_id=? AND ${participantScope('a')} AND (SELECT COUNT(*) FROM school_private_classroom_questions b WHERE b.room_id=r.id AND b.participant_id=a.id)<r.question_limit`,args:[newId('scq'),p.data.requestId,p.data.body,sid,rid,actor]});if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT 1 ${roomJoin} JOIN school_private_classroom_participants a ON a.room_id=r.id JOIN school_private_classroom_questions b ON b.room_id=r.id AND b.participant_id=a.id WHERE x.id=? AND r.id=? AND ${current} AND a.account_id=? AND ${participantScope('a')} AND b.request_id=? AND b.body=?`,args:[sid,rid,actor,p.data.requestId,p.data.body]})).rows[0];return prior?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/questions/:questionId/review',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',qid=c.req.param('questionId')??'',p=z.discriminatedUnion('action',[z.object({revision,action:z.literal('answer'),answer:z.string().trim().min(1).max(1000)}).strict(),z.object({revision,action:z.literal('dismiss')}).strict()]).safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_private_classroom_questions AS b SET status=?,revision=revision+1,answer=?,reviewed_by=?,reviewed_at=datetime('now') WHERE b.id=? AND b.room_id=? AND b.revision=? AND b.status='pending' AND EXISTS(SELECT 1 ${roomJoin} JOIN school_private_classroom_participants a ON a.room_id=r.id AND a.id=b.participant_id WHERE r.id=b.room_id AND x.id=? AND ${current} AND ${roleTeacher} AND ${participantScope('a')})`,args:[p.data.action==='answer'?'answered':'dismissed',p.data.action==='answer'?p.data.answer:null,actor,qid,rid,p.data.revision,sid,actor]});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/polls',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',p=z.object({requestId:z.string().uuid(),prompt:z.string().trim().min(1).max(300),options:z.array(z.string().trim().min(1).max(100)).min(2).max(6).refine(x=>new Set(x.map(v=>v.toLowerCase())).size===x.length)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const options=JSON.stringify(p.data.options);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_private_classroom_polls(id,room_id,request_id,prompt,options_json,status,opened_by) SELECT ?,r.id,?,?,?,'open',m.account_id ${roomJoin} WHERE x.id=? AND r.id=? AND ${current} AND ${roleTeacher} AND (SELECT COUNT(*) FROM school_private_classroom_polls b WHERE b.room_id=r.id)<r.poll_limit`,args:[newId('scl'),p.data.requestId,p.data.prompt,options,sid,rid,actor]});if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT 1 ${roomJoin} JOIN school_private_classroom_polls b ON b.room_id=r.id WHERE x.id=? AND r.id=? AND ${current} AND ${roleTeacher} AND b.request_id=? AND b.prompt=? AND b.options_json=?`,args:[sid,rid,actor,p.data.requestId,p.data.prompt,options]})).rows[0];return prior?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/polls/:pollId/vote',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',pid=c.req.param('pollId')??'',p=z.object({revision,choice:z.number().int().min(0).max(5)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_private_classroom_votes(poll_id,participant_id,choice) SELECT b.id,a.id,? ${roomJoin} JOIN school_private_classroom_polls b ON b.room_id=r.id JOIN school_private_classroom_participants a ON a.room_id=r.id WHERE x.id=? AND r.id=? AND b.id=? AND b.revision=? AND b.status='open' AND ?<json_array_length(b.options_json) AND ${current} AND a.account_id=? AND ${participantScope('a')}`,args:[p.data.choice,sid,rid,pid,p.data.revision,p.data.choice,actor]});if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT 1 ${roomJoin} JOIN school_private_classroom_polls b ON b.room_id=r.id JOIN school_private_classroom_participants a ON a.room_id=r.id JOIN school_private_classroom_votes v ON v.poll_id=b.id AND v.participant_id=a.id WHERE x.id=? AND r.id=? AND b.id=? AND b.status='open' AND b.revision=? AND ${current} AND a.account_id=? AND ${participantScope('a')} AND v.choice=?`,args:[sid,rid,pid,p.data.revision,actor,p.data.choice]})).rows[0];return prior?c.json({ok:true}):stale(c);
});
routes.post('/academic/sessions/:sessionId/private-classroom/:roomId/polls/:pollId/close',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,sid=c.req.param('sessionId')??'',rid=c.req.param('roomId')??'',pid=c.req.param('pollId')??'',p=z.object({revision}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_private_classroom_polls SET status='closed',revision=revision+1,closed_by=?,closed_at=datetime('now') WHERE id=? AND room_id=? AND revision=? AND status='open' AND ${teacherGuard}`,args:[actor,pid,rid,p.data.revision,rid,sid,actor]});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
