"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SchoolStaffAppointmentsView,type SchoolStaffRole} from "@peebee/shared";
import {api,errorMessage} from "../../lib/api";
const title=(role:SchoolStaffRole)=>({registrar:"Registrar",bursar:"Bursar",academic_coordinator:"Academic coordinator",examiner:"Examiner"})[role];
export function SchoolStaffAppointments({schoolId}:{schoolId:string}){
 const [view,setView]=useState<SchoolStaffAppointmentsView|null>(null),[role,setRole]=useState<SchoolStaffRole>("registrar"),[account,setAccount]=useState(""),[confirmed,setConfirmed]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function load(){if(isPracticeMode())return;setView(await api.schoolStaffAppointments(schoolId))}
 useEffect(()=>{setView(null);setConfirmed({});void load().catch(()=>{})},[schoolId]);
 async function act(fn:()=>Promise<unknown>,msg:string){if(isPracticeMode())return;setBusy(true);setMessage("");try{await fn();await load();setMessage(msg)}catch(e){setMessage(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 if(!view?.ready)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h3 className="font-bold text-lg">Institutional staff appointments</h3><p className="text-sm">Sandbox appointments only. The named verified account must accept before the current school owner independently verifies it. Staff have separate permissions, not school ownership.</p>
 {message&&<p role="status">{message}</p>}
 {view.enabled?<div className="grid gap-3 md:grid-cols-2"><label>Appointment role<select value={role} onChange={e=>setRole(e.target.value as SchoolStaffRole)} className="w-full rounded-xl border px-3 py-2"><option value="registrar">Registrar: admissions and academic calendar</option><option value="bursar">Bursar: subscriptions and tuition obligations</option><option value="academic_coordinator">Academic coordinator: rooms, cohorts and timetable</option><option value="examiner">Examiner: independent formal result review</option></select></label><label>Verified synthetic staff account ID<input value={account} onChange={e=>setAccount(e.target.value)} className="w-full rounded-xl border px-3 py-2"/></label><button disabled={busy||!account.trim()} className="rounded-xl bg-gold text-black px-4 py-3 font-semibold disabled:opacity-50" onClick={()=>void act(async()=>{await api.inviteSchoolStaff(schoolId,account.trim(),role);setAccount("")},"Invitation saved. Staff must accept in their institutional desk.")}>Invite staff account</button></div>:<p>Admin has disabled new staff appointments and delegated authority. Existing appointments can still be revoked.</p>}
 {view.appointments.map(a=><div key={a.id} className="border-t pt-3 space-y-2"><p className="font-semibold">{title(a.role)} · {a.status}</p><p className="break-all text-sm">Account ID: {a.accountId} {!a.eligible&&a.status!=="revoked"?" · authority not current":""}</p>
 {a.status==="accepted"&&a.eligible&&view.enabled&&<><label className="flex gap-2"><input type="checkbox" checked={!!confirmed[a.id]} onChange={e=>setConfirmed({...confirmed,[a.id]:e.target.checked})}/>I independently verified the synthetic account and exact staff role.</label><button className="rounded-xl bg-gold text-black p-3 disabled:opacity-50" disabled={busy||!confirmed[a.id]} onClick={()=>void act(()=>api.reviewSchoolStaff(schoolId,a.id,a.revision,"verified",true),"Staff role verified.")}>Verify staff appointment</button></>}
 {a.status!=="revoked"&&<button className="rounded-xl border p-3" disabled={busy} onClick={()=>void act(()=>api.reviewSchoolStaff(schoolId,a.id,a.revision,"revoked",false),"Staff authority revoked.")}>Revoke staff access</button>}</div>)}
 </section>
}
