"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,sproutsIncidentCategories,type SproutsIncidentCategory,type SproutsIncidentPriority,type SproutsIncidentRecord,type SproutsIncidentView,type SproutsStaffIncidentView,type SproutsIncidentOutcome} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const human=(v:string)=>v.replaceAll("_"," ");
export function SproutsIncidents({schoolId}:{schoolId?:string}){
 const [view,setView]=useState<SproutsIncidentView|null>(null),[staff,setStaff]=useState<SproutsStaffIncidentView|null>(null);
 const [visit,setVisit]=useState(""),[category,setCategory]=useState<SproutsIncidentCategory>("injury_observed"),[priority,setPriority]=useState<SproutsIncidentPriority>("attention");
 const [selected,setSelected]=useState(""),[notify,setNotify]=useState(false),[confirmed,setConfirmed]=useState(false),[outcome,setOutcome]=useState<SproutsIncidentOutcome>("followup_documented");
 const [pending,setPending]=useState<{visitId:string;input:SproutsIncidentRecord}|null>(null),[busy,setBusy]=useState(false),[err,setErr]=useState(""),[notice,setNotice]=useState("");
 async function load(){if(isPracticeMode()){setView(null);setStaff(null);return}if(schoolId)setView(await api.sproutsSchoolIncidents(schoolId));else{const v=await api.sproutsStaffIncidents();setStaff(v);setView(v)}}
 useEffect(()=>{void load().catch(e=>setErr(errorMessage(e)))},[schoolId]);
 const child=staff?.visits.find(v=>v.visitId===visit),report=view?.reports.find(v=>v.id===selected);
 function change(){setPending(null);setNotice("")}
 async function work(fn:()=>Promise<unknown>,result:string,finish:()=>void){
  if(isPracticeMode()||busy)return;setBusy(true);setErr("");setNotice("");
  try{await fn();finish();await load();setNotice(result)}catch(e){setErr(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}
 }
 function submit(){if(!child||busy)return;const req=pending??{visitId:child.visitId,input:{requestId:crypto.randomUUID(),responsibilityRevision:child.responsibilityRevision,roomId:child.roomId,category,priority}};setPending(req);void work(()=>api.sproutsReportIncident(req.visitId,req.input),"Fictional concern recorded for school review. No emergency response or message sent.",()=>setPending(null))}
 if(isPracticeMode())return null;
 if(!view?.ready)return err?<p role="alert" className="text-red-600">{err}</p>:null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Care concerns and follow-up</h2><p className="text-sm">Sandbox only. No medical diagnosis, medication instructions or emergency dispatch. Actual safety concerns require the school’s real procedures.</p>
 {err&&<p role="alert" className="text-red-600">{err}</p>}{notice&&<p role="status">{notice}</p>}
 {!schoolId&&<><label>Incident learner<select className="w-full rounded-xl border p-3" value={visit} disabled={busy} onChange={e=>{setVisit(e.target.value);change()}}><option value="">Choose assigned child</option>{staff?.visits.map(v=><option key={v.visitId} value={v.visitId}>{v.learnerRef} · {v.roomRef}</option>)}</select></label>
 <label>Concern category<select className="w-full rounded-xl border p-3" value={category} disabled={busy} onChange={e=>{setCategory(e.target.value as SproutsIncidentCategory);change()}}>{sproutsIncidentCategories.map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>
 <label>School attention<select className="w-full rounded-xl border p-3" value={priority} disabled={busy} onChange={e=>{setPriority(e.target.value as SproutsIncidentPriority);change()}}>{["attention","immediate_attention"].map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>
 <button className="rounded-xl bg-gold p-3 text-black disabled:opacity-50" disabled={busy||!child} onClick={submit}>{pending?"Retry same concern":"Record fictional concern"}</button></>}
 {view.reports.length===0&&<p>No concerns recorded.</p>}
 {view.reports.map(v=><div className="border-t pt-2 space-y-1" key={v.id}><p className="font-semibold">{v.learnerRef} · {human(v.category)}</p><p className="text-sm">{human(v.priority)} · {v.completedAt?"Follow-up documented":v.reviewedAt?"Reviewed, follow-up pending":"Awaiting independent review"}</p><p className="text-sm">{v.familyNotice?"Family in-app notice authorized":"Not shared with family"}</p>
 {schoolId&&!v.completedAt&&<button className="rounded-xl border p-2" disabled={busy} onClick={()=>{setSelected(v.id);setConfirmed(false);setNotify(false)}}>{v.reviewedAt?"Open follow-up":"Open review"}</button>}
 </div>)}
 {schoolId&&report&&!report.completedAt&&<div className="rounded-xl border p-3 space-y-3"><h3 className="font-bold">{report.reviewedAt?"Document follow-up":"Independent review"} · {report.learnerRef}</h3>
 {!report.reviewedAt?<><p>Confidential safeguarding reports are never projected to family. A family notice gives only a broad category and status.</p><label className="flex gap-2"><input type="checkbox" checked={notify} disabled={!report.noticeAllowed||busy} onChange={e=>setNotify(e.target.checked)}/>Allow private in-app family notice</label></>:<label>Follow-up outcome<select className="w-full rounded-xl border p-3" value={outcome} disabled={busy} onChange={e=>setOutcome(e.target.value as SproutsIncidentOutcome)}>{["followup_documented","school_procedure_completed"].map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>}
 <label className="flex gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{report.reviewedAt?"Confirm the fictional follow-up was documented":"Confirm independent review of this fictional report"}</label>
 <button className="rounded-xl bg-gold p-3 text-black disabled:opacity-50" disabled={busy||!confirmed} onClick={()=>void work(()=>report.reviewedAt?api.sproutsCompleteIncident(schoolId,report.id,outcome):api.sproutsReviewIncident(schoolId,report.id,notify&&!!report.noticeAllowed),report.reviewedAt?"Follow-up documented. Pickup holds are unchanged.":"Review recorded. No external alert sent.",()=>{setSelected("");setConfirmed(false);setNotify(false)})}>{report.reviewedAt?"Complete follow-up":"Record independent review"}</button></div>}
 </section>
}
