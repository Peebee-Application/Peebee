import { checkoutSnapshot,checkoutGuard,acceptanceStatement,permits } from "../sacco-checkout/policy.js";
import type { Hono,Context } from "hono";
import { z } from "zod";
import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment,getSetting,invalidateSettingsCache } from "../lib/settings.js";
import { tablesExist } from "../lib/schema.js";
import { hasPeebeeRole,peebeeRolePredicate } from "../auth/roles.js";
import { isDemoUserId } from "../practice/people.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { newId } from "../lib/ids.js";

const roles="('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
const settings={cash_contribution:"vsla_offline_contribution_enabled",cash_repayment:"vsla_offline_repayment_enabled",enrollment:"vsla_offline_enrollment_enabled"} as const;
type Feature=keyof typeof settings;
const kinds=Object.keys(settings) as Feature[];
type Row=Record<string,unknown>;
const ready=()=>tablesExist(["stage_offline_cash_intents","stage_offline_enrollments","stage_finance_closeouts"]);
const rows=async(sql:string,args:unknown[])=>(await db.execute({sql,args:args as never[]})).rows as Row[];
const first=async(sql:string,args:unknown[])=>(await rows(sql,args))[0];
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
const guard=(sql:string,...args:unknown[])=>st(`SELECT CASE WHEN EXISTS(${sql}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,...args);
class OfflineError extends Error {constructor(readonly status:400|403|404|409|503,readonly code:string,message:string){super(message);}}
function fail(status:400|403|404|409|503,code:string,message:string):never{throw new OfflineError(status,code,message);}
const handler=(f:(c:Context)=>Promise<Response>)=>async(c:Context)=>{try{return await f(c);}catch(e){if(e instanceof OfflineError)return c.json({error:e.code,message:e.message},e.status);throw e;}};
async function atomic(statements:DbStatement[]){try{await executeBatch(statements);}catch(e){if(/UNIQUE constraint|JSON path|abort_atomic_write|stage_closeout_frozen|offline_uuid_conflict/.test(String(e)))fail(409,"offline_changed","The stage, cycle, membership or request changed. Review before retrying.");throw e;}}
async function flags(){
 const stored=await rows("SELECT key,value FROM settings WHERE key IN (?,?,?)",Object.values(settings));
 return Object.fromEntries(kinds.map(k=>[k,stored.some(r=>r.key===settings[k]&&r.value==="1")])) as Record<Feature,boolean>;
}
async function scope(user:string,stage?:string){
 if(inPractice()||!await ready())fail(503,"offline_unavailable","Offline Stage Savings is unavailable.");
 const env=await getPlatformEnvironment();
 if(env==="sandbox"){
  if(!isDemoUserId(user)||(stage&&!stage.startsWith("prac_")))fail(403,"offline_scope","Use a synthetic rider and synthetic stage.");
  return;
 }
 if((await getSetting("vsla_offline_live_enabled"))!=="1")fail(503,"offline_unavailable","Offline Stage Savings is disabled in Live.");
 if(isDemoUserId(user)||(stage&&stage.startsWith("prac_")))fail(403,"offline_scope","Synthetic accounts cannot use Live offline Stage Savings.");
}
async function eligible(user:string,stage:string,contact=false,canonical=false){
 const env=await getPlatformEnvironment();
 const target=await first("SELECT u.id,u.name,u.phone_verified_at,u.email_verified_at,r.stage_id FROM users u JOIN riders r ON r.user_id=u.id WHERE u.id=? AND u.status='active' AND r.verified=1",[user]);
 const envUserOk=env==="sandbox"?isDemoUserId(user):!isDemoUserId(user);
 return !!target&&envUserOk&&await hasPeebeeRole(user,"rider")&&(!canonical||target.stage_id===null||target.stage_id===stage)&&(!contact||!!target.phone_verified_at||!!target.email_verified_at);
}
async function member(stage:string,user:string){
 return first(`SELECT m.role,m.joined_at,s.group_admin_id,s.name FROM stage_members m JOIN stages s ON s.id=m.stage_id
 WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND s.status='active' AND s.approval_status='approved' AND s.rsla_launched_at IS NOT NULL`,[stage,user]);
}
const officer=(m:Row|undefined)=>!!m&&roles.includes("'"+m.role+"'");
const snapshot=(a:string)=>`json_array(${a}.id,${a}.stage_id,${a}.start_date,${a}.end_date,${a}.share_price,${a}.interest_rate,${a}.loanable_contribution_multiple,${a}.max_loan_duration_months,
 json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(role,approvals_required,rejections_required) item FROM stage_loan_approval_workflow w WHERE w.cycle_id=${a}.id ORDER BY role))))`;
const activeCycle=(stage:string)=>first(`SELECT c.id,c.start_date,c.end_date,c.share_price,c.interest_rate,c.loanable_contribution_multiple,c.max_loan_duration_months,${snapshot("c")} snapshot
 FROM stage_cycles c WHERE c.stage_id=? AND c.status='active' AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=c.id AND o.status IN ('approved','closed')) ORDER BY c.created_at DESC LIMIT 1`,[stage]);
const sandboxGuard=()=>guard("SELECT 1 FROM settings WHERE (key='platform_environment' AND value='sandbox') OR (key='vsla_offline_live_enabled' AND value='1')");
const toggleGuard=(k:Feature)=>guard("SELECT 1 FROM settings WHERE key=? AND value='1'",settings[k]);
const stageGuard=(stage:string)=>guard("SELECT 1 FROM stages WHERE id=? AND status='active' AND approval_status='approved' AND rsla_launched_at IS NOT NULL",stage);
const cycleGuard=(stage:string,cycle:string,terms:string)=>guard(`SELECT 1 FROM stage_cycles c WHERE c.id=? AND c.stage_id=? AND c.status='active' AND ${snapshot("c")}=? AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=c.id AND o.status IN ('approved','closed'))`,cycle,stage,terms);
const memberGuard=(stage:string,user:string,mode:"member"|"admin"|"officer"="member")=>guard(`SELECT 1 FROM stage_members m JOIN stages s ON s.id=m.stage_id WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' ${mode==="admin"?"AND s.group_admin_id=m.rider_id":mode==="officer"?"AND m.role IN "+roles:""}`,stage,user);
async function riderGuard(user:string,stage:string,contact=false,canonical=false){
 const predicate=await peebeeRolePredicate("u","rider");
 return guard(`SELECT 1 FROM users u JOIN riders r ON r.user_id=u.id WHERE u.id=? AND u.status='active' AND r.verified=1 AND ${predicate} ${canonical?"AND (r.stage_id IS NULL OR r.stage_id=?)":""} ${contact?"AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)":""}`,user,...(canonical?[stage]:[]));
}
const base=z.object({uuid:z.string().uuid(),ownerUserId:z.string().min(1).max(128),stageId:z.string().min(1).max(128),cycleId:z.string().min(1).max(128),cycleSnapshot:z.string().min(1).max(2000)});
const reference=z.string().trim().regex(/^[A-Za-z0-9_-]{4,80}$/);
const amount=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const inputSchema=z.discriminatedUnion("kind",[
 base.extend({kind:z.literal("cash_contribution"),policyVersion:z.string().regex(/^\d+:\d+:\d+$/).optional(),shares:amount,amountUgx:amount,handoverReference:reference}),
 base.extend({kind:z.literal("cash_repayment"),loanId:z.string().min(1).max(128),amountUgx:amount,handoverReference:reference}),
 base.extend({kind:z.literal("enrollment"),accountCode:z.string().trim().toUpperCase().regex(/^PB-[A-Z0-9]{4,24}$/)}),
]);
type Intent=z.infer<typeof inputSchema>;
async function replayCash(stage:string,user:string,input:Extract<Intent,{kind:"cash_contribution"|"cash_repayment"}>){
 const prior=await first("SELECT * FROM stage_offline_cash_intents WHERE stage_id=? AND member_id=? AND client_uuid=?",[stage,user,input.uuid]);
 if(!prior)return null;
 if(prior.kind!==input.kind||prior.cycle_id!==input.cycleId||prior.cycle_snapshot!==input.cycleSnapshot||Number(prior.amount)!==input.amountUgx||prior.handover_reference!==input.handoverReference||(input.kind==="cash_contribution"?Number(prior.shares)!==input.shares:prior.loan_id!==input.loanId))fail(409,"offline_conflict","Request ID already used for different cash details.");
 const row=await first(`SELECT status FROM ${input.kind==="cash_contribution"?"stage_contributions":"stage_repayments"} WHERE id=?`,[prior.record_id]);
 return {id:String(prior.record_id),state:String(row?.status??"pending"),replay:true};
}
async function syncCash(stage:string,user:string,input:Extract<Intent,{kind:"cash_contribution"|"cash_repayment"}>){
 const replay=await replayCash(stage,user,input);if(replay)return replay;
 if(!(await flags())[input.kind])fail(403,"offline_feature_off","This offline option is disabled. No record was created.");
 if(!await eligible(user,stage)||!await member(stage,user))fail(403,"not_eligible","Current verified rider and stage membership required.");
 const c=await activeCycle(stage);
 if(!c||c.id!==input.cycleId||c.snapshot!==input.cycleSnapshot)fail(409,"cycle_changed","Cycle terms changed. Review online.");
 const checkout=input.kind==="cash_contribution"?await checkoutSnapshot("stage",stage,input.cycleId):null;
 if(checkout&&!permits(checkout.mode,"cash"))fail(403,"checkout_mode","New external contribution records are paused.");
 if(checkout?.mode&&(input.kind!=="cash_contribution"||input.policyVersion!==checkout.version))fail(409,"checkout_policy_changed","Review the new external-record policy online.");
 const id=newId(input.kind==="cash_contribution"?"scontr":"srepay"),loan=input.kind==="cash_repayment"?input.loanId:null,shares=input.kind==="cash_contribution"?input.shares:null;
 if(shares!==null&&(!Number.isSafeInteger(shares*Number(c.share_price))||shares*Number(c.share_price)!==input.amountUgx))fail(409,"share_price_changed","Whole-share pricing changed.");
 try{
 await atomic([sandboxGuard(),toggleGuard(input.kind),stageGuard(stage),cycleGuard(stage,input.cycleId,input.cycleSnapshot),memberGuard(stage,user),await riderGuard(user,stage),...checkoutGuard("stage",stage,input.cycleId,checkout),
 ...(input.kind==="cash_contribution"?[st("INSERT INTO stage_contributions(id,stage_id,cycle_id,member_id,amount,shares,method) VALUES(?,?,?,?,?,?,'cash')",id,stage,input.cycleId,user,input.amountUgx,input.shares)]:
 [guard("SELECT 1 FROM stage_loans l WHERE l.id=? AND l.stage_id=? AND l.cycle_id=? AND l.member_id=? AND l.status IN ('disbursed','defaulted') AND ?<=l.total_repayment-COALESCE((SELECT SUM(amount) FROM stage_repayments WHERE loan_id=l.id AND status IN ('pending','confirmed','disputed')),0)",loan,stage,input.cycleId,user,input.amountUgx),st("INSERT INTO stage_repayments(id,loan_id,amount,method) VALUES(?,?,?,'cash')",id,loan,input.amountUgx)]),
 st("INSERT INTO stage_offline_cash_intents(stage_id,cycle_id,member_id,client_uuid,kind,record_id,shares,loan_id,amount,handover_reference,cycle_snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?)",stage,input.cycleId,user,input.uuid,input.kind,id,shares,loan,input.amountUgx,input.handoverReference,input.cycleSnapshot),...acceptanceStatement("stage",stage,input.cycleId,user,id,"cash",checkout)]);
 }catch(e){const winner=await replayCash(stage,user,input);if(winner)return winner;throw e;}
 return {id,state:"pending",replay:false};
}
async function syncEnrollment(stage:string,user:string,input:Extract<Intent,{kind:"enrollment"}>){
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input.accountCode))),n=>n.toString(16).padStart(2,"0")).join("");
 const replay=async()=>{
  const r=await first("SELECT id,cycle_id,cycle_snapshot,account_code_hash,status FROM stage_offline_enrollments WHERE stage_id=? AND submitted_by=? AND client_uuid=?",[stage,user,input.uuid]);
  if(!r)return null;if(r.cycle_id!==input.cycleId||r.cycle_snapshot!==input.cycleSnapshot||r.account_code_hash!==hash)fail(409,"offline_conflict","Request ID already used for a different prospect.");
  return {id:String(r.id),state:String(r.status),replay:true};
 };
 const prior=await replay();if(prior)return prior;
 const own=await member(stage,user);
 if(!own||own.group_admin_id!==user||!(await flags()).enrollment||!await eligible(user,stage))fail(403,"offline_feature_off","Current verified stage administrator and enabled enrollment required.");
 const target=await first("SELECT id FROM users WHERE account_code=? AND status='active'",[input.accountCode]);
 if(!target||target.id===user||!await eligible(String(target.id),stage,false,true))fail(404,"prospect_missing","No eligible verified rider for this stage.");
 const id=newId("rslaenr");
 try{await atomic([sandboxGuard(),toggleGuard("enrollment"),stageGuard(stage),cycleGuard(stage,input.cycleId,input.cycleSnapshot),memberGuard(stage,user,"admin"),await riderGuard(user,stage),await riderGuard(String(target.id),stage,false,true),
 st("INSERT INTO stage_offline_enrollments(id,stage_id,cycle_id,submitted_by,target_id,client_uuid,account_code_hash,cycle_snapshot) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM stage_members WHERE stage_id=? AND rider_id=? AND status='active')",id,stage,input.cycleId,user,target.id,input.uuid,hash,input.cycleSnapshot,stage,target.id),requireChangedRow]);}
 catch(e){const winner=await replay();if(winner)return winner;throw e;}
 return {id,state:"pending_identity",replay:false};
}
const reviewSchema=z.object({decision:z.enum(["invite","reject"]),identityReviewed:z.boolean(),reference});
const acceptSchema=z.object({accept:z.boolean(),cycleSnapshot:z.string().min(1).max(2000),stageId:z.string().min(1).max(128)});
export function registerStageOffline(app:Hono){
 app.get("/stages/:stageId/finance/offline/bootstrap",handler(async c=>{
  const stage=c.req.param("stageId")??"",user=c.get("user").sub;await scope(user,stage);
  const own=await member(stage,user);if(!own||!await eligible(user,stage))fail(403,"not_eligible","Current verified stage membership required.");
  const cycle=await activeCycle(stage),enabled=await flags(),canReview=officer(own);
  const checkout=cycle?await checkoutSnapshot("stage",stage,String(cycle.id)):null;
  const loans=cycle&&enabled.cash_repayment?await rows(`SELECT l.id,MAX(0,l.total_repayment-COALESCE((SELECT SUM(amount) FROM stage_repayments WHERE loan_id=l.id AND status IN ('pending','confirmed','disputed')),0)) remaining FROM stage_loans l WHERE l.stage_id=? AND l.cycle_id=? AND l.member_id=? AND l.status IN ('disbursed','defaulted')`,[stage,cycle.id,user]):[];
  const prospects=canReview||own.group_admin_id===user?await rows(`SELECT e.id,e.status,e.created_at,u.name target_name,e.submitted_by=? submitted_by_me,e.target_id=? target_is_me,CASE WHEN u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL THEN 1 ELSE 0 END contact_verified
    FROM stage_offline_enrollments e JOIN users u ON u.id=e.target_id WHERE e.stage_id=? AND (? OR e.submitted_by=?) ORDER BY e.created_at DESC LIMIT 100`,[user,user,stage,canReview?1:0,user]):[];
  return c.json({environment:"sandbox",ownerUserId:user,stageId:stage,stageName:String(own.name),cycle:cycle??null,checkoutPolicy:checkout,flags:{cash_contribution:!!cycle&&enabled.cash_contribution&&permits(checkout?.mode??null,"cash"),cash_repayment:!!cycle&&enabled.cash_repayment,enrollment:!!cycle&&own.group_admin_id===user&&enabled.enrollment},loans:loans.filter(l=>Number(l.remaining)>0),canReview,prospects});
 }));
 app.post("/stages/:stageId/finance/offline/sync",handler(async c=>{
  const stage=c.req.param("stageId")??"",user=c.get("user").sub;await scope(user,stage);
  const parsed=inputSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)fail(400,"validation_error","Invalid offline request.");
  const input=parsed.data;if(input.ownerUserId!==user||input.stageId!==stage)fail(403,"offline_scope","This request belongs to another rider or stage.");
  return c.json(input.kind==="enrollment"?await syncEnrollment(stage,user,input):await syncCash(stage,user,input));
 }));
 app.post("/stages/:stageId/finance/offline/prospects/:id/review",handler(async c=>{
  const stage=c.req.param("stageId")??"",id=c.req.param("id")??"",user=c.get("user").sub;await scope(user,stage);
  if(!officer(await member(stage,user))||!await eligible(user,stage))fail(403,"independent_review","Current verified officer required.");
  const p=reviewSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)fail(400,"validation_error","Choose a decision and evidence reference.");
  const e=await first("SELECT * FROM stage_offline_enrollments WHERE id=? AND stage_id=?",[id,stage]);if(!e||e.status!=="pending_identity")fail(404,"prospect_missing","Pending prospect not found.");
  if(e.submitted_by===user||e.target_id===user)fail(403,"independent_review","Another officer must review.");
  const approving=p.data.decision==="invite";if(approving&&(!p.data.identityReviewed||!await eligible(String(e.target_id),stage,true,true)))fail(409,"identity_review_required","Verify the eligible rider's identity and current contact.");
  const status=approving?"invited":"rejected";
  await atomic([sandboxGuard(),stageGuard(stage),memberGuard(stage,user,"officer"),await riderGuard(user,stage),
  ...(approving?[cycleGuard(stage,String(e.cycle_id),String(e.cycle_snapshot)),memberGuard(stage,String(e.submitted_by),"admin"),await riderGuard(String(e.target_id),stage,true,true)]:[]),
  st("UPDATE stage_offline_enrollments SET status=?,reviewed_by=?,review_reference=?,reviewed_at=datetime('now') WHERE id=? AND stage_id=? AND status='pending_identity' AND submitted_by<>? AND target_id<>?",status,user,p.data.reference,id,stage,user,user),requireChangedRow]);
  return c.json({state:status});
 }));
 app.get("/stages/offline/invitations",handler(async c=>{
  const user=c.get("user").sub;await scope(user);
  if(!await first("SELECT 1 FROM riders r JOIN users u ON u.id=r.user_id WHERE r.user_id=? AND r.verified=1 AND u.status='active'",[user])||!await hasPeebeeRole(user,"rider"))fail(403,"not_eligible","Verified rider required.");
  const invites=await rows(`SELECT e.id,e.stage_id,s.name stage_name,s.area,e.status,e.cycle_snapshot,e.created_at,c.start_date,c.end_date,c.share_price,c.interest_rate,c.loanable_contribution_multiple,c.max_loan_duration_months,
 CASE WHEN c.status='active' AND e.cycle_snapshot=${snapshot("c")} AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=c.id AND o.status IN ('approved','closed')) THEN 1 ELSE 0 END terms_current
 FROM stage_offline_enrollments e JOIN stages s ON s.id=e.stage_id JOIN stage_cycles c ON c.id=e.cycle_id WHERE e.target_id=? AND e.stage_id GLOB 'prac_*' AND e.status IN ('invited','accepted','declined') ORDER BY e.created_at DESC LIMIT 100`,[user]);
  return c.json({invites});
 }));
 app.post("/stages/offline/invitations/:id/respond",handler(async c=>{
  const user=c.get("user").sub;await scope(user);const parsed=acceptSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)fail(400,"validation_error","Confirm exact stage and cycle terms.");
  const {accept,stageId,cycleSnapshot}=parsed.data;await scope(user,stageId);
  const e=await first("SELECT * FROM stage_offline_enrollments WHERE id=? AND stage_id=? AND target_id=?",[c.req.param("id"),stageId,user]);
  if(!e)fail(404,"invitation_missing","No invitation for this account.");
  if(e.status==="accepted"||e.status==="declined")return c.json({state:e.status});
  if(e.status!=="invited"||e.cycle_snapshot!==cycleSnapshot)fail(409,"invitation_changed","Renewed review required.");
  const status=accept?"accepted":"declined";
  await atomic([sandboxGuard(),...(accept?[stageGuard(stageId),cycleGuard(stageId,String(e.cycle_id),cycleSnapshot),memberGuard(stageId,String(e.submitted_by),"admin"),memberGuard(stageId,String(e.reviewed_by),"officer"),await riderGuard(user,stageId,true,true),
  guard("SELECT 1 WHERE COALESCE((SELECT value FROM settings WHERE key='vsla_requires_pro'),'0')<>'1' OR EXISTS(SELECT 1 FROM stage_members WHERE rider_id=? AND status='active') OR EXISTS(SELECT 1 FROM riders WHERE user_id=? AND pro_status='active' AND julianday(pro_paid_through)>=julianday('now'))",user,user),
  st("INSERT INTO stage_members(id,stage_id,rider_id,role,status) VALUES(?,?,?,'member','active') ON CONFLICT(stage_id,rider_id) DO UPDATE SET role='member',status='active',joined_at=datetime('now'),left_at=NULL WHERE stage_members.status='left'",newId("smem"),stageId,user),requireChangedRow,
  st("UPDATE riders SET stage_id=? WHERE user_id=? AND (stage_id IS NULL OR stage_id=?)",stageId,user,stageId),requireChangedRow]:[]),
  st("UPDATE stage_offline_enrollments SET status=?,responded_at=datetime('now') WHERE id=? AND target_id=? AND status='invited' AND cycle_snapshot=?",status,e.id,user,cycleSnapshot),requireChangedRow]);
  return c.json({state:status});
 }));
}
export function registerStageOfflineAdmin(app:Hono){
 const permission=requirePermission("payments.manage");
 app.get("/admin/stages/offline/settings",permission,handler(async c=>{
  const env=await getPlatformEnvironment();
  const allowed=!inPractice()&&(env==="sandbox"||(await getSetting("vsla_offline_live_enabled"))==="1");
  return c.json({available:await ready(),sandbox:allowed,flags:await flags()});
 }));
 app.put("/admin/stages/offline/settings",permission,handler(async c=>{
  const p=z.object({cash_contribution:z.boolean(),cash_repayment:z.boolean(),enrollment:z.boolean()}).safeParse(await c.req.json().catch(()=>null));if(!p.success)fail(400,"validation_error","Choose each independent offline setting.");
  const env=await getPlatformEnvironment();
  const allowed=!inPractice()&&(env==="sandbox"||(await getSetting("vsla_offline_live_enabled"))==="1");
  if(Object.values(p.data).some(Boolean)&&(!allowed||!await ready()))fail(503,"offline_unavailable","Enable only in migrated Sandbox or when Live Offline is unlocked.");
  const before=await flags();await executeBatch(kinds.map(k=>st("INSERT INTO settings(key,value,updated_at) VALUES(?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",settings[k],p.data[k]?"1":"0")));
  invalidateSettingsCache();await logActivity({actor:c.get("user"),action:"rsla.offline.settings",entityType:"settings",summary:"Updated three separate rider offline settings",before,after:p.data});
  return c.json({available:await ready(),sandbox:allowed,flags:p.data});
 }));
}
