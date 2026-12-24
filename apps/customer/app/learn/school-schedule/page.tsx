"use client";
import {useEffect,useState} from "react";
import {isPracticeMode} from "@peebee/shared";
import {api,errorMessage} from "../../../lib/api";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
export default function SchoolSchedule(){
 const [view,setView]=useState<Awaited<ReturnType<typeof api.myAcademicAccounts>>|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 async function load(){if(isCustomerUiPractice()||isPracticeMode())return;setView(await api.myAcademicAccounts())}
 useEffect(()=>{void load().catch(e=>setNotice(errorMessage(e)))},[]);
 async function accept(id:string,revision:number){if(isCustomerUiPractice()||isPracticeMode())return;setBusy(true);try{await api.acceptAcademicAccount(id,revision);await load();setNotice('Accepted. Await school verification.')}catch(e){setNotice(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 return <main className="px-4 pb-10 space-y-4"><h1 className="page-title">School schedule</h1><p>Fictional sandbox academic account only. Attendance, teaching and live classroom access are not activated.</p>{notice&&<p role="status">{notice}</p>}{!view?.ready?<p>No sandbox academic account available.</p>:<><section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">School roles</h2>{view.roles.map(r=><div key={r.id} className="border-t pt-3 space-y-2"><p>{r.role} · {r.status}</p><p className="break-all text-sm">School {r.schoolId} · {r.classId??r.admissionId}</p>{r.status==='invited'&&<button disabled={busy} className="rounded-xl bg-gold text-black p-3" onClick={()=>void accept(r.id,r.revision)}>Accept fictional school role</button>}</div>)}</section><section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My scheduled sessions</h2>{!view.sessions.length&&<p>No verified assigned sessions.</p>}{view.sessions.map(s=><div key={s.id} className="border-t pt-3"><p className="font-semibold">{s.sessionRef} · {s.kind}</p><p>{s.startsAt}–{s.endsAt} UTC</p><p>{s.stage==='compass'?'Campus':s.stage} · {s.attendance??'Teaching assignment'}</p></div>)}</section></>}</main>
}
