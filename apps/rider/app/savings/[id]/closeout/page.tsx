"use client";
import { useCallback,useEffect,useState } from "react";
import { useParams } from "next/navigation";
import { api,errorMessage } from "../../../../lib/api";
import { downloadCsv } from "../../../../lib/csv";
import { formatUgx } from "../../../../lib/order-display";
import { useAuth } from "../../../../lib/auth-context";

type View=Awaited<ReturnType<typeof api.getStageCloseout>>;
export default function StageCloseoutPage(){
 const {id}=useParams<{id:string}>();
 const {user}=useAuth();
 const [view,setView]=useState<View|null>(null);
 const [error,setError]=useState<string|null>(null);
 const [message,setMessage]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const load=useCallback(async()=>setView(await api.getStageCloseout(id)),[id]);
 useEffect(()=>{let active=true;api.getStageCloseout(id).then(value=>{if(active)setView(value);}).catch(e=>{if(active)setError(errorMessage(e));});return()=>{active=false;};},[id,user?.id]);
 async function act(action:()=>Promise<unknown>,notice:string){
  setBusy(true);setError(null);setMessage(null);
  try{await action();setMessage(notice);await load();}
  catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 }
 const closeout=view?.closeout;
 return <main className="space-y-4 px-4 pb-6 pt-4">
  <div className="flex items-center justify-between">
   <h1 className="text-xl font-bold text-ink">Cycle &amp; share-out</h1>
   {view?.lines && view.lines.length > 0 && (
    <button
     type="button"
     onClick={() =>
      downloadCsv(`stage-shareout-${id}.csv`, [
       ["Member", "Amount UGX", "Status"],
       ...(view.lines ?? []).map((l) => [l.member_name, l.amount, l.status]),
      ])
     }
     className="rounded-full border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink"
    >
     Download CSV
    </button>
   )}
  </div>
  <p className="text-sm text-ink-500">Share-out uses independently verified external funds. Peebee does not hold or transfer this cash.</p>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  {message&&<p role="status" className="rounded-xl bg-gold/10 p-3 text-sm text-ink">{message}</p>}
  {!view&&!error&&<p>Loading…</p>}
  {view&&!view.available&&<p className="text-sm text-ink-500">Share-out review is not available yet.</p>}
  {view?.available&&!closeout&&!view.preview&&<p className="text-sm text-ink-500">No share-out proposed for this cycle.</p>}
  {view?.preview&&<section className="home-card space-y-3">
    <p className="text-sm font-semibold">Verified recorded funds</p><p className="text-xl font-bold">{formatUgx(view.preview.verifiedBalance)}</p>
    {!!view.preview.accruedFines&&<p className="text-xs text-ink-500">Unpaid fine assessments {formatUgx(view.preview.accruedFines)} are not distributable funds.</p>}
    {view.preview.blockers.length>0?<ul className="space-y-1 text-sm text-red-700">{view.preview.blockers.map(b=><li key={b}>{b}</li>)}</ul>:<p className="text-sm text-ink-500">{view.preview.payoutCount} contributors. Proportional to verified contributions, with whole-shilling allocation.</p>}
    <button disabled={busy||view.preview.blockers.length>0} className="min-h-11 w-full rounded-full bg-gold text-sm font-bold text-ink-gold disabled:opacity-50" onClick={()=>act(()=>api.proposeStageCloseout(id),"Share-out proposed. A different elected officer must approve.")}>Propose share-out</button>
  </section>}
  {closeout&&<section className="home-card space-y-3">
    <p className="text-sm font-semibold capitalize">{closeout.status==="approved"?"Share-out in progress":closeout.status==="closed"?"Cycle closed":"Awaiting independent approval"}</p>
    {closeout.amount!==null&&<p className="text-xl font-bold">{formatUgx(closeout.amount)}</p>}
    {!!closeout.accrued_fines&&<p className="text-xs text-ink-500">Unpaid fines excluded: {formatUgx(closeout.accrued_fines)}.</p>}
    {closeout.status==="proposed"&&view?.canManage&&<div className="flex gap-2">
      {user?.id!==closeout.proposer_id&&<button disabled={busy||!user?.id} className="min-h-11 flex-1 rounded-full bg-gold px-2 text-sm font-bold text-ink-gold" onClick={()=>act(()=>api.decideStageCloseout(id,closeout.id,true),"Snapshot approved. Record each actual external handover.")}>Approve share-out</button>}
      <button disabled={busy} className="min-h-11 flex-1 rounded-full border border-[var(--border-faint)] px-2 text-sm font-bold" onClick={()=>act(()=>api.decideStageCloseout(id,closeout.id,false),"Proposal cancelled; no money was moved.")}>Cancel proposal</button>
    </div>}
  </section>}
  {view?.lines?.map(line=><article key={line.id} className="home-card space-y-2">
    <p className="font-bold">{line.member_name} · {formatUgx(line.amount)}</p>
    <p className="text-sm capitalize text-ink-500">{line.status==="zero"?"No payout due":line.status==="handed_over"?"Awaiting recipient receipt":line.status}</p>
    {closeout?.status==="approved"&&line.status==="pending"&&view.canManage&&user?.id!==line.member_id&&<button disabled={busy||!user?.id} className="min-h-11 w-full rounded-full bg-gold text-sm font-bold text-ink-gold" onClick={()=>act(()=>api.recordStageShareOut(id,closeout.id,line.id,"handover"),"External handover recorded. The recipient must confirm actual receipt.")}>Record actual handover</button>}
    {closeout?.status==="approved"&&line.status==="handed_over"&&user?.id===line.member_id&&<button disabled={busy} className="min-h-11 w-full rounded-full bg-gold text-sm font-bold text-ink-gold" onClick={()=>act(()=>api.recordStageShareOut(id,closeout.id,line.id,"receipt"),"Receipt recorded. The cycle closes after all payouts are acknowledged.")}>Confirm I received the cash</button>}
  </article>)}
 </main>;
}
