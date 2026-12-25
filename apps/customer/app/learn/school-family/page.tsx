"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {CalendarDays,FileDown,BookOpen} from 'lucide-react';
import {MySchoolTuition} from '../school-schedule/MySchoolTuition';
import {SchoolStatementHistory} from '../school-schedule/SchoolStatementHistory';
import {api,getStoredToken,TOKEN_KEY} from '../../../lib/api';
import {AUTH_CHANGE_EVENT} from '../../../lib/cart';
import {isCustomerUiPractice} from '../../../lib/practice/mode';
import {isPracticeMode,type SchoolGuardianDashboard,type SchoolGuardianLink} from '@peebee/shared';
import {schoolWeekGroups,schoolDayLabel,schoolTime,schoolDateTime} from './week';
type Session=SchoolGuardianDashboard['sessions'][number];
const practice=()=>isCustomerUiPractice()||isPracticeMode();
const environmentKey='peebee_platform_environment';
function sessionScope(){if(typeof window==='undefined'||practice())return null;const token=getStoredToken();if(!token)return null;return JSON.stringify([token,window.localStorage.getItem(environmentKey)]);}
const labels:Record<string,string>={foundations:'Foundations',academy:'Academy',physical:'On-site school',virtual:'Virtual school',rotating_hybrid:'Rotating hybrid school',onsite:'On site',online:'Online',lesson:'Lesson',exam:'Exam',practical:'Practical',activity:'Activity'};
const label=(context:string)=>labels[context]??context;
const escapes:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>escapes[c]!);
function download(lesson:NonNullable<Session['lesson']>){
 const fields:[string,string][]=[['Objective',lesson.objective],['Explanation',lesson.explanation],['Activity',lesson.activity],['Home practice',lesson.homePractice],['School reference',lesson.sourceReference]];
 const html=`<!doctype html><html lang="en"><meta charset="utf-8"><title>School worksheet</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:700px;margin:32px auto;padding:16px;color:#111;background:#fff}h1{font-size:25px}h2{font-size:18px}p{white-space:pre-wrap;overflow-wrap:anywhere}@media print{body{margin:0;padding:0}}</style><p>Fictional Sandbox school worksheet</p><h1>${escape(lesson.title)}</h1>${fields.filter(([,v])=>v).map(([key,val])=>`<h2>${escape(key)}</h2><p>${escape(val)}</p>`).join('')}</html>`;
 const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='school-worksheet.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function SchoolFamily(){
 const [scope,setScope]=useState<string|null>(null),[scopeRevision,setScopeRevision]=useState(0),[links,setLinks]=useState<SchoolGuardianLink[]>([]),[selected,setSelected]=useState(''),[dashboard,setDashboard]=useState<SchoolGuardianDashboard|null>(null),[confirmed,setConfirmed]=useState<Record<string,boolean>>({}),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[showAll,setShowAll]=useState(false),[loading,setLoading]=useState(true);
 const currentScope=useRef<string|null>(null),selectedRef=useRef(''),seq=useRef(0);
 const clear=useCallback(()=>{selectedRef.current='';setSelected('');setLinks([]);setDashboard(null);setConfirmed({});setNotice('');setBusy(false);setShowAll(false)},[]);
 const refresh=useCallback(async()=>{
  const next=sessionScope(),n=++seq.current;
  if(currentScope.current!==next){currentScope.current=next;clear();setScope(next);setScopeRevision(x=>x+1)}
  if(!next){setLoading(false);return}
  const selection=selectedRef.current;
  const valid=()=>n===seq.current&&sessionScope()===next&&currentScope.current===next;
  try{
   const v=await api.myAcademicGuardians();if(!valid())return;
   const records=v.ready?v.links:[];setLinks(records);
   if(!records.some(r=>r.id===selection&&r.status==='verified')){selectedRef.current='';setSelected('');setDashboard(null);return}
   const detail=await api.academicGuardianDashboard(selection);
   if(valid()&&selectedRef.current===selection&&detail.link.id===selection&&detail.link.status==='verified')setDashboard(detail);
  }catch{if(valid()){clear();setNotice('School records are currently unavailable. Refresh to check access.')}}finally{if(valid())setLoading(false)}
 },[clear]);
 useEffect(()=>{void refresh();const change=()=>{if(sessionScope()!==currentScope.current){++seq.current;clear();setScope(null);setLoading(true);void refresh()}};const f=()=>void refresh();window.addEventListener('focus',f);window.addEventListener('storage',change);window.addEventListener(AUTH_CHANGE_EVENT,change);document.addEventListener('visibilitychange',change);const scopeTimer=setInterval(change,1000),timer=setInterval(f,30000);return()=>{seq.current++;clearInterval(timer);clearInterval(scopeTimer);window.removeEventListener('focus',f);window.removeEventListener('storage',change);window.removeEventListener(AUTH_CHANGE_EVENT,change);document.removeEventListener('visibilitychange',change)}},[refresh,clear]);
 function select(r:SchoolGuardianLink){if(!scope||sessionScope()!==scope)return;selectedRef.current=r.id;setSelected(r.id);setDashboard(null);setShowAll(false);setNotice('');void refresh()}
 async function accept(r:SchoolGuardianLink){if(!scope||sessionScope()!==scope||!confirmed[r.id]||busy)return;const expected=scope;setBusy(true);setNotice('');try{await api.acceptAcademicGuardian(r.id,r.revision);if(sessionScope()===expected){setNotice('Accepted. The school must independently verify your guardian authority.');await refresh()}}catch{if(sessionScope()===expected)setNotice('Could not accept. Refresh and check your invitation.')}finally{if(sessionScope()===expected)setBusy(false)}}
 async function exportLesson(id:string){if(!scope||sessionScope()!==scope||!selected||busy)return;const expected=scope,link=selected;setBusy(true);setNotice('');try{const fresh=await api.academicGuardianDashboard(link);if(sessionScope()!==expected||selectedRef.current!==link)return;const lesson=fresh.link.id===link&&fresh.link.status==='verified'?fresh.sessions.find(s=>s.id===id)?.lesson:null;if(!lesson)throw new Error('Not currently available');download(lesson);setDashboard(fresh);setNotice('Printable worksheet saved. Open the file and print it.')}catch{if(sessionScope()===expected&&selectedRef.current===link){setDashboard(null);setNotice('This worksheet is no longer available. Refresh school access.')}}finally{if(sessionScope()===expected)setBusy(false)}}
 const visible=!!scope&&scope===sessionScope();
 const active=visible&&dashboard&&dashboard.link.id===selected&&links.some(r=>r.id===selected&&r.status==='verified')?dashboard:null;
 const week=schoolWeekGroups(active?.sessions??[]);
 const renderSession=(s:Session)=><article className="rounded-2xl border p-4 space-y-2" key={s.id}>
  <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border px-3 py-1 text-sm font-medium">{label(s.kind)}</span><span className="rounded-full border px-3 py-1 text-sm">{s.plannedAttendance?label(s.plannedAttendance):'Mode not recorded'}</span></div>
  <h4 className="font-semibold">{s.className}</h4><p className="text-sm">{s.sessionRef} · {schoolTime(s.startsAt)}–{schoolTime(s.endsAt)} EAT</p>
  <p className="text-sm">Recorded attendance: {s.attendance??'Not recorded'}{s.actualMode?' · '+label(s.actualMode):''}</p>
  {s.lesson&&<div className="border-t pt-3 space-y-2"><h5 className="font-semibold flex items-center gap-2"><BookOpen size={18}/>{s.lesson.title}</h5><p>{s.lesson.objective}</p><p>{s.lesson.explanation}</p><p>{s.lesson.activity}</p>{s.lesson.homePractice&&<p><b>Home practice:</b> {s.lesson.homePractice}</p>}<p className="text-sm">{s.lesson.sourceReference}</p><button disabled={busy} className="rounded-xl border p-3 flex items-center gap-2" onClick={()=>void exportLesson(s.id)}><FileDown size={18}/>Download printable worksheet</button></div>}
 </article>;
 return <main className="page-shell px-4 pb-10 space-y-4"><h1 className="page-title">School family</h1>
  <p className="text-sm">Private fictional school records. Guardian access is limited to the verified child's admission.</p>
  {visible&&<MySchoolTuition key={scopeRevision} kind="academic_guardian"/>}{visible&&notice&&<p role="status">{notice}</p>}
  {loading?<p role="status">Checking school access…</p>:(!visible||links.length===0)&&<p>No sandbox academic guardian access available.</p>}
  {visible&&links.map(r=><section className="rounded-2xl border p-4 space-y-3" key={r.id}><p className="font-semibold">{r.learnerRef} · {r.termLabel}</p><p>{label(r.stage)} · {r.status}</p>{r.status==='invited'&&<><label className="flex gap-2"><input type="checkbox" checked={!!confirmed[r.id]} onChange={e=>setConfirmed({...confirmed,[r.id]:e.target.checked})}/>I confirm I am authorized to act as this fictional learner's guardian.</label><button className="bg-gold text-black rounded-xl p-3" disabled={busy||!confirmed[r.id]} onClick={()=>void accept(r)}>Accept guardian invitation</button></>}{r.status==='verified'&&<button aria-pressed={selected===r.id} className="rounded-xl border p-3" onClick={()=>select(r)}>{selected===r.id?'Viewing school progress':'View school progress'}</button>}</section>)}
  {active&&<section className="space-y-4"><h2 className="font-bold text-xl">{active.link.learnerRef} · {active.link.termLabel}</h2><p>{label(active.link.stage)}{active.deliveryModel?' · '+label(active.deliveryModel):''}</p>
   {active.admissionStatus==='completed'?<p>Completed academic admission. Current classroom access has ended.</p>:<>
    <section className="rounded-2xl border p-4 space-y-2"><h3 className="font-bold flex items-center gap-2"><CalendarDays size={20}/>This week</h3><p>{schoolDayLabel(week.start)} – {schoolDayLabel(week.end)} · Kampala (EAT)</p><p>{active.link.stage==='foundations'?'Help your child keep a steady school routine, prepare for on-site days and guide approved home practice.':'Help your learner plan independent study, practical work, assessments and school attendance; encourage them to ask their teacher for feedback.'}</p><p className="text-sm">Planned participation is the child’s assigned mode; recorded attendance is a separate school record. A worksheet is not a completed assessment.</p></section>
    {week.days.length===0&&<p>No assigned sessions in this week.</p>}{week.days.map(d=><section className="space-y-2" key={d.date}><h3 className="font-semibold">{schoolDayLabel(d.date)}</h3>{d.sessions.map(renderSession)}</section>)}
    <button aria-expanded={showAll} className="rounded-xl border p-3" onClick={()=>setShowAll(x=>!x)}>{showAll?'Hide assigned schedule':'Show assigned schedule'}</button>
    {showAll&&<section className="space-y-3"><h3 className="font-bold">Assigned schedule</h3>{!active.sessions.length&&<p>No assigned sessions.</p>}{active.sessions.map(s=><div key={s.id} className="space-y-1"><p className="text-sm font-medium">{schoolDateTime(s.startsAt)} EAT</p>{renderSession(s)}</div>)}</section>}
   </>}
   <h3 className="font-bold">Released assessments</h3>{active.results.length===0&&<p>No released results.</p>}{active.results.map(r=><article key={r.sessionId} className="rounded-2xl border p-4">{r.className} · {r.sessionRef}: {r.points}/{r.maxPoints}</article>)}<SchoolStatementHistory key={selected} guardianLinkId={selected}/>{active.progression&&<article className="rounded-2xl border p-4"><h3 className="font-bold">Approved term decision</h3><p>{active.progression.outcome.replaceAll('_',' ')}</p><p>{schoolDateTime(active.progression.finalizedAt)} EAT</p></article>}
  </section>}
 </main>
}
