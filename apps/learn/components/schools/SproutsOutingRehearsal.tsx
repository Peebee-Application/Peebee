"use client";
import {validSchoolReference} from "@peebee/shared";
import {useSchoolFormEnvironment} from "../../lib/school-form-environment";
import {useEffect,useState} from "react";
import {isPracticeMode,type SproutsSchoolOutingView,type SproutsOutingView} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
export function SproutsOutingRehearsal({schoolId}:{schoolId?:string}){
 const env=useSchoolFormEnvironment();
 const [view,setView]=useState<SproutsOutingView|null>(null),[schoolView,setSchoolView]=useState<SproutsSchoolOutingView|null>(null);
 const [visit,setVisit]=useState(""),[destination,setDestination]=useState(""),[confirmed,setConfirmed]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function load(){if(isPracticeMode()){setView(null);return}if(schoolId){const v=await api.sproutsSchoolOutings(schoolId);setSchoolView(v);setView(v)}else setView(await api.sproutsStaffOutings())}
 useEffect(()=>{void load().catch(e=>setError(errorMessage(e)))},[schoolId]);
 async function act(fn:()=>Promise<unknown>,msg:string){if(isPracticeMode()||busy)return;setBusy(true);setError("");setNotice("");try{await fn();setConfirmed("");await load();setNotice(msg)}catch(e){setError(errorMessage(e));setConfirmed("");await load().catch(()=>{})}finally{setBusy(false)}}
 if(isPracticeMode()||!view?.ready)return null;
 const child=schoolView?.visits.find(v=>v.visitId===visit);
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Offsite outing</h2><p>{env==='sandbox'?'One fictional learner':'One verified learner'} and their assigned caregiver. This does not dispatch transport or authorize collection. After departure, pickup remains blocked until safe return and school review.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {schoolId&&<><label>Outing learner<select className="w-full rounded-xl border p-3" value={visit} disabled={busy} onChange={e=>setVisit(e.target.value)}><option value="">Choose learner</option>{schoolView?.visits.map(v=><option key={v.visitId} value={v.visitId}>{v.learnerRef}</option>)}</select></label>
 <label>Destination reference<input className="w-full rounded-xl border p-3" value={destination} onChange={e=>setDestination(e.target.value.toUpperCase())}/></label><button className="rounded-xl bg-gold p-3 text-black disabled:opacity-50" disabled={busy||!child||!validSchoolReference(env,destination)} onClick={()=>child&&void act(()=>api.sproutsCreateOuting(schoolId,child.visitId,destination,child.responsibilityRevision),"Outing proposed; guardian consent required.")}>Propose outing</button></>}
 <button className="rounded-xl border p-2" disabled={busy} onClick={()=>void load().catch(e=>setError(errorMessage(e)))}>Refresh outings</button>
 {view.outings.map(o=><article key={o.id} className="border-t pt-3 space-y-2"><p className="font-semibold">{o.learnerRef} · {o.destinationRef}</p><p>{o.status==='outbound'?"Away; pickup blocked":o.status==='returned'?"Return recorded; owner review pending":o.status}{o.consentRevoked?" · consent revoked":""}</p>
 {o.transport?<p>Managed in the group transport manifest.</p>:schoolId?o.status==="returned"||o.status==="proposed"||o.status==="consented"?<><label className="flex gap-2"><input type="checkbox" checked={confirmed===o.id} onChange={e=>setConfirmed(e.target.checked?o.id:"")}/>Independently confirm {o.status==="returned"?"the return":"cancellation"}</label><button disabled={busy||confirmed!==o.id} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsSchoolOutingStep(schoolId,o.id,o.revision,o.status==="returned"?"complete":"cancel"),"Outing reviewed.")}>{o.status==="returned"?"Complete return review":"Cancel outing"}</button></>:null:o.status==="consented"||o.status==="outbound"?<><label className="flex gap-2"><input type="checkbox" checked={confirmed===o.id} onChange={e=>setConfirmed(e.target.checked?o.id:"")}/>Physically confirmed {o.status==="consented"?"departure":"return"}</label><button disabled={busy||confirmed!==o.id} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsStaffOutingStep(o.id,o.revision,o.status==="consented"?"depart":"return"),"Movement recorded.")}>{o.status==="consented"?"Confirm departure":"Confirm return"}</button></>:null}
 </article>)}
 </section>
}
