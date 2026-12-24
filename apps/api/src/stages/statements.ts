import type {Hono} from "hono";
import {db} from "../db/client.js";
import {tablesExist} from "../lib/schema.js";

/**
 * Portable Rider RSLA statements. A member's statement is a personal financial
 * right: it is available for any stage the rider has records in, including
 * after leaving. It contains no phone numbers and no other member's data. The
 * statement carries a SHA-256 over its canonical entries so a copy can be
 * re-verified independently of the app. Read-only; no migration required.
 */
type Row=Record<string,unknown>;
const rows=async(sql:string,args:unknown[]=[])=>(await db.execute({sql,args:args as never[]})).rows as Row[];
const roles="('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
export type StatementEntry={section:string;id:string;cycleId:string|null;date:string;amount:number;status:string;detail:string};
const e=(section:string,r:Row,date:unknown,amount:unknown,status:unknown,detail:string):StatementEntry=>({section,id:String(r.id),cycleId:r.cycle_id?String(r.cycle_id):null,date:String(date??""),amount:Number(amount??0),status:String(status??""),detail});

export async function sha256Hex(text:string){
  const bytes=new TextEncoder().encode(text);
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
/** Neutralise spreadsheet formula injection and quoting for CSV cells. */
export function csvCell(v:unknown){
  let s=String(v??"");
  if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return /[",\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;
}
export const toCsv=(header:string[],lines:unknown[][])=>[header,...lines].map(l=>l.map(csvCell).join(",")).join("\r\n")+"\r\n";

export async function memberStatement(stage:string,user:string){
  const entries:StatementEntry[]=[];
  for(const r of await rows("SELECT id,cycle_id,amount,method,status,created_at FROM stage_contributions WHERE stage_id=? AND member_id=?",[stage,user]))entries.push(e("contribution",r,r.created_at,r.amount,r.status,`method:${r.method}`));
  for(const r of await rows("SELECT id,cycle_id,amount,total_repayment,status,requested_at FROM stage_loans WHERE stage_id=? AND member_id=?",[stage,user]))entries.push(e("loan",r,r.requested_at,r.amount,r.status,`total_repayment:${r.total_repayment}`));
  for(const r of await rows("SELECT r.id,l.cycle_id,r.amount,r.method,r.status,r.created_at FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id WHERE l.stage_id=? AND l.member_id=?",[stage,user]))entries.push(e("repayment",r,r.created_at,r.amount,r.status,`method:${r.method}`));
  for(const r of await rows("SELECT id,cycle_id,type,amount,related_id,created_at FROM stage_transactions WHERE stage_id=? AND member_id=? AND type IN ('fine','share_out')",[stage,user]))entries.push(e(r.type==="fine"?(Number(r.amount)<0?"fine_reversal":"fine"):"share_out",r,r.created_at,r.amount,"journal",r.related_id?`related:${r.related_id}`:""));
  if(await tablesExist(["stage_finance_closeouts","stage_finance_closeout_lines"]))
    for(const r of await rows("SELECT l.id,o.cycle_id,l.amount,l.status,COALESCE(l.receipt_at,l.handover_at,o.created_at) d FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE o.stage_id=? AND l.member_id=?",[stage,user]))entries.push(e("closeout_payout",r,r.d,r.amount,r.status,""));
  if(await tablesExist(["stage_fine_disputes","stage_fine_dispute_outcomes","stage_fine_refunds"]))
    for(const r of await rows("SELECT d.id,d.cycle_id,d.fine_amount,d.reason,d.opened_at,COALESCE(o.decision,'open') state,COALESCE(rf.status,'none') refund FROM stage_fine_disputes d LEFT JOIN stage_fine_dispute_outcomes o ON o.dispute_id=d.id LEFT JOIN stage_fine_refunds rf ON rf.dispute_id=d.id WHERE d.stage_id=? AND d.owner_id=?",[stage,user]))entries.push(e("fine_dispute",r,r.opened_at,r.fine_amount,r.state,`reason:${r.reason};refund:${r.refund}`));
  if(await tablesExist(["stage_payout_exceptions"]))
    for(const r of await rows("SELECT id,cycle_id,kind,amount,status,created_at FROM stage_payout_exceptions WHERE stage_id=? AND member_id=?",[stage,user]))entries.push(e("payout_exception",r,r.created_at,r.amount,r.status,`kind:${r.kind}`));
  entries.sort((a,b)=>a.date.localeCompare(b.date)||a.section.localeCompare(b.section)||a.id.localeCompare(b.id));
  const sum=(pred:(x:StatementEntry)=>boolean)=>entries.filter(pred).reduce((t,x)=>t+x.amount,0);
  const totals={
    confirmedContributions:sum(x=>x.section==="contribution"&&x.status==="confirmed"),
    confirmedRepayments:sum(x=>x.section==="repayment"&&x.status==="confirmed"),
    loansDisbursedOrRepaid:sum(x=>x.section==="loan"&&["disbursed","repaid","defaulted"].includes(x.status)),
    netFines:sum(x=>x.section==="fine"||x.section==="fine_reversal"),
    confirmedPayouts:sum(x=>x.section==="closeout_payout"&&x.status==="confirmed"),
    settledPayoutRecoveries:sum(x=>x.section==="payout_exception"&&x.status==="settled"),
  };
  const sha256=await sha256Hex(JSON.stringify(entries));
  return {stageId:stage,entries,totals,sha256,statementId:`RSLA-${sha256.slice(0,12).toUpperCase()}`,hashInput:"JSON.stringify(entries) in the order and key order returned"};
}

export async function stageStatement(stage:string){
  const cycles=await rows("SELECT id,start_date,end_date,status FROM stage_cycles WHERE stage_id=? ORDER BY start_date",[stage]);
  const out=[];
  const optional=await tablesExist(["stage_fine_disputes","stage_fine_dispute_outcomes","stage_fine_refunds","stage_payout_exceptions"]);
  for(const c of cycles){
    const one=async(sql:string,...a:unknown[])=>Number((await rows(sql,a))[0]?.v??0);
    out.push({
      cycleId:c.id,status:c.status,start:c.start_date,end:c.end_date,
      confirmedContributions:await one("SELECT COALESCE(SUM(amount),0) v FROM stage_contributions WHERE cycle_id=? AND status='confirmed'",c.id),
      loansDisbursed:await one("SELECT COALESCE(SUM(amount),0) v FROM stage_loans WHERE cycle_id=? AND status IN ('disbursed','repaid','defaulted')",c.id),
      confirmedRepayments:await one("SELECT COALESCE(SUM(r.amount),0) v FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id WHERE l.cycle_id=? AND r.status='confirmed'",c.id),
      netFines:await one("SELECT COALESCE(SUM(amount),0) v FROM stage_transactions WHERE cycle_id=? AND type='fine'",c.id),
      confirmedPayouts:await one("SELECT COALESCE(SUM(l.amount),0) v FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts o ON o.id=l.closeout_id WHERE o.cycle_id=? AND l.status='confirmed'",c.id),
      openFineDisputes:optional?await one("SELECT COUNT(*) v FROM stage_fine_disputes d WHERE d.cycle_id=? AND NOT EXISTS(SELECT 1 FROM stage_fine_dispute_outcomes o WHERE o.dispute_id=d.id)",c.id):0,
      unconfirmedFineRefunds:optional?await one("SELECT COUNT(*) v FROM stage_fine_refunds WHERE cycle_id=? AND status<>'confirmed'",c.id):0,
      settledPayoutRecoveries:optional?await one("SELECT COALESCE(SUM(amount),0) v FROM stage_payout_exceptions WHERE cycle_id=? AND status='settled'",c.id):0,
      openPayoutExceptions:optional?await one("SELECT COUNT(*) v FROM stage_payout_exceptions WHERE cycle_id=? AND status IN ('proposed','approved','acknowledged')",c.id):0,
    });
  }
  const sha256=await sha256Hex(JSON.stringify(out));
  return {stageId:stage,cycles:out,sha256,statementId:`RSLA-STAGE-${sha256.slice(0,12).toUpperCase()}`};
}

export function registerStageStatements(app:Hono){
  app.get("/stages/:id/statement",async c=>{
    const stage=c.req.param("id"),user=c.get("user").sub;
    const s=await memberStatement(stage,user);
    if(!s.entries.length)return c.json({error:"no_records",message:"You have no records in this stage."},404);
    if(c.req.query("format")==="csv"){
      const body=toCsv(["statement_id","section","record_id","cycle_id","date","amount","status","detail"],s.entries.map(x=>[s.statementId,x.section,x.id,x.cycleId,x.date,x.amount,x.status,x.detail]));
      return new Response(body,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":`attachment; filename="${s.statementId}.csv"`,"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store","X-Statement-Sha256":s.sha256}});
    }
    c.header("Cache-Control","private, no-store");
    return c.json(s);
  });
  app.get("/stages/:id/statement/stage",async c=>{
    const stage=c.req.param("id"),user=c.get("user").sub;
    const o=(await rows(`SELECT 1 x FROM stage_members m JOIN riders r ON r.user_id=m.rider_id JOIN users u ON u.id=m.rider_id WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND m.role IN ${roles} AND r.verified=1 AND u.status='active'`,[stage,user]))[0];
    if(!o)return c.json({error:"forbidden"},403);
    const s=await stageStatement(stage);
    if(c.req.query("format")==="csv"){
      const keys=["cycleId","status","start","end","confirmedContributions","loansDisbursed","confirmedRepayments","netFines","confirmedPayouts","openFineDisputes","unconfirmedFineRefunds","settledPayoutRecoveries","openPayoutExceptions"] as const;
      const body=toCsv(["statement_id",...keys],s.cycles.map(x=>[s.statementId,...keys.map(k=>(x as Record<string,unknown>)[k])]));
      return new Response(body,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":`attachment; filename="${s.statementId}.csv"`,"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store","X-Statement-Sha256":s.sha256}});
    }
    c.header("Cache-Control","private, no-store");
    return c.json(s);
  });
}
