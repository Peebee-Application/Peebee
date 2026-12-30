import {blockedDispute} from "./disputes.js";
import type { Hono } from "hono";
import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { tablesExist } from "../lib/schema.js";
import { newId } from "../lib/ids.js";

const roles="('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
const ready=()=>tablesExist(["stage_finance_closeouts","stage_finance_closeout_lines","stage_finance_adjustments"]);
async function member(stageId:string,userId:string){
  return (await db.execute({sql:"SELECT role,joined_at FROM stage_members WHERE stage_id=? AND rider_id=? AND status='active'",args:[stageId,userId]})).rows[0];
}
async function officer(stageId:string,userId:string){
  return (await db.execute({sql:`SELECT role,joined_at FROM stage_members WHERE stage_id=? AND rider_id=? AND status='active' AND role IN ${roles}`,args:[stageId,userId]})).rows[0];
}
async function batch(update:DbStatement,...rest:DbStatement[]){
  try{await executeBatch([update,requireChangedRow,...rest]);return true;}
  catch(e){if(/JSON path|abort_atomic_write|UNIQUE constraint|stage_dispute_blocked/.test(String(e)))return false;throw e;}
}

/** Canonical financial snapshot; exact ordered facts are matched inside the
 * guarded approval write, not just at a non-atomic preview in application code. */
const snapshotSql=(cycle:string)=>`json_array(
  json((SELECT json_array(id,status,share_price,interest_rate,start_date,end_date) FROM stage_cycles WHERE id=${cycle})),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(id,member_id,amount,status) item FROM stage_contributions WHERE cycle_id=${cycle} ORDER BY id))),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(id,member_id,amount,total_repayment,status) item FROM stage_loans WHERE cycle_id=${cycle} ORDER BY id))),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(r.id,r.loan_id,r.amount,r.status) item FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id WHERE l.cycle_id=${cycle} ORDER BY r.id))),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(id,member_id,type,amount,related_id) item FROM stage_transactions WHERE cycle_id=${cycle} ORDER BY id))),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(id,member_id,type,amount,status) item FROM stage_finance_adjustments WHERE cycle_id=${cycle} ORDER BY id))),
  json((SELECT COALESCE(json_group_array(json(item)),json('[]')) FROM (SELECT json_array(id,member_id,amount) item FROM stage_share_outs WHERE cycle_id=${cycle} ORDER BY id)))
)`;
type Contribution=[string,string,number,string];
type Loan=[string,string,number,number,string];
type Repayment=[string,string,number,string];
type Entry=[string,string|null,string,number,string|null];
type Adjustment=[string,string|null,string,number,string];
type Line={memberId:string;contributed:number;amount:number};
type Plan={snapshot:string;blockers:string[];amount:number;accruedFines:number;lines:Line[]};
function proportional(pool:number, contributed:Map<string,number>):Line[]{
  const sum=Array.from(contributed.values()).reduce((a,b)=>a+b,0);
  if(sum===0)return [];
  const total=BigInt(sum), money=BigInt(pool);
  const plan=Array.from(contributed.entries()).map(([memberId,contribution])=>{
    const n=BigInt(contribution)*money;
    return {memberId,contributed:contribution,amount:Number(n/total),remainder:n%total};
  }).sort((a,b)=>a.remainder===b.remainder?a.memberId.localeCompare(b.memberId):a.remainder>b.remainder?-1:1);
  let left=pool-plan.reduce((a,b)=>a+b.amount,0);
  for(const line of plan)if(left>0){line.amount++;left--;}
  return plan.map(({memberId,contributed,amount})=>({memberId,contributed,amount}));
}
async function getPlan(cycleId:string):Promise<Plan>{
  const result=(await db.execute({sql:`SELECT ${snapshotSql("c.id")} AS snapshot FROM stage_cycles c WHERE c.id=?`,args:[cycleId]})).rows[0];
  if(!result)throw Error("missing cycle");
  const snapshot=String(result.snapshot);
  const [cycle,contributions,loans,repayments,entries,adjustments,priorPayouts]=JSON.parse(snapshot) as [unknown[],Contribution[],Loan[],Repayment[],Entry[],Adjustment[],unknown[]];
  const blockers:string[]=[];
  if(await blockedDispute(cycleId))blockers.push("Resolve private cash evidence discrepancies before sharing out.");
  if(cycle[1]!=="active")blockers.push("Cycle is not active.");
  if(contributions.some(c=>["pending","disputed"].includes(c[3])))blockers.push("Resolve pending or disputed contributions.");
  if(loans.some(l=>!["repaid","rejected"].includes(l[4])))blockers.push("Resolve or fully repay every loan.");
  if(repayments.some(r=>["pending","disputed"].includes(r[3])))blockers.push("Resolve pending or disputed repayments.");
  if(adjustments.some(a=>a[4]==="pending"))blockers.push("Resolve pending ledger adjustments.");
  if(priorPayouts.length)blockers.push("Historical share-outs require independent reconciliation.");
  const expected=new Map<string,{member:string|null;type:string;amount:number}>();
  const shares=new Map<string,number>();
  let accruedFines=0,amount=0;
  function expect(id:string,member:string|null,type:string,value:number){expected.set(id,{member,type,amount:value});}
  for(const [id,member,value,status] of contributions)if(status==="confirmed"){
    expect(id,member,"contribution",value);shares.set(member,(shares.get(member)??0)+value);
  }
  for(const [id,member,value,total,status] of loans)if(status==="repaid"){
    expect(id,member,"loan_disbursement",-value);
    if(repayments.filter(r=>r[1]===id&&r[3]==="confirmed").reduce((sum,r)=>sum+r[2],0)!==total)blockers.push("A repaid loan has a balance discrepancy.");
  }
  for(const [id,loanId,value,status] of repayments)if(status==="confirmed"){
    const loan=loans.find(l=>l[0]===loanId);
    if(!loan){blockers.push("Repayment has no source loan.");continue;}
    expect(id,loan[1],"repayment",value);
  }
  for(const [id,member,type,value,status] of adjustments)if(status==="approved")expect(id,member,type,value);
  let journalMismatch=false;
  for(const [,member,type,value,related] of entries){
    const item=related?expected.get(related):undefined;
    if(item&&item.type===type&&item.member===member&&item.amount===value){
      expected.delete(related!);amount+=value;continue;
    }
    // Scheduled fines are unpaid assessments, not pot credits. Their
    // relationship to a specific loan must be intact to exclude them.
    if(type==="fine"&&related&&!related.startsWith("rslaadj_")&&value>0&&loans.some(l=>l[0]===related&&l[1]===member)){accruedFines+=value;continue;}
    // Upheld fine-dispute refunds record a negative fine entry referencing the
    // original fine transaction id; offset accruedFines instead of deadlocking closeout.
    if(type==="fine"&&related&&!related.startsWith("rslaadj_")&&value<0&&entries.some(([origId,origMember,origType,origValue])=>origId===related&&origMember===member&&origType==="fine"&&origValue>0)){accruedFines+=value;continue;}
    journalMismatch=true;
  }
  if(journalMismatch||expected.size)blockers.push("Historical journal references do not match the confirmed financial records. Reconcile them before sharing out.");
  if(!Number.isSafeInteger(amount)||amount<0||Array.from(shares.values()).some(v=>!Number.isSafeInteger(v)||v<=0))blockers.push("The verified balance or contribution total is invalid.");
  if(!shares.size&&amount>0)blockers.push("The fund has no confirmed contributors to distribute to.");
  if(!Number.isSafeInteger(Array.from(shares.values()).reduce((a,b)=>a+b,0)))blockers.push("Contribution totals exceed supported integer precision.");
  return {snapshot,blockers:[...new Set(blockers)],amount,accruedFines,lines:blockers.length?[]:proportional(amount,shares)};
}
const finalizeStatements=(closeoutId:string):DbStatement[]=>[
  {sql:`UPDATE stage_cycles SET status='closed',updated_at=datetime('now') WHERE id=(SELECT cycle_id FROM stage_finance_closeouts WHERE id=? AND status='approved')
    AND NOT EXISTS (SELECT 1 FROM stage_finance_closeout_lines WHERE closeout_id=? AND status NOT IN ('confirmed','zero'))`,args:[closeoutId,closeoutId]},
  {sql:`UPDATE stage_finance_closeouts SET status='closed',closed_at=datetime('now') WHERE id=? AND status='approved'
    AND EXISTS(SELECT 1 FROM stage_cycles WHERE id=stage_finance_closeouts.cycle_id AND status='closed')
    AND NOT EXISTS(SELECT 1 FROM stage_finance_closeout_lines WHERE closeout_id=? AND status NOT IN ('confirmed','zero'))`,args:[closeoutId,closeoutId]},
];

/** Only the existing rider stage router mounts these endpoints, inheriting its auth. */
export function registerStageCloseout(app:Hono){
  app.get("/stages/:stageId/finance/closeout",async c=>{
    const stageId=c.req.param("stageId"),user=c.get("user");
    if(!(await ready()))return c.json({available:false});
    const membership=await member(stageId,user.sub),isOfficer=!!(await officer(stageId,user.sub));
    const row=(await db.execute({sql:`SELECT o.id,o.cycle_id,o.status,o.proposer_id,o.approved_by,o.amount,o.accrued_fines,o.created_at,o.closed_at
      FROM stage_finance_closeouts o WHERE o.stage_id=? AND o.status<>'cancelled' AND (? OR EXISTS(SELECT 1 FROM stage_finance_closeout_lines l WHERE l.closeout_id=o.id AND l.member_id=?))
      ORDER BY o.created_at DESC LIMIT 1`,args:[stageId,membership?1:0,user.sub]})).rows[0];
    if(!membership&&!row)return c.json({error:"not_a_member"},403);
    const cycle=membership?(await db.execute({sql:"SELECT id FROM stage_cycles WHERE stage_id=? AND status='active' ORDER BY created_at DESC LIMIT 1",args:[stageId]})).rows[0]:null;
    const activeRow=row&&(!cycle||row.cycle_id===cycle.id)?row:null;
    const lines=activeRow?(await db.execute({sql:`SELECT l.*,u.name AS member_name FROM stage_finance_closeout_lines l JOIN users u ON u.id=l.member_id
      WHERE l.closeout_id=? AND (? OR l.member_id=?) ORDER BY l.member_id`,args:[activeRow.id,isOfficer?1:0,user.sub]})).rows:[];
    const plan=cycle&&!activeRow&&isOfficer?await getPlan(String(cycle.id)):null;
    return c.json({
      available:true,canManage:isOfficer,cycleId:cycle?.id??activeRow?.cycle_id??null,
      preview:plan?{blockers:plan.blockers,verifiedBalance:plan.amount,accruedFines:plan.accruedFines,payoutCount:plan.lines.length}:null,
      closeout:activeRow?{...activeRow,...(!membership?{amount:null,accrued_fines:null,proposer_id:null,approved_by:null}: {})}:null,lines,
    });
  });
  app.post("/stages/:stageId/finance/closeout",async c=>{
    const stageId=c.req.param("stageId"),user=c.get("user");
    if(!(await ready()))return c.json({error:"closeout_unavailable"},503);
    const own=await officer(stageId,user.sub);
    if(!own)return c.json({error:"forbidden"},403);
    const cycle=(await db.execute({sql:"SELECT id FROM stage_cycles WHERE stage_id=? AND status='active' ORDER BY created_at DESC LIMIT 1",args:[stageId]})).rows[0];
    if(!cycle)return c.json({error:"no_active_cycle"},409);
    const plan=await getPlan(String(cycle.id));
    if(plan.blockers.length)return c.json({error:"closeout_blocked",message:plan.blockers.join(" ")},409);
    const id=newId("rslaclose");
    const wrote=await batch({
      sql:`INSERT INTO stage_finance_closeouts(id,stage_id,cycle_id,proposer_id,proposer_role,proposer_joined_at,snapshot,amount,accrued_fines)
      SELECT ?,?,c.id,?,?,?, ?,?,? FROM stage_cycles c WHERE c.id=? AND c.status='active' AND ?=${snapshotSql("c.id")}
      AND NOT EXISTS(SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=c.id AND status IN ('proposed','approved','closed'))
      AND EXISTS(SELECT 1 FROM stage_members m WHERE m.stage_id=c.stage_id AND m.rider_id=? AND m.status='active' AND m.role=? AND m.joined_at=?)`,
      args:[id,stageId,user.sub,own.role,own.joined_at,plan.snapshot,plan.amount,plan.accruedFines,cycle.id,plan.snapshot,user.sub,own.role,own.joined_at],
    },...plan.lines.map(line=>({
      sql:"INSERT INTO stage_finance_closeout_lines(id,closeout_id,member_id,contributed,amount,status) VALUES(?,?,?,?,?,?)",
      args:[newId("rslaout"),id,line.memberId,line.contributed,line.amount,line.amount===0?"zero":"pending"],
    })));
    return wrote?c.json({id,status:"proposed"},201):c.json({error:"snapshot_changed",message:"Refresh the current balances and try again."},409);
  });
  app.post("/stages/:stageId/finance/closeout/:id/decision",async c=>{
    const stageId=c.req.param("stageId"),id=c.req.param("id"),user=c.get("user");
    if(!(await ready())||!(await officer(stageId,user.sub)))return c.json({error:"forbidden"},403);
    const body=await c.req.json<{approve?:boolean}>().catch(()=>({approve:undefined}));
    if(typeof body.approve!=="boolean")return c.json({error:"validation_error"},400);
    const row=(await db.execute({sql:"SELECT proposer_id,status FROM stage_finance_closeouts WHERE id=? AND stage_id=?",args:[id,stageId]})).rows[0];
    if(!row)return c.json({error:"not_found"},404);
    if(row.status!=="proposed")return c.json({ok:true,status:row.status});
    if(!body.approve){
      const rejected=await db.execute({sql:"UPDATE stage_finance_closeouts SET status='cancelled' WHERE id=? AND stage_id=? AND status='proposed'",args:[id,stageId]});
      return rejected.rowsAffected?c.json({ok:true,status:"cancelled"}):c.json({error:"snapshot_changed"},409);
    }
    if(row.proposer_id===user.sub)return c.json({error:"independent_approval_required",message:"Another elected officer must approve the same closeout snapshot."},403);
    const ok=await batch({
      sql:`UPDATE stage_finance_closeouts SET status='approved',approved_by=?,approved_at=datetime('now')
      WHERE id=? AND stage_id=? AND status='proposed' AND proposer_id<>? AND snapshot=${snapshotSql("stage_finance_closeouts.cycle_id")}
      AND EXISTS(SELECT 1 FROM stage_members m WHERE m.stage_id=stage_finance_closeouts.stage_id AND m.rider_id=stage_finance_closeouts.proposer_id AND m.status='active' AND m.role=stage_finance_closeouts.proposer_role AND m.joined_at=stage_finance_closeouts.proposer_joined_at)
      AND EXISTS(SELECT 1 FROM stage_members m WHERE m.stage_id=stage_finance_closeouts.stage_id AND m.rider_id=? AND m.status='active' AND m.role IN ${roles})`,
      args:[user.sub,id,stageId,user.sub,user.sub],
    },...finalizeStatements(id));
    return ok?c.json({ok:true,status:"approved"}):c.json({error:"snapshot_changed",message:"The financial snapshot or officer mandate changed. Cancel and regenerate the proposal."},409);
  });
  app.post("/stages/:stageId/finance/closeout/:id/lines/:lineId/handover",async c=>{
    const stageId=c.req.param("stageId"),id=c.req.param("id"),lineId=c.req.param("lineId"),user=c.get("user");
    if(!(await ready())||!(await officer(stageId,user.sub)))return c.json({error:"forbidden"},403);
    const changed=await db.execute({sql:`UPDATE stage_finance_closeout_lines SET status='handed_over',handover_by=?,handover_at=datetime('now')
      WHERE id=? AND closeout_id=? AND member_id<>? AND status='pending'
      AND EXISTS(SELECT 1 FROM stage_finance_closeouts o JOIN stage_members m ON m.stage_id=o.stage_id WHERE o.id=stage_finance_closeout_lines.closeout_id AND o.stage_id=? AND o.status='approved' AND m.rider_id=? AND m.status='active' AND m.role IN ${roles})`,
      args:[user.sub,lineId,id,user.sub,stageId,user.sub]});
    if(!changed.rowsAffected)return c.json({error:"handover_not_allowed",message:"Another current officer must attest the actual external handover."},409);
    return c.json({ok:true});
  });
  app.post("/stages/:stageId/finance/closeout/:id/lines/:lineId/receipt",async c=>{
    const stageId=c.req.param("stageId"),id=c.req.param("id"),lineId=c.req.param("lineId"),user=c.get("user");
    if(!(await ready()))return c.json({error:"closeout_unavailable"},503);
    const row=(await db.execute({sql:`SELECT l.status,l.member_id FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE l.id=? AND o.id=? AND o.stage_id=?`,args:[lineId,id,stageId]})).rows[0];
    if(!row||row.member_id!==user.sub)return c.json({error:"forbidden"},403);
    if(row.status==="confirmed"||row.status==="zero")return c.json({ok:true});
    const ok=await batch({
      sql:`UPDATE stage_finance_closeout_lines SET status='confirmed',receipt_at=datetime('now') WHERE id=? AND closeout_id=? AND member_id=? AND status='handed_over' AND handover_by<>member_id
        AND EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.id=stage_finance_closeout_lines.closeout_id AND o.stage_id=? AND o.status='approved')`,args:[lineId,id,user.sub,stageId],
    },{
      sql:`INSERT INTO stage_transactions(id,stage_id,cycle_id,member_id,type,amount,narrative,related_id)
        SELECT ?,o.stage_id,o.cycle_id,l.member_id,'share_out',-l.amount,'External share-out receipt acknowledged',l.id FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE l.id=?`,args:[newId("stxn"),lineId],
    },{
      sql:`INSERT INTO stage_share_outs(id,cycle_id,member_id,amount)
        SELECT ?,o.cycle_id,l.member_id,l.amount FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE l.id=?`,args:[newId("ssout"),lineId],
    },...finalizeStatements(id));
    if(!ok){const existing=(await db.execute({sql:"SELECT status FROM stage_finance_closeout_lines WHERE id=? AND member_id=?",args:[lineId,user.sub]})).rows[0];if(existing?.status==="confirmed")return c.json({ok:true});return c.json({error:"receipt_not_ready",message:"An independent officer must first record actual handover."},409);}
    return c.json({ok:true});
  });
}
