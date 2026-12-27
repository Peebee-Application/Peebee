import {Hono,type Context} from "hono";
import {z} from "zod";
import {db as rawDb,requireChangedRow,executeBatch} from "../db/client.js";
import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["tuition_billing"]);
import {requireAuth} from "../auth/middleware.js";
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {hasTable,hasColumn} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {staffAuthoritySQL,staffVerifiedUserSQL,staffReady,staffSchemaReady} from "./staff-access.js";
import {primaryWalletMovementStatements,isAtomicAbort} from "../wallet/service.js";
import {readPolicy} from "./subscription-routes.js";
import {walletReceiptProof,walletRefundProof} from "./live-billing.js";
import {SCHOOL_TUITION_CATEGORIES,type SchoolTuitionCandidate,type SchoolTuitionDesk,type SchoolTuitionRecord,type SchoolTuitionReceipt} from "@peebee/shared";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&await staffReady()&&(await Promise.all(["school_tuition_obligations","school_tuition_obligation_audit","school_academic_admissions","school_academic_guardian_links","sprouts_guardians","sprouts_custody_cases"].map(hasTable))).every(Boolean);
const setting=(k:string)=>`(SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${k}') END FROM settings WHERE key='school_subscription_sandbox_policy')`;
const enabled=`COALESCE(${setting("allowSchoolTuition")},0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const cap=`COALESCE(${setting("schoolTuitionMaxGrossUgx")},10000000)`;
const owner=`s.owner_id=caller.id AND ${staffVerifiedUserSQL("caller")}`;
const bursar=staffAuthoritySQL("s.id","caller.id","bursar");
const current=`s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved' AND ${staffVerifiedUserSQL("o")}`;
const base=`FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=?`;
const admission=`a.environment='sandbox' AND a.status='enrolled' AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0`;
// Every payer is drawn from an independently verified, exact institutional relationship, never arbitrary contact lookup.
const payers=`WITH payer_links AS (
 SELECT m.school_id,m.admission_id,m.owner_id,m.account_id AS payer_id,m.id AS payer_link_id,'student' AS payer_kind FROM school_academic_account_roles m JOIN school_academic_admissions a ON a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment WHERE m.environment='sandbox' AND m.role='student' AND m.status='verified' AND a.stage='compass'
 UNION ALL SELECT g.school_id,g.admission_id,g.owner_id,g.account_id,g.id,'academic_guardian' FROM school_academic_guardian_links g JOIN school_academic_admissions a ON a.id=g.admission_id AND a.school_id=g.school_id AND a.environment=g.environment WHERE g.environment='sandbox' AND g.status='verified' AND a.stage IN ('foundations','academy') AND COALESCE(${setting("allowSchoolGuardianAccess")},0)=1
 UNION ALL SELECT g.school_id,a.id,g.verified_by,g.guardian_id,g.id,'sprouts_guardian' FROM sprouts_guardians g JOIN school_academic_admissions a ON a.school_id=g.school_id AND a.environment=g.environment AND a.learner_ref=g.learner_ref AND a.stage='sprouts' WHERE g.environment='sandbox' AND g.status='verified' AND NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=a.school_id AND k.learner_ref=a.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))
), candidates AS MATERIALIZED (
 SELECT s.id AS school_id,s.owner_id,s.name AS school_name,a.id AS admission_id,a.learner_ref,a.term_label,a.stage,a.delivery_model,l.payer_id,l.payer_link_id,l.payer_kind,a.status AS admission_status,caller.id AS actor_id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=? JOIN school_academic_admissions a ON a.school_id=s.id JOIN payer_links l ON l.school_id=s.id AND l.admission_id=a.id AND l.owner_id=s.owner_id JOIN users u ON u.id=l.payer_id
 WHERE s.id=? AND ${current} AND ${admission} AND ${staffVerifiedUserSQL("u")} AND l.payer_id!=s.owner_id AND ${enabled}
)`;
async function access(actor:string,school:string){return (await db.execute({sql:`SELECT s.owner_id,(${owner}) AS is_owner,(${bursar}) AS is_bursar ${base} WHERE s.id=? AND ${current} AND (${owner} OR ${bursar})`,args:[actor,school]})).rows[0]}
const empty:SchoolTuitionDesk={ready:false,enabled:false,owner:false,bursar:false,maxGrossUgx:0,candidates:[],records:[]};
const denied=(c:Context)=>c.json({error:"not_found",message:"School tuition desk unavailable."},404);
const stale=(c:Context)=>c.json({error:"tuition_changed",message:"Payer, enrolment, policy or record changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Review the exact amounts, due date and verified payer."},400);
const id=z.string().min(1).max(160),reason=z.string().trim().min(1).max(300),amount=z.number().int().min(0).max(1000000000);
type Row=Record<string,unknown>;
function shape(r:Row):SchoolTuitionRecord{return {id:String(r.id),revision:Number(r.revision),status:r.status as SchoolTuitionRecord["status"],schoolName:String(r.school_name),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),stage:String(r.stage),deliveryModel:String(r.delivery_model),category:r.category as SchoolTuitionRecord["category"],label:String(r.label),grossUgx:Number(r.gross_ugx),waiverUgx:Number(r.waiver_ugx),netUgx:Number(r.gross_ugx)-Number(r.waiver_ugx),waiverReason:String(r.waiver_reason),dueDay:String(r.due_day),payerKind:r.payer_kind as SchoolTuitionRecord["payerKind"],issuedAt:r.reviewed_at?String(r.reviewed_at):null,voidedAt:r.voided_at?String(r.voided_at):null}}
// Receipt reconciliation is exact to the original sandbox primary-wallet debit and any approved reversal.
const receiptsReady=async()=>(await getSchoolEnvironment())==="sandbox"&&await hasTable("school_tuition_sandbox_receipts")&&await hasTable("school_tuition_sandbox_refunds")&&await hasTable("personal_wallets")&&await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id")&&await hasColumn("users","wallet_balance_sandbox");
const settlementEnabled=`COALESCE(${setting("allowSchoolTuitionSettlement")},0)=1 AND ${enabled}`;
const debitProof=(r:string)=>`(SELECT COUNT(*) FROM wallet_ledger l WHERE l.environment='sandbox' AND l.idempotency_key=${r}.ledger_key)=1 AND EXISTS(SELECT 1 FROM wallet_ledger l WHERE l.user_id=${r}.payer_id AND l.environment='sandbox' AND l.idempotency_key=${r}.ledger_key AND l.wallet_id IS NULL AND l.type='order_payment' AND l.amount=-${r}.amount_ugx)`;
const refundProof=(f:string,r:string)=>`(SELECT COUNT(*) FROM wallet_ledger l WHERE l.environment='sandbox' AND l.idempotency_key=${f}.ledger_key)=1 AND EXISTS(SELECT 1 FROM wallet_ledger l WHERE l.user_id=${r}.payer_id AND l.environment='sandbox' AND l.idempotency_key=${f}.ledger_key AND l.wallet_id IS NULL AND l.type='refund' AND l.amount=${r}.amount_ugx)`;
const refunded=(r:string)=>`EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=${r}.id AND f.environment='sandbox' AND f.status='approved')`;
const activeReceiptCount=(t:string)=>`(SELECT COUNT(*) FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=${t}.id AND r.environment=${t}.environment AND NOT ${refunded("r")})`;
const installmentCap=`COALESCE(${setting("schoolTuitionMaxInstallments")},12)`;
const balance=(t:string)=>`(${t}.gross_ugx-${t}.waiver_ugx-COALESCE((SELECT SUM(r.amount_ugx) FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=${t}.id AND r.environment=${t}.environment AND NOT ${refunded("r")}),0))`;
const clean=(t:string)=>`NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=${t}.id AND r.environment=${t}.environment AND (NOT (${debitProof("r")}) OR EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=r.id AND f.environment='sandbox' AND f.status='approved' AND NOT (${refundProof("f","r")}))))`;
const liveReceiptSchema=async()=>await hasTable("school_tuition_live_receipts")&&await hasTable("school_tuition_live_refunds")&&await hasTable("school_tuition_payment_intents")&&await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id");
async function liveReceiptsFor(records:Row[],canPay:boolean,staffView:boolean,maxInstallments:number):Promise<SchoolTuitionRecord[]>{
 if(!records.length||!await liveReceiptSchema())return records.map(shape);
 const ids=JSON.stringify(records.map(r=>String(r.id)));
 const rows=(await rawDb.execute({sql:`SELECT r.*,(${walletReceiptProof("r")}) AS reconciled FROM school_tuition_live_receipts r
   WHERE r.environment='live' AND r.obligation_id IN (SELECT value FROM json_each(?)) ORDER BY r.paid_at,r.id`,args:[ids]})).rows;
 const refunds=(await rawDb.execute({sql:`SELECT f.*,CASE WHEN f.status='approved' THEN (${walletRefundProof("f","r")}) ELSE 1 END AS reconciled FROM school_tuition_live_refunds f
  JOIN school_tuition_live_receipts r ON r.id=f.receipt_id AND r.school_id=f.school_id AND r.environment=f.environment AND r.owner_id=f.owner_id
  WHERE f.environment='live' AND f.status!='rejected' AND r.obligation_id IN (SELECT value FROM json_each(?))`,args:[ids]})).rows;
 const pending=new Set((await rawDb.execute({sql:"SELECT obligation_id FROM school_tuition_payment_intents WHERE environment='live' AND status='pending' AND obligation_id IN (SELECT value FROM json_each(?))",args:[ids]})).rows.map(r=>String(r.obligation_id)));
 const byReceipt=new Map(refunds.map(f=>[String(f.receipt_id),f]));
 return records.map(r=>{
  const record=shape(r);
  const receipts:SchoolTuitionReceipt[]=rows.filter(x=>x.obligation_id===r.id&&x.school_id===r.school_id&&x.owner_id===r.owner_id&&x.payer_id===r.payer_id).map(x=>{
   const f=byReceipt.get(String(x.id));return {id:String(x.id),amountUgx:Number(x.amount_ugx),paidAt:String(x.paid_at),reconciled:Number(x.reconciled)===1,refund:f?{id:String(f.id),revision:Number(f.revision),status:f.status as "proposed"|"approved"|"rejected",reason:staffView?String(f.reason):"",reviewedAt:f.reviewed_at?String(f.reviewed_at):null,reconciled:Number(f.reconciled)===1}:null};
  });
  const active=receipts.filter(x=>x.refund?.status!=="approved");
  const remaining=record.netUgx-active.reduce((n,x)=>n+x.amountUgx,0);
  return {...record,settlementReady:true,settlementEnabled:canPay&&r.admission_status==="enrolled"&&record.status==="issued"&&remaining>0&&!pending.has(record.id)&&receipts.every(x=>x.reconciled&&(!x.refund||x.refund.reconciled)),balanceUgx:remaining,finalBalanceOnly:active.length>=maxInstallments-1,receipts};
 });
}
async function receiptsFor(records:Row[],canPay:boolean,staffView=false,maxInstallments=12):Promise<SchoolTuitionRecord[]>{
 if((await getSchoolEnvironment())==="live")return liveReceiptsFor(records,canPay,staffView,maxInstallments);
 if(!records.length||!await receiptsReady())return records.map(shape);
 const ids=JSON.stringify(records.map(r=>String(r.id)));
 const rows=(await db.execute({sql:`SELECT r.*,(${debitProof("r")}) AS reconciled FROM school_tuition_sandbox_receipts r WHERE r.obligation_id IN (SELECT value FROM json_each(?)) AND r.environment='sandbox' ORDER BY r.paid_at,r.id`,args:[ids]})).rows;
 const refunds=(await db.execute({sql:`SELECT f.*,CASE WHEN f.status='approved' THEN (${refundProof("f","r")}) ELSE 1 END AS reconciled FROM school_tuition_sandbox_refunds f JOIN school_tuition_sandbox_receipts r ON r.id=f.receipt_id AND r.school_id=f.school_id AND r.environment=f.environment AND r.owner_id=f.owner_id WHERE r.obligation_id IN (SELECT value FROM json_each(?)) AND f.environment='sandbox' AND f.status!='rejected'`,args:[ids]})).rows;
 const byReceipt=new Map(refunds.map(f=>[String(f.receipt_id),f]));
 return records.map(r=>{
 const record=shape(r),receipts:SchoolTuitionReceipt[]=rows.filter(x=>x.obligation_id===r.id&&x.school_id===r.school_id&&x.owner_id===r.owner_id&&x.payer_id===r.payer_id).map(x=>{const f=byReceipt.get(String(x.id));return {id:String(x.id),amountUgx:Number(x.amount_ugx),paidAt:String(x.paid_at),reconciled:Number(x.reconciled)===1,refund:f?{id:String(f.id),revision:Number(f.revision),status:f.status as "proposed"|"approved"|"rejected",reason:staffView?String(f.reason):"",reviewedAt:f.reviewed_at?String(f.reviewed_at):null,reconciled:Number(f.reconciled)===1}:null}});
 const remaining=record.netUgx-receipts.filter(x=>x.refund?.status!=="approved").reduce((n,x)=>n+x.amountUgx,0);
 return {...record,settlementReady:true,settlementEnabled:canPay&&r.admission_status==="enrolled"&&record.status==="issued"&&remaining>0&&receipts.every(x=>x.reconciled&&(!x.refund||x.refund.reconciled)),balanceUgx:remaining,finalBalanceOnly:receipts.filter(x=>x.refund?.status!=="approved").length>=maxInstallments-1,receipts};
 });
}
const requestId=z.string().uuid();
const candidateMatch=`x.school_id=t.school_id AND x.owner_id=t.owner_id AND x.admission_id=t.admission_id AND x.payer_kind=t.payer_kind AND x.payer_link_id=t.payer_link_id AND x.payer_id=t.payer_id AND x.learner_ref=t.learner_ref AND x.term_label=t.term_label AND x.stage=t.stage AND x.delivery_model=t.delivery_model`;
// Suspension closes new operational access, not the ability of current,
 // independently assigned financial staff to review existing wallet refunds.
 async function liveClosureDesk(school:string,actor:string):Promise<SchoolTuitionDesk|null>{
  if((await getSchoolEnvironment())!=="live"||!await liveReceiptSchema()||!await hasTable("school_tuition_obligations")||!await staffSchemaReady())return null;
  const bursarLive=staffAuthoritySQL("s.id","caller.id","bursar","live");
  const scope=`FROM edu_schools s JOIN users caller ON caller.id=? WHERE s.id=? AND s.kind!='independent_tutor' AND (${owner} OR ${bursarLive})`;
  const a=(await rawDb.execute({sql:`SELECT s.owner_id,(${owner}) AS is_owner,(${bursarLive}) AS is_bursar ${scope}`,args:[actor,school]})).rows[0];
  if(!a)return null;
  const r=(await rawDb.execute({sql:`SELECT t.* FROM school_tuition_obligations t WHERE t.school_id=? AND t.environment='live' AND t.owner_id=?
     AND EXISTS(SELECT 1 FROM school_tuition_live_receipts r WHERE r.obligation_id=t.id AND r.school_id=t.school_id AND r.owner_id=t.owner_id AND r.environment=t.environment)
     ORDER BY t.changed_at DESC LIMIT 500`,args:[school,String(a.owner_id)]})).rows;
  if(!r.length)return null;
 const records=await liveReceiptsFor(r,false,true,12);
  const fresh=(await rawDb.execute({sql:`SELECT s.owner_id,(${owner}) AS is_owner,(${bursarLive}) AS is_bursar ${scope}`,args:[actor,school]})).rows[0];
  if((await getSchoolEnvironment())!=="live"||!fresh||fresh.owner_id!==a.owner_id||fresh.is_owner!==a.is_owner||fresh.is_bursar!==a.is_bursar)return null;
  return {ready:true,environment:"live",enabled:false,owner:Number(a.is_owner)===1,bursar:Number(a.is_bursar)===1,maxGrossUgx:0,candidates:[],records:records.map((v,i)=>({...v,payerId:String(r[i].payer_id)}))};
 }
export const schoolTuitionRoutes=new Hono();const routes=schoolTuitionRoutes;
for(const path of ["/schools/:schoolId/tuition-obligations","/schools/:schoolId/tuition-obligations/*","/academic/me/tuition-obligations","/academic/me/tuition-obligations/*"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/schools/:schoolId/tuition-obligations",requireAuth,async c=>{
 const actor=c.get("user").sub,school=c.req.param("schoolId")??"";
 if(!await ready())return c.json(await liveClosureDesk(school,actor)??empty);
 const a=await access(actor,school);if(!a){const closure=await liveClosureDesk(school,actor);return closure?c.json(closure):denied(c);}
 const {policy}=await readPolicy(),isOwner=Number(a.is_owner)===1,isBursar=Number(a.is_bursar)===1;
 const pair=policy.allowSchoolTuition&&isBursar?(await db.execute({sql:`${payers} SELECT * FROM candidates x JOIN edu_schools s ON s.id=x.school_id JOIN users caller ON caller.id=x.actor_id WHERE ${bursar} ORDER BY x.learner_ref LIMIT 500`,args:[actor,school]})).rows:[];
 const receiptSchema=await receiptsReady();
 const rows=(await db.execute({sql:`SELECT t.* ${base} JOIN school_tuition_obligations t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id WHERE s.id=? AND ${current} AND (${owner} OR (${bursar} AND (${enabled}${receiptSchema?" OR EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=t.id AND r.school_id=t.school_id AND r.environment=t.environment AND r.owner_id=t.owner_id) ":""}))) ORDER BY t.changed_at DESC,t.id LIMIT 500`,args:[actor,school]})).rows;
 const projected=await receiptsFor(rows,false,true);
 const fresh=await access(actor,school);if(!fresh||fresh.owner_id!==a.owner_id||fresh.is_owner!==a.is_owner||fresh.is_bursar!==a.is_bursar)return denied(c);
 return c.json({ready:true,environment:(await getSchoolEnvironment())??undefined,enabled:policy.allowSchoolTuition===true,owner:isOwner,bursar:isBursar,maxGrossUgx:policy.schoolTuitionMaxGrossUgx??10000000,candidates:pair.map(r=>({admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),stage:String(r.stage),deliveryModel:String(r.delivery_model),payerKind:r.payer_kind as SchoolTuitionCandidate["payerKind"],payerLinkId:String(r.payer_link_id),payerId:String(r.payer_id)})),records:projected.map((r,i)=>({...r,payerId:String(rows[i].payer_id)}))} satisfies SchoolTuitionDesk);
});
routes.post("/schools/:schoolId/tuition-obligations",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,school=c.req.param("schoolId")??"",a=await access(actor,school);if(!a||Number(a.is_bursar)!==1||Number(a.is_owner)===1)return denied(c);
 const q=z.object({admissionId:id,payerKind:z.enum(["student","academic_guardian","sprouts_guardian"]),payerLinkId:id,category:z.enum(SCHOOL_TUITION_CATEGORIES),label:z.string().trim().min(1).max(80),grossUgx:amount.min(1),waiverUgx:amount,waiverReason:z.string().trim().max(300),dueDay:z.string().date(),confirmed:z.literal(true)}).strict().refine(x=>x.waiverUgx<=x.grossUgx&&(!x.waiverUgx||!!x.waiverReason)).safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const f=q.data,tid=newId("stu"),w=await db.execute({sql:`${payers} INSERT OR IGNORE INTO school_tuition_obligations(id,school_id,environment,owner_id,admission_id,payer_id,payer_kind,payer_link_id,category,label,gross_ugx,waiver_ugx,waiver_reason,due_day,learner_ref,term_label,stage,delivery_model,school_name,status,proposed_by,changed_by)
 SELECT ?,x.school_id,'sandbox',x.owner_id,x.admission_id,x.payer_id,x.payer_kind,x.payer_link_id,?,?,?,?,?,?,x.learner_ref,x.term_label,x.stage,x.delivery_model,x.school_name,'proposed',x.actor_id,x.actor_id FROM candidates x JOIN edu_schools s ON s.id=x.school_id JOIN users caller ON caller.id=x.actor_id WHERE ${bursar} AND x.actor_id!=x.owner_id AND x.admission_id=? AND x.payer_kind=? AND x.payer_link_id=? AND ?<=${cap} AND ?>=date('now','+3 hours')`,args:[actor,school,tid,f.category,f.label,f.grossUgx,f.waiverUgx,f.waiverReason,f.dueDay,f.admissionId,f.payerKind,f.payerLinkId,f.grossUgx,f.dueDay]});
 return w.rowsAffected===1?c.json({ok:true,id:tid},201):stale(c);
});
routes.post("/schools/:schoolId/tuition-obligations/:id/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,school=c.req.param("schoolId")??"",tid=c.req.param("id")??"",a=await access(actor,school);if(!a||Number(a.is_owner)!==1)return denied(c);
 const q=z.object({revision:z.number().int().min(1),decision:z.enum(["issue","reject","void"]),reason,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const f=q.data,authority=`EXISTS(SELECT 1 ${base} WHERE s.id=t.school_id AND s.owner_id=t.owner_id AND ${current} AND ${owner})`;
 const proposer=staffAuthoritySQL("t.school_id","t.proposed_by","bursar");
 const match=`EXISTS(SELECT 1 FROM candidates x WHERE x.admission_id=t.admission_id AND x.payer_id=t.payer_id AND x.payer_kind=t.payer_kind AND x.payer_link_id=t.payer_link_id AND x.owner_id=t.owner_id AND x.learner_ref=t.learner_ref AND x.term_label=t.term_label AND x.stage=t.stage AND x.delivery_model=t.delivery_model)`;
 const fresh=f.decision==="issue";
 const env=await getSchoolEnvironment();
 if(f.decision==="void"&&env==="live"&&!await liveReceiptSchema())return stale(c);
 const liveVoidGuard=env==="live"?` AND NOT EXISTS(SELECT 1 FROM school_tuition_payment_intents i WHERE i.obligation_id=t.id AND i.environment=t.environment AND i.status='pending')
   AND NOT EXISTS(SELECT 1 FROM school_tuition_live_receipts r WHERE r.obligation_id=t.id AND r.environment=t.environment AND
     (NOT (${walletReceiptProof("r")}) OR NOT EXISTS(SELECT 1 FROM school_tuition_live_refunds f WHERE f.receipt_id=r.id AND f.environment=r.environment AND f.status='approved' AND (${walletRefundProof("f","r")}))))`:"";
 const sql=f.decision==="void"?`UPDATE school_tuition_obligations AS t SET status='void',revision=revision+1,voided_by=?,voided_at=datetime('now'),void_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='issued' AND ${authority}${await receiptsReady()?` AND ${clean("t")}`:""}${liveVoidGuard}`:
 `${fresh?payers:""} UPDATE school_tuition_obligations AS t SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),review_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='proposed' AND t.proposed_by!=? AND ${authority}${fresh?` AND ${proposer} AND ${match} AND t.gross_ugx<=${cap} AND t.due_day>=date('now','+3 hours')`:""}`;
 const args=f.decision==="void"?[actor,f.reason,actor,tid,school,f.revision,actor]:[...(fresh?[actor,school]:[]),fresh?"issued":"rejected",actor,f.reason,actor,tid,school,f.revision,actor,actor];
 const w=await db.execute({sql,args});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.get("/academic/me/tuition-obligations",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,records:[]});const actor=c.get("user").sub;
 // Separate exact payer scope, no arbitrary invoice lookup, no school account balances or academic hold.
 const cte=payers.replace("WHERE s.id=? AND","WHERE").replace("a.status='enrolled'","a.status IN ('enrolled','completed','withdrawn')");
 const r=await db.execute({sql:`${cte} SELECT t.*,x.admission_status FROM school_tuition_obligations t JOIN candidates x ON x.school_id=t.school_id AND x.owner_id=t.owner_id AND x.admission_id=t.admission_id AND x.payer_kind=t.payer_kind AND x.payer_link_id=t.payer_link_id AND x.payer_id=t.payer_id AND x.learner_ref=t.learner_ref AND x.term_label=t.term_label AND x.stage=t.stage AND x.delivery_model=t.delivery_model WHERE t.environment='sandbox' AND t.status IN ('issued','void') AND t.payer_id=? ORDER BY t.changed_at DESC,t.id LIMIT 100`,args:[actor,actor]});
 const {policy}=await readPolicy();const projected=await receiptsFor(r.rows,policy.allowSchoolTuitionSettlement===true,false,policy.schoolTuitionMaxInstallments??12);const fresh=(await db.execute({sql:`${cte} SELECT t.id FROM school_tuition_obligations t JOIN candidates x ON ${candidateMatch} WHERE t.environment='sandbox' AND t.status IN ('issued','void') AND t.payer_id=?`,args:[actor,actor]})).rows;const visible=new Set(fresh.map(x=>String(x.id)));return c.json({ready:true,records:projected.filter(x=>visible.has(x.id))});
});
// Explicit sandbox wallet debit; receipt is the school's separate synthetic ledger, not a payout.
// Exact request replay returns the original receipt; a stale balance or competing debit rolls back.
routes.post("/academic/me/tuition-obligations/:id/pay",requireAuth,async c=>{
 if(!await ready()||!await receiptsReady())return stale(c);
 const actor=c.get("user").sub,tid=c.req.param("id")??"",q=z.object({revision:z.number().int().min(2),amountUgx:amount.min(1),expectedBalanceUgx:amount.min(1),requestId,confirmSandboxWallet:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success||q.data.amountUgx>q.data.expectedBalanceUgx)return invalid(c);
 const f=q.data,key="school-tuition-sandbox:"+actor+":"+f.requestId;
 const cte=payers.replace("WHERE s.id=? AND","WHERE");
 const permit=`t.id=? AND t.environment='sandbox' AND t.payer_id=? AND t.status='issued' AND t.revision=? AND EXISTS(SELECT 1 FROM candidates x WHERE ${candidateMatch})`;
 const args=[actor,tid,actor,f.revision];
 const retry=async()=>{const r=(await db.execute({sql:`${cte} SELECT r.*,(${debitProof("r")}) AS reconciled FROM school_tuition_sandbox_receipts r JOIN school_tuition_obligations t ON t.id=r.obligation_id AND t.school_id=r.school_id AND t.environment=r.environment AND t.owner_id=r.owner_id AND t.payer_id=r.payer_id WHERE ${permit} AND r.request_id=? AND r.amount_ugx=? AND r.expected_balance_ugx=?`,args:[...args,f.requestId,f.amountUgx,f.expectedBalanceUgx]})).rows[0];return r?{id:String(r.id),reconciled:Number(r.reconciled)===1}:null};
 const prior=await retry();if(prior)return c.json({ok:true,receipt:prior});
 const {policy,raw}=await readPolicy();if(!policy.allowSchoolTuitionSettlement||!policy.allowSchoolTuition)return stale(c);
 const rid=newId("str"),movements=await primaryWalletMovementStatements({userId:actor,amount:f.amountUgx,environment:"sandbox",type:"order_payment",note:"Fictional school tuition receipt "+rid,idempotencyKey:key});
 if(!movements)return c.json({error:"tuition_wallet_inactive",message:"Activate your personal sandbox wallet before paying."},409);
 try{
 await executeBatch([{sql:`${cte} INSERT INTO school_tuition_sandbox_receipts(id,obligation_id,school_id,environment,owner_id,payer_id,obligation_revision,amount_ugx,expected_balance_ugx,request_id,ledger_key)
 SELECT ?,t.id,t.school_id,t.environment,t.owner_id,t.payer_id,t.revision,?,?,?,? FROM school_tuition_obligations t WHERE ${permit} AND ${settlementEnabled} AND (SELECT value FROM settings WHERE key='school_subscription_sandbox_policy')=? AND ${balance("t")}=? AND (?=${balance("t")} OR ${activeReceiptCount("t")}<${installmentCap}-1) AND ${clean("t")} AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=t.payer_id) AND NOT EXISTS(SELECT 1 FROM wallet_ledger l WHERE l.environment='sandbox' AND l.idempotency_key=?)`,args:[actor,rid,f.amountUgx,f.expectedBalanceUgx,f.requestId,key,tid,actor,f.revision,raw!,f.expectedBalanceUgx,f.amountUgx,key]},requireChangedRow,...movements]);
 }catch(e){const done=await retry();if(done)return c.json({ok:true,receipt:done});if(isAtomicAbort(e)||String(e).includes("UNIQUE constraint")||String(e).includes("invalid tuition settlement scope"))return stale(c);throw e}
 const done=await retry();return done?c.json({ok:true,receipt:done},201):stale(c);
});
// Bursar proposes a reversal of an entire exact receipt, owner independently reviews.
// Refund remains available if the optional settlement switch is disabled or the payer relationship is revoked.
routes.post("/schools/:schoolId/tuition-obligations/:id/refunds",requireAuth,async c=>{
 if(!await ready()||!await receiptsReady())return stale(c);
 const actor=c.get("user").sub,school=c.req.param("schoolId")??"",tid=c.req.param("id")??"",a=await access(actor,school);if(!a||Number(a.is_bursar)!==1||Number(a.is_owner)===1)return denied(c);
 const q=z.object({receiptId:id,reason,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const fid=newId("stf"),w=await db.execute({sql:`INSERT OR IGNORE INTO school_tuition_sandbox_refunds(id,receipt_id,school_id,environment,owner_id,proposed_by,reason,status)
 SELECT ?,r.id,r.school_id,r.environment,r.owner_id,caller.id,?,'proposed' ${base} JOIN school_tuition_sandbox_receipts r ON r.school_id=s.id AND r.owner_id=s.owner_id AND r.environment='sandbox' JOIN school_tuition_obligations t ON t.id=r.obligation_id AND t.school_id=r.school_id AND t.environment=r.environment AND t.owner_id=r.owner_id WHERE s.id=? AND ${current} AND ${bursar} AND t.id=? AND t.status='issued' AND r.id=? AND (${debitProof("r")}) AND ${clean("t")}`,args:[fid,q.data.reason,actor,school,tid,q.data.receiptId]});
 return w.rowsAffected===1?c.json({ok:true,id:fid},201):stale(c);
});
routes.post("/schools/:schoolId/tuition-obligations/:id/refunds/:refundId/review",requireAuth,async c=>{
 if(!await ready()||!await receiptsReady())return stale(c);
 const actor=c.get("user").sub,school=c.req.param("schoolId")??"",tid=c.req.param("id")??"",fid=c.req.param("refundId")??"",a=await access(actor,school);if(!a||Number(a.is_owner)!==1)return denied(c);
 const q=z.object({revision:z.number().int().min(1),approve:z.boolean(),reason,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const f=q.data,key="school-tuition-refund-sandbox:"+fid;
 const scope=`f.id=? AND f.school_id=? AND f.environment='sandbox' AND f.owner_id=s.owner_id AND r.obligation_id=? AND ${current} AND ${owner}`;
 const joins=`${base} JOIN school_tuition_sandbox_refunds f ON f.school_id=s.id AND f.environment='sandbox' JOIN school_tuition_sandbox_receipts r ON r.id=f.receipt_id AND r.school_id=f.school_id AND r.environment=f.environment AND r.owner_id=f.owner_id`;
 const row=(await db.execute({sql:`SELECT f.*,r.payer_id,r.amount_ugx,(${debitProof("r")}) AS debit_ok,CASE WHEN f.status='approved' THEN (${refundProof("f","r")}) ELSE 0 END AS refund_ok ${joins} WHERE ${scope}`,args:[actor,fid,school,tid]})).rows[0];
 if(!row)return denied(c);if(row.status==="approved"&&f.approve&&Number(row.revision)===f.revision+1&&Number(row.refund_ok)===1&&String(row.review_reason)===f.reason)return c.json({ok:true});
 if(row.status!=="proposed"||Number(row.revision)!==f.revision)return stale(c);
 const fresh=`EXISTS(SELECT 1 ${joins} WHERE ${scope} AND f.id=t.id AND f.proposed_by!=caller.id ${f.approve?`AND ${staffAuthoritySQL("s.id","f.proposed_by","bursar")} AND (${debitProof("r")}) AND r.amount_ugx=? AND r.payer_id=?`:""})`;
 const statement={sql:`UPDATE school_tuition_sandbox_refunds AS t SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),review_reason=?,ledger_key=? WHERE t.id=? AND t.revision=? AND t.status='proposed' AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox' AND ${fresh}`,args:[f.approve?"approved":"rejected",actor,f.reason,f.approve?key:null,fid,f.revision,actor,fid,school,tid,...(f.approve?[Number(row.amount_ugx),String(row.payer_id)]:[])]};
 const movements=f.approve?await primaryWalletMovementStatements({userId:String(row.payer_id),amount:Number(row.amount_ugx),environment:"sandbox",type:"refund",note:"Fictional school tuition receipt reversal "+fid,idempotencyKey:key}):[];
 if(!movements)return stale(c);
 try{await executeBatch([statement,requireChangedRow,...movements]);}catch(e){const prior=(await db.execute({sql:`SELECT f.*,CASE WHEN f.status='approved' THEN (${refundProof("f","r")}) ELSE 0 END AS refund_ok ${joins} WHERE ${scope}`,args:[actor,fid,school,tid]})).rows[0];if(prior&&f.approve&&prior.status==="approved"&&Number(prior.refund_ok)===1&&Number(prior.revision)===f.revision+1&&String(prior.review_reason)===f.reason)return c.json({ok:true});if(isAtomicAbort(e)||String(e).includes("UNIQUE constraint"))return stale(c);throw e}
 return c.json({ok:true});
});
