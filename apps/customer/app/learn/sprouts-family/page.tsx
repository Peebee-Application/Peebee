"use client";
import {validSchoolReference} from "@peebee/shared";
import {useSchoolFormEnvironment} from "../../../lib/school-form-environment";
import {MySchoolTuition} from "../school-schedule/MySchoolTuition";
import {SproutsFamilyLearning} from "./SproutsFamilyLearning";
import {SproutsFamilyCarePlans} from "./SproutsFamilyCarePlans";
import {SproutsHomeFamily} from "./SproutsHomeFamily";
import {SproutsFamilyOutings} from "./SproutsFamilyOutings";
import { useEffect,useState } from "react";
import { isPracticeMode,type SproutsCareView,type SproutsCustodyFamilyView,type SproutsCustodyReason,type SproutsFamilyRoomsView,type SproutsDiaryView,type SproutsFamilyIncidentView } from "@peebee/shared";
import { isCustomerUiPractice } from "../../../lib/practice/mode";
import { api,errorMessage } from "../../../lib/api";
import { QrCode } from "@peebee/shared/qr-code";
export default function SproutsFamilyPage(){
 const env=useSchoolFormEnvironment();
 const [view,setView]=useState<SproutsCareView|null>(null),[err,setErr]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [incidents,setIncidents]=useState<SproutsFamilyIncidentView|null>(null);
 const [diary,setDiary]=useState<SproutsDiaryView|null>(null);
 const [locations,setLocations]=useState<SproutsFamilyRoomsView|null>(null);
 const [custody,setCustody]=useState<SproutsCustodyFamilyView|null>(null),[reason,setReason]=useState<SproutsCustodyReason>("custody_conflict");
 const [link,setLink]=useState(""),[collectorRef,setCollectorRef]=useState(""),[collector,setCollector]=useState(""),[visit,setVisit]=useState(""),[pass,setPass]=useState<null|{token:string;expiresAt:string;id:string}>(null);
 async function load(){if(isCustomerUiPractice()||isPracticeMode()){setView(null);setDiary(null);setIncidents(null);setPass(null);return;}const [v,k,r,d,i]=await Promise.all([api.sproutsFamily(),api.sproutsFamilyCustody().catch(()=>null),api.sproutsFamilyRooms().catch(()=>null),api.sproutsFamilyDiary().catch(()=>null),api.sproutsFamilyIncidents().catch(()=>null)]);setView(v);setCustody(k);setLocations(r);setDiary(d);setIncidents(i)}
 useEffect(()=>{void load().catch(e=>setErr(errorMessage(e)))},[]);
 async function act(work:()=>Promise<unknown>,msg:string){if(isCustomerUiPractice()||isPracticeMode())return;setBusy(true);setErr("");setNotice("");try{await work();await load();setNotice(msg)}catch(e){setErr(errorMessage(e))}finally{setBusy(false)}}
 const g=view?.guardians.find(x=>x.id===link);
 const restricted=!!custody?.restrictions.some(x=>x.schoolId===g?.schoolId&&x.learnerRef===g?.learnerRef);
 const children=view?.guardians.filter(x=>x.status==="verified")??[];
 const collectors=view?.collectors.filter(x=>x.learnerRef===g?.learnerRef&&x.schoolId===g?.schoolId&&x.guardianLinkId===g?.id)??[];
 const visits=view?.visits.filter(x=>x.learnerRef===g?.learnerRef&&x.schoolId===g?.schoolId)??[];
 const current=view?.pickups.filter(x=>x.guardianLinkId===link&&x.status==="authorized")??[];
 return <div className="mx-auto max-w-2xl space-y-4 px-4 pb-10"><h1 className="page-title">Sprouts family</h1><MySchoolTuition kind="sprouts_guardian"/>
 <p className="text-sm text-ink-500">{env==='live'?'Verified family access only. Follow school pickup and safeguarding procedures.':'No live family authorization is confirmed. Practice and sandbox must never be used to collect a real child.'}</p>
 {err&&<p role="alert" className="text-red-600">{err}</p>}{notice&&<p role="status">{notice}</p>}
 {!view?.ready?<p>{env==='live'?'No authorized family care available.':'No sandbox family care available.'}</p>:<>
 {view.guardians.filter(a=>a.status==="invited").map(a=><section className="rounded-2xl border p-4 space-y-3" key={a.id}><p>Invitation for {a.learnerRef}</p><button disabled={busy} onClick={()=>void act(()=>api.sproutsAcceptGuardian(a.id),"Invitation acknowledged. School must now review identity.")} className="rounded-xl bg-gold text-black px-4 py-3 font-semibold">{env==='live'?'Accept guardian invitation':'Accept synthetic guardian invitation'}</button></section>)}
 {view.guardians.filter(a=>a.status==="accepted").map(a=><p className="text-sm" key={a.id}>{a.learnerRef}: awaiting independent school identity review.</p>)}
 <label className="block">Verified learner<select className="w-full rounded-xl border p-3" value={link} onChange={e=>{setLink(e.target.value);setCollector("");setVisit("");setPass(null)}}><option value="">Select learner</option>{children.map(a=><option value={a.id} key={a.id}>{a.learnerRef}</option>)}</select></label>
 {g&&<>
 {locations?.ready&&<section className="rounded-2xl border p-4 space-y-2"><h2 className="font-bold">Current room</h2>{locations.positions.filter(p=>p.schoolId===g.schoolId&&p.learnerRef===g.learnerRef).map(p=><p key={p.schoolId+p.learnerRef}>{p.currentRoomRef??"School has not confirmed location yet."}</p>)}</section>}
 {custody?.ready&&<section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Safeguarding concern</h2><p className="text-sm">Reporting a concern restricts pickup until separate school and Admin review; no legal custody decision is made.</p>{restricted?<p className="font-semibold text-red-600">Pickup restricted. The school must keep the child supervised and review.</p>:<><label className="block">Concern<select className="w-full rounded-xl border p-3" value={reason} onChange={e=>setReason(e.target.value as SproutsCustodyReason)}>{["custody_conflict","suspected_coercion","authority_uncertain"].map(x=><option key={x}>{x}</option>)}</select></label><button disabled={busy} className="rounded-xl border p-3 text-red-600" onClick={()=>void act(async()=>{await api.sproutsFamilyOpenCustody(g.id,reason);setPass(null)},"Pickup restriction recorded. School must review.")}>Report safeguarding concern</button></>}</section>}

 {diary?.ready&&!restricted&&<section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Daily care diary</h2>{diary.entries.filter(e=>e.schoolId===g.schoolId&&e.learnerRef===g.learnerRef).map(e=><div key={e.id} className="border-t pt-2"><p className="font-semibold">{e.category}</p><p className="text-sm">{e.correctedAt?"Corrected by school — entry withdrawn":e.outcome} · {e.recordedAt} UTC</p></div>)}</section>}
 {!restricted&&<SproutsFamilyCarePlans schoolId={g.schoolId} learnerRef={g.learnerRef} guardianLinkId={g.id}/>}
 {!restricted&&<SproutsFamilyOutings schoolId={g.schoolId} learnerRef={g.learnerRef}/>}
 {!restricted&&<SproutsHomeFamily schoolId={g.schoolId} learnerRef={g.learnerRef} guardianLinkId={g.id}/>}
 {incidents?.ready&&!restricted&&<section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">School care notices</h2>{incidents.notices.filter(n=>n.schoolId===g.schoolId&&n.learnerRef===g.learnerRef).map(n=><div key={n.id} className="border-t pt-2"><p className="font-semibold">{n.category.replaceAll("_"," ")}</p><p className="text-sm">{n.completedAt?"School documented follow-up":"School reviewing follow-up"} · reported {n.createdAt} UTC</p></div>)}</section>}
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Approved pickup roster</h2><p className="text-sm">A new collector must be independently reviewed by the school before the collection day.</p>
 <label className="block">Collector reference<input className="w-full rounded-xl border p-3" value={collectorRef} onChange={e=>setCollectorRef(e.target.value.toUpperCase())}/></label>
 <button disabled={busy||!validSchoolReference(env,collectorRef)} onClick={()=>void act(()=>api.sproutsProposeCollector(link,collectorRef),"Collector submitted for school review.")} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50">Propose collector</button>
 {collectors.map(c=><div className="text-sm flex flex-wrap items-center gap-2" key={c.id}><span>{c.collectorRef} · {c.status} {c.approvedDay&&("· "+c.approvedDay)}</span>{c.status!=="revoked"&&<button disabled={busy} onClick={()=>void act(()=>api.sproutsRevokeCollector(c.id),"Collector authorization revoked.")} className="rounded-xl border p-2">Revoke collector</button>}</div>)}
 </section>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Care diary and collection</h2>
 {visits.map(v=><div className="border-t pt-2" key={v.id}><p>{v.careDay} · {v.state} · checked in {v.receivedAt}</p>{view.events.filter(e=>e.visitId===v.id).map(e=><p className="text-sm" key={e.id}>{e.kind} · {e.occurredAt} {e.note}</p>)}</div>)}
 <label className="block">Today's open visit<select className="w-full rounded-xl border p-3" value={visit} onChange={e=>{setVisit(e.target.value);setPass(null)}}><option value="">Choose</option>{visits.filter(v=>v.careDay===view.day&&v.state==="in_care").map(v=><option key={v.id} value={v.id}>{v.learnerRef} · {v.careDay}</option>)}</select></label>
 <label className="block">Previously approved collector<select className="w-full rounded-xl border p-3" value={collector} onChange={e=>{setCollector(e.target.value);setPass(null)}}><option value="">Choose</option>{collectors.filter(c=>c.status==="approved"&&c.approvedDay&&c.approvedDay<view.day).map(c=><option key={c.id} value={c.id}>{c.collectorRef}</option>)}</select></label>
 <button disabled={busy||restricted||!visit||!collector} onClick={()=>void act(async()=>setPass(await api.sproutsAuthorizePickup(link,collector,visit)),"Synthetic pickup authorized for this occasion only.")} className="rounded-xl bg-gold px-4 py-3 text-black font-semibold disabled:opacity-50">Authorize this pickup</button>
 {pass&&!restricted&&<div className="rounded-xl border p-3 space-y-2"><p>Single-use pickup pass. Expires {pass.expiresAt} UTC.</p><p className="break-all">Authorization reference: {pass.id}</p><QrCode value={pass.token} size={160} label="Single-use pickup QR" /><p className="font-mono text-sm break-all">{pass.token}</p><button type="button" className="rounded-xl border p-2" onClick={()=>void navigator.clipboard?.writeText(pass.token)}>Copy pass</button></div>}
 {current.map(a=><div key={a.id} className="text-sm border-t pt-2"><p>Pending authorization until {a.expiresAt} UTC</p><button disabled={busy} className="rounded-xl border p-2" onClick={()=>void act(async()=>{await api.sproutsRevokePickup(a.id);setPass(null)},"Pickup revoked.")}>Revoke pickup</button></div>)}
 </section></>}
 </>}<SproutsFamilyLearning/></div>
}
