"use client";
import {SproutsStaffLearning} from "../../../components/schools/SproutsDevelopmentalLearning";
import {useEffect,useState} from "react";
import {SproutsOutingRehearsal} from "../../../components/schools/SproutsOutingRehearsal";
import {SproutsRollCall} from "../../../components/schools/SproutsRollCall";
import {SproutsIncidents} from "../../../components/schools/SproutsIncidents";
import {SproutsHomeStaff} from "../../../components/schools/SproutsHomeTransport";
import {SproutsStaffTransport} from "../../../components/schools/SproutsTransport";
import {SproutsStaffCarePlans} from "../../../components/schools/SproutsCarePlans";
import {SproutsDiary} from "../../../components/schools/SproutsDiary";
import Link from "next/link";
import {isPracticeMode,type SproutsStaffView,type SproutsStaffRoomsView} from "@peebee/shared";
import {api,errorMessage} from "../../../lib/api";
export default function CaregiverWorkspace(){
 const [locations,setLocations]=useState<SproutsStaffRoomsView|null>(null),[locationConfirmed,setLocationConfirmed]=useState("");
 const [view,setView]=useState<SproutsStaffView|null>(null),[kind,setKind]=useState("meal"),[note,setNote]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 async function load(){if(isPracticeMode()){setView(null);return;}const [v,r]=await Promise.all([api.sproutsStaff(),api.sproutsStaffRooms().catch(()=>null)]);setView(v);setLocations(r);setLocationConfirmed("")}
 useEffect(()=>{void load().catch(e=>setError(errorMessage(e)))},[]);
 async function act(fn:()=>Promise<unknown>,result:string){if(isPracticeMode())return;setBusy(true);setError("");setMessage("");try{await fn();await load();setMessage(result)}catch(e){setError(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 return <main className="px-4 pb-10 space-y-4"><Link href="/schools">Back to schools</Link><h1 className="text-2xl font-bold">Sprouts caregiver workspace</h1><p>Sandbox only. Caregivers cannot manage guardians or approve collectors. A separately authorized home-route rehearsal may record a verified handover at a confirmed stop.</p>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{message&&<p role="status">{message}</p>}
 {view?.ready?<><section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My invitations and roles</h2>{view.members.map(m=><div className="border-t pt-2" key={m.id}><p>{m.schoolId} · {m.status}</p>{m.status==="invited"&&<button disabled={busy} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsAcceptStaff(m.id,m.revision),"Invitation accepted; awaiting independent school review.")}>Accept caregiver role</button>}</div>)}</section>
 {locations?.ready&&<section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My room handovers</h2>{locations.positions.map(p=><div key={p.visitId} className="border-t pt-2"><p>{p.learnerRef} · {p.currentRoomRef??"Location unconfirmed"}</p>{p.proposedRoomRef&&<><p>Proposed destination: {p.proposedRoomRef}</p>{p.proposalCurrent?<><label className="flex gap-2"><input type="checkbox" checked={locationConfirmed===p.visitId} onChange={e=>setLocationConfirmed(e.target.checked?p.visitId:"")}/>Physically confirmed fictional location.</label><button disabled={busy||locationConfirmed!==p.visitId} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsConfirmRoom(p.visitId,p.revision),"Fictional location confirmed.")}>Confirm room move</button></>:<p>Responsibility changed. Ask owner to re-propose.</p>}</>}</div>)}</section>}
 <SproutsStaffCarePlans/>
 <SproutsStaffLearning/>
 <SproutsDiary/>
 <SproutsIncidents/>
 <SproutsRollCall/>
 <SproutsStaffTransport/>
 <SproutsHomeStaff/>
 <SproutsOutingRehearsal/>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My assigned visits</h2><label>Care event<select className="w-full rounded-xl border p-3" value={kind} onChange={e=>setKind(e.target.value)}>{["meal","nap","hydration","hygiene","activity","observation"].map(k=><option key={k}>{k}</option>)}</select></label><label>Fictional note<input className="w-full rounded-xl border p-3" value={note} maxLength={200} onChange={e=>setNote(e.target.value)}/></label>
 {view.visits.map(v=>{const invited=view.members.find(m=>m.id===v.proposedMemberId&&m.status==="verified"),assigned=view.members.some(m=>m.id===v.currentMemberId&&m.status==="verified");return <div className="border-t pt-3 space-y-2" key={v.visitId}><p>{v.learnerRef} · {v.schoolId} · {v.state}</p>
 {invited&&<button disabled={busy} className="rounded-xl bg-gold text-black p-3" onClick={()=>void act(()=>api.sproutsAcceptResponsibility(v.visitId,invited.id,v.revision),"Synthetic responsibility accepted.")}>Accept handover</button>}
 {assigned&&<><p>Current responsibility</p><button disabled={busy} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsStaffCareNote(v.visitId,kind,note),"Care event recorded.")}>Record care event</button><button disabled={busy||v.state!=="in_care"} className="rounded-xl border p-3 text-red-600" onClick={()=>void act(()=>api.sproutsStaffHold(v.visitId,"safety_concern"),"Hold recorded; keep supervised and alert school owner.")}>Place safeguarding hold</button></>}</div>})}</section></>:<p>Caregiver workspace unavailable.</p>}
 </main>
}
