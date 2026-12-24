"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SproutsCustodyReason,type SproutsCustodyView} from "@peebee/shared";
import {api,errorMessage} from "../../../../lib/api";
const reasons:SproutsCustodyReason[]=["custody_conflict","suspected_coercion","authority_uncertain"];
export function SproutsCustody({schoolId,learnerRef,onChanged}:{schoolId:string;learnerRef:string;onChanged:()=>Promise<void>}){
 const [view,setView]=useState<SproutsCustodyView|null>(null),[reason,setReason]=useState<SproutsCustodyReason>("custody_conflict"),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function load(){if(isPracticeMode())return;setView(await api.sproutsCustody(schoolId));}
 useEffect(()=>{void load().catch(e=>setMessage(errorMessage(e)))},[schoolId]);
 useEffect(()=>setConfirm(false),[learnerRef]);
 async function act(fn:()=>Promise<unknown>,result:string){if(isPracticeMode())return;setBusy(true);setMessage("");try{await fn();await load();await onChanged();setConfirm(false);setMessage(result)}catch(e){setMessage(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 const records=view.cases.filter(x=>x.learnerRef===learnerRef),current=records.find(x=>x.status!=="cleared");
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Custody concern & safeguarding review</h2><p className="text-sm">Synthetic pilot. A concern blocks collection and revokes all outstanding passes. The school and independent Admin must review clearance. No legal custody decision or existing hold override.</p>
 {!learnerRef?<p>Select a fictional learner above.</p>:current?<><p className="font-semibold text-red-600">Pickup restricted · {current.reason.replaceAll("_"," ")} · {current.status.replaceAll("_"," ")}</p>{current.status==="open"&&<><label className="flex gap-2"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>Synthetic evidence independently reviewed by the school; request separate Admin review.</label><button disabled={busy||!confirm} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsRequestCustodyReview(schoolId,current.id,current.revision),"Admin review requested. No release authorized.")}>Request independent clearance review</button></>}</>:<><label>Concern<select className="w-full rounded-xl border p-3" value={reason} onChange={e=>setReason(e.target.value as SproutsCustodyReason)}>{reasons.map(x=><option value={x} key={x}>{x.replaceAll("_"," ")}</option>)}</select></label><button disabled={busy||!learnerRef} className="rounded-xl border p-3 text-red-600" onClick={()=>void act(()=>api.sproutsOpenCustody(schoolId,learnerRef,reason),"Synthetic pickup restricted. Keep supervised.")}>Open custody concern</button></>}
 {records.filter(x=>x.status==="cleared").map(x=><p className="text-sm" key={x.id}>Prior concern cleared independently · {x.updatedAt}. Old passes remain revoked.</p>)}{message&&<p role="status">{message}</p>}
 </section>
}
