"use client";
import {useEffect,useState} from "react";
import {isPracticeMode,type SchoolExaminerView} from "@peebee/shared";
import {SchoolFormalResultsPanel} from "@peebee/shared/school-formal-results";
import {api,errorMessage} from "../../lib/api";
export function SchoolExaminerDesk({schoolId}:{schoolId:string}){
 const [view,setView]=useState<SchoolExaminerView|null>(null),[selected,setSelected]=useState(""),[notice,setNotice]=useState("");
 async function load(){if(isPracticeMode())return;try{const data=await api.schoolExaminerSessions(schoolId);setView(data);setSelected(s=>data.sessions.some(x=>x.id===s)?s:"")}catch(e){setView(null);setSelected("");setNotice(errorMessage(e))}}
 useEffect(()=>{void load()},[schoolId]);
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Examiner: independent result review</h2><p className="text-sm">Review teachers’ submitted marks and recorded attendance against frozen rules. You cannot enter marks or change the grading rules, school finance or student credentials.</p><button className="rounded-xl border p-3" onClick={()=>void load()}>Refresh exam list</button>{notice&&<p role="alert">{notice}</p>}{!view?.ready?<p>Exam review unavailable.</p>:<label>Formal exam<select className="w-full rounded-xl border p-3" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Choose exam</option>{view.sessions.map(x=><option key={x.id} value={x.id}>{x.sessionRef} · {x.stage==="compass"?"Campus":x.stage} · {x.pendingCount} pending · {x.startsAt}</option>)}</select></label>}{selected&&view?.sessions.some(x=>x.id===selected)&&<SchoolFormalResultsPanel key={selected} sessionId={selected} api={api} blocked={isPracticeMode} errorMessage={errorMessage}/>}</section>
}
