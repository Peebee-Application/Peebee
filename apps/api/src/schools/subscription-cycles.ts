import {Hono,type Context} from "hono";
import {z} from "zod";
import {estimateSchoolSubscription,type SchoolSubscriptionCycleView,type SchoolSubscriptionContractPreview,type SchoolSubscriptionCyclePreview,type SchoolSubscriptionSettlement} from "@peebee/shared";
import {requireAuth,requireRole} from "../auth/middleware.js";
import {requirePermission} from "../admin/permissions.js";
import {requireChangedRow,executeBatch} from "../db/client.js";
import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment,isSchoolLiveAuthorized} from "./live-authorization.js";
const db=createSchoolDb(["subscription_billing"]);
import {inPractice} from "../db/practice-context.js";
import {hasTable,hasColumn} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";
import {primaryWalletMovementStatements,isAtomicAbort} from "../wallet/service.js";
import {readPolicy,schoolPlanSchema} from "./subscription-routes.js";
import {schoolRosterCount} from "./admission-store.js";
import {schoolActor} from "./staff-access.js";

const KEY="school_subscription_sandbox_policy";
const id=z.string().min(1).max(160);
const rev=z.number().int().min(1);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["school_subscription_contract_previews","school_subscription_cycle_previews","school_subscription_preview_audit","school_subscription_offers","school_pilot_profiles","school_academic_admissions"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Institution subscription previews are unavailable. No billing or entitlement is enabled."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"School not available to this account."},404);
const conflict=(c:Context,message="Current schedule, roster, readiness or terms changed. Refresh before continuing.")=>c.json({error:"schedule_changed",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check the requested subscription preview details."},400);
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor')`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS authorized`,args:[school,actor]})).rows[0]?.authorized)===1;}
const readiness=(table:string)=>`EXISTS(SELECT 1 FROM school_pilot_profiles p WHERE p.school_id=${table}.school_id AND p.environment='sandbox' AND p.status='pilot_approved'
 AND instr(','||p.stages||',',','||${table}.stage||',')>0 AND instr(','||p.delivery_models||',',','||${table}.delivery_model||',')>0)`;
type Row=Record<string,unknown>;
function contract(r:Row):SchoolSubscriptionContractPreview {
 return {id:String(r.id),schoolId:String(r.school_id),offerId:String(r.offer_id),offerRevision:Number(r.offer_revision),plan:schoolPlanSchema.parse(JSON.parse(String(r.plan_json))),stage:r.stage as SchoolSubscriptionContractPreview["stage"],deliveryModel:r.delivery_model as SchoolSubscriptionContractPreview["deliveryModel"],status:r.status as SchoolSubscriptionContractPreview["status"],revision:Number(r.revision),nextCycle:Number(r.next_cycle),nextDueAt:String(r.next_due_at),trialEndsAt:String(r.trial_ends_at),startedAt:String(r.started_at),cancelledAt:r.cancelled_at?String(r.cancelled_at):null,due:Number(r.due??0)===1};
}
function cycle(r:Row):SchoolSubscriptionCyclePreview{
 return {id:String(r.id),contractId:String(r.contract_id),cycleNumber:Number(r.cycle_number),estimate:JSON.parse(String(r.estimate_json)),measuredAt:String(r.measured_at),periodStart:String(r.period_start),periodEnd:String(r.period_end),graceUntil:String(r.grace_until),status:r.status as SchoolSubscriptionCyclePreview["status"],revision:Number(r.revision)};
}
const settlementReady=async()=>(await getSchoolEnvironment())==="sandbox"&&await hasTable("school_subscription_sandbox_settlements")&&await hasTable("personal_wallets")&&await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id")&&await hasColumn("users","wallet_balance_sandbox");
function settlement(r:Row):SchoolSubscriptionSettlement{
 return {id:String(r.id),amountUgx:Number(r.amount_ugx),settledAt:String(r.settled_at),method:r.method as SchoolSubscriptionSettlement["method"],reconciled:Number(r.reconciled)===1};
}
const reconciliation=`CASE WHEN t.method='zero_charge' THEN 1 ELSE ((SELECT COUNT(*) FROM wallet_ledger l WHERE l.user_id=t.owner_id AND l.environment='sandbox' AND l.idempotency_key=t.ledger_key)=1 AND EXISTS(SELECT 1 FROM wallet_ledger l WHERE l.user_id=t.owner_id AND l.environment='sandbox' AND l.type='order_payment' AND l.idempotency_key=t.ledger_key AND l.amount=-t.amount_ugx AND l.wallet_id IS NULL)) END`;
async function existingSettlement(cycleId:string,school:string,actor:string){
 return (await db.execute({sql:`SELECT t.*, ${reconciliation} AS reconciled FROM school_subscription_sandbox_settlements t WHERE t.cycle_id=? AND t.school_id=? AND t.owner_id=? AND t.environment='sandbox'`,args:[cycleId,school,actor]})).rows[0];
}
const empty:SchoolSubscriptionCycleView={ready:false,enabled:false,rosterStudents:0,contracts:[],cycles:[]};
async function view(school:string,actor?:string):Promise<SchoolSubscriptionCycleView>{
 const env=await getSchoolEnvironment();
 const {policy}=await readPolicy();
 const live=env==="live";
 const liveReady=live&&await hasTable("school_subscription_payment_intents")&&await hasTable("school_subscription_entitlements")&&await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id");
 const billingReady=live?liveReady:await settlementReady(),billingEnabled=billingReady&&policy.enabled&&(live?await isSchoolLiveAuthorized(school,"subscription_billing","live"):policy.allowSandboxSettlement===true);
 const contracts=await db.execute({sql:`SELECT *,(next_due_at<=datetime('now')) AS due FROM school_subscription_contract_previews WHERE school_id=? AND environment='sandbox' ${actor?"AND owner_id=?":""} ORDER BY (status='scheduled_preview') DESC,started_at DESC,id LIMIT 30`,args:actor?[school,actor]:[school]});
 const rows=await db.execute({sql:`SELECT q.*,(q.status='acknowledged' AND q.grace_until>=datetime('now') AND x.status='scheduled_preview' AND ${readiness("x")}) AS payable FROM school_subscription_cycle_previews q JOIN school_subscription_contract_previews x ON x.id=q.contract_id AND x.school_id=q.school_id AND x.environment=q.environment
 WHERE q.school_id=? AND q.environment='sandbox' ${actor?"AND x.owner_id=?":""} ORDER BY q.measured_at DESC,q.cycle_number DESC LIMIT 80`,args:actor?[school,actor]:[school]});
 const cycleIds=rows.rows.map(r=>String(r.id));
 const receipts=!live&&billingReady&&cycleIds.length?(await db.execute({sql:`SELECT t.*, ${reconciliation} AS reconciled FROM school_subscription_sandbox_settlements t WHERE t.school_id=? AND t.environment='sandbox' ${actor?"AND t.owner_id=?":""} AND t.cycle_id IN (${cycleIds.map(()=>"?").join(",")})`,args:actor?[school,actor,...cycleIds]:[school,...cycleIds]})).rows:[];
 const byCycle=new Map(receipts.map(r=>[String(r.cycle_id),settlement(r)]));
 const pending=new Set<string>();
 if(liveReady&&cycleIds.length){
   const intents=(await db.execute({sql:`SELECT i.*,i.verified_at AS settled_at,CASE WHEN i.method='zero_charge' AND i.amount_ugx=0 THEN 1
    WHEN i.method='wallet' AND EXISTS(SELECT 1 FROM wallet_ledger l WHERE l.user_id=i.owner_id AND l.environment=i.environment AND l.idempotency_key=i.ledger_key AND l.type='order_payment' AND l.amount=-i.amount_ugx AND l.wallet_id IS NULL) THEN 1 ELSE 0 END AS reconciled
    FROM school_subscription_payment_intents i WHERE i.school_id=? AND i.environment='live' AND i.status IN ('pending','verified') ${actor?"AND i.owner_id=?":""} AND i.cycle_id IN (${cycleIds.map(()=>"?").join(",")})`,args:actor?[school,actor,...cycleIds]:[school,...cycleIds]})).rows;
   for(const i of intents){if(i.status==="pending")pending.add(String(i.cycle_id));else byCycle.set(String(i.cycle_id),settlement(i));}
 }
 return {ready:true,environment:env??undefined,enabled:policy.enabled,rosterStudents:await schoolRosterCount(school),contracts:contracts.rows.map(contract),settlementReady:billingReady,settlementEnabled:billingEnabled,cycles:rows.rows.map(r=>({...cycle(r),settlementEligible:billingEnabled&&Number(r.payable)===1&&!byCycle.has(String(r.id))&&!pending.has(String(r.id)),settlement:byCycle.get(String(r.id)),settlementPending:pending.has(String(r.id))}))};
}
export const schoolSubscriptionCycleRoutes=new Hono();
const routes=schoolSubscriptionCycleRoutes;
routes.get("/schools/:schoolId/subscription/cycles",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!await owner(school,actor))return denied(c);
 return c.json(await view(school,actor));
});
// Bursar reads institutional forecasts and receipts only; no wallet, owner controls or learner records.
routes.get("/schools/:schoolId/subscription/bursar",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,scope=await schoolActor(school,actor,"bursar");
 if(!scope||scope.isOwner)return denied(c);
 const data=await view(school,scope.ownerId);
 const current=await schoolActor(school,actor,"bursar");if(!current||current.isOwner||current.ownerId!==scope.ownerId)return denied(c);
 return c.json({...data,settlementEnabled:false,cycles:data.cycles.map(q=>({...q,settlementEligible:false}))});
});
routes.get("/admin/school-subscriptions/:schoolId/cycles",requireAuth,requireRole("admin"),requirePermission("settings.view"),async c=>{
 if(!await ready())return c.json(empty);
 const school=c.req.param("schoolId")??"";
 const s=(await db.execute({sql:"SELECT id FROM edu_schools WHERE id=? AND kind!='independent_tutor'",args:[school]})).rows[0];if(!s)return denied(c);
 return c.json(await view(school));
});
routes.post("/schools/:schoolId/subscription/cycles/start",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({offerId:id,offerRevision:rev,previewOnly:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const {policy,raw,key:policyKey}=await readPolicy();if(!policy.enabled)return conflict(c,"Subscription planning is disabled.");
 const o=(await db.execute({sql:`SELECT * FROM school_subscription_offers o WHERE o.id=? AND o.school_id=? AND o.environment='sandbox' AND o.status='accepted' AND o.revision=? AND o.accepted_by=? AND ${readiness("o")}
 AND NOT EXISTS(SELECT 1 FROM school_subscription_offers n WHERE n.school_id=o.school_id AND n.environment=o.environment AND n.revision>o.revision)`,args:[p.data.offerId,school,p.data.offerRevision,actor]})).rows[0];
 if(!o)return conflict(c,"A current accepted offer and approved institutional readiness are required.");
 const plan=schoolPlanSchema.safeParse(JSON.parse(String(o.plan_json)));if(!plan.success)return conflict(c,"The accepted terms cannot be read safely.");
 const cid=newId("ssp");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_subscription_contract_previews(id,school_id,environment,offer_id,owner_id,offer_revision,stage,delivery_model,plan_json,status,trial_ends_at,next_due_at,changed_by)
 SELECT ?,o.school_id,'sandbox',o.id,?,o.revision,o.stage,o.delivery_model,o.plan_json,'scheduled_preview',datetime('now',?),datetime('now',?),? FROM school_subscription_offers o
 WHERE o.id=? AND o.school_id=? AND o.environment='sandbox' AND o.revision=? AND o.status='accepted' AND o.accepted_by=? AND o.plan_json=?
 AND NOT EXISTS(SELECT 1 FROM school_subscription_offers n WHERE n.school_id=o.school_id AND n.environment=o.environment AND n.revision>o.revision)
 AND ${ownerSQL} AND ${readiness("o")} AND (SELECT value FROM settings WHERE key=?)=?`,
 args:[cid,actor,"+"+plan.data.trialDays+" days","+"+plan.data.trialDays+" days",actor,p.data.offerId,school,p.data.offerRevision,actor,String(o.plan_json),school,actor,policyKey,raw]});
 if(w.rowsAffected!==1){
  const existing=(await db.execute({sql:"SELECT id FROM school_subscription_contract_previews WHERE school_id=? AND offer_id=? AND owner_id=? AND environment='sandbox' AND status='scheduled_preview'",args:[school,p.data.offerId,actor]})).rows[0];
  if(existing)return c.json({ok:true,id:String(existing.id)});
  return conflict(c,"A school already has a schedule, the offer was previously used, or authority changed. Cancel the old schedule and accept new terms to begin again.");
 }
 return c.json({ok:true,id:cid},201);
});
routes.post("/schools/:schoolId/subscription/cycles/:contractId/quote",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("contractId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,cycleNumber:rev,expectedRoster:z.number().int().min(0).max(1_000_000)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const {policy,raw,key:policyKey}=await readPolicy();if(!policy.enabled)return conflict(c,"Subscription planning is disabled.");
 const x=(await db.execute({sql:`SELECT * FROM school_subscription_contract_previews x WHERE x.id=? AND x.school_id=? AND x.owner_id=? AND x.environment='sandbox' AND x.status='scheduled_preview' AND x.revision=? AND x.next_cycle=? AND x.next_due_at<=datetime('now') AND ${readiness("x")}`,args:[cid,school,actor,p.data.revision,p.data.cycleNumber]})).rows[0];
 if(!x)return conflict(c,"The next preview is not due, or the schedule/readiness changed.");
 const count=await schoolRosterCount(school);
 if(count!==p.data.expectedRoster)return conflict(c,"The distinct active academic roster changed. Review the new count.");
 const plan=schoolPlanSchema.safeParse(JSON.parse(String(x.plan_json)));if(!plan.success)return conflict(c);
 let estimate;try{estimate=estimateSchoolSubscription(plan.data,count)}catch{return conflict(c,"The roster exceeds the accepted plan limit. Review new terms with Admin.");}
 const qid=newId("ssq");
 const end="+"+plan.data.periodDays+" days",grace="+"+plan.data.graceDays+" days";
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_subscription_cycle_previews(id,contract_id,school_id,environment,cycle_number,measured_students,estimate_json,period_start,period_end,grace_until,status,changed_by)
 SELECT ?,x.id,x.school_id,'sandbox',x.next_cycle,?,?,datetime('now'),datetime('now',?),datetime('now',?,?),'quoted',?
 FROM school_subscription_contract_previews x WHERE x.id=? AND x.school_id=? AND x.owner_id=? AND x.environment='sandbox' AND x.status='scheduled_preview' AND x.revision=? AND x.next_cycle=? AND x.next_due_at<=datetime('now')
 AND x.plan_json=? AND ${ownerSQL} AND ${readiness("x")} AND (SELECT value FROM settings WHERE key=?)=?
 AND (SELECT COUNT(DISTINCT learner_ref) FROM school_academic_admissions a WHERE a.school_id=x.school_id AND a.environment='sandbox' AND a.status='enrolled')=?`,
 args:[qid,count,JSON.stringify(estimate),end,end,grace,actor,cid,school,actor,p.data.revision,p.data.cycleNumber,String(x.plan_json),school,actor,policyKey,raw,count]});
 if(w.rowsAffected===1)return c.json({ok:true,id:qid},201);
 const existing=(await db.execute({sql:"SELECT id,measured_students FROM school_subscription_cycle_previews WHERE contract_id=? AND cycle_number=? AND school_id=? AND environment='sandbox' AND status='quoted'",args:[cid,p.data.cycleNumber,school]})).rows[0];
 if(existing&&Number(existing.measured_students)===count)return c.json({ok:true,id:String(existing.id)});
 return conflict(c);
});
routes.post("/schools/:schoolId/subscription/cycles/:contractId/acknowledge",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("contractId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({cycleId:id,cycleRevision:rev,contractRevision:rev,previewOnly:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const {policy,raw,key:policyKey}=await readPolicy();if(!policy.enabled)return conflict(c,"Subscription planning is disabled.");
 const w=await db.execute({sql:`UPDATE school_subscription_cycle_previews AS q SET status='acknowledged',revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE q.id=? AND q.contract_id=? AND q.school_id=? AND q.environment='sandbox' AND q.status='quoted' AND q.revision=? AND ${ownerSQL}
 AND (SELECT value FROM settings WHERE key=?)=? AND EXISTS(SELECT 1 FROM school_subscription_contract_previews x WHERE x.id=q.contract_id AND x.school_id=q.school_id AND x.owner_id=? AND x.environment=q.environment AND x.status='scheduled_preview' AND x.revision=? AND x.next_cycle=q.cycle_number AND ${readiness("x")})`,
 args:[actor,p.data.cycleId,cid,school,p.data.cycleRevision,school,actor,policyKey,raw,actor,p.data.contractRevision]});
 if(w.rowsAffected===1)return c.json({ok:true});
 const existing=(await db.execute({sql:`SELECT q.id FROM school_subscription_cycle_previews q JOIN school_subscription_contract_previews x ON x.id=q.contract_id AND x.school_id=q.school_id AND x.environment=q.environment WHERE q.id=? AND q.contract_id=? AND q.school_id=? AND q.environment='sandbox' AND q.status='acknowledged' AND q.revision=? AND x.owner_id=?`,args:[p.data.cycleId,cid,school,p.data.cycleRevision+1,actor]})).rows[0];
 return existing?c.json({ok:true}):conflict(c);
});
// Deliberate sandbox wallet payment only. A forecast acknowledgement is never a charge.
routes.post("/schools/:schoolId/subscription/cycles/:contractId/settle",requireAuth,async c=>{
 if(!await ready()||!await settlementReady())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("contractId")??"";
 if(!await owner(school,actor))return denied(c);
 const p=z.object({cycleId:id,cycleRevision:rev,expectedAmountUgx:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),confirmSandboxWallet:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const a=p.data;
 const retry=async()=>{
  const previous=await existingSettlement(a.cycleId,school,actor);
  return previous&&String(previous.contract_id)===cid&&Number(previous.cycle_revision)===a.cycleRevision&&Number(previous.amount_ugx)===a.expectedAmountUgx?settlement(previous):null;
 };
 const prior=await retry();if(prior)return c.json({ok:true,settlement:prior});
 const {policy,raw,key:policyKey}=await readPolicy();if(!policy.enabled||!policy.allowSandboxSettlement)return conflict(c,"Sandbox wallet settlement is disabled.");
 const scoped=`q.id=? AND q.contract_id=? AND q.school_id=? AND q.environment='sandbox' AND q.status='acknowledged' AND q.revision=? AND q.grace_until>=datetime('now') AND x.owner_id=? AND x.status='scheduled_preview' AND ${readiness("x")}`;
 const args=[a.cycleId,cid,school,a.cycleRevision,actor];
 const join="FROM school_subscription_cycle_previews q JOIN school_subscription_contract_previews x ON x.id=q.contract_id AND x.school_id=q.school_id AND x.environment=q.environment";
 const q=(await db.execute({sql:`SELECT q.*,x.plan_json ${join} WHERE ${scoped}`,args})).rows[0];
 if(!q)return conflict(c,"A current acknowledged forecast within its grace period is required.");
 let amount:number;try{
  const plan=schoolPlanSchema.parse(JSON.parse(String(q.plan_json))),estimate=estimateSchoolSubscription(plan,Number(q.measured_students));
  const frozen=JSON.parse(String(q.estimate_json));if(estimate.totalUgx!==frozen.totalUgx||estimate.studentCount!==frozen.studentCount)return conflict(c,"Forecast reconciliation required.");
  amount=estimate.totalUgx;
 }catch{return conflict(c,"Forecast reconciliation required.");}
 if(amount!==a.expectedAmountUgx)return conflict(c,"The approved amount does not match. Reload the forecast.");
 const rid=newId("sss"),key=amount>0?"school-subscription-sandbox:"+a.cycleId:null;
 const movements=amount>0?await primaryWalletMovementStatements({userId:actor,amount,environment:"sandbox",type:"order_payment",note:"Sandbox school platform subscription cycle "+String(q.cycle_number),idempotencyKey:key!}):[];
 if(!movements)return conflict(c,"Activate your personal sandbox wallet before paying.");
 try{
  await executeBatch([{sql:`INSERT INTO school_subscription_sandbox_settlements(id,cycle_id,contract_id,school_id,environment,owner_id,cycle_revision,amount_ugx,method,ledger_key)
    SELECT ?,q.id,q.contract_id,q.school_id,'sandbox',x.owner_id,q.revision,?,?,? ${join} WHERE ${scoped}
    AND q.estimate_json=? AND x.plan_json=? AND ${ownerSQL} AND (SELECT value FROM settings WHERE key=?)=? AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'
    AND (?=0 OR (EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=x.owner_id) AND NOT EXISTS(SELECT 1 FROM wallet_ledger WHERE user_id=x.owner_id AND environment='sandbox' AND idempotency_key=?)))`,
    args:[rid,amount,amount>0?"sandbox_wallet":"zero_charge",key,...args,String(q.estimate_json),String(q.plan_json),school,actor,policyKey,raw,amount,key]},requireChangedRow,...movements]);
 }catch(e){
  const completed=await retry();if(completed)return c.json({ok:true,settlement:completed});
  if(isAtomicAbort(e))return conflict(c,"The wallet balance, account status, policy, or forecast changed. Nothing was charged.");
  throw e;
 }
 const settled=await retry();
 if(!settled)return conflict(c,"Settlement needs reconciliation; do not pay again.");
 return c.json({ok:true,settlement:settled},201);
});
routes.post("/schools/:schoolId/subscription/cycles/:contractId/cancel",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("contractId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_subscription_contract_previews SET status='cancelled',cancelled_at=datetime('now'),revision=revision+1,changed_by=?
 WHERE id=? AND school_id=? AND owner_id=? AND environment='sandbox' AND status='scheduled_preview' AND revision=? AND ${ownerSQL}`,args:[actor,cid,school,actor,p.data.revision,school,actor]});
 if(w.rowsAffected===1)return c.json({ok:true});
 const old=(await db.execute({sql:"SELECT id FROM school_subscription_contract_previews WHERE id=? AND school_id=? AND owner_id=? AND environment='sandbox' AND status='cancelled' AND revision=?",args:[cid,school,actor,p.data.revision+1]})).rows[0];
 return old?c.json({ok:true}):conflict(c);
});
// A replacement owner cannot inherit the old owner's preview or be blocked forever by it.
// Admin may retire it only when the owning institution is no longer current/active.
routes.post("/admin/school-subscriptions/:schoolId/cycles/:contractId/retire",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("contractId")??"";
 const p=z.object({revision:rev,verifiedOwnershipOrStatusChange:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_subscription_contract_previews AS x SET status='cancelled',cancelled_at=datetime('now'),revision=revision+1,changed_by=?
 WHERE x.id=? AND x.school_id=? AND x.environment='sandbox' AND x.status='scheduled_preview' AND x.revision=?
 AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=x.school_id AND (s.owner_id!=x.owner_id OR s.status!='active'))`,
 args:[actor,cid,school,p.data.revision]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c,"Only a verified institutional ownership or status change permits Admin retirement.");
});
