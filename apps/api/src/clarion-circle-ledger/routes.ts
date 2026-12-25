import { hasLiveAuthorization } from "../sacco-live/authorization.js";
import { Hono,type Context,type Handler } from "hono";
import { z } from "zod";
import { requireAuth,requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { newId } from "../lib/ids.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasColumn,hasTable } from "../lib/schema.js";
import { getSetting,setSetting,getPlatformEnvironment,type PlatformEnvironment } from "../lib/settings.js";
import { requireActiveMembership,CircleMeetingError } from "../clarion-circles/service.js";
import { isFinanceOfficer,requireFinanceOfficer,officerClause } from "../clarion-circles/finance-governance.js";
export const circleLedgerRoutes=new Hono();
const SETTING="clarion_circle_cash_config";
type CashConfig={enabled:boolean;maxCashUgx:number;allowCorrections:boolean};
const DEFAULT:CashConfig={enabled:false,maxCashUgx:1_000_000,allowCorrections:true};
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const key=z.string().trim().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const handover=z.string().trim().min(3).max(100).transform(v=>v.replace(/\s+/g," ").toUpperCase());
const input=z.object({amountUgx:z.number().int().positive(),handoverReference:handover,idempotencyKey:key,note:z.string().trim().min(3).max(500)}).strict();
const correctionInput=z.object({deltaUgx:z.number().int().refine(n=>n!==0),referenceEntryId:id,idempotencyKey:key,note:z.string().trim().min(3).max(500)}).strict();
const reviewInput=z.object({decision:z.enum(["confirmed","rejected"]),note:z.string().trim().min(3).max(500)}).strict();
const snapshotInput=z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),countedCashUgx:z.number().int().min(0).max(100_000_000_000),note:z.string().trim().min(3).max(500)}).strict();
const configInput=z.object({enabled:z.boolean(),maxCashUgx:z.number().int().min(1).max(100_000_000),allowCorrections:z.boolean()}).strict();
type Entry={id:string;circle_id:string;member_id:string;submitted_by:string;kind:"record"|"correction";delta_ugx:number;reference_entry_id:string|null;handover_reference:string|null;idempotency_key:string;note:string;environment:PlatformEnvironment;decision?:"confirmed"|"rejected"|null};
const refuse=(status:403|404|409|503,code:string,message:string)=>new CircleMeetingError(status,code,message);
async function config():Promise<CashConfig>{try{return configInput.parse({...DEFAULT,...JSON.parse(await getSetting(SETTING))});}catch{return DEFAULT;}}
async function schemaReady(){return await hasTable("clarion_circle_cash_entries")&&await hasTable("clarion_circle_cash_reviews")&&await hasColumn("clarion_circle_cash_entries","environment")&&await hasColumn("clarion_circle_cash_entries","handover_reference")&&await hasTable("clarion_circle_cash_reconciliation")&&await hasTable("clarion_circle_finance_officers")&&await hasTable("clarion_circle_founder_revocations");}
async function ready():Promise<{cfg:CashConfig;environment:PlatformEnvironment}>{
 if(inPractice())throw refuse(409,"practice_only","Practice cannot access persistent cash records.");
 const environment=await getPlatformEnvironment(),cfg=await config();
 const enabled=environment==="sandbox"?cfg.enabled:(await getSetting("clarion_circle_cash_live_enabled"))==="1"&&await hasLiveAuthorization("circle_cash");
 if(!enabled||!await schemaReady())throw refuse(503,"cash_records_off","Circle cash recording is unavailable.");
 return {cfg,environment};
}
async function entry(circleId:string,entryId:string,environment:PlatformEnvironment):Promise<Entry>{
 if(!id.safeParse(entryId).success)throw refuse(404,"entry_not_found","Record not found.");
 const row=(await db.execute({sql:"SELECT e.*,r.decision FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.id=? AND e.circle_id=? AND e.environment=?",args:[entryId,circleId,environment]})).rows[0] as unknown as Entry|undefined;
 if(!row)throw refuse(404,"entry_not_found","Record not found.");return row;
}
function guarded(fn:(c:Context<any>,scope:{cfg:CashConfig;environment:PlatformEnvironment})=>Promise<Response>):Handler<any>{return async c=>{
 c.header("Cache-Control","private, no-store");
 try{return await fn(c,await ready());}catch(e){if(e instanceof CircleMeetingError)return c.json({error:e.code,message:e.message},e.status);throw e;}
};}
const namespaced=(environment:PlatformEnvironment,k:string)=>environment+":"+k;
const state=(e:Entry)=>e.decision??"recorded";
const scopedEntrySelect="SELECT e.*,r.decision FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id";
async function byKey(circleId:string,userId:string,environment:PlatformEnvironment,k:string){
 return (await db.execute({sql:scopedEntrySelect+" WHERE e.circle_id=? AND e.submitted_by=? AND e.environment=? AND e.idempotency_key=?",args:[circleId,userId,environment,namespaced(environment,k)]})).rows[0] as unknown as Entry|undefined;
}
async function byReceipt(circleId:string,environment:PlatformEnvironment,reference:string){
 return (await db.execute({sql:scopedEntrySelect+" WHERE e.circle_id=? AND e.environment=? AND e.kind='record' AND e.handover_reference=?",args:[circleId,environment,reference]})).rows[0] as unknown as Entry|undefined;
}
async function memberStatementAccess(circleId:string,userId:string,environment:PlatformEnvironment){
 const row=(await db.execute({sql:`SELECT m.status,c.status circle_status FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=?`,args:[circleId,userId]})).rows[0];
 if(row?.status==="active"&&row.circle_status==="active"){await requireActiveMembership(circleId,userId);return {former:false};}
 if(row&&(await db.execute({sql:"SELECT 1 FROM clarion_circle_cash_entries WHERE circle_id=? AND member_id=? AND environment=? LIMIT 1",args:[circleId,userId,environment]})).rows.length)return {former:true};
 throw refuse(403,"not_circle_member","No access to this private cash statement.");
}
circleLedgerRoutes.get("/clarion/circle-cash/former",requireAuth,guarded(async(c,{environment})=>{
 const userId=c.get("user").sub;
 const circles=(await db.execute({sql:`SELECT DISTINCT c.id,c.name,m.status membership_status FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id JOIN clarion_circle_cash_entries e ON e.circle_id=c.id AND e.member_id=m.user_id AND e.environment=? WHERE m.user_id=? AND (m.status<>'active' OR c.status<>'active') ORDER BY c.name`,args:[environment,userId]})).rows;
 return c.json({circles});
}));
circleLedgerRoutes.get("/clarion/circles/:circleId/cash/statement",requireAuth,guarded(async(c,{environment})=>{
 const circleId=c.req.param("circleId")!,userId=c.get("user").sub;
 const {former}=await memberStatementAccess(circleId,userId,environment);
 const entries=(await db.execute({sql:`SELECT e.id,e.kind,e.delta_ugx,e.reference_entry_id,e.handover_reference,e.note,e.created_at,r.decision,r.reviewed_at FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.member_id=? AND e.environment=? ORDER BY e.created_at DESC,e.id DESC LIMIT 200`,args:[circleId,userId,environment]})).rows;
 const totals=(await db.execute({sql:`SELECT COALESCE(SUM(CASE WHEN r.decision='confirmed' THEN e.delta_ugx ELSE 0 END),0) AS confirmed,COALESCE(SUM(CASE WHEN r.entry_id IS NULL THEN e.delta_ugx ELSE 0 END),0) AS pending FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.member_id=? AND e.environment=?`,args:[circleId,userId,environment]})).rows[0];
 return c.json({entries,former,environment,officer:!former&&await isFinanceOfficer(circleId,userId),confirmedTotalUgx:Number(totals?.confirmed??0),recordedPendingUgx:Number(totals?.pending??0),label:"Recorded physical cash only · not spendable wallet funds"});
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/records",requireAuth,guarded(async(c,{cfg,environment})=>{
 const circleId=c.req.param("circleId")!,userId=c.get("user").sub;
 await requireActiveMembership(circleId,userId);
 const parsed=input.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_record",message:"Provide amount, a unique Circle cash receipt reference and handover note."},400);const b=parsed.data;
 if(b.amountUgx>cfg.maxCashUgx)return c.json({error:"amount_limit"},400);
 const replay=(existing:Entry)=>existing.kind==="record"&&existing.member_id===userId&&existing.delta_ugx===b.amountUgx&&existing.handover_reference===b.handoverReference&&existing.note===b.note?c.json({id:existing.id,state:state(existing),replay:true}):c.json({error:"handover_conflict",message:"That request or receipt was already used. Review your statement; corrections require independent review."},409);
 const existing=await byKey(circleId,userId,environment,b.idempotencyKey)??await byReceipt(circleId,environment,b.handoverReference);if(existing)return replay(existing);
 const entryId=newId("cash");
 try{
 const inserted=await db.execute({sql:`INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,idempotency_key,note,environment,handover_reference) SELECT ?,?,?,?,'record',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active')`,args:[entryId,circleId,userId,userId,b.amountUgx,namespaced(environment,b.idempotencyKey),b.note,environment,b.handoverReference,circleId,userId]});
 if(!inserted.rowsAffected)throw refuse(403,"not_circle_member","You do not have access to this private Circle.");
 }catch(err){const winner=await byKey(circleId,userId,environment,b.idempotencyKey)??await byReceipt(circleId,environment,b.handoverReference);if(winner)return replay(winner);throw err;}
 return c.json({id:entryId,state:"recorded",replay:false},201);
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/corrections",requireAuth,guarded(async(c,{cfg,environment})=>{
 const circleId=c.req.param("circleId")!,userId=c.get("user").sub;
 // Former member may dispute their own confirmed physical receipt, not add a new handover.
 await memberStatementAccess(circleId,userId,environment);
 const parsed=correctionInput.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_correction"},400);const b=parsed.data;
 if(!cfg.allowCorrections)return c.json({error:"corrections_off"},403);if(Math.abs(b.deltaUgx)>cfg.maxCashUgx)return c.json({error:"amount_limit"},400);
 const original=await entry(circleId,b.referenceEntryId,environment);
 if(original.member_id!==userId)throw refuse(403,"not_your_record","Record not found in your statement.");
 if(original.decision!=="confirmed")return c.json({error:"not_confirmed"},409);
 const replay=(e:Entry)=>e.kind==="correction"&&e.delta_ugx===b.deltaUgx&&e.reference_entry_id===original.id&&e.note===b.note?c.json({id:e.id,state:state(e),replay:true}):c.json({error:"idempotency_conflict"},409);
 const sameCorrection=async()=>(await db.execute({sql:scopedEntrySelect+" WHERE e.circle_id=? AND e.member_id=? AND e.environment=? AND e.kind='correction' AND e.reference_entry_id=? AND e.delta_ugx=? AND e.note=?",args:[circleId,userId,environment,original.id,b.deltaUgx,b.note]})).rows[0] as unknown as Entry|undefined;
 const existing=await byKey(circleId,userId,environment,b.idempotencyKey)??await sameCorrection();if(existing)return replay(existing);
 const entryId=newId("cash");
 try{const inserted=await db.execute({sql:`INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,reference_entry_id,idempotency_key,note,environment) SELECT ?,?,?,?,'correction',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=?)`,args:[entryId,circleId,userId,userId,b.deltaUgx,original.id,namespaced(environment,b.idempotencyKey),b.note,environment,circleId,userId]});
 if(!inserted.rowsAffected)throw refuse(403,"not_circle_member","No access to this cash statement.");
 }catch(err){const winner=await byKey(circleId,userId,environment,b.idempotencyKey)??await sameCorrection();if(winner)return replay(winner);throw err;}
 return c.json({id:entryId,state:"recorded",replay:false},201);
}));
circleLedgerRoutes.get("/clarion/circles/:circleId/cash/review-queue",requireAuth,guarded(async(c,{environment})=>{
 const circleId=c.req.param("circleId")!,actor=c.get("user").sub;await requireFinanceOfficer(circleId,actor);
 const entries=(await db.execute({sql:`SELECT e.id,e.member_id,e.submitted_by,e.kind,e.delta_ugx,e.reference_entry_id,e.handover_reference,e.note,e.created_at FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.environment=? AND r.entry_id IS NULL ORDER BY e.created_at LIMIT 100`,args:[circleId,environment]})).rows;
 return c.json({entries});
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/entries/:entryId/review",requireAuth,guarded(async(c,{environment})=>{
 const circleId=c.req.param("circleId")!,actor=c.get("user").sub;await requireFinanceOfficer(circleId,actor);
 const parsed=reviewInput.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_review",message:"Add a reason or evidence checked."},400);
 const target=await entry(circleId,c.req.param("entryId")!,environment);
 if(target.submitted_by===actor||target.member_id===actor)throw refuse(403,"independent_review_required","Another active finance officer must review this record.");
 const b=parsed.data;
 const offlineGuard=await hasTable("clarion_circle_offline_cash_intents")?`AND (?='rejected' OR NOT EXISTS(SELECT 1 FROM clarion_circle_offline_cash_intents i WHERE i.cash_entry_id=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_cycles cy JOIN clarion_circle_members m ON m.circle_id=cy.circle_id AND m.user_id=i.user_id AND m.status='active' JOIN clarion_circle_finance_acceptances a ON a.cycle_id=cy.id AND a.user_id=i.user_id WHERE cy.id=i.cycle_id AND cy.circle_id=i.circle_id AND cy.environment=i.environment AND cy.status='open' AND (i.kind='cash_contribution' OR EXISTS(SELECT 1 FROM clarion_circle_loans l WHERE l.id=i.loan_id AND l.cycle_id=cy.id AND l.user_id=i.user_id AND l.status='disbursed' AND l.amount+l.interest_amount-l.repaid>=?+COALESCE((SELECT SUM(e2.delta_ugx) FROM clarion_circle_offline_cash_intents o JOIN clarion_circle_cash_entries e2 ON e2.id=o.cash_entry_id JOIN clarion_circle_cash_reviews r2 ON r2.entry_id=e2.id AND r2.decision='confirmed' WHERE o.loan_id=l.id AND o.cash_entry_id<>i.cash_entry_id),0))))))`:"";
 const inserted=await db.execute({sql:`INSERT OR IGNORE INTO clarion_circle_cash_reviews(entry_id,reviewer_id,decision,note) SELECT ?,?,?,? WHERE (?='rejected' OR ?+COALESCE((SELECT SUM(e.delta_ugx) FROM clarion_circle_cash_entries e JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id AND r.decision='confirmed' WHERE e.circle_id=? AND e.member_id=? AND e.environment=?),0)>=0) AND EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active' AND ${officerClause("m")}) ${offlineGuard}`,args:[target.id,actor,b.decision,b.note,b.decision,target.delta_ugx,circleId,target.member_id,environment,circleId,actor,...(offlineGuard?[b.decision,target.id,target.delta_ugx]:[])]});
 if(!inserted.rowsAffected){
  await requireFinanceOfficer(circleId,actor);
  const prior=(await db.execute({sql:"SELECT decision,reviewer_id,note FROM clarion_circle_cash_reviews WHERE entry_id=?",args:[target.id]})).rows[0];
  if(prior?.reviewer_id===actor&&prior.decision===b.decision&&prior.note===b.note)return c.json({id:target.id,state:b.decision,replay:true});
  return c.json({error:prior?"already_reviewed":"cash_review_changed",message:prior?"Record already reviewed.":"Cash balance, offline cycle, membership or repayment obligation changed. Review or reject the record; no digital money moved."},409);
 }
 return c.json({id:target.id,state:b.decision,replay:false});
}));
circleLedgerRoutes.get("/clarion/circles/:circleId/cash/reconciliation",requireAuth,guarded(async(c,{environment})=>{
 const circleId=c.req.param("circleId")!,actor=c.get("user").sub;await requireFinanceOfficer(circleId,actor);
 const snapshots=(await db.execute({sql:"SELECT * FROM clarion_circle_cash_reconciliation WHERE circle_id=? AND environment=? ORDER BY created_at DESC,id DESC LIMIT 100",args:[circleId,environment]})).rows;
 return c.json({snapshots});
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/reconciliation",requireAuth,guarded(async(c,{environment})=>{
 const circleId=c.req.param("circleId")!,actor=c.get("user").sub;await requireFinanceOfficer(circleId,actor);
 const parsed=snapshotInput.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_snapshot"},400);const b=parsed.data,snapshotId=newId("cashrec");
 const recorded=await db.execute({sql:`INSERT INTO clarion_circle_cash_reconciliation(id,circle_id,environment,officer_id,period,counted_ugx,confirmed_records_ugx,pending_records_ugx,pending_count,discrepancy_ugx,note)
 SELECT ?,?,?,?,?,?,tot.confirmed,tot.pending,tot.pending_count,?-tot.confirmed,?
 FROM(SELECT COALESCE(SUM(CASE WHEN r.decision='confirmed' THEN e.delta_ugx ELSE 0 END),0) confirmed,COALESCE(SUM(CASE WHEN r.entry_id IS NULL THEN e.delta_ugx ELSE 0 END),0) pending,COUNT(CASE WHEN r.entry_id IS NULL THEN 1 END) pending_count FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.environment=?) tot
 WHERE EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active' AND ${officerClause("m")})`,args:[snapshotId,circleId,environment,actor,b.period,b.countedCashUgx,b.countedCashUgx,b.note,circleId,environment,circleId,actor]});
 if(!recorded.rowsAffected)throw refuse(403,"finance_officer_required","Current finance officer authorization required.");
 const snapshot=(await db.execute({sql:"SELECT * FROM clarion_circle_cash_reconciliation WHERE id=?",args:[snapshotId]})).rows[0];return c.json({snapshot});
}));
const adminViewGate=[requireAuth,requireRole("admin"),requirePermission("channels.view")] as const;
const adminManageGate=[requireAuth,requireRole("admin"),requirePermission("settings.manage")] as const;
circleLedgerRoutes.get("/admin/clarion/circle-cash/config",...adminViewGate,async c=>{
 const ready=await schemaReady(),environment=await getPlatformEnvironment();
 const legacy=ready?(await db.execute({sql:"SELECT COUNT(*) n FROM clarion_circle_cash_entries WHERE environment='legacy_review'",args:[]})).rows[0]:null;
 return c.json({config:await config(),schemaReady:ready,environment,liveEnabled:await getSetting("clarion_circle_cash_live_enabled")==="1",legacyUnscopedCount:Number(legacy?.n??0)});
});
circleLedgerRoutes.put("/admin/clarion/circle-cash/config",...adminManageGate,async c=>{
 const parsed=configInput.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_cash_config"},400);
 const before=await config(),after=parsed.data;
 if(after.enabled&&(await getPlatformEnvironment()!=="sandbox"||!await schemaReady()))return c.json({error:"sandbox_required",message:"Cash activation is restricted to controlled Sandbox with migrations ready."},409);
 await setSetting(SETTING,JSON.stringify(after));
 await logActivity({actor:c.get("user"),action:"clarion.circle_cash.config.update",entityType:"settings",entityId:SETTING,summary:`Updated sandbox Circle cash record policy (enabled=${after.enabled})`,before,after,ip:clientIp(c)});
 return c.json({config:after});
});
