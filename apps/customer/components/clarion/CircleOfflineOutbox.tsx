"use client";
import { useCallback,useEffect,useRef,useState,type FormEvent } from "react";
import { ApiError,isPracticeMode,type CircleOfflineFeature,type CircleOfflineIntent,type CircleOfflineBootstrap,type CircleOfflineReceipt } from "@peebee/shared";
import { api,errorMessage } from "../../lib/api";
import { CcDetails, CcNativeCheckbox, CcNativeSelect, CcNumberInput, CcSummary } from "./circles/native";
const base=(user:string)=>"peebee:circle-offline:sandbox:"+encodeURIComponent(user)+":";
const scope=(user:string,circle:string)=>base(user)+encodeURIComponent(circle)+":";
const titles:Record<CircleOfflineFeature,string>={cash_contribution:"Physical cash contribution",cash_repayment:"Physical cash repayment claim",enrollment:"Prospective member invitation"};
type Capability=Omit<CircleOfflineBootstrap,"enrollments"|"canReview">;
type LocalItem={uuid:string;kind:CircleOfflineFeature;cycleId:string;createdAt:number;state:"queued"|"syncing"|"failed"|"synced";intent?:CircleOfflineIntent;result?:CircleOfflineReceipt;error?:string};
function read<T>(key:string):T|null{try{return JSON.parse(localStorage.getItem(key)??"null");}catch{return null;}}
function keys(prefix:string){const result:string[]=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix))result.push(k);}}catch{}return result;}
function readItems(prefix:string):LocalItem[]{return keys(prefix+"item:").map(k=>read<LocalItem>(k)).filter((v):v is LocalItem=>!!v).sort((a,b)=>a.createdAt-b.createdAt);}
function save(prefix:string,item:LocalItem){localStorage.setItem(prefix+"item:"+item.uuid,JSON.stringify(item));}
function savedCapability(v:Capability|null,user:string,circle:string){return v?.environment==="sandbox"&&v.ownerUserId===user&&v.circleId===circle?v:null;}
/** Saved task payloads are minimal (no document scans, phone, name or loan
 * reasons). The server rechecks account, cycle, current permissions, switches
 * and idempotency. A local item is never a receipt or financial authority. */
export function CircleOfflineOutbox({circleId,userId}:{circleId:string;userId:string}){
 const prefix=scope(userId,circleId);
 const [cap,setCap]=useState<Capability|null>(null),[items,setItems]=useState<LocalItem[]>([]);
 const [reviews,setReviews]=useState<CircleOfflineBootstrap["enrollments"]>([]),[canReview,setCanReview]=useState(false);
 const [policyConsent,setPolicyConsent]=useState("");
 const [kind,setKind]=useState<CircleOfflineFeature>("cash_contribution"),[amount,setAmount]=useState(""),[reference,setReference]=useState(""),[loanId,setLoanId]=useState(""),[accountCode,setAccountCode]=useState("");
 const [error,setError]=useState(""),[online,setOnline]=useState(true),[note,setNote]=useState<Record<string,string>>({}),[identity,setIdentity]=useState<Record<string,boolean>>({});
 const flushing=useRef(false);
 const refresh=useCallback(()=>setItems(readItems(prefix)),[prefix]);
 const hydrate=useCallback(async()=>{
  const current=await api.circleOfflineBootstrap(circleId);
  if(current.ownerUserId!==userId||current.circleId!==circleId||current.environment!=="sandbox")return;
  const {enrollments,canReview:reviewAccess,...safe}=current;
  try{localStorage.setItem(prefix+"capability",JSON.stringify(safe));}catch{/* Online state is still safe; queue creation checks storage first. */}
  setCap(safe);setReviews(enrollments);setCanReview(reviewAccess);
 },[prefix,circleId,userId]);
 const flush=useCallback(async()=>{
  if(flushing.current||!navigator.onLine||isPracticeMode())return;
  flushing.current=true;
  try {
   for(const item of readItems(prefix)){
    if(!item.intent||item.state==="synced"||item.state==="failed")continue;
    const input=item.intent;
    if(input.ownerUserId!==userId||input.circleId!==circleId||input.uuid!==item.uuid||input.cycleId!==item.cycleId)continue;
    try {
     save(prefix,{...item,state:"syncing"});refresh();
     const result=await api.circleOfflineSync(circleId,input);
     // Drop the local account code/receipt data after a confirmed server receipt.
     save(prefix,{uuid:item.uuid,kind:item.kind,cycleId:item.cycleId,createdAt:item.createdAt,state:"synced",result});
     window.dispatchEvent(new Event("peebee:circle-offline-synced"));
    }catch(e){
     const terminal=e instanceof ApiError&&((e.status>=400&&e.status<500&&![401,408,429].includes(e.status))||e.code==="offline_unavailable");
     try{save(prefix,{...item,state:terminal?"failed":"queued",error:terminal?errorMessage(e):"Waiting for a safe connection; this same request will retry."});}catch{setError("Could not save the sync state. Keep this device's draft; any retry uses the same request ID.");}
    }finally{refresh();}
   }
   await hydrate().catch(()=>{});
  }finally{flushing.current=false;}
 },[circleId,userId,prefix,refresh,hydrate]);
 useEffect(()=>{
  let active=true;
  setCap(savedCapability(read<Capability>(prefix+"capability"),userId,circleId));refresh();
  setOnline(navigator.onLine);
  if(navigator.onLine)void hydrate().catch((e)=>{if(active&&e instanceof ApiError&&[403,404,503].includes(e.status)){try{localStorage.removeItem(prefix+"capability");}catch{}setCap(null);}});
  void flush();
  const handleOnline=()=>{setOnline(true);void flush();};
  const handleOffline=()=>setOnline(false);
  const handleStorage=(event:StorageEvent)=>{if(event.key?.startsWith(prefix))refresh();};
  const timer=window.setInterval(()=>{if(navigator.onLine&&readItems(prefix).some(i=>i.state==="queued"||i.state==="syncing"))void flush();},20000);
  window.addEventListener("online",handleOnline);window.addEventListener("offline",handleOffline);window.addEventListener("storage",handleStorage);
  return()=>{active=false;window.clearInterval(timer);window.removeEventListener("online",handleOnline);window.removeEventListener("offline",handleOffline);window.removeEventListener("storage",handleStorage);};
 },[prefix,userId,circleId,refresh,hydrate,flush]);
 const options=cap?(Object.keys(cap.flags) as CircleOfflineFeature[]).filter(k=>cap.flags[k]&&(k!=="cash_repayment"||cap.loans.length>0)):[];
 const chosen=options.includes(kind)?kind:options[0];
 async function queue(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setError("");
  if(!cap?.cycleId||!chosen||isPracticeMode())return;
  const policyKey=cap.checkoutPolicy?.mode?cap.cycleId+":"+cap.checkoutPolicy.version:"";
  if(chosen==="cash_contribution"&&policyKey&&policyConsent!==policyKey){setError("Review the current physical cash claim policy.");return;}
  const uuid=crypto.randomUUID(),common={uuid,ownerUserId:userId,circleId,cycleId:cap.cycleId};
  let intent:CircleOfflineIntent;
  if(chosen==="enrollment"){
   if(accountCode.trim().length<3)return;
   intent={...common,kind:chosen,accountCode:accountCode.trim().toUpperCase()};
  }else{
   const amountUgx=Number(amount),handoverReference=reference.trim().replace(/\s+/g," ").toUpperCase();
   if(!Number.isSafeInteger(amountUgx)||amountUgx<=0||amountUgx>cap.maxCash||handoverReference.length<3)return;
   if(chosen==="cash_repayment"&&!cap.loans.includes(loanId||cap.loans[0]))return;
   intent=chosen==="cash_contribution"?{...common,kind:chosen,...(cap.checkoutPolicy?.mode?{policyVersion:cap.checkoutPolicy.version}:{}),amountUgx,handoverReference}:{...common,kind:chosen,loanId:loanId||cap.loans[0],amountUgx,handoverReference};
  }
  try{save(prefix,{uuid,kind:chosen,cycleId:common.cycleId,createdAt:Date.now(),state:"queued",intent});}catch{setError("Device storage is unavailable. No request was sent.");return;}
  setAmount("");setReference("");setAccountCode("");setLoanId("");setPolicyConsent("");refresh();void flush();
 }
 function retryFailed(item:LocalItem){
  if(item.state!=="failed"||!item.intent||!cap||cap.cycleId!==item.cycleId||!cap.flags[item.kind])return;
  try{save(prefix,{...item,state:"queued",error:undefined});refresh();void flush();}catch{setError("Cannot save the retry; keep the original request.");}
 }
 function discard(item:LocalItem){if(item.state!=="failed"&&item.state!=="synced")return;try{localStorage.removeItem(prefix+"item:"+item.uuid);refresh();}catch{setError("Could not clear local history.");}}
 async function review(id:string,decision:"invite"|"reject"){try{await api.circleOfflineReviewEnrollment(circleId,id,{decision,identityReviewed:!!identity[id],note:note[id]??""});await hydrate();}catch(e){setError(errorMessage(e));}}
 if(!options.length&&!items.length&&!reviews.length)return null;
 return <section className="clm-panel" aria-label="Offline Circle outbox">
 <h3 className="clr-h3">Offline requests</h3>
 <p>{online?"Connected":"Offline"} · Device drafts are not financial receipts or membership. They synchronize only to the same Sandbox Circle and cycle.</p>{error&&<p role="alert">{error}</p>}
 {options.length>0&&cap&&<form className="clm-stack" onSubmit={queue}>
 <label>Request type<CcNativeSelect value={chosen} onChange={e=>setKind(e.target.value as CircleOfflineFeature)}>{options.map(k=><option key={k} value={k}>{titles[k]}</option>)}</CcNativeSelect></label>
 <small>Prepared while connected to {cap.circleName} · {cap.cycleName}. The server rechecks all rules before recording.</small>
 {chosen==="enrollment"?<><label>Peebee account code<input required minLength={3} maxLength={80} value={accountCode} onChange={e=>setAccountCode(e.target.value)}/></label><small>Queue a prospect only. Another finance officer verifies identity online; the prospective member must accept the exact current cycle rules in their own account. Never enter a name, contact number or identity document here.</small></>:<><label>Amount UGX<CcNumberInput required min={1} max={cap.maxCash} value={amount} onChange={e=>setAmount(e.target.value)}/></label><label>Unique cash receipt reference<input required minLength={3} maxLength={100} value={reference} onChange={e=>setReference(e.target.value)}/></label>{chosen==="cash_repayment"&&<label>My loan reference<CcNativeSelect value={loanId||cap.loans[0]} onChange={e=>setLoanId(e.target.value)}>{cap.loans.map(id=><option key={id} value={id}>{id}</option>)}</CcNativeSelect></label>}<small>Independent physical cash review is required after sync. This does not credit shares or wallets or reduce a digital loan.</small></>}
 {chosen==="cash_contribution"&&cap.checkoutPolicy?.mode&&<label><CcNativeCheckbox checked={policyConsent===cap.cycleId+":"+cap.checkoutPolicy.version} onChange={e=>setPolicyConsent(e.target.checked?cap.cycleId+":"+cap.checkoutPolicy!.version:"")}/> I accept the current physical cash recording policy. This is not a verified digital share purchase.</label>}<button className="clr-btn">Save offline request</button></form>}
 {items.map(i=><div className="clm-agenda-card" key={i.uuid}><strong>{titles[i.kind]} · {i.state==="synced"?"Server received":i.state==="failed"?"Needs review":i.state==="syncing"?"Syncing":"Queued on this device"}</strong>{i.intent&&i.intent.kind!=="enrollment"&&<span>UGX {i.intent.amountUgx} · {i.intent.handoverReference}</span>}{i.result&&<small>{i.result.id} · {i.result.state==="recorded"?"At sync: awaiting independent review; latest status in cash statement":i.result.state==="pending_identity"?"Awaiting online identity review":i.result.state}</small>}{i.error&&<small>{i.error}</small>}{i.state==="failed"&&i.intent&&cap?.cycleId===i.cycleId&&cap.flags[i.kind]&&<button className="clr-btn" disabled={!online} onClick={()=>retryFailed(i)}>Retry unchanged request</button>}{(i.state==="failed"||i.state==="synced")&&<button className="clr-btn" onClick={()=>discard(i)}>Clear local copy</button>}</div>)}
 {items.some(i=>i.state==="queued"||i.state==="syncing")&&<button className="clr-btn" disabled={!online} onClick={()=>void flush()}>Sync queued requests</button>}
 {reviews.length>0&&<div className="clm-stack"><strong>Prospective member review (online only)</strong>{reviews.map(r=><div key={r.id} className="clm-agenda-card"><strong>{r.target_name} · {r.status}</strong><small>{r.invitation_status??(r.contact_verified?"Verified account contact; identity still requires independent review":"Account contact verification required")}</small>{canReview&&!r.submitted_by_me&&r.status==="pending_identity"&&<><label>Identity review reference (no documents or ID number)<input value={note[r.id]??""} maxLength={200} onChange={e=>setNote(v=>({...v,[r.id]:e.target.value}))}/></label><label><CcNativeCheckbox checked={!!identity[r.id]} onChange={e=>setIdentity(v=>({...v,[r.id]:e.target.checked}))}/> I independently checked the person's identity under the Circle's rules.</label><button className="clr-btn" disabled={!online||!r.contact_verified||!identity[r.id]||(note[r.id]??"").trim().length<3} onClick={()=>void review(r.id,"invite")}>Approve reviewed prospect for invitation</button><button className="clr-btn" disabled={!online||(note[r.id]??"").trim().length<3} onClick={()=>void review(r.id,"reject")}>Reject prospect</button></>}</div>)}</div>}
 </section>;
}
export function CircleOfflineSaved({userId,onSelect}:{userId:string;onSelect:(circleId:string)=>void}){
 const [saved,setSaved]=useState<{circleId:string;circleName:string}[]>([]);
 useEffect(()=>{const p=base(userId);const found=new Map<string,{circleId:string;circleName:string}>();for(const k of keys(p)){
  const id=decodeURIComponent(k.slice(p.length).split(":")[0]);if(!id)continue;
  const cap=savedCapability(read<Capability>(scope(userId,id)+"capability"),userId,id);
  if((cap&&Object.values(cap.flags).some(Boolean))||readItems(scope(userId,id)).length)found.set(id,{circleId:id,circleName:cap?.circleName??"Saved Circle"});
 }setSaved([...found.values()]);},[userId]);
 if(!saved.length)return null;
 return <section className="clm-panel"><strong>Saved offline Circles</strong><p>Device drafts only; current membership is checked again at sync. Queued requests retry while this page is open.</p>{saved.map(c=><CcDetails key={c.circleId}><CcSummary>{c.circleName} · Offline requests</CcSummary><CircleOfflineOutbox circleId={c.circleId} userId={userId}/><button className="clr-btn" onClick={()=>onSelect(c.circleId)}>Open Circle</button></CcDetails>)}</section>;
}
