"use client";
import {useState} from "react";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
type Receipt={id:string;kind:"studio"|"deep-pass";buyerId:string;courseId:string|null;courseTitle:string;purchaseKind:string;grossAmount:number;creatorNet:number;platformFee:number;currency:string;status:string};
type Preview={receipt:Receipt;eligible:boolean;replayed:boolean;reason:string;executionEnabled:boolean};
const money=(v:number)=>"UGX "+v.toLocaleString("en-UG");
export function LearnRefundPanel(){
 const [kind,setKind]=useState<"studio"|"deep-pass">("studio");
 const [id,setId]=useState("");
 const [preview,setPreview]=useState<Preview|null>(null);
 const [reason,setReason]=useState("");
 const [confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const root="/admin/learn-studio/refunds";
 function reset(){setPreview(null);setConfirm(false);setReason("");setError("");setNotice("");}
 async function lookup(){
   if(!id.trim()||busy)return;reset();setBusy(true);
   try{setPreview(await adminRequest<Preview>(`${root}/${kind}/${encodeURIComponent(id.trim())}`));}
   catch(e){setError(requestErrorMessage(e));}finally{setBusy(false);}
 }
 async function refund(){
   if(!preview||!preview.eligible||!preview.executionEnabled||!confirm||reason.trim().length<10||busy)return;
   setBusy(true);setError("");setNotice("");
   try{const result=await adminRequest<{ok:true;replay:boolean;receipt:Receipt}>(`${root}/${preview.receipt.kind}/${encodeURIComponent(preview.receipt.id)}`,{method:"POST",body:{confirm:true,expectedAmountUgx:preview.receipt.grossAmount,reason:reason.trim()}});
     setPreview({...preview,receipt:result.receipt,eligible:false,replayed:true,reason:"Refund credited to the original wallet."});
     setConfirm(false);setReason("");setNotice(result.replay?"Refund was already credited; no duplicate credit.":"Refund confirmed to original Peebee wallet.");
   }catch(e){setError(requestErrorMessage(e));}finally{setBusy(false);}
 }
 return <section className="admin-card rounded-2xl p-4 space-y-3">
  <h2 className="text-base font-bold">Controlled Learn wallet refunds</h2>
  <p className="text-xs text-ink-500">Review an exact Studio transaction or Deep Learn pass before refunding. Only a verified original live wallet debit and available settlement can be reversed. History, other access and issued credentials are not silently erased. External payments, unreconciled earnings and issued-certificate disputes need manual review.</p>
  <div className="flex gap-2">{(["studio","deep-pass"] as const).map(k=><button key={k} type="button" disabled={busy} aria-pressed={kind===k} onClick={()=>{setKind(k);reset();}} className={`rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold ${kind===k?"bg-gold text-ink-gold":""}`}>{k==="studio"?"Studio purchase":"Deep Learn pass"}</button>)}</div>
  <label className="block text-xs font-bold">Exact receipt ID<input value={id} onChange={e=>{setId(e.target.value);reset();}} disabled={busy} maxLength={160} className="mt-1 w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2" placeholder="Receipt or transaction ID"/></label>
  <button type="button" disabled={!id.trim()||busy} onClick={()=>void lookup()} className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-xs font-bold">Review receipt</button>
  {preview&&<div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3 text-sm">
   <p className="font-bold">{preview.receipt.courseTitle}</p>
   <p>Original wallet payment: <strong>{money(preview.receipt.grossAmount)}</strong> · {preview.receipt.status}</p>
   <p className="text-xs text-ink-500">Buyer ID: {preview.receipt.buyerId} · {preview.receipt.purchaseKind.replaceAll("_"," ")}</p>
   {preview.receipt.kind==="studio"&&<p className="text-xs text-ink-500">Creator earnings to reverse: {money(preview.receipt.creatorNet)} · Platform fee to reverse: {money(preview.receipt.platformFee)}</p>}
   <p className="text-xs font-bold">{preview.reason}</p>
   {!preview.executionEnabled&&<p className="rounded-xl bg-[rgb(var(--surface-muted))] p-2 text-xs">Refund execution is disabled pending finance and deployment approval. Receipt review is read-only.</p>}
   {preview.eligible&&preview.executionEnabled&&<>
    <label className="block text-xs font-bold">Support and approval reason<textarea rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="mt-1 w-full rounded-xl bg-[rgb(var(--surface-muted))] p-2"/></label>
    <label className="flex gap-2 text-xs"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>Confirm refund of {money(preview.receipt.grossAmount)} to the original live Peebee wallet. No external payment or credential revocation.</label>
    <button type="button" disabled={busy||!confirm||reason.trim().length<10} onClick={()=>void refund()} className="rounded-xl bg-gold px-3 py-2 text-xs font-extrabold text-ink-gold disabled:opacity-50">Credit verified original wallet</button>
   </>}
  </div>}
  {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
  {notice&&<p role="status" className="text-xs font-bold text-emerald-700">{notice}</p>}
 </section>;
}
