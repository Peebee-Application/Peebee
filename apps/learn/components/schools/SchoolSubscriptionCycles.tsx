"use client";
import {useEffect,useRef,useState} from "react";
import {isPracticeMode,estimateSchoolSubscription,type SchoolSubscriptionCycleView,type SchoolSubscriptionOffer} from "@peebee/shared";
import {api,errorMessage,getStoredToken} from "../../lib/api";

const ugx=(v:number)=>"UGX "+v.toLocaleString("en-UG");
export function SchoolSubscriptionCycles({schoolId,offer}:{schoolId:string;offer?:SchoolSubscriptionOffer|null}){
 const [view,setView]=useState<SchoolSubscriptionCycleView|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[confirmedCycle,setConfirmedCycle]=useState("");
 const scope=useRef(""),requests=useRef<Record<string,string>>({}),seq=useRef(0);
 const session=()=>!isPracticeMode()&&getStoredToken()?schoolId+":"+getStoredToken():"";
 async function load(){
  const n=++seq.current,current=session();if(scope.current!==current){scope.current=current;requests.current={};setView(null);setConfirmedCycle("")}
  if(!current)return;
  const next=await api.schoolSubscriptionCycles(schoolId);
  if(n===seq.current&&session()===current)setView(next);
 }
 useEffect(()=>{setView(null);setConfirmedCycle("");void load().catch(e=>setError(errorMessage(e)));const refresh=()=>void load().catch(()=>setView(null));const timer=setInterval(refresh,30000);window.addEventListener("focus",refresh);window.addEventListener("storage",refresh);return()=>{seq.current++;clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("storage",refresh)}},[schoolId,offer?.id,offer?.status]);
 async function act(fn:()=>Promise<unknown>,message:string){if(!session()||session()!==scope.current)return;setBusy(true);setError("");setNotice("");try{await fn();await load();setNotice(message)}catch(e){setError(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready||scope.current!==session()||!view.environment)return null;
 const live=view.environment==="live";
 function settle(q:SchoolSubscriptionCycleView["cycles"][number]){
  const id=q.id+":"+q.revision+":"+q.estimate.totalUgx;
  if(!requests.current[id])requests.current[id]=crypto.randomUUID();
  setConfirmedCycle("");
  if(!live)return act(()=>api.schoolSettleSubscriptionCycle(schoolId,q.contractId,q.id,q.revision,q.estimate.totalUgx),"Sandbox settlement recorded. No real money or school access changed.");
  return act(()=>api.paySchoolSubscriptionCycleIntent(schoolId,q.contractId,{cycleId:q.id,cycleRevision:q.revision,expectedAmountUgx:q.estimate.totalUgx,method:q.estimate.totalUgx===0?"zero_charge":"wallet",fundingPolicy:"owner_wallet",requestId:requests.current[id],confirmed:true}),"Subscription settlement submitted. Review the verified receipt and entitlement.");
 }
 const active=view.contracts.find(c=>c.status==="scheduled_preview"),pending=active&&view.cycles.find(q=>q.contractId===active.id&&q.status==="quoted");
 let estimate=null;if(active)try{estimate=estimateSchoolSubscription(active.plan,view.rosterStudents)}catch{/* plan limit */}
 const canStart=offer?.status==="accepted"&&!active&&!view.contracts.some(c=>c.offerId===offer.id);
 return <section className="rounded-2xl border p-4 space-y-3"><h3 className="font-bold text-lg">{live?"Institutional subscription":"Subscription cycle preview"}</h3><p className="text-sm">{live?"Separate from tuition. Forecasts do not activate school entitlement; only verified payment does.":"Sandbox forecasts and optional test-wallet settlement. No automatic or live charge."}</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <p>Current distinct enrolled academic roster: <strong>{view.rosterStudents.toLocaleString()} students</strong></p><p className="text-sm">Billing count begins at academic enrolment, not class attendance. Late joins and withdrawals affect future forecasts only.</p>
 {canStart&&offer&&<button type="button" disabled={busy||!view.enabled} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.schoolStartSubscriptionPreview(schoolId,offer.id,offer.revision),"Schedule preview started. No funds moved.")}>{live?"Start recurring contract":"Start recurring preview"}</button>}
 {active&&<div className="rounded-xl border p-3 space-y-3"><p className="font-semibold">{active.plan.name} · {active.plan.mode.replaceAll("_"," ")}</p><p>Accepted offer revision {active.offerRevision} · Trial preview ends {active.trialEndsAt} UTC</p><p>Next cycle {active.nextCycle} · due {active.nextDueAt} UTC</p><p>{estimate?ugx(estimate.totalUgx)+" estimated on current roster":"Roster exceeds accepted plan capacity; request new terms."}</p>
 {pending?<div className="border-t pt-3 space-y-2"><p className="font-semibold">Cycle {pending.cycleNumber} frozen forecast: {ugx(pending.estimate.totalUgx)}</p><p>{pending.estimate.studentCount} measured students · {pending.periodStart} to {pending.periodEnd} UTC</p><p>Projected grace until {pending.graceUntil} UTC. No service status changes.</p><button disabled={busy||!view.enabled} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold" onClick={()=>void act(()=>api.schoolAcknowledgeSubscriptionCycle(schoolId,active.id,pending.id,pending.revision,active.revision),"Cycle forecast acknowledged. No charge; next preview scheduled.")}>Acknowledge exact forecast</button></div>:<button disabled={busy||!view.enabled||!active.due||!estimate} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.schoolQuoteSubscriptionCycle(schoolId,active.id,active.revision,active.nextCycle,view.rosterStudents),"Cycle forecast frozen at the current roster.")}>Generate due cycle forecast</button>}
 <button disabled={busy} className="rounded-xl border px-4 py-3" onClick={()=>void act(()=>api.schoolCancelSubscriptionPreview(schoolId,active.id,active.revision),"Schedule preview cancelled. History retained.")}>{live?"Cancel recurring schedule":"Cancel preview schedule"}</button></div>}
 {!active&&!canStart&&<p>Accept a current new school offer to start a recurring preview.</p>}
 {!!view.cycles.length&&<div className="space-y-2"><h4 className="font-bold">Forecast and settlement history</h4>{view.cycles.map(q=><div key={q.id} className="border-t pt-2"><p>{view.contracts.find(c=>c.id===q.contractId)?.plan.name??"Prior terms"} · cycle {q.cycleNumber} · {q.status}</p><p>{q.estimate.studentCount} measured students · {ugx(q.estimate.totalUgx)} · {q.measuredAt} UTC</p>
 {q.settlement?<div className="rounded-xl border p-3 mt-2 space-y-1"><p className="font-semibold">{q.settlement.reconciled?(live?"Verified subscription settlement":"Sandbox settlement confirmed"):"Settlement requires reconciliation — do not pay again"}</p><p>{ugx(q.settlement.amountUgx)} · {q.settlement.method==="zero_charge"?"No charge":live?"Peebee Wallet":"Test wallet"} · {q.settlement.settledAt} UTC</p><p className="break-all text-sm">Receipt: {q.settlement.id}</p></div>:q.settlementPending?<p role="status">Payment pending reconciliation. Do not pay again.</p>:q.settlementEligible&&<div className="rounded-xl border p-3 mt-2 space-y-2"><p>{live?"Settle the exact acknowledged cycle with the authorized owner wallet.":"Settle the exact acknowledged forecast with the sandbox wallet; no school access is activated."}</p><label className="flex items-start gap-2"><input type="checkbox" checked={confirmedCycle===q.id} onChange={e=>setConfirmedCycle(e.target.checked?q.id:"")}/>I confirm {ugx(q.estimate.totalUgx)} from the {live?"owner wallet":"test wallet"}.</label><button disabled={busy||confirmedCycle!==q.id} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void settle(q)}>{q.estimate.totalUgx===0?"Record zero-charge cycle":live?"Pay with Peebee Wallet":"Pay with sandbox wallet"}</button></div>}</div>)}</div>}
 </section>
}
