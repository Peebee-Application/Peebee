import {Hono,type Context} from "hono";
import {z} from "zod";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {requireAuth} from "../auth/middleware.js";
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {hasTable} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {staffAuthoritySQL,staffVerifiedUserSQL,staffReady} from "./staff-access.js";
import {readPolicy} from "./subscription-routes.js";
import type {SchoolStatementDesk,SchoolStatementRecord,SchoolStatementSnapshot} from "@peebee/shared";
const tables=["school_academic_statements","school_academic_statement_audit","school_progression_decisions","school_progression_policies","school_academic_calendar_intakes","school_academic_admissions","school_academic_account_roles","school_pilot_profiles"];
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(tables.map(hasTable))).every(Boolean);
const policy=(key:string)=>`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${key}') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const enabled=policy("allowSchoolAcademicStatements"),ownerVerified=`o.status='active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)`;
const schoolCurrent=`s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved' AND ${ownerVerified}`;
const stageCurrent=`a.stage IN ('foundations','academy','compass') AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0`;
const owner=`s.owner_id=caller.id AND ${ownerVerified}`;
const registrar=(staff:boolean)=>staff?staffAuthoritySQL("s.id","caller.id","registrar"):"0";
const empty:SchoolStatementDesk={ready:false,enabled:false,owner:false,registrar:false,eligible:[],records:[]};
const denied=(c:Context)=>c.json({error:"not_found",message:"School academic statement unavailable."},404);
const stale=(c:Context)=>c.json({error:"statement_changed",message:"Statement, finalized evidence or authority changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Review the exact statement and complete the required fields."},400);
const id=z.string().min(1).max(160),revision=z.number().int().min(1),reason=z.string().trim().min(1).max(500);
type Row=Record<string,unknown>;
const shape=(r:Row):SchoolStatementRecord=>({id:String(r.id),version:Number(r.version),revision:Number(r.revision),status:r.status as SchoolStatementRecord["status"],snapshot:JSON.parse(String(r.snapshot_json)),proposedAt:String(r.proposed_at),reviewedAt:r.reviewed_at?String(r.reviewed_at):null,revokedAt:r.revoked_at?String(r.revoked_at):null});
const currentSql=`FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=?`;
const accessSql=(staff:boolean)=>`SELECT s.owner_id,(${owner}) AS is_owner,(${registrar(staff)}) AS is_registrar ${currentSql} WHERE s.id=? AND ${schoolCurrent} AND (${owner} OR ${registrar(staff)})`;
async function access(school:string,actor:string){return (await db.execute({sql:accessSql(await staffReady()),args:[actor,school]})).rows[0];}
// Only the reviewed frozen progression decision feeds the statement. Never read draft marks or accept
// caller-supplied subjects/grades/identity. Store a minimized immutable projection, omitting raw exam IDs.
const snapshotCTE=(staff:boolean,role:"owner"|"registrar"|"either")=>`WITH candidates AS MATERIALIZED (
 SELECT s.id AS school_id,s.owner_id,a.id AS admission_id,d.id AS decision_id,d.revision AS decision_revision,caller.id AS actor_id,
 json_object('schoolName',s.name,'learnerRef',a.learner_ref,'stage',a.stage,'intakeLabel',i.intake_label,'periodRef',i.period_ref,
 'periodStart',i.period_start,'periodEnd',i.period_end,'outcome',d.outcome,'finalizedAt',d.finalized_at,
 'passedSubjects',json_extract(d.evidence_json,'$.passedSubjects'),'subjectCount',json_extract(d.evidence_json,'$.subjectCount'),
 'reviewedCredits',json_extract(d.evidence_json,'$.reviewedCredits'),'minimumCredits',json_extract(d.evidence_json,'$.minimumCredits'),
 'subjects',json((SELECT json_group_array(json_object('name',json_extract(j.value,'$.name'),'points',json_extract(j.value,'$.points'),'maxPoints',json_extract(j.value,'$.maxPoints'),'passed',json(CASE WHEN json_extract(j.value,'$.passed')=1 THEN 'true' ELSE 'false' END),'credits',json_extract(j.value,'$.credits'))) FROM json_each(d.evidence_json,'$.subjects') j))) AS snapshot_json
 ${currentSql}
 JOIN school_academic_admissions a ON a.school_id=s.id AND a.environment='sandbox'
 JOIN school_progression_decisions d ON d.admission_id=a.id AND d.school_id=s.id AND d.environment=a.environment AND d.status='finalized'
 JOIN school_progression_policies k ON k.id=d.policy_id AND k.school_id=s.id AND k.environment=a.environment AND k.owner_id=s.owner_id AND k.stage=a.stage
 JOIN school_academic_calendar_intakes i ON i.id=k.intake_id AND i.school_id=s.id AND i.environment=a.environment AND i.stage=a.stage AND i.intake_label=a.term_label
 WHERE s.id=? AND ${schoolCurrent} AND ${stageCurrent} AND a.status='completed' AND a.revision=d.admission_revision+1
 AND d.finalized_at IS NOT NULL AND json_extract(d.evidence_json,'$.complete')=1 AND ${enabled}
 AND ${role==="owner"?owner:role==="registrar"?registrar(staff):`(${owner} OR ${registrar(staff)})`}
 AND NOT EXISTS(SELECT 1 FROM school_progression_decisions n WHERE n.admission_id=a.id AND n.school_id=a.school_id AND n.environment=a.environment AND n.status='finalized' AND n.version>d.version)
)`;
export const schoolAcademicStatementRoutes=new Hono();const routes=schoolAcademicStatementRoutes;
for(const path of ["/schools/:schoolId/academic-statements","/schools/:schoolId/academic-statements/*","/academic/me/statements","/academic/me/guardians/:linkId/statements"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/schools/:schoolId/academic-statements",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,a=await access(school,actor);if(!a)return denied(c);
 const {policy:p}=await readPolicy(),staff=await staffReady(),isOwner=Number(a.is_owner)===1,isRegistrar=Number(a.is_registrar)===1;
 const candidates=p.allowSchoolAcademicStatements&&isRegistrar?(await db.execute({sql:`${snapshotCTE(staff,"registrar")} SELECT * FROM candidates x WHERE NOT EXISTS(SELECT 1 FROM school_academic_statements t WHERE t.school_id=x.school_id AND t.environment='sandbox' AND t.admission_id=x.admission_id AND t.status IN ('proposed','released')) ORDER BY admission_id LIMIT 500`,args:[actor,school]})).rows:[];
 // Owners can always revoke an existing release even after the optional feature is disabled.
 const rows=p.allowSchoolAcademicStatements||isOwner?(await db.execute({sql:`SELECT t.* ${currentSql} JOIN school_academic_statements t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id WHERE s.id=? AND ${schoolCurrent} AND (${owner} OR (${enabled} AND ${registrar(staff)})) ORDER BY t.changed_at DESC,t.id LIMIT 500`,args:[actor,school]})).rows:[];
 const fresh=await access(school,actor);if(!fresh||fresh.owner_id!==a.owner_id||fresh.is_owner!==a.is_owner||fresh.is_registrar!==a.is_registrar)return denied(c);
 return c.json({ready:true,enabled:p.allowSchoolAcademicStatements===true,owner:isOwner,registrar:isRegistrar,eligible:candidates.map(r=>({decisionId:String(r.decision_id),decisionRevision:Number(r.decision_revision),snapshot:JSON.parse(String(r.snapshot_json)) as SchoolStatementSnapshot,exactSnapshot:String(r.snapshot_json)})),records:rows.map(shape)} satisfies SchoolStatementDesk);
});
routes.post("/schools/:schoolId/academic-statements",requireAuth,async c=>{
 if(!await ready())return stale(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,q=z.object({decisionId:id,decisionRevision:revision,snapshot:z.string().min(2).max(200000),reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(school,actor);if(!a||Number(a.is_registrar)!==1||Number(a.is_owner)===1)return denied(c);
 const sid=newId("sas"),d=q.data,w=await db.execute({sql:`${snapshotCTE(await staffReady(),"registrar")} INSERT OR IGNORE INTO school_academic_statements(id,school_id,environment,owner_id,admission_id,decision_id,decision_revision,version,snapshot_json,status,proposed_by,changed_by)
 SELECT ?,x.school_id,'sandbox',x.owner_id,x.admission_id,x.decision_id,x.decision_revision,COALESCE((SELECT MAX(t.version) FROM school_academic_statements t WHERE t.school_id=x.school_id AND t.environment='sandbox' AND t.admission_id=x.admission_id),0)+1,x.snapshot_json,'proposed',x.actor_id,x.actor_id FROM candidates x WHERE x.decision_id=? AND x.decision_revision=? AND x.snapshot_json=? AND x.actor_id!=x.owner_id`,args:[actor,school,sid,d.decisionId,d.decisionRevision,d.snapshot]});
 return w.rowsAffected===1?c.json({ok:true,id:sid},201):stale(c);
});
routes.post("/schools/:schoolId/academic-statements/:statementId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);
 const school=c.req.param("schoolId")??"",sid=c.req.param("statementId")??"",actor=c.get("user").sub,q=z.object({revision,decision:z.enum(["release","reject","revoke"]),reason,reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(school,actor);if(!a||Number(a.is_owner)!==1)return denied(c);const f=q.data,staff=await staffReady();
 const authority=`EXISTS(SELECT 1 ${currentSql} WHERE s.id=t.school_id AND s.owner_id=t.owner_id AND ${schoolCurrent} AND ${owner})`;
 const proposer=staff?staffAuthoritySQL("t.school_id","t.proposed_by","registrar"):"0";
 let sql:string,args:(string|number)[];
 if(f.decision==="revoke"){sql=`UPDATE school_academic_statements AS t SET status='revoked',revision=revision+1,revoked_by=?,revoked_at=datetime('now'),revocation_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='released' AND ${authority}`;args=[actor,f.reason,actor,sid,school,f.revision,actor]}
 else {sql=`${snapshotCTE(staff,"owner")} UPDATE school_academic_statements AS t SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),review_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='proposed' AND t.proposed_by!=? AND ${authority} AND (?='rejected' OR (${proposer} AND EXISTS(SELECT 1 FROM candidates x WHERE x.admission_id=t.admission_id AND x.decision_id=t.decision_id AND x.decision_revision=t.decision_revision AND x.snapshot_json=t.snapshot_json AND x.owner_id=t.owner_id)))`;args=[actor,school,f.decision==="release"?"released":"rejected",actor,f.reason,actor,sid,school,f.revision,actor,actor,f.decision==="release"?"released":"rejected"]}
 const w=await db.execute({sql,args});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
const learnerBase=`SELECT t.* FROM school_academic_statements t JOIN edu_schools s ON s.id=t.school_id AND s.owner_id=t.owner_id JOIN users o ON o.id=s.owner_id JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment=t.environment JOIN school_academic_admissions a ON a.id=t.admission_id AND a.school_id=s.id AND a.environment=t.environment`;
const visible=`t.environment='sandbox' AND t.status='released' AND a.status='completed' AND ${schoolCurrent} AND ${stageCurrent} AND ${enabled}`;
routes.get("/academic/me/statements",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,records:[]});const actor=c.get("user").sub;
 const r=await db.execute({sql:`${learnerBase} JOIN school_academic_account_roles m ON m.admission_id=a.id AND m.school_id=s.id AND m.environment=a.environment AND m.owner_id=s.owner_id AND m.role='student' AND m.status='verified' JOIN users u ON u.id=m.account_id WHERE m.account_id=? AND ${staffVerifiedUserSQL("u")} AND ${visible} ORDER BY t.reviewed_at DESC,t.id LIMIT 100`,args:[actor]});
 return c.json({ready:true,records:r.rows.map(shape)});
});
routes.get("/academic/me/guardians/:linkId/statements",requireAuth,async c=>{
 if(!await ready()||!await hasTable("school_academic_guardian_links"))return denied(c);
 const actor=c.get("user").sub,link=c.req.param("linkId")??"";
 const r=await db.execute({sql:`${learnerBase} JOIN school_academic_guardian_links g ON g.admission_id=a.id AND g.school_id=s.id AND g.environment=a.environment AND g.owner_id=s.owner_id AND g.status='verified' JOIN users u ON u.id=g.account_id WHERE g.id=? AND g.account_id=? AND a.stage IN ('foundations','academy') AND ${staffVerifiedUserSQL("u")} AND ${visible} AND ${policy("allowSchoolGuardianAccess")} ORDER BY t.reviewed_at DESC,t.id LIMIT 100`,args:[link,actor]});
 return c.json({ready:true,records:r.rows.map(shape)});
});
