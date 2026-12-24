"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,sproutsRoutineOutcomes,type SproutsDiaryView,type SproutsDiaryCorrectionReason,type SproutsRoutineCategory,type SproutsRoutineRecord,type SproutsStaffDiaryView} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const human=(s:string)=>s.replaceAll("_"," ");
export function SproutsDiary({schoolId}:{schoolId?:string}){
 const [view,setView]=useState<SproutsDiaryView|null>(null),[staff,setStaff]=useState<SproutsStaffDiaryView|null>(null);
 const [visit,setVisit]=useState(""),[category,setCategory]=useState<SproutsRoutineCategory>("meal"),[outcome,setOutcome]=useState("all");
 const [reason,setReason]=useState<SproutsDiaryCorrectionReason>("entry_error"),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [pending,setPending]=useState<{visitId:string;input:SproutsRoutineRecord}|null>(null);
 async function load(){if(isPracticeMode()){setView(null);setStaff(null);return;}if(schoolId)setView(await api.sproutsSchoolDiary(schoolId));else{const v=await api.sproutsStaffDiary();setStaff(v);setView(v);}}
 useEffect(()=>{void load().catch(e=>setError(errorMessage(e)))},[schoolId]);
 const child=staff?.visits.find(v=>v.visitId===visit);
 function change(){setPending(null);setNotice("");}
 async function add(){
  if(isPracticeMode()||!child||busy)return;
  const request=pending??{visitId:child.visitId,input:{requestId:crypto.randomUUID(),responsibilityRevision:child.responsibilityRevision,roomId:child.roomId,category,outcome}};
  setPending(request);setBusy(true);setError("");setNotice("");
  try{await api.sproutsRecordRoutine(request.visitId,request.input);setPending(null);setNotice("Routine recorded.");await load()}catch(e){setError(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}
 }
 async function correct(id:string){
  if(!schoolId||isPracticeMode()||busy)return;setBusy(true);setNotice("");setError("");
  try{await api.sproutsCorrectRoutine(schoolId,id,reason);setNotice("Correction recorded. Original history retained.");await load()}catch(e){setError(errorMessage(e))}finally{setBusy(false)}
 }
 if(isPracticeMode())return null;
 if(!view?.ready)return error?<p role="alert" className="text-red-600">{error}</p>:null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Daily care diary</h2><p className="text-sm">Fictional routines only. No medical or safeguarding details.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {!schoolId&&<><label>Assigned child<select className="w-full rounded-xl border p-3" value={visit} disabled={busy} onChange={e=>{setVisit(e.target.value);change()}}><option value="">Choose an assigned visit</option>{staff?.visits.map(v=><option key={v.visitId} value={v.visitId}>{v.learnerRef} · {v.roomRef}</option>)}</select></label>
 <label>Routine<select className="w-full rounded-xl border p-3" value={category} disabled={busy} onChange={e=>{const v=e.target.value as SproutsRoutineCategory;setCategory(v);setOutcome(sproutsRoutineOutcomes[v][0]);change()}}>{Object.keys(sproutsRoutineOutcomes).map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Outcome<select className="w-full rounded-xl border p-3" value={outcome} disabled={busy} onChange={e=>{setOutcome(e.target.value);change()}}>{sproutsRoutineOutcomes[category].map(v=><option key={v}>{v}</option>)}</select></label>
 <button className="rounded-xl bg-gold text-black p-3 disabled:opacity-50" disabled={busy||!child} onClick={()=>void add()}>{pending?"Retry same routine":"Record routine"}</button></>}
 {schoolId&&<label>Correction reason<select className="w-full rounded-xl border p-3" value={reason} disabled={busy} onChange={e=>setReason(e.target.value as SproutsDiaryCorrectionReason)}>{["entry_error","duplicate","wrong_routine"].map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>}
 {view.entries.length===0&&<p>No recorded routines.</p>}
 {view.entries.filter(e=>schoolId||!visit||e.visitId===visit).map(e=><div className="border-t pt-2 space-y-1" key={e.id}><p className="font-semibold">{e.learnerRef} · {e.category}</p><p className="text-sm">{e.correctedAt?"Corrected by school — entry withdrawn":e.outcome} · {e.recordedAt} UTC</p>{schoolId&&!e.correctedAt&&<button className="rounded-xl border p-2" disabled={busy} onClick={()=>void correct(e.id)}>Withdraw incorrect entry</button>}</div>)}
 </section>
}
