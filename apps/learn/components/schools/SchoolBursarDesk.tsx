"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SchoolSubscriptionCycleView} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const ugx=(n:number)=>"UGX "+n.toLocaleString("en-UG");
export function SchoolBursarDesk({schoolId}:{schoolId:string}){
 const [view,setView]=useState<SchoolSubscriptionCycleView|null>(null),[message,setMessage]=useState("");
 async function load(){if(isPracticeMode())return;setMessage("");try{setView(await api.schoolBursarView(schoolId))}catch(e){setView(null);setMessage(errorMessage(e))}}
 useEffect(()=>{setView(null);void load()},[schoolId]);
 return <section className="rounded-2xl border p-4 space-y-3"><h3 className="text-lg font-bold">Bursar: institution subscription records</h3><p className="text-sm">Read-only Sandbox forecasts and receipts. No learner records, personal wallet balances, payouts, payments, or subscription changes.</p><button className="rounded-xl border px-4 py-2" onClick={()=>void load()}>Refresh records</button>{message&&<p role="alert">{message}</p>}{!view?.ready?<p>Institution subscription records unavailable.</p>:<><p>{view.rosterStudents} distinct academic enrolments</p>{view.contracts.map(c=><p key={c.id} className="font-semibold">{c.plan.name} · {c.status.replaceAll("_"," ")} · next cycle {c.nextCycle}</p>)}{view.cycles.map(q=><div key={q.id} className="rounded-xl border p-3"><p>Cycle {q.cycleNumber} · {q.status} · {ugx(q.estimate.totalUgx)}</p><p>{q.estimate.studentCount} measured students · {q.periodStart} to {q.periodEnd}</p>{q.settlement?<p>{q.settlement.reconciled?"Reconciled sandbox receipt":"Settlement needs reconciliation"} · {ugx(q.settlement.amountUgx)} · <span className="break-all">{q.settlement.id}</span></p>:<p>No recorded settlement</p>}</div>)}</>}</section>
}
