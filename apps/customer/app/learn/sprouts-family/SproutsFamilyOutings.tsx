"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SproutsOutingView} from "@peebee/shared";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
import {api,errorMessage} from "../../../lib/api";
export function SproutsFamilyOutings({schoolId,learnerRef}:{schoolId:string;learnerRef:string}){
 const [view,setView]=useState<SproutsOutingView|null>(null),[confirmed,setConfirmed]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function load(){if(isCustomerUiPractice()||isPracticeMode()){setView(null);return}setView(await api.sproutsFamilyOutings())}
 useEffect(()=>{setConfirmed("");setView(null);void load().catch(e=>setError(errorMessage(e)))},[schoolId,learnerRef]);
 async function act(id:string,revision:number,choice:"consent"|"revoke"){if(isCustomerUiPractice()||isPracticeMode()||busy)return;setBusy(true);setError("");setNotice("");try{await api.sproutsFamilyOutingDecision(id,revision,choice);setConfirmed("");await load();setNotice(choice==="consent"?"Fictional outing consent recorded. Not pickup authorization.":"Consent revoked; school must reconcile any departure.")}catch(e){setError(errorMessage(e));setConfirmed("");await load().catch(()=>{})}finally{setBusy(false)}}
 if(isCustomerUiPractice()||isPracticeMode()||!view?.ready)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Outing consent rehearsal</h2><p>Fictional school activity, not a transport booking. Consent is specific to this outing and never permits pickup.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <button className="rounded-xl border p-2" disabled={busy} onClick={()=>void load().catch(e=>setError(errorMessage(e)))}>Refresh outing requests</button>
 {view.outings.filter(o=>o.schoolId===schoolId&&o.learnerRef===learnerRef).map(o=><article key={o.id} className="border-t pt-2 space-y-2"><p>{o.destinationRef} · {o.status}{o.consentRevoked?" · consent revoked":""}</p>{o.transport&&<div className="rounded-xl border p-3 space-y-1"><p className="font-semibold">School-supervised group transport</p><p>Vehicle {o.transport.vehicleRef}</p><p>Driver: {o.transport.driverName} · Attendant: {o.transport.attendantName}</p><p>{o.transport.status} · child {o.transport.childState}</p></div>}{["proposed","consented","outbound"].includes(o.status)&&!o.consentRevoked&&<><label className="flex gap-2"><input type="checkbox" checked={confirmed===o.id} onChange={e=>setConfirmed(e.target.checked?o.id:"")}/>Confirm my decision for this fictional outing</label>{o.status==="proposed"&&<button disabled={busy||confirmed!==o.id} className="rounded-xl bg-gold text-black p-3" onClick={()=>void act(o.id,o.revision,"consent")}>Consent to this outing</button>}<button disabled={busy||confirmed!==o.id} className="rounded-xl border p-3" onClick={()=>void act(o.id,o.revision,"revoke")}>Decline or revoke consent</button></>}</article>)}
 </section>
}
