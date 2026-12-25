"use client";
import {SproutsDevelopmentalLearning} from "../../../../components/schools/SproutsDevelopmentalLearning";
import { useParams } from "next/navigation";
import { useEffect,useState } from "react";
import { isPracticeMode,type AcademicAdmission,type SproutsCareView } from "@peebee/shared";
import { api,errorMessage } from "../../../../lib/api";
import {SproutsOutingRehearsal} from "../../../../components/schools/SproutsOutingRehearsal";
import {SproutsRollCall} from "../../../../components/schools/SproutsRollCall";
import {SproutsIncidents} from "../../../../components/schools/SproutsIncidents";
import {SproutsHomeOwner} from "../../../../components/schools/SproutsHomeTransport";
import {SproutsTransport} from "../../../../components/schools/SproutsTransport";
import {SproutsCarePlans} from "../../../../components/schools/SproutsCarePlans";
import {SproutsDiary} from "../../../../components/schools/SproutsDiary";
import Link from "next/link";
import { SproutsCustody } from "./SproutsCustody";
import { PickupScanner } from "./PickupScanner";
const demo=(s:string)=>/^DEMO-[A-Z0-9_-]{1,32}$/.test(s);
export default function SproutsCarePage(){
 const {id}=useParams<{id:string}>();
 const [view,setView]=useState<SproutsCareView|null>(null),[learners,setLearners]=useState<AcademicAdmission[]>([]);
 const [learner,setLearner]=useState(""),[guardian,setGuardian]=useState(""),[dropoff,setDropoff]=useState("DEMO-");
 const [visitId,setVisitId]=useState(""),[pickupId,setPickupId]=useState(""),[collector,setCollector]=useState(""),[token,setToken]=useState(""),[verified,setVerified]=useState(false);
 const [kind,setKind]=useState("meal"),[note,setNote]=useState(""),[scanning,setScanning]=useState(false),[holdReason,setHoldReason]=useState("safety_concern");
 const [err,setErr]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 async function load(){if(isPracticeMode()){setView(null);return;}const [v,a]=await Promise.all([api.sproutsSchool(id),api.schoolAdmissions(id)]);setView(v);setLearners(a.admissions.filter(x=>x.stage==="sprouts"&&x.status==="enrolled"));}
 useEffect(()=>{void load().catch(e=>setErr(errorMessage(e)))},[id]);
 async function act(work:()=>Promise<unknown>,msg:string){if(isPracticeMode())return;setBusy(true);setErr("");setNotice("");try{await work();await load();setNotice(msg)}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}}
 const visit=view?.visits.find(v=>v.id===visitId);
 const activePickups=view?.pickups.filter(p=>p.visitId===visitId&&p.status==="authorized")??[];
 const refs=[...new Set(learners.map(x=>x.learnerRef))];
 return <main className="space-y-4 pb-10 px-4">
 <Link href={"/schools/"+encodeURIComponent(id)} className="text-sm">Back to school</Link>
 <h1 className="text-2xl font-bold">Sprouts care</h1>
 <p className="text-sm text-ink-500">Sandbox only. Use fictional references, never actual child records or live pickup. A pass alone never authorizes real release.</p>
 {err&&<p role="alert" className="text-red-600">{err}</p>}{notice&&<p role="status">{notice}</p>}
 {!view?.ready?<p>Sprouts sandbox care not available.</p>:<>
 <Link href={"/schools/"+encodeURIComponent(id)+"/sprouts/staff"} className="block rounded-xl border p-3 font-semibold">Staff & child accountability</Link>
 <Link href={"/schools/"+encodeURIComponent(id)+"/sprouts/rooms"} className="block rounded-xl border p-3 font-semibold">Room accounting & roll call</Link>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">1. Child and guardian</h2>
 <label className="block">Fictional enrolled learner<select className="w-full rounded-xl border p-3" value={learner} onChange={e=>setLearner(e.target.value)}><option value="">Choose DEMO learner</option>{refs.map(r=><option key={r}>{r}</option>)}</select></label>
 <label className="block">Separate verified synthetic guardian account ID<input className="w-full rounded-xl border p-3" value={guardian} onChange={e=>setGuardian(e.target.value)} /></label>
 <button disabled={busy||!learner||!guardian} onClick={()=>void act(()=>api.sproutsInviteGuardian(id,learner,guardian),"Synthetic invitation created. No message sent.")} className="rounded-xl bg-gold px-4 py-3 font-semibold text-black disabled:opacity-50">Invite guardian</button>
 {view.guardians.filter(g=>g.learnerRef===learner).map(g=><div key={g.id} className="border-t pt-2 space-y-1"><p>{g.guardianId} · {g.status}</p>
 {g.status==="accepted"&&<button disabled={busy} className="rounded-xl border p-2" onClick={()=>void act(()=>api.sproutsReviewGuardian(id,g.id,"verified",true),"Synthetic independent identity check recorded.")}>Confirm synthetic identity</button>}
 {g.status!=="revoked"&&<button disabled={busy} className="rounded-xl border p-2" onClick={()=>void act(()=>api.sproutsReviewGuardian(id,g.id,"revoked",false),"Guardian authority revoked.")}>Revoke authority</button>}</div>)}
 </section>
 <SproutsCustody schoolId={id} learnerRef={learner} onChanged={load}/>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">2. Pre-approved collectors</h2><p className="text-sm text-ink-500">Guardian proposes; staff confirms separately. New approval is not valid for pickup on the same day.</p>
 {view.collectors.filter(c=>c.learnerRef===learner).map(c=><div className="border-t pt-2" key={c.id}><p>{c.collectorRef} · {c.status} {c.approvedDay&&("· approved "+c.approvedDay)}</p>{c.status==="proposed"&&<button disabled={busy} className="rounded-xl border p-2" onClick={()=>void act(()=>api.sproutsReviewCollector(id,c.id,"approved",true),"Collector approved for later collection days.")}>Verify and approve collector</button>}
 {c.status!=="revoked"&&<button disabled={busy} className="rounded-xl border p-2" onClick={()=>void act(()=>api.sproutsReviewCollector(id,c.id,"revoked",false),"Collector revoked.")}>Revoke collector</button>}</div>)}
 </section>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">3. Arrival and care diary</h2>
 <label className="block">Fictional drop-off reference<input value={dropoff} onChange={e=>setDropoff(e.target.value.toUpperCase())} className="w-full rounded-xl border p-3" /></label>
 <button disabled={busy||!learner||!demo(dropoff)} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.sproutsArrival(id,learner,dropoff),"Synthetic arrival recorded.")}>Confirm identity and arrival</button>
 <label className="block">Care visit<select value={visitId} onChange={e=>{setVisitId(e.target.value);setPickupId("");setVerified(false);setToken("")}} className="w-full rounded-xl border p-3"><option value="">Choose care visit</option>{view.visits.map(v=><option key={v.id} value={v.id}>{v.learnerRef} · {v.careDay} · {v.state}</option>)}</select></label>
 {visit&&<><p className="font-semibold">{visit.learnerRef} · {visit.state}</p><label className="block">Care event<select value={kind} onChange={e=>setKind(e.target.value)} className="w-full rounded-xl border p-3">{["meal","nap","hydration","hygiene","activity","observation"].map(k=><option key={k}>{k}</option>)}</select></label>
 <label className="block">Fictional note (optional)<input value={note} onChange={e=>setNote(e.target.value)} maxLength={200} className="w-full rounded-xl border p-3"/></label>
 <button disabled={busy||visit.state==="released"} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsCareNote(id,visit.id,kind,note),"Care event recorded.")}>Record care event</button>
 {view.events.filter(e=>e.visitId===visitId).map(e=><p key={e.id} className="text-sm">{e.kind} · {e.occurredAt} {e.note}</p>)}</>}
 </section>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">4. Pickup: verify then sign off</h2><p className="text-sm text-ink-500">For any uncertainty use a safeguarding hold. There is deliberately no bypass or hold-release action in this pilot.</p>
 <label className="block">Current pickup authorization<select value={pickupId} disabled={!visit} onChange={e=>{setPickupId(e.target.value);const p=activePickups.find(x=>x.id===e.target.value);setCollector(view.collectors.find(c=>c.id===p?.collectorId)?.collectorRef??"");setVerified(false)}} className="w-full rounded-xl border p-3"><option value="">Choose authorization</option>{activePickups.map(a=><option key={a.id} value={a.id}>{view.collectors.find(c=>c.id===a.collectorId)?.collectorRef??"Collector"} · expires {a.expiresAt}</option>)}</select></label>
 <label className="block">Collector fictional identity reference<input value={collector} onChange={e=>{setCollector(e.target.value.toUpperCase());setVerified(false)}} className="w-full rounded-xl border p-3"/></label>
 <button type="button" disabled={busy||visit?.state!=="in_care"} className="rounded-xl border p-3" onClick={()=>setScanning(true)}>Scan pickup QR</button>
 {scanning&&<PickupScanner onClose={()=>setScanning(false)} onToken={value=>{setToken(value);setScanning(false);setVerified(false)}}/>}
 <label className="block">Guardian-issued one-time pass<input value={token} onChange={e=>{setToken(e.target.value.trim());setVerified(false)}} autoComplete="off" className="w-full rounded-xl border p-3"/></label>
 <label className="flex gap-2"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/>I independently checked the synthetic collector identity.</label>
 <label className="block">Safeguarding hold reason<select value={holdReason} onChange={e=>setHoldReason(e.target.value)} className="w-full rounded-xl border p-3">{["safety_concern","identity_mismatch","no_authorization","connectivity_failure","custody_conflict"].map(x=><option value={x} key={x}>{x.replaceAll("_"," ")}</option>)}</select></label>
 <div className="flex flex-wrap gap-3"><button disabled={busy||visit?.state!=="in_care"||!activePickups.some(p=>p.id===pickupId)||!verified||!demo(collector)||!token} className="rounded-xl bg-gold px-4 py-3 font-semibold text-black disabled:opacity-50" onClick={()=>void act(()=>api.sproutsRelease(id,visitId,{pickupId,collectorRef:collector,token,identityConfirmed:true}),"Synthetic release recorded. No real child has been released.")}>Sign off synthetic pickup</button>
 <button disabled={busy||visit?.state!=="in_care"} className="rounded-xl border p-3 font-semibold text-red-600" onClick={()=>void act(()=>api.sproutsHold(id,visitId,holdReason),"Safeguarding hold recorded. Keep supervised.")}>Place safeguarding hold</button></div>
 </section></>}
 <SproutsCarePlans schoolId={id}/>
 <SproutsDevelopmentalLearning key={id} schoolId={id}/>
 <SproutsDiary schoolId={id}/>
 <SproutsIncidents schoolId={id}/>
 <SproutsRollCall schoolId={id}/>
 <SproutsTransport schoolId={id}/>
 <SproutsHomeOwner schoolId={id}/>
 <SproutsOutingRehearsal schoolId={id}/>
 </main>
}
