import {z} from "zod";
import {db,executeBatch,requireChangedRow,type DbStatement} from "../db/client.js";
import {tablesExist} from "../lib/schema.js";
import {getPlatformEnvironment,getSetting} from "../lib/settings.js";
import {isDemoUserId} from "../practice/people.js";
import {inPractice} from "../db/practice-context.js";
import {newId} from "../lib/ids.js";
import type {Hono} from "hono";
const roles="('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
export const disputesReady=()=>tablesExist(["stage_cash_disputes","stage_cash_dispute_reviews","stage_cash_dispute_outcomes"]);
const scope=async(stage:string,user:string)=>{
 if(inPractice()||!await disputesReady())return false;
 const env=await getPlatformEnvironment();
 if(env==="sandbox")return stage.startsWith("prac_")&&isDemoUserId(user);
 return (await getSetting("vsla_disputes_live_enabled"))==="1"&&!stage.startsWith("prac_")&&!isDemoUserId(user);
};
const first=async(sql:string,args:unknown[])=>(await db.execute({sql,args:args as never[]})).rows[0];
const rows=async(sql:string,args:unknown[])=>(await db.execute({sql,args:args as never[]})).rows;
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
const guard=(sql:string,...args:unknown[])=>st(`SELECT CASE WHEN EXISTS(${sql}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,...args);
const atomic=async(...writes:DbStatement[])=>{try{await executeBatch(writes);return true;}catch(e){if(/JSON path|abort_atomic_write|UNIQUE constraint|stage_dispute_blocked/.test(String(e)))return false;throw e;}};
const evidence=z.string().trim().regex(/^[A-Za-z0-9_-]{4,80}$/);
const createSchema=z.object({kind:z.enum(["contribution","repayment"]),recordId:z.string().min(1).max(128),uuid:z.string().uuid(),reason:z.enum(["wrong_amount","duplicate","not_received","other"]),reference:evidence});
const voteSchema=z.object({decision:z.enum(["upheld","reject_pending","correction_required"]),reference:evidence});
const recordSql=(kind:"contribution"|"repayment")=>kind==="contribution"?"SELECT c.id,c.stage_id,c.cycle_id,c.member_id owner_id,c.status,c.amount,c.confirmed_by,c.method FROM stage_contributions c":"SELECT r.id,l.stage_id,l.cycle_id,l.member_id owner_id,r.status,r.amount,r.confirmed_by,r.method FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id";
const reviewerScope=(d:string,m:string)=>`${m}.rider_id<>${d}.owner_id AND (${d}.recorder_id IS NULL OR ${m}.rider_id<>${d}.recorder_id) AND NOT EXISTS(SELECT 1 FROM stage_finance_cash_reviews cr WHERE cr.kind=${d}.kind AND cr.record_id=${d}.record_id AND cr.reviewer_id=${m}.rider_id)`;
const officer=async(stage:string,user:string)=>first(`SELECT m.role,m.joined_at FROM stage_members m JOIN riders r ON r.user_id=m.rider_id JOIN users u ON u.id=m.rider_id WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND r.verified=1 AND u.status='active'`,[stage,user]);
const eligibleSql=`FROM stage_cash_dispute_reviews r JOIN stage_cash_disputes d ON d.id=r.dispute_id JOIN stage_members m ON m.stage_id=d.stage_id AND m.rider_id=r.reviewer_id JOIN users u ON u.id=m.rider_id JOIN riders rd ON rd.user_id=m.rider_id
 WHERE r.dispute_id=? AND m.status='active' AND m.role=r.reviewer_role AND m.joined_at=r.joined_at AND m.role IN ${roles} AND u.status='active' AND rd.verified=1 AND ${reviewerScope("d","m")} AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_review_revocations x WHERE x.review_id=r.id)`;
export async function blockedDispute(cycle:string,confirmedOnly=false){return await disputesReady()&&!!await first(`SELECT 1 FROM stage_cash_dispute_blockers WHERE cycle_id=? ${confirmedOnly?"AND original_status='confirmed'":""}`,[cycle]);}
export async function blockedRecord(kind:string,id:string){return await disputesReady()&&!!await first("SELECT 1 FROM stage_cash_dispute_blockers WHERE kind=? AND record_id=?",[kind,id]);}
export async function noDisputedFundsSql(cycleSql:string){return await disputesReady()? `NOT EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.cycle_id=${cycleSql} AND d.original_status='confirmed')`:"1";}
export function registerStageDisputes(app:Hono){
 app.get("/stages/:id/finance/disputes",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;if(!await scope(stage,user))return c.json({available:false,cases:[],records:[]});
  const own=await officer(stage,user);
  const cases=await rows(`SELECT d.*,COALESCE(o.decision,'open') state, o.resolved_at, EXISTS(SELECT 1 FROM stage_members m WHERE m.stage_id=d.stage_id AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND ${reviewerScope("d","m")}) can_review
   FROM stage_cash_disputes d LEFT JOIN stage_cash_dispute_outcomes o ON o.dispute_id=d.id WHERE d.stage_id=? AND (d.owner_id=? OR ?) ORDER BY d.opened_at DESC LIMIT 100`,[user,stage,user,own?1:0]);
  const records=await rows(`SELECT x.* FROM (SELECT 'contribution' kind,c.id,c.amount,c.status,c.cycle_id,c.member_id owner_id,c.stage_id,c.method FROM stage_contributions c UNION ALL SELECT 'repayment',r.id,r.amount,r.status,l.cycle_id,l.member_id,l.stage_id,r.method FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id) x JOIN stage_cycles c ON c.id=x.cycle_id
  WHERE x.stage_id=? AND x.owner_id=? AND x.method='cash' AND x.status IN ('pending','confirmed') AND c.status='active' AND NOT EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind=x.kind AND d.record_id=x.id) AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=x.cycle_id AND o.status IN ('approved','closed')) LIMIT 100`,[stage,user]);
  // Owner or a current stage finance officer only. No general stage chat.
  const result=[];for(const item of cases){
   const reviews=await rows(`SELECT r.id,r.reviewer_id,r.decision,r.evidence_reference,r.reviewed_at, EXISTS(SELECT 1 FROM stage_cash_dispute_review_revocations x WHERE x.review_id=r.id) revoked FROM stage_cash_dispute_reviews r WHERE dispute_id=? ORDER BY reviewed_at,id`,[item.id]);
   result.push({...item,can_review:!!own&&Number(item.can_review)===1&&item.state==="open",reviews:reviews.map(r=>({...r,reviewer_id:own?r.reviewer_id:undefined}))});
  }
  return c.json({available:true,cases:result,records});
 });
 app.post("/stages/:id/finance/disputes",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;if(!await scope(stage,user))return c.json({error:"dispute_unavailable"},403);
  const p=createSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_dispute"},400);
  const v=p.data;
  const replay=await first("SELECT * FROM stage_cash_disputes WHERE owner_id=? AND client_uuid=?",[user,v.uuid]);
  if(replay)return replay.stage_id===stage&&replay.kind===v.kind&&replay.record_id===v.recordId&&replay.reason===v.reason&&replay.evidence_reference===v.reference?c.json({id:replay.id,replay:true}):c.json({error:"dispute_id_conflict"},409);
  const record=await first(`SELECT x.* FROM (${recordSql(v.kind)}) x JOIN stage_cycles cy ON cy.id=x.cycle_id WHERE x.id=? AND x.stage_id=? AND x.owner_id=? AND x.method='cash' AND x.status IN ('pending','confirmed') AND cy.status='active' AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=x.cycle_id AND o.status IN ('approved','closed'))`,[v.recordId,stage,user]);
  if(!record)return c.json({error:"record_not_eligible",message:"Only your own cash record in a cycle before approved share-out can be reviewed here."},404);
  const id=newId("rsladispute");
  const ok=await atomic(st(`INSERT INTO stage_cash_disputes(id,stage_id,cycle_id,kind,record_id,owner_id,original_status,original_amount,recorder_id,reason,evidence_reference,client_uuid)
    SELECT ?,x.stage_id,x.cycle_id,?,x.id,x.owner_id,x.status,x.amount,x.confirmed_by,?,?,? FROM (${recordSql(v.kind)}) x JOIN stage_cycles cy ON cy.id=x.cycle_id
    WHERE x.id=? AND x.stage_id=? AND x.owner_id=? AND x.status=? AND x.amount=? AND x.method='cash' AND cy.status='active'
    AND (EXISTS(SELECT 1 FROM settings WHERE key='platform_environment' AND value='sandbox') OR EXISTS(SELECT 1 FROM settings WHERE key='vsla_disputes_live_enabled' AND value='1')) AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=x.cycle_id AND o.status IN ('approved','closed'))`,id,v.kind,v.reason,v.reference,v.uuid,v.recordId,stage,user,record.status,record.amount),requireChangedRow);
  if(ok)return c.json({id,replay:false});
  const winner=await first("SELECT * FROM stage_cash_disputes WHERE owner_id=? AND client_uuid=?",[user,v.uuid]);
  return winner&&winner.stage_id===stage&&winner.kind===v.kind&&winner.record_id===v.recordId&&winner.reason===v.reason&&winner.evidence_reference===v.reference?c.json({id:winner.id,replay:true}):c.json({error:"dispute_changed"},409);
 });
 app.post("/stages/:id/finance/disputes/:caseId/review",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");if(!await scope(stage,user)||!await officer(stage,user))return c.json({error:"forbidden"},403);
  const p=voteSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_review"},400);
  const d=await first(`SELECT d.* FROM stage_cash_disputes d JOIN stage_members m ON m.stage_id=d.stage_id AND m.rider_id=? WHERE d.id=? AND d.stage_id=? AND m.status='active' AND m.role IN ${roles} AND ${reviewerScope("d","m")}`,[user,id,stage]);
  if(!d)return c.json({error:"independent_review_required"},403);
  const outcome=await first("SELECT decision FROM stage_cash_dispute_outcomes WHERE dispute_id=?",[id]);if(outcome)return c.json({state:outcome.decision});
  if((d.original_status==="confirmed"&&p.data.decision==="reject_pending")||(d.original_status==="pending"&&p.data.decision==="correction_required"))return c.json({error:"invalid_decision"},409);
  const previous=await first(`SELECT r.* ${eligibleSql} AND r.reviewer_id=?`,[id,user]);
  if(previous&&(previous.decision!==p.data.decision||previous.evidence_reference!==p.data.reference))return c.json({error:"review_already_recorded"},409);
  if(!previous){
   const voteId=newId("rsladreview");
   const wrote=await atomic(st(`INSERT INTO stage_cash_dispute_reviews(id,dispute_id,reviewer_id,reviewer_role,joined_at,decision,evidence_reference)
     SELECT ?,d.id,m.rider_id,m.role,m.joined_at,?,? FROM stage_cash_disputes d JOIN stage_members m ON m.stage_id=d.stage_id JOIN riders r ON r.user_id=m.rider_id JOIN users u ON u.id=m.rider_id
     WHERE d.id=? AND d.stage_id=? AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND r.verified=1 AND u.status='active' AND ${reviewerScope("d","m")}
     AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_outcomes o WHERE o.dispute_id=d.id) AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_reviews v WHERE v.dispute_id=d.id AND v.reviewer_id=m.rider_id AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_review_revocations x WHERE x.review_id=v.id))`,voteId,p.data.decision,p.data.reference,id,stage,user),requireChangedRow);
   if(!wrote)return c.json({error:"review_changed"},409);
  }
  const votes=await rows(`SELECT r.id,r.reviewer_id ${eligibleSql} AND r.decision=? ORDER BY r.reviewed_at,r.id`,[id,p.data.decision]);
  const unique=[...new Map(votes.map(r=>[r.reviewer_id,r])).values()];if(unique.length<2)return c.json({state:"open",matchingApprovals:unique.length});
  const a=unique[0],b=unique[1],decision=p.data.decision;
  const statements=[guard(`SELECT 1 FROM stage_cash_disputes WHERE id=? AND stage_id=? AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_outcomes WHERE dispute_id=?)`,id,stage,id),
   guard(`SELECT 1 ${eligibleSql} AND r.id=? AND r.decision=?`,id,a.id,decision),guard(`SELECT 1 ${eligibleSql} AND r.id=? AND r.decision=?`,id,b.id,decision),
   st("INSERT INTO stage_cash_dispute_outcomes(dispute_id,decision,reviewer_a,reviewer_b) VALUES(?,?,?,?)",id,decision,a.id,b.id)];
  if(decision==="reject_pending")statements.push(st(`UPDATE ${d.kind==="contribution"?"stage_contributions":"stage_repayments"} SET status='cancelled',cancelled_at=datetime('now') WHERE id=? AND status='pending'`,d.record_id),requireChangedRow);
  const ok=await atomic(...statements);
  if(!ok){const winner=await first("SELECT decision FROM stage_cash_dispute_outcomes WHERE dispute_id=?",[id]);return winner?c.json({state:winner.decision}):c.json({error:"review_changed"},409);}
  return c.json({state:decision});
 });
}
