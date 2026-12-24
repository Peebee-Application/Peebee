"use client";
import { useEffect,useState } from "react";
import { SCHOOL_DELIVERY_MODELS,type SchoolSubscriptionSchool,type SchoolPilotReadiness } from "@peebee/shared";
import { adminRequest,requestErrorMessage } from "../../../lib/admin-request";
type Draft=Omit<SchoolPilotReadiness,"schoolId"|"reviewedAt">;
type Response={ready:boolean;profile:SchoolPilotReadiness|null;activeStudents:number};
export function SchoolReadiness({school,canManage,onSaved}:{school:SchoolSubscriptionSchool;canManage:boolean;onSaved:()=>Promise<void>}) {
 const [view,setView]=useState<Response|null>(null);
 const [draft,setDraft]=useState<Draft>({revision:0,countryCode:"UG",campusLabel:"Demo campus",stages:school.stages,deliveryModels:["physical"],enrolmentLimit:100,status:"candidate"});
 const [busy,setBusy]=useState(false),[err,setErr]=useState(""),[saved,setSaved]=useState(false);
 const path="/admin/school-admissions/"+encodeURIComponent(school.id)+"/readiness";
 function apply(v:Response){setView(v);if(v.profile){const {schoolId:_id,reviewedAt:_date,...p}=v.profile;setDraft(p)}}
 useEffect(()=>{void adminRequest<Response>(path).then(apply).catch(e=>setErr(requestErrorMessage(e)))},[path]);
 async function save(){setBusy(true);setErr("");setSaved(false);try{await adminRequest(path,{method:"PUT",body:draft});apply(await adminRequest<Response>(path));setSaved(true);await onSaved()}catch(e){setErr(requestErrorMessage(e))}finally{setBusy(false)}}
 const disabled=!canManage||busy||!view?.ready;
 return <section className="rounded-2xl border p-4 space-y-4"><h2 className="text-lg font-bold">School pilot readiness • {school.name}</h2>
 <p className="text-sm text-ink-500">Synthetic academic readiness, not real-school licensing or accreditation. Admission capacity is separate from room capacity.</p>
 {err&&<p role="alert" className="text-red-600">{err}</p>}{saved&&<p role="status">Readiness saved.</p>}
 {!view?.ready?<p>Academic admission schema is not ready.</p>:<>
 <p>{view.activeStudents} distinct active sandbox students</p>
 <div className="grid gap-3 md:grid-cols-2">
 <label>Country code<input disabled={disabled} maxLength={2} value={draft.countryCode} onChange={e=>setDraft({...draft,countryCode:e.target.value.toUpperCase()})} className="w-full rounded-xl border px-3 py-2"/></label>
 <label>Demo campus label<input disabled={disabled} value={draft.campusLabel} onChange={e=>setDraft({...draft,campusLabel:e.target.value})} className="w-full rounded-xl border px-3 py-2"/></label>
 <label>Approved enrolment limit<input type="number" min={1} disabled={disabled} value={draft.enrolmentLimit} onChange={e=>setDraft({...draft,enrolmentLimit:Number(e.target.value)})} className="w-full rounded-xl border px-3 py-2"/></label>
 <label>Sandbox approval<select disabled={disabled} value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value as Draft["status"]})} className="w-full rounded-xl border px-3 py-2"><option value="candidate">Candidate</option><option value="pilot_approved">Pilot approved</option><option value="paused">Paused</option></select></label>
 </div>
 <fieldset><legend>Stages</legend><div className="flex flex-wrap gap-4">{school.stages.map(s=><label key={s} className="flex gap-2"><input type="checkbox" disabled={disabled} checked={draft.stages.includes(s)} onChange={e=>setDraft({...draft,stages:e.target.checked?[...draft.stages,s]:draft.stages.filter(x=>x!==s)})}/>{s==="compass"?"Campus":s}</label>)}</div></fieldset>
 <fieldset><legend>Delivery</legend><div className="flex flex-wrap gap-4">{SCHOOL_DELIVERY_MODELS.map(s=><label key={s} className="flex gap-2"><input type="checkbox" disabled={disabled} checked={draft.deliveryModels.includes(s)} onChange={e=>setDraft({...draft,deliveryModels:e.target.checked?[...draft.deliveryModels,s]:draft.deliveryModels.filter(x=>x!==s)})}/>{s.replaceAll("_"," ")}</label>)}</div></fieldset>
 <button disabled={disabled} onClick={()=>void save()} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50">Save pilot readiness</button></>}
 </section>
}
