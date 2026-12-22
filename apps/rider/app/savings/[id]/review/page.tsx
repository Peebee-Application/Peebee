"use client";
import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useParams } from "next/navigation";
import { type StageCashReview, type StageFinanceAdjustment } from "@peebee/shared";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";
import { formatUgx } from "../../../../lib/order-display";

export default function ReviewStageMoney() {
  const { id } = useParams<{id:string}>();
  const { user } = useAuth();
  const [review, setReview] = useState<StageCashReview | null>(null);
  const [adjustments, setAdjustments] = useState<StageFinanceAdjustment[]>([]);
  const [error,setError] = useState<string | null>(null);
  const [notice,setNotice] = useState<string | null>(null);
  const [busy,setBusy] = useState(false);
  const [proof,setProof] = useState<string | null>(null);

  const load=useCallback(async()=>{
    const [cash,corrections]=await Promise.all([api.getStageCashReview(id),api.getStageAdjustments(id)]);
    setReview(cash);setAdjustments(corrections.adjustments);
  },[id]);
  useEffect(()=>{
    let active=true;
    Promise.all([api.getStageCashReview(id),api.getStageAdjustments(id)]).then(([cash,corrections])=>{
      if(active){setReview(cash);setAdjustments(corrections.adjustments);}
    }).catch(e=>{if(active)setError(errorMessage(e));});
    return()=>{active=false;};
  },[id,user?.id]);
  useEffect(()=>()=>{if(proof) URL.revokeObjectURL(proof);},[proof]);

  async function verify(kind:"contribution"|"repayment",recordId:string) {
    setBusy(true);setError(null);setNotice(null);
    try {
      const result=kind==="contribution" ? await api.confirmStageContribution(recordId) : await api.confirmStageRepayment(recordId);
      setNotice(result.awaitingReview ? "Recorded your review. Waiting for another eligible officer." : "Confirmed outside-app receipt. No Peebee money moved.");
      await load();
    } catch(e) {setError(errorMessage(e));} finally {setBusy(false);}
  }
  async function decide(adjustmentId:string, approve:boolean) {
    setBusy(true);setError(null);setNotice(null);
    try {await api.decideStageAdjustment(id,adjustmentId,approve);setNotice(approve?"Adjustment recorded in the ledger.":"Adjustment rejected.");await load();}
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  async function showProof(kind:"contribution"|"repayment",recordId:string) {
    try {setProof(URL.createObjectURL(await api.getStageCashProof(id,kind,recordId)));}
    catch(e){setError(errorMessage(e));}
  }

  return <main className="space-y-4 px-4 pb-6 pt-4">
    <h1 className="text-xl font-bold text-ink">Cash review</h1>
    <p className="text-sm text-ink-500">Confirm only cash or mobile money received outside Peebee. Your own transactions require another officer.</p>
    {review?.doubleCheckRequired && <p className="rounded-xl bg-gold/10 p-3 text-sm text-ink">Two eligible officers must independently verify each receipt.</p>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-gold/10 p-3 text-sm text-ink">{notice}</p>}
    {!review && !error && <p>Loading…</p>}
    {review && (["contribution","repayment"] as const).map(kind=>{
      const rows=kind==="contribution"?review.contributions:review.repayments;
      return <section key={kind} className="space-y-2">
        <h2 className="text-sm font-bold capitalize text-ink">{kind}s</h2>
        {!rows.length && <p className="text-sm text-ink-500">No pending records.</p>}
        {rows.map(row=><article key={row.id} className="home-card space-y-2">
          <p className="font-semibold text-ink">{row.member_name} · {formatUgx(row.amount)}</p>
          <p className="text-xs text-ink-500">{row.method==="cash"?"Cash":"External mobile money"} · Waiting for review</p>
          {row.offlineReference&&<p className="text-xs text-ink-500">Offline receipt reference: {row.offlineReference}. Verify the actual outside-app handover.</p>}
          {!!row.has_proof && <button className="text-sm font-semibold text-gold" onClick={()=>showProof(kind,row.id)}>View private receipt</button>}
          {!review.canReviewCash ? <p className="text-xs text-ink-500">Treasurer confirmation required.</p> : row.member_id===user?.id ? <p className="text-xs text-ink-500">Another officer must confirm your receipt.</p>:review.reviewed.some(r=>r.kind===kind&&r.record_id===row.id)?<p className="text-xs text-ink-500">Your review recorded.</p>:<button disabled={busy||!user?.id} className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-50" onClick={()=>verify(kind,row.id)}>Confirm actual receipt</button>}
        </article>)}
      </section>;
    })}
    {proof && <section className="home-card space-y-2"><Image unoptimized src={proof} alt="Private receipt evidence" width={600} height={800} className="max-h-96 h-auto w-full object-contain" /><button onClick={()=>setProof(null)} className="w-full text-sm font-semibold">Close receipt</button></section>}
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-ink">Adjustments</h2>
      {!adjustments.length && <p className="text-sm text-ink-500">No adjustments.</p>}
      {adjustments.map(a=><article className="home-card space-y-2" key={a.id}>
        <p className="font-semibold text-ink">{a.type==="fine"?"Paid fine":"Expense"} · {formatUgx(Math.abs(a.amount))}</p>
        <p className="text-sm text-ink-500">{a.narrative}</p><p className="text-xs text-ink-500">Proposed by {a.proposer_name} · {a.status}</p>
        {a.status==="pending"&&user?.id!==a.proposer_id&&user?.id!==a.member_id&&<div className="flex gap-2"><button disabled={busy||!user?.id} className="min-h-10 flex-1 rounded-full bg-gold text-sm font-bold text-ink-gold disabled:opacity-50" onClick={()=>decide(a.id,true)}>Approve actual transaction</button><button disabled={busy||!user?.id} className="min-h-10 flex-1 rounded-full border border-[var(--border-faint)] text-sm font-bold text-ink" onClick={()=>decide(a.id,false)}>Reject</button></div>}
      </article>)}
    </section>
  </main>;
}
