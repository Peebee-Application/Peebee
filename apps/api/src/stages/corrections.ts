import {z} from "zod";
import type {Hono} from "hono";
import {db,executeBatch,requireChangedRow,type DbStatement} from "../db/client.js";
import {tablesExist} from "../lib/schema.js";
import {getPlatformEnvironment,getSetting} from "../lib/settings.js";
import {isDemoUserId} from "../practice/people.js";
import {inPractice} from "../db/practice-context.js";
import {newId} from "../lib/ids.js";

/**
 * Rider RSLA corrections (migration 0295). Rider RSLA is non-custodial:
 * nothing here touches wallets, providers or Peebee payments. Fines are
 * disputed against a single journal row, never edited; an upheld dispute
 * appends a compensating negative fine row. Payout recovery and reversal are
 * recorded external handovers with independent confirmation.
 */
const roles="('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
export const fineDisputesReady=()=>tablesExist(["stage_fine_disputes","stage_fine_dispute_reviews","stage_fine_dispute_outcomes","stage_fine_refunds"]);
export const payoutExceptionsReady=()=>tablesExist(["stage_payout_exceptions","stage_payout_exception_votes"]);
type Row=Record<string,unknown>;
const rows=async(sql:string,args:unknown[]=[])=>(await db.execute({sql,args:args as never[]})).rows as Row[];
const first=async(sql:string,args:unknown[]=[])=>(await rows(sql,args))[0];
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
const atomic=async(...writes:DbStatement[])=>{try{await executeBatch(writes);return true;}catch(e){if(/JSON path|abort_atomic_write|UNIQUE constraint|stage_dispute_blocked|stage_closeout_frozen|stage_correction_immutable|stage_payout_exception_cap|CHECK constraint/.test(String(e)))return false;throw e;}};
const evidence=z.string().trim().regex(/^[A-Za-z0-9_-]{4,80}$/);
const amountSchema=z.number().int().positive().max(100_000_000);

/** Sandbox: Practice stages only. Live: needs the Admin unlock (default OFF). */
async function scope(stage:string,user:string){
  if(inPractice())return false;
  const env=await getPlatformEnvironment();
  if(env==="sandbox")return stage.startsWith("prac_")&&isDemoUserId(user);
  return (await getSetting("vsla_corrections_live_enabled"))==="1"&&!stage.startsWith("prac_")&&!isDemoUserId(user);
}
const settingGate=`(EXISTS(SELECT 1 FROM settings WHERE key='platform_environment' AND value='sandbox') OR EXISTS(SELECT 1 FROM settings WHERE key='vsla_corrections_live_enabled' AND value='1'))`;
const officer=(stage:string,user:string)=>first(`SELECT m.role,m.joined_at FROM stage_members m JOIN riders r ON r.user_id=m.rider_id JOIN users u ON u.id=m.rider_id WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND r.verified=1 AND u.status='active'`,[stage,user]);
const noCloseout=(cycle:string)=>`NOT EXISTS(SELECT 1 FROM stage_finance_closeouts o WHERE o.cycle_id=${cycle} AND o.status IN ('approved','closed'))`;

// ---------------------------------------------------------------- fine disputes
const fineEligible=(r:string)=>`EXISTS(SELECT 1 FROM stage_members m JOIN riders rd ON rd.user_id=m.rider_id JOIN users u ON u.id=m.rider_id WHERE m.stage_id=d.stage_id AND m.rider_id=${r}.reviewer_id AND m.status='active' AND m.role=${r}.reviewer_role AND m.joined_at=${r}.joined_at AND m.role IN ${roles} AND rd.verified=1 AND u.status='active' AND m.rider_id<>d.owner_id AND (d.assessor_id IS NULL OR m.rider_id<>d.assessor_id))`;
const openFineSchema=z.object({fineId:z.string().min(1).max(128),uuid:z.string().uuid(),reason:z.enum(["not_applicable","wrong_amount","duplicate","already_paid","other"]),reference:evidence});
const fineReviewSchema=z.discriminatedUnion("decision",[
  z.object({decision:z.literal("reject"),reference:evidence}),
  z.object({decision:z.literal("refund"),refundAmount:amountSchema,settlement:z.enum(["waive_unpaid","cash_refund"]),reference:evidence}),
]);

// ------------------------------------------------------------ payout exceptions
const exceptionEligible=(m:string)=>`${m}.stage_id=e.stage_id AND ${m}.status='active' AND ${m}.role IN ${roles} AND ${m}.rider_id NOT IN (e.member_id,e.proposer_id) AND (e.handover_by IS NULL OR ${m}.rider_id<>e.handover_by) AND EXISTS(SELECT 1 FROM riders rd JOIN users u ON u.id=rd.user_id WHERE rd.user_id=${m}.rider_id AND rd.verified=1 AND u.status='active')`;
const proposeSchema=z.object({lineId:z.string().min(1).max(128),kind:z.enum(["overpayment_recovery","erroneous_payout_reversal"]),amount:amountSchema,uuid:z.string().uuid(),reason:z.string().trim().min(8).max(240),reference:evidence});
const voteSchema=z.object({decision:z.enum(["approve","reject"]),reference:evidence});

export function registerStageCorrections(app:Hono){
 // ---- fine disputes
 app.get("/stages/:id/finance/fine-disputes",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;
  if(!await scope(stage,user)||!await fineDisputesReady())return c.json({available:false,fines:[],cases:[]});
  const own=await officer(stage,user);
  const fines=await rows(`SELECT t.id,t.cycle_id,t.amount,t.narrative,t.created_at FROM stage_transactions t JOIN stage_cycles cy ON cy.id=t.cycle_id
   WHERE t.stage_id=? AND t.member_id=? AND t.type='fine' AND t.amount>0 AND cy.status='active' AND ${noCloseout("t.cycle_id")}
   AND NOT EXISTS(SELECT 1 FROM stage_fine_disputes d WHERE d.fine_txn_id=t.id) ORDER BY t.created_at DESC LIMIT 100`,[stage,user]);
  const cases=await rows(`SELECT d.id,d.fine_txn_id,d.cycle_id,d.fine_amount,d.reason,d.opened_at,d.owner_id,COALESCE(o.decision,'open') state,o.refund_amount,o.settlement,o.resolved_at,
    rf.status refund_status,rf.amount refund_amount_due,
    (SELECT COUNT(*) FROM stage_fine_dispute_reviews v WHERE v.dispute_id=d.id) review_count,
    EXISTS(SELECT 1 FROM stage_fine_dispute_reviews v WHERE v.dispute_id=d.id AND v.reviewer_id=?) reviewed_by_me
    FROM stage_fine_disputes d LEFT JOIN stage_fine_dispute_outcomes o ON o.dispute_id=d.id LEFT JOIN stage_fine_refunds rf ON rf.dispute_id=d.id
    WHERE d.stage_id=? AND (d.owner_id=? OR ?) ORDER BY d.opened_at DESC LIMIT 100`,[user,stage,user,own?1:0]);
  return c.json({available:true,fines,cases:cases.map(x=>({...x,can_review:!!own&&x.owner_id!==user&&x.state==="open"&&!Number(x.reviewed_by_me),is_owner:x.owner_id===user,owner_id:own?x.owner_id:undefined}))});
 });
 app.post("/stages/:id/finance/fine-disputes",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;
  if(!await scope(stage,user)||!await fineDisputesReady())return c.json({error:"fine_dispute_unavailable"},403);
  const p=openFineSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_dispute"},400);const v=p.data;
  const replay=await first("SELECT * FROM stage_fine_disputes WHERE owner_id=? AND client_uuid=?",[user,v.uuid]);
  if(replay)return replay.stage_id===stage&&replay.fine_txn_id===v.fineId&&replay.reason===v.reason&&replay.evidence_reference===v.reference?c.json({id:replay.id,replay:true}):c.json({error:"dispute_id_conflict"},409);
  const id=newId("rslafinedispute");
  const ok=await atomic(st(`INSERT INTO stage_fine_disputes(id,stage_id,cycle_id,fine_txn_id,owner_id,fine_amount,assessor_id,reason,evidence_reference,client_uuid)
    SELECT ?,t.stage_id,t.cycle_id,t.id,t.member_id,t.amount,(SELECT a.proposer_id FROM stage_finance_adjustments a WHERE a.id=t.related_id AND a.type='fine'),?,?,?
    FROM stage_transactions t JOIN stage_cycles cy ON cy.id=t.cycle_id
    WHERE t.id=? AND t.stage_id=? AND t.member_id=? AND t.type='fine' AND t.amount>0 AND cy.status='active' AND ${noCloseout("t.cycle_id")} AND ${settingGate}`,id,v.reason,v.reference,v.uuid,v.fineId,stage,user),requireChangedRow);
  if(ok)return c.json({id,replay:false});
  const winner=await first("SELECT * FROM stage_fine_disputes WHERE owner_id=? AND client_uuid=?",[user,v.uuid]);
  return winner&&winner.fine_txn_id===v.fineId?c.json({id:winner.id,replay:true}):c.json({error:"fine_not_eligible",message:"Only your own fine in an active cycle before an approved share-out can be disputed, once."},409);
 });
 app.post("/stages/:id/finance/fine-disputes/:caseId/review",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await fineDisputesReady())return c.json({error:"fine_dispute_unavailable"},403);
  const p=fineReviewSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_review"},400);const v=p.data;
  if(!await officer(stage,user))return c.json({error:"forbidden"},403);
  const d=await first("SELECT * FROM stage_fine_disputes WHERE id=? AND stage_id=?",[id,stage]);if(!d)return c.json({error:"not_found"},404);
  if(d.owner_id===user||(d.assessor_id&&d.assessor_id===user))return c.json({error:"independent_review_required",message:"The fined member and the officer who proposed the fine cannot review it."},403);
  const done=await first("SELECT decision FROM stage_fine_dispute_outcomes WHERE dispute_id=?",[id]);if(done)return c.json({state:done.decision});
  const refund=v.decision==="refund"?v.refundAmount:0,settlement=v.decision==="refund"?v.settlement:"none";
  if(v.decision==="refund"&&refund>Number(d.fine_amount))return c.json({error:"refund_exceeds_fine"},400);
  const prior=await first("SELECT * FROM stage_fine_dispute_reviews WHERE dispute_id=? AND reviewer_id=?",[id,user]);
  if(prior&&(prior.decision!==v.decision||Number(prior.refund_amount)!==refund||prior.settlement!==settlement||prior.evidence_reference!==v.reference))return c.json({error:"review_already_recorded"},409);
  const writes:DbStatement[]=[];
  if(!prior)writes.push(st(`INSERT INTO stage_fine_dispute_reviews(id,dispute_id,reviewer_id,reviewer_role,joined_at,decision,refund_amount,settlement,evidence_reference)
    SELECT ?,d.id,m.rider_id,m.role,m.joined_at,?,?,?,? FROM stage_fine_disputes d JOIN stage_members m ON m.stage_id=d.stage_id JOIN riders rd ON rd.user_id=m.rider_id JOIN users u ON u.id=m.rider_id
    WHERE d.id=? AND d.stage_id=? AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND rd.verified=1 AND u.status='active' AND m.rider_id<>d.owner_id AND (d.assessor_id IS NULL OR m.rider_id<>d.assessor_id)
    AND NOT EXISTS(SELECT 1 FROM stage_fine_dispute_outcomes o WHERE o.dispute_id=d.id)`,newId("rslafinereview"),v.decision,refund,settlement,v.reference,id,stage,user),requireChangedRow);
  // Resolve only when two currently eligible, different officers agree exactly.
  writes.push(
   st(`INSERT INTO stage_fine_dispute_outcomes(dispute_id,decision,refund_amount,settlement,reviewer_a,reviewer_b,reversal_txn_id)
    SELECT d.id,a.decision,a.refund_amount,a.settlement,a.id,b.id,CASE WHEN a.decision='refund' THEN 'stxn_fr_'||d.id END
    FROM stage_fine_disputes d JOIN stage_fine_dispute_reviews a ON a.dispute_id=d.id
    JOIN stage_fine_dispute_reviews b ON b.dispute_id=d.id AND b.id>a.id AND b.reviewer_id<>a.reviewer_id AND b.decision=a.decision AND b.refund_amount=a.refund_amount AND b.settlement=a.settlement
    WHERE d.id=? AND NOT EXISTS(SELECT 1 FROM stage_fine_dispute_outcomes x WHERE x.dispute_id=d.id) AND ${fineEligible("a")} AND ${fineEligible("b")} AND (a.decision='reject' OR a.refund_amount<=d.fine_amount) LIMIT 1`,id),
   st(`INSERT INTO stage_transactions(id,stage_id,cycle_id,member_id,type,amount,narrative,related_id)
    SELECT o.reversal_txn_id,d.stage_id,d.cycle_id,d.owner_id,'fine',-o.refund_amount,'Compensating reversal of fine '||d.fine_txn_id||' (independently reviewed dispute)',d.fine_txn_id
    FROM stage_fine_dispute_outcomes o JOIN stage_fine_disputes d ON d.id=o.dispute_id WHERE o.dispute_id=? AND o.decision='refund' AND NOT EXISTS(SELECT 1 FROM stage_transactions t WHERE t.id=o.reversal_txn_id)`,id),
   st(`INSERT OR IGNORE INTO stage_fine_refunds(dispute_id,stage_id,cycle_id,member_id,amount)
    SELECT d.id,d.stage_id,d.cycle_id,d.owner_id,o.refund_amount FROM stage_fine_dispute_outcomes o JOIN stage_fine_disputes d ON d.id=o.dispute_id WHERE o.dispute_id=? AND o.settlement='cash_refund'`,id));
  if(!await atomic(...writes))return c.json({error:"review_changed",message:"The case, the cycle or your officer eligibility changed."},409);
  const out=await first("SELECT decision FROM stage_fine_dispute_outcomes WHERE dispute_id=?",[id]);
  return c.json(out?{state:out.decision}:{state:"open"});
 });
 app.post("/stages/:id/finance/fine-disputes/:caseId/refund/handover",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await fineDisputesReady())return c.json({error:"fine_dispute_unavailable"},403);
  const own=await officer(stage,user);if(!own)return c.json({error:"forbidden"},403);
  const ok=await atomic(st(`UPDATE stage_fine_refunds SET status='handed_over',handover_by=?,handover_role=?,handover_at=datetime('now') WHERE dispute_id=? AND stage_id=? AND status='pending' AND member_id<>?`,user,own.role,id,stage,user),requireChangedRow);
  return ok?c.json({status:"handed_over"}):c.json({error:"refund_not_pending"},409);
 });
 app.post("/stages/:id/finance/fine-disputes/:caseId/refund/receipt",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await fineDisputesReady())return c.json({error:"fine_dispute_unavailable"},403);
  const ok=await atomic(st(`UPDATE stage_fine_refunds SET status='confirmed',receipt_at=datetime('now') WHERE dispute_id=? AND stage_id=? AND member_id=? AND status='handed_over'`,id,stage,user),requireChangedRow);
  return ok?c.json({status:"confirmed"}):c.json({error:"refund_not_handed_over"},409);
 });

 // ---- exceptional payout recovery / reversal
 app.get("/stages/:id/finance/payout-exceptions",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;
  if(!await scope(stage,user)||!await payoutExceptionsReady())return c.json({available:false,lines:[],cases:[]});
  const own=await officer(stage,user);
  const lines=own?await rows(`SELECT l.id line_id,l.closeout_id,l.amount,l.status,o.cycle_id,l.receipt_at,l.amount-COALESCE((SELECT SUM(e.amount) FROM stage_payout_exceptions e WHERE e.line_id=l.id AND e.status NOT IN ('rejected','disputed')),0) available
    FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE o.stage_id=? AND l.status='confirmed' AND l.amount>0 AND l.member_id<>? LIMIT 200`,[stage,user]):[];
  const cases=await rows(`SELECT e.id,e.line_id,e.kind,e.amount,e.reason,e.status,e.created_at,e.decided_at,e.recipient_response_at,e.settled_at,(e.member_id=?) is_recipient,(e.proposer_id=?) is_proposer,
    (SELECT COUNT(*) FROM stage_payout_exception_votes v WHERE v.exception_id=e.id AND v.decision='approve') approvals,
    (SELECT COUNT(*) FROM stage_payout_exception_votes v WHERE v.exception_id=e.id AND v.decision='reject') rejections,
    EXISTS(SELECT 1 FROM stage_payout_exception_votes v WHERE v.exception_id=e.id AND v.reviewer_id=?) voted_by_me,
    EXISTS(SELECT 1 FROM stage_members m WHERE m.rider_id=? AND ${exceptionEligible("m")}) can_decide
    FROM stage_payout_exceptions e WHERE e.stage_id=? AND (e.member_id=? OR ?) ORDER BY e.created_at DESC LIMIT 100`,[user,user,user,user,stage,user,own?1:0]);
  return c.json({available:true,lines,cases:cases.map(x=>({...x,is_recipient:!!Number(x.is_recipient),is_proposer:!!Number(x.is_proposer),can_decide:!!own&&!!Number(x.can_decide)&&x.status==="proposed"&&!Number(x.voted_by_me),can_settle:!!own&&x.status==="acknowledged"&&!Number(x.is_recipient)&&!Number(x.is_proposer)}))});
 });
 app.post("/stages/:id/finance/payout-exceptions",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub;
  if(!await scope(stage,user)||!await payoutExceptionsReady())return c.json({error:"payout_exception_unavailable"},403);
  const own=await officer(stage,user);if(!own)return c.json({error:"forbidden"},403);
  const p=proposeSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_exception"},400);const v=p.data;
  const replay=await first("SELECT * FROM stage_payout_exceptions WHERE proposer_id=? AND client_uuid=?",[user,v.uuid]);
  if(replay)return replay.line_id===v.lineId&&replay.kind===v.kind&&Number(replay.amount)===v.amount&&replay.evidence_reference===v.reference?c.json({id:replay.id,replay:true}):c.json({error:"exception_id_conflict"},409);
  const id=newId("rslapayexc");
  const ok=await atomic(st(`INSERT INTO stage_payout_exceptions(id,stage_id,cycle_id,closeout_id,line_id,member_id,kind,amount,reason,evidence_reference,proposer_id,proposer_role,proposer_joined_at,handover_by,client_uuid)
    SELECT ?,o.stage_id,o.cycle_id,o.id,l.id,l.member_id,?,?,?,?,?,?,?,l.handover_by,? FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id
    WHERE l.id=? AND o.stage_id=? AND l.status='confirmed' AND l.member_id<>? AND ${settingGate}`,id,v.kind,v.amount,v.reason,v.reference,user,own.role,own.joined_at,v.uuid,v.lineId,stage,user),requireChangedRow);
  return ok?c.json({id,replay:false}):c.json({error:"exception_not_allowed",message:"The payout must be confirmed, not your own, and the total recovery cannot exceed it."},409);
 });
 app.post("/stages/:id/finance/payout-exceptions/:caseId/vote",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await payoutExceptionsReady())return c.json({error:"payout_exception_unavailable"},403);
  const p=voteSchema.safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_vote"},400);
  if(!await officer(stage,user))return c.json({error:"forbidden"},403);
  const prior=await first("SELECT decision,evidence_reference FROM stage_payout_exception_votes WHERE exception_id=? AND reviewer_id=?",[id,user]);
  if(prior&&(prior.decision!==p.data.decision||prior.evidence_reference!==p.data.reference))return c.json({error:"vote_already_recorded"},409);
  const count=(decision:string)=>`(SELECT COUNT(DISTINCT v.reviewer_id) FROM stage_payout_exception_votes v JOIN stage_members m ON m.rider_id=v.reviewer_id AND m.role=v.reviewer_role AND m.joined_at=v.joined_at WHERE v.exception_id=e.id AND v.decision='${decision}' AND ${exceptionEligible("m")})>=2`;
  const writes:DbStatement[]=[];
  if(!prior)writes.push(st(`INSERT INTO stage_payout_exception_votes(id,exception_id,reviewer_id,reviewer_role,joined_at,decision,evidence_reference)
    SELECT ?,e.id,m.rider_id,m.role,m.joined_at,?,? FROM stage_payout_exceptions e JOIN stage_members m ON m.stage_id=e.stage_id WHERE e.id=? AND e.stage_id=? AND e.status='proposed' AND m.rider_id=? AND ${exceptionEligible("m")}`,newId("rslapayvote"),p.data.decision,p.data.reference,id,stage,user),requireChangedRow);
  writes.push(
   st(`UPDATE stage_payout_exceptions SET status='approved',decided_at=datetime('now') WHERE id=? AND stage_id=? AND status='proposed' AND EXISTS(SELECT 1 FROM stage_payout_exceptions e WHERE e.id=stage_payout_exceptions.id AND ${count("approve")})`,id,stage),
   st(`UPDATE stage_payout_exceptions SET status='rejected',decided_at=datetime('now') WHERE id=? AND stage_id=? AND status='proposed' AND EXISTS(SELECT 1 FROM stage_payout_exceptions e WHERE e.id=stage_payout_exceptions.id AND ${count("reject")})`,id,stage));
  if(!await atomic(...writes))return c.json({error:"independent_review_required",message:"An independent current officer (not the recipient, proposer or original handover officer) must vote on an open case."},403);
  const now=await first("SELECT status FROM stage_payout_exceptions WHERE id=?",[id]);
  return c.json({state:now?.status??"proposed"});
 });
 app.post("/stages/:id/finance/payout-exceptions/:caseId/respond",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await payoutExceptionsReady())return c.json({error:"payout_exception_unavailable"},403);
  const p=z.object({response:z.enum(["acknowledge","dispute"])}).safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_response"},400);
  const next=p.data.response==="acknowledge"?"acknowledged":"disputed";
  const ok=await atomic(st(`UPDATE stage_payout_exceptions SET status=?,recipient_response_at=datetime('now') WHERE id=? AND stage_id=? AND member_id=? AND status='approved'`,next,id,stage,user),requireChangedRow);
  return ok?c.json({status:next}):c.json({error:"not_awaiting_response"},409);
 });
 app.post("/stages/:id/finance/payout-exceptions/:caseId/settle",async c=>{
  const stage=c.req.param("id"),user=c.get("user").sub,id=c.req.param("caseId");
  if(!await scope(stage,user)||!await payoutExceptionsReady())return c.json({error:"payout_exception_unavailable"},403);
  if(!await officer(stage,user))return c.json({error:"forbidden"},403);
  const ok=await atomic(st(`UPDATE stage_payout_exceptions SET status='settled',settled_by=?,settled_at=datetime('now') WHERE id=? AND stage_id=? AND status='acknowledged' AND member_id<>? AND proposer_id<>?`,user,id,stage,user,user),requireChangedRow);
  return ok?c.json({status:"settled"}):c.json({error:"settlement_not_allowed",message:"A third officer, not the recipient or proposer, confirms the external return."},409);
 });
}
