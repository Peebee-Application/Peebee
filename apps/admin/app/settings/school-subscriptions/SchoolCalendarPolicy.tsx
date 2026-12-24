"use client";
import {useEffect,useState} from "react";
import type {SchoolCalendarView} from "@peebee/shared";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
export function SchoolCalendarPolicy({schoolId,canManage}:{schoolId:string;canManage:boolean}){
 const [view,setView]=useState<SchoolCalendarView|null>(null),[required,setRequired]=useState(false),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const path="/admin/school-calendars/"+encodeURIComponent(schoolId);
 function apply(v:SchoolCalendarView){setView(v);setRequired(v.required)}
 useEffect(()=>{void adminRequest<SchoolCalendarView>(path).then(apply).catch(e=>setMessage(requestErrorMessage(e)))},[path]);
 async function save(){if(!view)return;setBusy(true);setMessage("");try{apply(await adminRequest<SchoolCalendarView>(path,{method:"PUT",body:{revision:view.policyRevision,required}}));setMessage("Academic calendar requirement saved.")}catch(e){setMessage(requestErrorMessage(e));await adminRequest<SchoolCalendarView>(path).then(apply).catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">School academic calendar</h2><p className="text-sm">Optional per-school safeguard for staged academic periods and reporting dates. Enabling it requires currently active admissions and upcoming timetable sessions to match existing intakes.</p><p>{view.intakes.length} configured intakes · {view.unmatchedActiveAdmissions} unmapped active admissions</p>
 <label className="flex gap-2"><input type="checkbox" checked={required} disabled={busy||!canManage} onChange={e=>setRequired(e.target.checked)}/>Require academic calendar for admissions and timetable</label>
 <button disabled={busy||!canManage||required===view.required} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50" onClick={()=>void save()}>Save calendar policy</button>
 {message&&<p role="status">{message}</p>}
 </section>
}
