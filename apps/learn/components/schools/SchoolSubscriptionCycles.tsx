"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,estimateSchoolSubscription,type SchoolSubscriptionCycleView,type SchoolSubscriptionOffer} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";

const ugx=(v:number)=>"UGX "+v.toLocaleString("en-UG");
export function SchoolSubscriptionCycles({schoolId,offer}:{schoolId:string;offer?:SchoolSubscriptionOffer|null}){
 const [view,setView]=useState<SchoolSubscriptionCycleView|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 async function load(){if(isPracticeMode())return;setView(await api.schoolSubscriptionCycles(schoolId))}
 useEffect(()=>{void load().catch(e=>setError(errorMessage(e)))},[schoolId,offer?.id,offer?.status]);
 async function act(fn:()=>Promise<unknown>,message:string){if(isPracticeMode())return;setBusy(true);setError("");setNotice("");try{await fn();await load();setNotice(message)}catch(e){setError(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 const active=view.contracts.find(c=>c.status==="scheduled_preview"),pending=active&&view.cycles.find(q=>q.contractId===active.id&&q.status==="quoted");
 let estimate=null;if(active)try{estimate=estimateSchoolSubscription(active.plan,view.rosterStudents)}catch{/* plan limit */}
 const canStart=offer?.status==="accepted"&&!active&&!view.contracts.some(c=>c.offerId===offer.id);
 return <section className="rounded-2xl border p-4 space-y-3"><h3 className="font-bold text-lg">Subscription cycle preview</h3><p className="text-sm">Sandbox forecasts only. Not tuition, an invoice, a payment, or an active subscription. No automatic charge.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <p>Current distinct academic roster: <strong>{view.rosterStudents.toLocaleString()} students</strong></p>
 {canStart&&offer&&<button type="button" disabled={busy||!view.enabled} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.schoolStartSubscriptionPreview(schoolId,offer.id,offer.revision),"Schedule preview started. No funds moved.")}>Start recurring preview</button>}
 {active&&<div className="rounded-xl border p-3 space-y-3"><p className="font-semibold">{active.plan.name} · {active.plan.mode.replaceAll("_"," ")}</p><p>Accepted offer revision {active.offerRevision} · Trial preview ends {active.trialEndsAt} UTC</p><p>Next cycle {active.nextCycle} · due {active.nextDueAt} UTC</p><p>{estimate?ugx(estimate.totalUgx)+" estimated on current roster":"Roster exceeds accepted plan capacity; request new terms."}</p>
 {pending?<div className="border-t pt-3 space-y-2"><p className="font-semibold">Cycle {pending.cycleNumber} frozen forecast: {ugx(pending.estimate.totalUgx)}</p><p>{pending.estimate.studentCount} measured students · {pending.periodStart} to {pending.periodEnd} UTC</p><p>Projected grace until {pending.graceUntil} UTC. No service status changes.</p><button disabled={busy||!view.enabled} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold" onClick={()=>void act(()=>api.schoolAcknowledgeSubscriptionCycle(schoolId,active.id,pending.id,pending.revision,active.revision),"Cycle forecast acknowledged. No charge; next preview scheduled.")}>Acknowledge exact forecast</button></div>:<button disabled={busy||!view.enabled||!active.due||!estimate} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.schoolQuoteSubscriptionCycle(schoolId,active.id,active.revision,active.nextCycle,view.rosterStudents),"Cycle forecast frozen at the current roster.")}>Generate due cycle forecast</button>}
 <button disabled={busy} className="rounded-xl border px-4 py-3" onClick={()=>void act(()=>api.schoolCancelSubscriptionPreview(schoolId,active.id,active.revision),"Schedule preview cancelled. History retained.")}>Cancel preview schedule</button></div>}
 {!active&&!canStart&&<p>Accept a current new school offer to start a recurring preview.</p>}
 {!!view.cycles.length&&<div className="space-y-2"><h4 className="font-bold">Forecast history</h4>{view.cycles.map(q=><div key={q.id} className="border-t pt-2"><p>{view.contracts.find(c=>c.id===q.contractId)?.plan.name??"Prior terms"} · cycle {q.cycleNumber} · {q.status}</p><p>{q.estimate.studentCount} measured students · {ugx(q.estimate.totalUgx)} · {q.measuredAt} UTC</p></div>)}</div>}
 </section>
}
