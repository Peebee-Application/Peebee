"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import { useParams } from "next/navigation";
import { ApiError,isPracticeMode,isServerPractice,isSandboxDemo,type StageOfflineBootstrap,type StageOfflineIntent,type StageOfflineKind } from "@peebee/shared";
import { api,errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";
import { formatUgx } from "../../../../lib/order-display";
import { cachedRslaBootstrap,saveRslaBootstrap,readRslaOutbox,enqueueRslaIntent,patchRslaDraft,discardRejectedRslaDraft,type StageOfflineDraft } from "../../../../lib/rsla-offline-store";

const labels:Record<StageOfflineKind,string>={cash_contribution:"Cash contribution",cash_repayment:"Cash repayment",enrollment:"Prospective rider"};
const allowedLocal=()=>!isPracticeMode()&&!isServerPractice()&&isSandboxDemo();
const cleanRef=/^[A-Za-z0-9_-]{4,80}$/;

export default function StageOfflinePage(){
 const {id}=useParams<{id:string}>();
 const {user}=useAuth();
 const owner=user?.id;
 const [view,setView]=useState<StageOfflineBootstrap|null>(null),[drafts,setDrafts]=useState<StageOfflineDraft[]>([]);
 const [kind,setKind]=useState<StageOfflineKind>("cash_contribution"),[amount,setAmount]=useState(""),[shares,setShares]=useState(""),[reference,setReference]=useState(""),[loan,setLoan]=useState(""),[account,setAccount]=useState("");
 const [ack,setAck]=useState(false),[ackPolicy,setAckPolicy]=useState(""),[status,setStatus]=useState<string|null>(null),[error,setError]=useState<string|null>(null);
 const [selected,setSelected]=useState<string|null>(null),[reviewRef,setReviewRef]=useState(""),[identity,setIdentity]=useState(false),[busy,setBusy]=useState(false);
 const syncing=useRef(new Set<string>());
 const current=view?.ownerUserId===owner&&view?.stageId===id?view:null;
 const activeKind=current?.flags[kind]?kind:(Object.keys(current?.flags??{}) as StageOfflineKind[]).find(k=>current?.flags[k]);
 const cycle=current?.cycle;
 const ownDrafts=drafts.filter(d=>d.ownerUserId===owner&&d.stageId===id);
 const refresh=useCallback(async()=>{
  if(!owner||!navigator.onLine||isPracticeMode()||isServerPractice())return;
  const settings=await api.getSettings();
  if(settings.settings.platformEnvironment!=="sandbox")throw new Error("Offline stage requests synchronize only in actual Sandbox.");
  const v=await api.getStageOfflineBootstrap(id);
  if(v.ownerUserId!==owner||v.stageId!==id||v.environment!=="sandbox")throw new Error("Stage authorization changed.");
  saveRslaBootstrap(localStorage,v);setView(v);
 },[owner,id]);
 const sync=useCallback(async()=>{
  if(!owner||!navigator.onLine||!allowedLocal())return;
  const key=owner+"|"+id;if(syncing.current.has(key))return;syncing.current.add(key);
  try{
   for(const d of readRslaOutbox(localStorage,owner,id)){
    if(!d.intent||!["queued","syncing"].includes(d.state)||!navigator.onLine||!allowedLocal())continue;
    setDrafts(patchRslaDraft(localStorage,owner,id,d.uuid,{state:"syncing",message:undefined}));
    try{
     const result=await api.syncStageOfflineIntent(id,d.intent);
     setDrafts(patchRslaDraft(localStorage,owner,id,d.uuid,{state:"received",intent:undefined,remoteId:result.id,remoteState:result.state,message:"Server received this request. Check its actual review status online."}));
    }catch(e){
     const definitive=e instanceof ApiError&&[400,403,404,409].includes(e.status)&&e.code!=="session_changed";
     setDrafts(patchRslaDraft(localStorage,owner,id,d.uuid,{state:definitive?"rejected":"queued",message:definitive?errorMessage(e):"Response uncertain. The same request ID will be retried."}));
     if(!definitive)break;
    }
   }
  }finally{syncing.current.delete(key);}
 },[owner,id]);
 useEffect(()=>{
  if(!owner)return;
  let active=true;
  Promise.resolve().then(()=>{
   if(!active)return;
   const saved=cachedRslaBootstrap(localStorage,owner,id);if(saved)setView(saved);
   setDrafts(readRslaOutbox(localStorage,owner,id));
   if(navigator.onLine)void refresh().then(()=>sync()).catch(e=>{if(active)setStatus(errorMessage(e));});
  });
  const reconnect=()=>{void refresh().catch(()=>{}).finally(()=>sync().catch(()=>{}));};
  window.addEventListener("online",reconnect);
  const timer=window.setInterval(()=>{if(navigator.onLine)void sync().catch(()=>{});},6000);
  return()=>{active=false;window.removeEventListener("online",reconnect);window.clearInterval(timer);};
 },[owner,id,refresh,sync]);
 async function queue(){
  if(!owner||!current||!cycle||!activeKind||!allowedLocal())return;
  setError(null);setStatus(null);
  const base={uuid:crypto.randomUUID(),ownerUserId:owner,stageId:id,cycleId:cycle.id,cycleSnapshot:cycle.snapshot};
  let input:StageOfflineIntent;
  if(activeKind==="enrollment"){
   const code=account.trim().toUpperCase();if(!/^PB-[A-Z0-9]{4,24}$/.test(code)){setError("Enter the rider’s shared Peebee account code.");return;}
   input={...base,kind:"enrollment",accountCode:code};
  }else{
   if(!ack||(activeKind==="cash_contribution"&&current.checkoutPolicy?.mode&&ackPolicy!==cycle.id+":"+current.checkoutPolicy.version)||!cleanRef.test(reference.trim())){setError("Confirm the current external-record policy and actual outside-app cash handover and enter a receipt reference, not personal details.");return;}
   if(activeKind==="cash_contribution"){
    const n=Number(shares),value=n*cycle.share_price;
    if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(value)||value<=0){setError("Enter a valid number of whole shares.");return;}
    input={...base,kind:"cash_contribution",...(current.checkoutPolicy?.mode?{policyVersion:current.checkoutPolicy.version}:{}),shares:n,amountUgx:value,handoverReference:reference.trim()};
   }else{
    const value=Number(amount),remaining=current.loans.find(l=>l.id===loan)?.remaining??0;
    if(!Number.isSafeInteger(value)||value<=0||value>remaining){setError("Enter a valid amount up to your last known outstanding repayment.");return;}
    input={...base,kind:"cash_repayment",loanId:loan,amountUgx:value,handoverReference:reference.trim()};
   }
  }
  try{setDrafts(enqueueRslaIntent(localStorage,input));setAmount("");setShares("");setReference("");setAccount("");setAck(false);setStatus("Saved on this device. Not a confirmed cash receipt or membership.");if(navigator.onLine)void sync();}
  catch{setError("Unable to save on this device. Do not consider the request received.");}
 }
 async function review(prospect:string,decision:"invite"|"reject"){
  if(!navigator.onLine||!allowedLocal()||!cleanRef.test(reviewRef.trim())||(decision==="invite"&&!identity)){setError("Review the rider’s identity independently and enter an evidence reference while online.");return;}
  setBusy(true);setError(null);try{await api.reviewStageOfflineProspect(id,prospect,{decision,identityReviewed:identity,reference:reviewRef.trim()});setStatus(decision==="invite"?"Private in-app invitation ready. The actual rider must accept online.":"Prospect rejected.");setSelected(null);setReviewRef("");setIdentity(false);await refresh();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}
 }
 return <main className="space-y-4 px-4 pb-6 pt-4">
  <h1 className="text-xl font-bold text-ink">Offline requests</h1>
  <p className="text-sm text-ink-500">Sandbox only. First authorize this stage online. Saved requests are not payments, receipts or membership until verified online. Clearing device storage can lose unsent requests.</p>
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{status&&<p role="status" className="rounded-xl bg-gold/10 p-3 text-sm">{status}</p>}
  <button className="min-h-10 w-full rounded-full border border-[var(--border-faint)] text-sm font-bold" onClick={()=>refresh().then(sync).catch(e=>setError(errorMessage(e)))}>Refresh authorization / sync</button>
  {!current&&<p className="text-sm text-ink-500">No saved stage authorization for this account. Connect in actual Sandbox first.</p>}
  {current&&cycle&&activeKind&&<section className="home-card space-y-3">
    <p className="text-sm font-bold">{current.stageName} · Last authorized cycle</p><p className="text-xs text-ink-500">{cycle.start_date} to {cycle.end_date} · {formatUgx(cycle.share_price)} per share</p>
    <div className="flex gap-2 flex-wrap">{(Object.keys(current.flags) as StageOfflineKind[]).filter(k=>current.flags[k]).map(k=><button key={k} aria-pressed={activeKind===k} onClick={()=>{setKind(k);setAck(false);}} className="rounded-full border border-[var(--border-faint)] px-3 py-2 text-xs font-bold">{labels[k]}</button>)}</div>
    {activeKind==="enrollment"?<label className="block text-sm">Shared Peebee account code<input aria-label="Shared Peebee account code" className="w-full rounded-xl border px-3 py-2" value={account} onChange={e=>setAccount(e.target.value)} placeholder="PB-TEST1234"/></label>:<>
      {activeKind==="cash_contribution"?<label className="block text-sm">Whole shares<input aria-label="Whole shares" inputMode="numeric" value={shares} onChange={e=>setShares(e.target.value.replace(/[^\d]/g,""))} className="w-full rounded-xl border px-3 py-2"/><span className="text-xs text-ink-500">{Number.isFinite(Number(shares)*cycle.share_price)?formatUgx(Number(shares)*cycle.share_price):""}</span></label>:<>
      <label className="block text-sm">My outstanding loan<select aria-label="My outstanding loan" className="w-full rounded-xl border px-3 py-2" value={loan} onChange={e=>setLoan(e.target.value)}><option value="">Choose loan</option>{current.loans.map(l=><option key={l.id} value={l.id}>{formatUgx(l.remaining)} remaining</option>)}</select></label>
      <label className="block text-sm">Cash amount (UGX)<input aria-label="Cash amount" inputMode="numeric" className="w-full rounded-xl border px-3 py-2" value={amount} onChange={e=>setAmount(e.target.value.replace(/[^\d]/g,""))}/></label></>}
      <label className="block text-sm">Receipt reference (no phone or ID numbers)<input aria-label="Receipt reference" className="w-full rounded-xl border px-3 py-2" value={reference} onChange={e=>setReference(e.target.value)}/></label>
      <label className="flex gap-2 text-xs"><input type="checkbox" checked={ack} onChange={e=>{setAck(e.target.checked);setAckPolicy(e.target.checked&&cycle&&current?.checkoutPolicy?.mode?cycle.id+":"+current.checkoutPolicy.version:"");}}/>I accept the current external-record policy and declare an actual physical cash handover outside Peebee.</label>
    </>}
    <button disabled={!allowedLocal()} className="min-h-11 w-full rounded-full bg-gold text-sm font-bold text-ink-gold disabled:opacity-40" onClick={()=>void queue()}>Save request on device</button>
  </section>}
  {current&&!activeKind&&<p className="text-sm text-ink-500">New offline requests are disabled for this stage or cycle.</p>}
  <section className="space-y-2"><h2 className="text-sm font-bold">My device outbox</h2>
    {!ownDrafts.length&&<p className="text-sm text-ink-500">No saved requests.</p>}
    {ownDrafts.map(d=><article key={d.uuid} className="home-card space-y-2"><p className="text-sm font-bold">{labels[d.kind]} · {d.state==="received"?"Server received":d.state}</p><p className="text-xs text-ink-500">{d.message??"Not yet received by Peebee."}</p>{d.state==="rejected"&&owner&&<div className="flex gap-3"><button className="text-xs font-bold text-gold" onClick={()=>{setDrafts(patchRslaDraft(localStorage,owner,id,d.uuid,{state:"queued",message:undefined}));void sync();}}>Retry same request</button><button className="text-xs font-bold" onClick={()=>setDrafts(discardRejectedRslaDraft(localStorage,owner,id,d.uuid))}>Discard rejected request</button></div>}</article>)}
  </section>
  {current?.prospects?.length? <section className="space-y-2"><h2 className="text-sm font-bold">Prospective riders (online)</h2>{current.prospects.map(p=><article key={p.id} className="home-card space-y-2"><p className="font-bold">{p.target_name} · {p.status.replaceAll("_"," ")}</p>{current.canReview&&p.status==="pending_identity"&&!p.submitted_by_me&&!p.target_is_me&&<>{selected!==p.id?<button className="text-sm font-bold text-gold" onClick={()=>{setSelected(p.id);setReviewRef("");setIdentity(false);}}>Review prospect</button>:<><p className="text-xs">{p.contact_verified?"Verified account contact":"No verified account contact"} · Contact alone does not prove identity.</p><label className="block text-sm">Minimal evidence reference<input aria-label="Minimal evidence reference" value={reviewRef} onChange={e=>setReviewRef(e.target.value)} className="w-full rounded-xl border px-3 py-2"/></label><label className="flex gap-2 text-xs"><input type="checkbox" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>I independently checked the rider identity and stage eligibility.</label><div className="flex gap-2"><button disabled={busy||!identity||!p.contact_verified} className="min-h-10 flex-1 rounded-full bg-gold text-xs font-bold text-ink-gold disabled:opacity-50" onClick={()=>review(p.id,"invite")}>Approve private invitation</button><button disabled={busy} className="min-h-10 flex-1 rounded-full border text-xs font-bold" onClick={()=>review(p.id,"reject")}>Reject</button></div></>}</>}</article>)}</section>:null}
 </main>;
}
