"use client";
import {useParams} from "next/navigation";
import Link from "next/link";
import {useEffect,useState} from "react";
import {isPracticeMode,type SproutsStaffView} from "@peebee/shared";
import {api,errorMessage} from "../../../../../lib/api";
export default function StaffManagement(){
 const {id}=useParams<{id:string}>();
 const [view,setView]=useState<SproutsStaffView|null>(null),[staff,setStaff]=useState(""),[visit,setVisit]=useState(""),[target,setTarget]=useState(""),[message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function load(){if(isPracticeMode()){setView(null);return;}setView(await api.sproutsStaff(id))}
 useEffect(()=>{void load().catch(e=>setError(errorMessage(e)))},[id]);
 async function act(fn:()=>Promise<unknown>,result:string){if(isPracticeMode())return;setBusy(true);setMessage("");setError("");try{await fn();await load();setMessage(result)}catch(e){setError(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 const current=view?.visits.find(v=>v.visitId===visit);
 const label=(id:string|null)=>view?.members.find(m=>m.id===id)?.staffId??"School owner";
 return <main className="px-4 pb-10 space-y-4">
 <Link href={"/schools/"+encodeURIComponent(id)+"/sprouts"}>Back to Sprouts care</Link>
 <h1 className="text-2xl font-bold">Staff & child accountability</h1>
 <p className="text-sm text-ink-500">Synthetic sandbox only. Use fictional accounts. Registration is not authority to release a child.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{message&&<p role="status">{message}</p>}
 {!view?.ready?<p>Staff responsibility is unavailable.</p>:<>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Caregiver roster</h2>
 <label className="block">Separate verified synthetic account ID<input className="w-full rounded-xl border p-3" value={staff} onChange={e=>setStaff(e.target.value)} /></label>
 <button disabled={busy||!staff} className="rounded-xl bg-gold text-black p-3 font-semibold disabled:opacity-50" onClick={()=>void act(()=>api.sproutsInviteStaff(id,staff),"Synthetic invitation saved. No external message sent.")}>Invite caregiver</button>
 {view.members.map(m=><div className="border-t pt-3 space-y-2" key={m.id}><p>{m.staffId} · {m.status}</p>{m.status==="accepted"&&<button disabled={busy} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsReviewStaff(id,m.id,m.revision,"verified",true),"Independent synthetic identity review recorded.")}>Confirm synthetic identity and role</button>}{m.status!=="revoked"&&<button disabled={busy} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsReviewStaff(id,m.id,m.revision,"revoked",false),"Authority revoked. Review all assigned children immediately.")}>Revoke access</button>}</div>)}
 </section>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Who is responsible now?</h2><p className="text-sm">The owner retains responsibility until a verified caregiver accepts a proposed transfer. A revoked or ineligible assignment requires immediate owner intervention.</p>
 {view.visits.map(v=><div className="border-t pt-3" key={v.visitId}><p>{v.learnerRef} · {v.state}</p><p>Responsible: {label(v.currentMemberId)} {v.currentMemberId&&!v.staffEligible&&<strong className="text-red-600"> · Owner action required</strong>}</p>{v.proposedMemberId&&<p>Awaiting acceptance: {label(v.proposedMemberId)}</p>}</div>)}
 <label className="block">Open synthetic visit<select className="w-full rounded-xl border p-3" value={visit} onChange={e=>setVisit(e.target.value)}><option value="">Choose</option>{view.visits.map(v=><option key={v.visitId} value={v.visitId}>{v.learnerRef} · {v.state}</option>)}</select></label>
 <label className="block">Verified caregiver<select className="w-full rounded-xl border p-3" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose</option>{view.members.filter(m=>m.status==="verified").map(m=><option key={m.id} value={m.id}>{m.staffId}</option>)}</select></label>
 <button disabled={busy||!current||!target} className="rounded-xl bg-gold text-black p-3 font-semibold disabled:opacity-50" onClick={()=>current&&void act(()=>api.sproutsProposeResponsibility(id,current.visitId,target,current.revision),"Transfer proposed; existing responsibility remains until acceptance.")}>Propose handover</button>
 <button disabled={busy||!current?.revision} className="rounded-xl border p-3 disabled:opacity-50" onClick={()=>current&&void act(()=>api.sproutsProposeResponsibility(id,current.visitId,null,current.revision),"Owner resumed responsibility and cancelled pending handover.")}>Owner resumes responsibility</button>
 </section>
 </>}
 </main>
}
