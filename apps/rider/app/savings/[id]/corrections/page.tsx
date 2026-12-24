"use client";
import {useCallback,useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {api,errorMessage} from "../../../../lib/api";
import {useAuth} from "../../../../lib/auth-context";
import {formatUgx} from "../../../../lib/order-display";

type Fines=Awaited<ReturnType<typeof api.getStageFineDisputes>>;
type Payouts=Awaited<ReturnType<typeof api.getStagePayoutExceptions>>;
type Reason="not_applicable"|"wrong_amount"|"duplicate"|"already_paid"|"other";
const reasons:Record<Reason,string>={not_applicable:"Fine does not apply",wrong_amount:"Wrong amount",duplicate:"Duplicate fine",already_paid:"Already settled",other:"Other"};
const ref=/^[A-Za-z0-9_-]{4,80}$/;
const csvEscape=(v:unknown)=>{let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;};

export default function Corrections(){
 const {id}=useParams<{id:string}>(),{user}=useAuth();
 const [fines,setFines]=useState<Fines|null>(null),[payouts,setPayouts]=useState<Payouts|null>(null);
 const [fineId,setFineId]=useState(""),[reason,setReason]=useState<Reason>("wrong_amount"),[reference,setReference]=useState("");
 const [evid,setEvid]=useState(""),[refund,setRefund]=useState(""),[settlement,setSettlement]=useState<"waive_unpaid"|"cash_refund">("waive_unpaid");
 const [lineId,setLineId]=useState(""),[kind,setKind]=useState<"overpayment_recovery"|"erroneous_payout_reversal">("overpayment_recovery"),[amount,setAmount]=useState(""),[why,setWhy]=useState("");
 const [draft,setDraft]=useState<{key:string;uuid:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const load=useCallback(async()=>{try{const [f,p]=await Promise.all([api.getStageFineDisputes(id),api.getStagePayoutExceptions(id)]);setFines(f);setPayouts(p);}catch(e){setError(errorMessage(e));}},[id]);
 useEffect(()=>{void load();},[load,user?.id]);
 const uuidFor=(key:string)=>{const u=draft?.key===key?draft.uuid:crypto.randomUUID();setDraft({key,uuid:u});return u;};
 async function run(action:()=>Promise<unknown>,done:string){
  if(!navigator.onLine){setError("You are offline. Corrections need a connection so officers see the same record.");return;}
  setBusy(true);setError("");setStatus("");
  try{await action();setStatus(done);setDraft(null);await load();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 }
 async function downloadStatement(){
  await run(async()=>{
   const s=await api.getStageStatement(id);
   const head=["statement_id","section","record_id","cycle_id","date","amount","status","detail"];
   const body=[head,...s.entries.map(x=>[s.statementId,x.section,x.id,x.cycleId,x.date,x.amount,x.status,x.detail])].map(l=>l.map(csvEscape).join(",")).join("\r\n")+"\r\n";
   const url=URL.createObjectURL(new Blob([body+`# sha256,${s.sha256}\r\n`],{type:"text/csv"}));
   const a=document.createElement("a");a.href=url;a.download=`${s.statementId}.csv`;a.click();URL.revokeObjectURL(url);
  },"Statement downloaded. Its SHA-256 is printed on the last line so a copy can be verified.");
 }
 const needRef=()=>{if(!ref.test(evid.trim())){setError("Enter a short evidence reference (letters, numbers, - or _) after checking independently.");return false;}return true;};
 return <main className="space-y-4 px-4 pb-6 pt-4">
  <h1 className="text-xl font-bold text-ink">Fines, payout corrections and statement</h1>
  <p className="text-sm text-ink-500">Rider RSLA records external cash only. Nothing here moves wallet money. Originals are never edited: a correction adds a new record that two independent officers approve.</p>
  {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{status&&<p role="status" className="text-sm">{status}</p>}
  <section className="home-card space-y-2"><h2 className="font-bold">My statement</h2><p className="text-xs">A personal, portable record of your contributions, loans, repayments, fines, refunds and payouts. It stays available after you leave the stage and contains no phone numbers.</p>
   <button className="btn-primary" disabled={busy} onClick={()=>void downloadStatement()}>Download statement (CSV)</button></section>
  {fines&&!fines.available&&<p className="text-sm">Fine disputes are not available here yet.</p>}
  {fines?.available&&<>
   <section className="home-card space-y-2"><h2 className="font-bold">Dispute a fine</h2>
    {!fines.fines.length?<p className="text-xs">No fine in an open cycle to dispute.</p>:<>
     <select aria-label="Fine" value={fineId} onChange={e=>setFineId(e.target.value)}><option value="">Choose a fine</option>{fines.fines.map(f=><option key={f.id} value={f.id}>{formatUgx(f.amount)} · {f.narrative??"Fine"}</option>)}</select>
     <select aria-label="Reason" value={reason} onChange={e=>setReason(e.target.value as Reason)}>{(Object.keys(reasons) as Reason[]).map(r=><option key={r} value={r}>{reasons[r]}</option>)}</select>
     <input aria-label="Evidence reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="Evidence reference (no personal details)"/>
     <button className="btn-primary" disabled={busy||!fineId||!ref.test(reference.trim())} onClick={()=>void run(()=>api.openStageFineDispute(id,{fineId,uuid:uuidFor(["f",id,fineId,reason,reference].join("|")),reason,reference:reference.trim()}),"Dispute recorded. The original fine stays on the record.")}>Open dispute</button></>}
   </section>
   <section className="space-y-2"><h2 className="text-sm font-bold">Fine disputes</h2>{!fines.cases.length&&<p className="text-xs">None.</p>}
    {fines.cases.map(c=><article key={c.id} className="home-card space-y-2"><p className="text-sm font-semibold">{formatUgx(c.fine_amount)} · {reasons[c.reason as Reason]??c.reason}</p>
     <p className="text-xs">Status: {c.state}{c.refund_amount?` · compensating reversal ${formatUgx(c.refund_amount)}`:""}{c.refund_status?` · refund ${c.refund_status}`:""}</p>
     {c.can_review&&<div className="space-y-2"><input aria-label="Review evidence" value={evid} onChange={e=>setEvid(e.target.value)} placeholder="Evidence reference"/>
      <input aria-label="Refund amount" inputMode="numeric" value={refund} onChange={e=>setRefund(e.target.value.replace(/\D/g,""))} placeholder="Refund amount if upheld"/>
      <select aria-label="Settlement" value={settlement} onChange={e=>setSettlement(e.target.value as "waive_unpaid"|"cash_refund")}><option value="waive_unpaid">Fine was not yet paid: waive</option><option value="cash_refund">Cash already paid: refund in person</option></select>
      <div className="flex gap-2"><button className="btn-primary" disabled={busy||!refund} onClick={()=>needRef()&&void run(()=>api.reviewStageFineDispute(id,c.id,{decision:"refund",refundAmount:Number(refund),settlement,reference:evid.trim()}),"Vote recorded. A second independent officer must agree.")}>Uphold</button>
       <button className="btn-secondary" disabled={busy} onClick={()=>needRef()&&void run(()=>api.reviewStageFineDispute(id,c.id,{decision:"reject",reference:evid.trim()}),"Vote recorded. A second independent officer must agree.")}>Reject</button></div></div>}
     {c.refund_status==="pending"&&!c.is_owner&&<button className="btn-secondary" disabled={busy} onClick={()=>void run(()=>api.stageFineRefundStep(id,c.id,"handover"),"Handover recorded. The member must confirm receipt.")}>I handed the refund over</button>}
     {c.refund_status==="handed_over"&&c.is_owner&&<button className="btn-primary" disabled={busy} onClick={()=>void run(()=>api.stageFineRefundStep(id,c.id,"receipt"),"Receipt confirmed.")}>I received the refund</button>}
    </article>)}</section></>}
  {payouts?.available&&<section className="space-y-2"><h2 className="text-sm font-bold">Payout recovery and reversal</h2>
   {payouts.lines.length>0&&<div className="home-card space-y-2"><p className="text-xs">Officers can propose recovering an overpayment or reversing an erroneous payout. Two other officers approve, the member responds, and a third person confirms the external return.</p>
    <select aria-label="Payout" value={lineId} onChange={e=>setLineId(e.target.value)}><option value="">Choose a confirmed payout</option>{payouts.lines.filter(l=>l.available>0).map(l=><option key={l.line_id} value={l.line_id}>{formatUgx(l.amount)} paid · up to {formatUgx(l.available)}</option>)}</select>
    <select aria-label="Type" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="overpayment_recovery">Recover overpayment</option><option value="erroneous_payout_reversal">Reverse erroneous payout</option></select>
    <input aria-label="Amount" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value.replace(/\D/g,""))} placeholder="Amount"/>
    <input aria-label="Reason" value={why} onChange={e=>setWhy(e.target.value)} placeholder="Reason (min 8 characters)"/>
    <input aria-label="Evidence reference" value={evid} onChange={e=>setEvid(e.target.value)} placeholder="Evidence reference"/>
    <button className="btn-primary" disabled={busy||!lineId||!amount||why.trim().length<8} onClick={()=>needRef()&&void run(()=>api.proposeStagePayoutException(id,{lineId,kind,amount:Number(amount),uuid:uuidFor(["p",id,lineId,kind,amount,why,evid].join("|")),reason:why.trim(),reference:evid.trim()}),"Proposal recorded. Other officers must review it.")}>Propose</button></div>}
   {!payouts.cases.length&&<p className="text-xs">None.</p>}
   {payouts.cases.map(c=><article key={c.id} className="home-card space-y-2"><p className="text-sm font-semibold">{c.kind==="overpayment_recovery"?"Overpayment recovery":"Erroneous payout reversal"} · {formatUgx(c.amount)}</p>
    <p className="text-xs">Status: {c.status} · approvals {c.approvals} · rejections {c.rejections}</p>
    {c.can_decide&&<div className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={()=>needRef()&&void run(()=>api.voteStagePayoutException(id,c.id,{decision:"approve",reference:evid.trim()}),"Vote recorded.")}>Approve</button><button className="btn-secondary" disabled={busy} onClick={()=>needRef()&&void run(()=>api.voteStagePayoutException(id,c.id,{decision:"reject",reference:evid.trim()}),"Vote recorded.")}>Reject</button></div>}
    {c.is_recipient&&c.status==="approved"&&<div className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={()=>void run(()=>api.respondStagePayoutException(id,c.id,"acknowledge"),"Acknowledged. An officer will confirm the external return.")}>I agree to return it</button><button className="btn-secondary" disabled={busy} onClick={()=>void run(()=>api.respondStagePayoutException(id,c.id,"dispute"),"Disagreement recorded and kept on file.")}>I disagree</button></div>}
    {c.can_settle&&<button className="btn-primary" disabled={busy} onClick={()=>void run(()=>api.settleStagePayoutException(id,c.id),"Settled.")}>Confirm the external return</button>}
   </article>)}</section>}
 </main>;
}
