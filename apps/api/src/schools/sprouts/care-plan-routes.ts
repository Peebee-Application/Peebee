import {Hono,type Context} from 'hono';
import {z} from 'zod';

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {requireAuth} from '../../auth/middleware.js';
import {inPractice} from '../../db/practice-context.js';
import {getPlatformEnvironment} from '../../lib/settings.js';
import {hasTable} from '../../lib/schema.js';
import {newId} from '../../lib/ids.js';
import {readPolicy} from '../subscription-routes.js';
import {SPROUTS_FOOD_AVOID,SPROUTS_CARE_SUPPORT,type SproutsCarePlan,type SproutsCarePlanStaffRow} from '@peebee/shared';
const id=z.string().min(1).max(160),rev=z.number().int().min(1);
const unique=<T>(x:T[])=>new Set(x).size===x.length;
const content=z.object({foodAvoid:z.array(z.enum(SPROUTS_FOOD_AVOID)).max(9).refine(unique),support:z.array(z.enum(SPROUTS_CARE_SUPPORT)).max(7).refine(unique),dietaryPreference:z.enum(['none_declared','vegetarian','vegan','school_plan']),emergencyPlanOnFile:z.boolean()}).strict();
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(['sprouts_individual_care_plans','sprouts_care_plan_acknowledgments','sprouts_guardians','sprouts_custody_cases','sprouts_care_visits','sprouts_responsibility','sprouts_staff_memberships','sprouts_room_positions','sprouts_rooms','school_academic_admissions','school_pilot_profiles'].map(hasTable))).every(Boolean);
const enabledSQL=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowSproutsCarePlans') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const school=`s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0`;
const verified=(alias:string)=>`${alias}.status='active' AND ${alias}.role='customer' AND (${alias}.phone_verified_at IS NOT NULL OR ${alias}.email_verified_at IS NOT NULL)`;
const enrolled=(alias:string)=>`EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=${alias}.school_id AND a.learner_ref=${alias}.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
const noDispute=(alias:string)=>`NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=${alias}.school_id AND k.learner_ref=${alias}.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))`;
const guardian=`g.environment='sandbox' AND g.status='verified' AND g.verified_by=s.owner_id AND g.guardian_id!=s.owner_id AND ${verified('u')} AND ${enrolled('g')} AND ${noDispute('g')} AND ${school}`;
const owner=`s.owner_id=? AND ${school} AND o.status='active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)`;
const ownerJoin=`JOIN school_pilot_profiles p ON p.school_id=s.id JOIN users o ON o.id=s.owner_id`;
const staffJoin=`JOIN edu_schools s ON s.id=v.school_id JOIN school_pilot_profiles p ON p.school_id=s.id JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox' JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=v.school_id AND m.environment='sandbox' JOIN users u ON u.id=m.staff_id JOIN sprouts_room_positions x ON x.visit_id=v.id AND x.school_id=v.school_id AND x.environment='sandbox' JOIN sprouts_rooms b ON b.id=x.current_room_id AND b.school_id=v.school_id AND b.environment='sandbox'`;
const staff=`v.environment='sandbox' AND ${school} AND ${enrolled('v')} AND v.state IN ('in_care','held') AND m.staff_id=? AND m.role='caregiver' AND m.status='verified' AND m.owner_id=s.owner_id AND ${verified('u')} AND b.status='active' AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=v.school_id AND g.guardian_id=u.id AND g.environment='sandbox' AND g.status!='revoked')`;
const plan=(r:Record<string,unknown>):SproutsCarePlan=>({id:String(r.id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),version:Number(r.version),status:String(r.status) as SproutsCarePlan['status'],content:JSON.parse(String(r.content_json)),proposedAt:String(r.proposed_at),reviewedAt:r.reviewed_at?String(r.reviewed_at):null});
const denied=(c:Context)=>c.json({error:'not_found',message:'Care plan unavailable.'},404);
const stale=(c:Context)=>c.json({error:'care_plan_changed',message:'Guardian authority, care responsibility or plan version changed. Refresh and review.'},409);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Choose fictional care requirements only.'},400);
const empty={ready:false,enabled:false,plans:[]};
export const sproutsCarePlanRoutes=new Hono();const routes=sproutsCarePlanRoutes;
for(const path of ['/sprouts/family/care-plans','/sprouts/family/care-plans/*','/sprouts/staff/care-plans','/sprouts/staff/care-plans/*','/schools/:schoolId/sprouts/care-plans','/schools/:schoolId/sprouts/care-plans/*'])routes.use(path,async(c,next)=>{c.header('Cache-Control','private, no-store');await next()});
routes.get('/sprouts/family/care-plans',requireAuth,async c=>{
 if(!await ready())return c.json(empty);const actor=c.get('user').sub,{policy}=await readPolicy();if(!policy.allowSproutsCarePlans)return c.json({...empty,ready:true});
 // Other currently verified guardians may read approved plans, but only the proposer sees their unreviewed/rejected submission.
 const rows=await db.execute({sql:`SELECT DISTINCT q.* FROM sprouts_individual_care_plans q JOIN edu_schools s ON s.id=q.school_id AND s.owner_id=q.owner_id JOIN school_pilot_profiles p ON p.school_id=s.id JOIN sprouts_guardians g ON g.school_id=q.school_id AND g.learner_ref=q.learner_ref JOIN users u ON u.id=g.guardian_id WHERE q.environment='sandbox' AND g.guardian_id=? AND ${guardian} AND ${enabledSQL} AND (q.status='approved' OR q.guardian_link_id=g.id) ORDER BY q.version DESC LIMIT 100`,args:[actor]});return c.json({ready:true,enabled:true,plans:rows.rows.map(plan)});
});
routes.post('/sprouts/family/care-plans',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,p=z.object({guardianLinkId:id,requestId:z.string().uuid(),content,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data,value=JSON.stringify({...q.content,foodAvoid:[...q.content.foodAvoid].sort(),support:[...q.content.support].sort()}),pid=newId('scp');
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_individual_care_plans(id,school_id,environment,learner_ref,owner_id,guardian_link_id,version,request_id,content_json,status,proposed_by) SELECT ?,g.school_id,'sandbox',g.learner_ref,s.owner_id,g.id,COALESCE((SELECT MAX(q.version) FROM sprouts_individual_care_plans q WHERE q.school_id=g.school_id AND q.learner_ref=g.learner_ref AND q.environment='sandbox' AND q.owner_id=s.owner_id),0)+1,?,?,'proposed',u.id FROM sprouts_guardians g JOIN users u ON u.id=g.guardian_id JOIN edu_schools s ON s.id=g.school_id JOIN school_pilot_profiles p ON p.school_id=s.id WHERE g.id=? AND g.guardian_id=? AND ${guardian} AND ${enabledSQL}`,args:[pid,q.requestId,value,q.guardianLinkId,actor]});if(w.rowsAffected===1)return c.json({ok:true,id:pid},201);
 const prior=(await db.execute({sql:`SELECT q.id FROM sprouts_individual_care_plans q JOIN sprouts_guardians g ON g.id=q.guardian_link_id JOIN users u ON u.id=g.guardian_id JOIN edu_schools s ON s.id=g.school_id AND s.owner_id=q.owner_id JOIN school_pilot_profiles p ON p.school_id=s.id WHERE g.id=? AND g.guardian_id=? AND q.request_id=? AND q.content_json=? AND ${guardian} AND ${enabledSQL}`,args:[q.guardianLinkId,actor,q.requestId,value]})).rows[0];return prior?c.json({ok:true,id:String(prior.id)}):stale(c);
});
routes.get('/schools/:schoolId/sprouts/care-plans',requireAuth,async c=>{
 if(!await ready())return c.json(empty);const schoolId=c.req.param('schoolId')??'',actor=c.get('user').sub;
 if(!(await db.execute({sql:`SELECT s.id FROM edu_schools s ${ownerJoin} WHERE s.id=? AND ${owner}`,args:[schoolId,actor]})).rows[0])return denied(c);
 const {policy}=await readPolicy();if(!policy.allowSproutsCarePlans)return c.json({...empty,ready:true});
 const rows=await db.execute({sql:`SELECT q.* FROM sprouts_individual_care_plans q JOIN edu_schools s ON s.id=q.school_id AND s.owner_id=q.owner_id ${ownerJoin} WHERE s.id=? AND ${owner} AND q.environment='sandbox' AND ${enabledSQL} ORDER BY (q.status='proposed') DESC,q.version DESC LIMIT 300`,args:[schoolId,actor]});return c.json({ready:true,enabled:true,plans:rows.rows.map(plan)});
});
routes.post('/schools/:schoolId/sprouts/care-plans/:planId/review',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,schoolId=c.req.param('schoolId')??'',pid=c.req.param('planId')??'',p=z.object({version:rev,approve:z.boolean(),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Reject stale proposals even after lost guardian authority, but approval requires current verified authority and enrolment.
 const w=await db.execute({sql:`UPDATE sprouts_individual_care_plans AS q SET status=?,reviewed_by=?,reviewed_at=datetime('now') WHERE q.id=? AND q.school_id=? AND q.owner_id=? AND q.environment='sandbox' AND q.version=? AND q.status='proposed' AND q.proposed_by!=? AND EXISTS(SELECT 1 FROM edu_schools s ${ownerJoin} WHERE s.id=q.school_id AND ${owner} AND ${enabledSQL} AND (?=0 OR EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users u ON u.id=g.guardian_id WHERE g.id=q.guardian_link_id AND g.guardian_id=q.proposed_by AND g.school_id=q.school_id AND g.learner_ref=q.learner_ref AND ${guardian})))`,args:[p.data.approve?'approved':'rejected',actor,pid,schoolId,actor,p.data.version,actor,actor,p.data.approve?1:0]});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
const latest=`q.school_id=v.school_id AND q.environment=v.environment AND q.learner_ref=v.learner_ref AND q.owner_id=s.owner_id AND q.status='approved' AND q.version=(SELECT MAX(t.version) FROM sprouts_individual_care_plans t WHERE t.school_id=v.school_id AND t.environment=v.environment AND t.learner_ref=v.learner_ref AND t.owner_id=s.owner_id AND t.status='approved')`;
const pending=`EXISTS(SELECT 1 FROM sprouts_individual_care_plans t WHERE t.school_id=v.school_id AND t.environment=v.environment AND t.learner_ref=v.learner_ref AND t.owner_id=s.owner_id AND t.status='proposed')`;
routes.get('/sprouts/staff/care-plans',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,enabled:false,visits:[]});const actor=c.get('user').sub,{policy}=await readPolicy();if(!policy.allowSproutsCarePlans)return c.json({ready:true,enabled:false,visits:[]});
 const rows=await db.execute({sql:`SELECT v.id AS visit_id,v.school_id,v.learner_ref,r.revision AS responsibility_revision,b.room_ref,q.id AS plan_id,q.version,q.status,q.content_json,q.proposed_at,q.reviewed_at,(${pending}) AS pending_review,EXISTS(SELECT 1 FROM sprouts_care_plan_acknowledgments a WHERE a.plan_id=q.id AND a.visit_id=v.id AND a.school_id=v.school_id AND a.environment=v.environment AND a.member_id=m.id AND a.responsibility_revision=r.revision) AS acknowledged FROM sprouts_care_visits v ${staffJoin} LEFT JOIN sprouts_individual_care_plans q ON ${latest} WHERE ${staff} AND ${enabledSQL} LIMIT 100`,args:[actor]});
 const visits:SproutsCarePlanStaffRow[]=rows.rows.map(r=>({visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),responsibilityRevision:Number(r.responsibility_revision),roomRef:String(r.room_ref),plan:r.plan_id?plan({...r,id:r.plan_id}):null,pendingReview:Number(r.pending_review)===1,acknowledged:Number(r.acknowledged)===1}));return c.json({ready:true,enabled:true,visits});
});
routes.post('/sprouts/staff/care-plans/:visitId/acknowledge',requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get('user').sub,visit=c.req.param('visitId')??'',p=z.object({planId:id,responsibilityRevision:rev,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data;
 const scope=`FROM sprouts_care_visits v ${staffJoin} JOIN sprouts_individual_care_plans q ON ${latest} WHERE v.id=? AND ${staff} AND ${enabledSQL} AND q.id=? AND r.revision=? AND NOT (${pending})`;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_care_plan_acknowledgments(id,plan_id,visit_id,school_id,environment,member_id,responsibility_revision,acknowledged_by) SELECT ?,q.id,v.id,v.school_id,v.environment,m.id,r.revision,u.id ${scope}`,args:[newId('sca'),visit,actor,q.planId,q.responsibilityRevision]});if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT 1 ${scope} AND EXISTS(SELECT 1 FROM sprouts_care_plan_acknowledgments a WHERE a.plan_id=q.id AND a.visit_id=v.id AND a.member_id=m.id AND a.responsibility_revision=r.revision AND a.acknowledged_by=u.id)`,args:[visit,actor,q.planId,q.responsibilityRevision]})).rows[0];return prior?c.json({ok:true}):stale(c);
});
