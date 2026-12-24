"use client";
import {useEffect,useState} from "react";
import type {SchoolSubscriptionCycleView} from "@peebee/shared";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
export function SchoolCyclePreviews({schoolId,canManage,policyRevision}:{schoolId:string;canManage:boolean;policyRevision?:number}){
 const [view,setView]=useState<SchoolSubscriptionCycleView|null>(null),[selected,setSelected]=useState(""),[checked,setChecked]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 async function load(){setView(await adminRequest<SchoolSubscriptionCycleView>("/admin/school-subscriptions/"+encodeURIComponent(schoolId)+"/cycles"))}
 useEffect(()=>{setView(null);setSelected("");setChecked(false);void load().catch(e=>setMessage(requestErrorMessage(e)))},[schoolId,policyRevision]);
 const schedule=view?.contracts.find(c=>c.id===selected&&c.status==="scheduled_preview");
 async function retire(){if(!schedule||!checked||!canManage)return;setBusy(true);setMessage("");try{await adminRequest("/admin/school-subscriptions/"+encodeURIComponent(schoolId)+"/cycles/"+encodeURIComponent(schedule.id)+"/retire",{method:"POST",body:{revision:schedule.revision,verifiedOwnershipOrStatusChange:true}});await load();setSelected("");setChecked(false);setMessage("Old institutional schedule retired without charge.")}catch(e){setMessage(requestErrorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Institution cycle forecasts</h2><p className="text-sm">Sandbox only. Frozen rosters are separate from tuition and academic access. Optional test-wallet settlement requires the school owner’s explicit approval.</p><p>Current distinct academic roster: {view.rosterStudents}</p>
 {view.contracts.map(c=><p key={c.id}>{c.plan.name} · offer {c.offerRevision} · {c.status.replaceAll("_"," ")} · cycle {c.nextCycle} due {c.nextDueAt} UTC</p>)}
 {view.cycles.map(q=><p className="border-t pt-2" key={q.id}>Cycle {q.cycleNumber} · {q.estimate.studentCount} students · UGX {q.estimate.totalUgx.toLocaleString("en-UG")} · {q.status}{q.settlement&&<span className="block">{q.settlement.reconciled?"Reconciled test settlement":"Settlement requires reconciliation"} · UGX {q.settlement.amountUgx.toLocaleString("en-UG")} · receipt {q.settlement.id}</span>}</p>)}
 <label>Retire a former institution schedule<select className="w-full rounded-xl border p-3" value={selected} onChange={e=>{setSelected(e.target.value);setChecked(false)}}><option value="">Choose</option>{view.contracts.filter(x=>x.status==="scheduled_preview").map(c=><option key={c.id} value={c.id}>{c.plan.name} · offer {c.offerRevision}</option>)}</select></label>
 {schedule&&<><label className="flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>Verified change of school ownership or inactive institution. Current active owners cannot be overridden.</label><button disabled={busy||!checked||!canManage} className="rounded-xl border p-3" onClick={()=>void retire()}>Retire former schedule preview</button></>}
 {message&&<p role="status">{message}</p>}
 </section>
}
