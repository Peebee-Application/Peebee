"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useParams} from "next/navigation";
import {isPracticeMode,type SproutsRoomsView,type SproutsRoom} from "@peebee/shared";
import {api,errorMessage} from "../../../../../lib/api";
export default function RoomsPage(){
 const {id}=useParams<{id:string}>();
 const [view,setView]=useState<SproutsRoomsView|null>(null),[ref,setRef]=useState("DEMO-"),[kind,setKind]=useState<SproutsRoom["kind"]>("indoor"),[cap,setCap]=useState(10),[visit,setVisit]=useState(""),[room,setRoom]=useState(""),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [editRoom,setEditRoom]=useState(""),[editCapacity,setEditCapacity]=useState(1);
 const selected=view?.positions.find(p=>p.visitId===visit),editing=view?.rooms.find(r=>r.id===editRoom);
 async function load(){if(isPracticeMode())return;setView(await api.sproutsRooms(id))}
 useEffect(()=>{void load().catch(e=>setNotice(errorMessage(e)))},[id]);
 async function act(fn:()=>Promise<unknown>,message:string){if(isPracticeMode())return;setBusy(true);setNotice("");try{await fn();await load();setConfirm(false);setNotice(message)}catch(e){setNotice(errorMessage(e));await load().catch(()=>{})}finally{setBusy(false)}}
 return <main className="px-4 pb-10 space-y-4"><Link href={"/schools/"+encodeURIComponent(id)+"/sprouts"}>Back to Sprouts care</Link><h1 className="text-2xl font-bold">Room accounting & roll call</h1><p className="text-sm">Sandbox only. A location proposal never moves a child. The current responsible adult confirms the actual location. Capacity is checked on confirmation.</p>
 {notice&&<p role="status">{notice}</p>}{!view?.ready?<p>Room accountability unavailable.</p>:<>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Fictional rooms and activity areas</h2>
 <label>Room reference<input className="w-full rounded-xl border p-3" value={ref} onChange={e=>setRef(e.target.value.toUpperCase())}/></label>
 <label>Type<select className="w-full rounded-xl border p-3" value={kind} onChange={e=>setKind(e.target.value as SproutsRoom["kind"])}>{["indoor","outdoor","activity"].map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Safe capacity<input type="number" min={1} step={1} className="w-full rounded-xl border p-3" value={cap} onChange={e=>setCap(Number(e.target.value))}/></label>
 <button disabled={busy||!/^DEMO-[A-Z0-9_-]{1,32}$/.test(ref)||cap<1} className="rounded-xl bg-gold text-black p-3" onClick={()=>void act(()=>api.sproutsCreateRoom(id,ref,kind,cap),"Fictional room created.")}>Create room</button>
 {view.rooms.map(r=><p key={r.id}>{r.roomRef} · {r.kind} · {r.occupancy}/{r.capacity} · {r.status}</p>)}
 <label>Room to edit<select className="w-full rounded-xl border p-3" value={editRoom} onChange={e=>{setEditRoom(e.target.value);setEditCapacity(view.rooms.find(r=>r.id===e.target.value)?.capacity??1)}}><option value="">Choose room</option>{view.rooms.map(r=><option key={r.id} value={r.id}>{r.roomRef}</option>)}</select></label>
 {editing&&<><label>Updated capacity<input type="number" className="w-full rounded-xl border p-3" min={1} value={editCapacity} onChange={e=>setEditCapacity(Number(e.target.value))}/></label><button disabled={busy||editCapacity<Math.max(1,editing.occupancy)} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsReviewRoom(id,editing.id,editing.revision,editCapacity,editing.status),"Room capacity saved.")}>Save capacity</button><button disabled={busy||editing.occupancy>0} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsReviewRoom(id,editing.id,editing.revision,editing.capacity,editing.status==="active"?"closed":"active"),"Room availability updated.")}>{editing.status==="active"?"Close room":"Reopen room"}</button></>}
 </section>
 <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">Current location roll call</h2>
 {view.positions.map(p=><div key={p.visitId} className="border-t pt-2"><p>{p.learnerRef} · {p.state}</p><p className={p.currentRoomRef?"":"font-semibold text-red-600"}>{p.currentRoomRef??"Location not yet confirmed"}</p>{p.proposedRoomRef&&<p>Proposed: {p.proposedRoomRef} {p.proposalCurrent?"· awaiting accountable adult":"· responsibility changed; re-propose"}</p>}</div>)}
 <label>Open visit<select className="w-full rounded-xl border p-3" value={visit} onChange={e=>{setVisit(e.target.value);setConfirm(false)}}><option value="">Choose</option>{view.positions.map(p=><option key={p.visitId} value={p.visitId}>{p.learnerRef}</option>)}</select></label>
 <label>Destination<select className="w-full rounded-xl border p-3" value={room} onChange={e=>setRoom(e.target.value)}><option value="">Choose room</option>{view.rooms.filter(r=>r.status==="active").map(r=><option key={r.id} value={r.id}>{r.roomRef} · {r.occupancy}/{r.capacity}</option>)}</select></label>
 <button disabled={busy||!selected||!room} className="rounded-xl bg-gold text-black p-3" onClick={()=>selected&&void act(()=>api.sproutsProposeRoom(id,selected.visitId,room,selected.revision),"Move proposed. Current location remains until confirmation.")}>Propose room move</button>
 {selected?.proposedRoomRef&&selected.proposalCurrent&&!selected.memberId&&<><label className="flex gap-2"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I am the responsible adult and have physically confirmed the fictional location.</label><button disabled={busy||!confirm} className="rounded-xl border p-3" onClick={()=>void act(()=>api.sproutsConfirmRoom(selected.visitId,selected.revision),"Fictional location confirmed.")}>Confirm location</button></>}
 </section></>}</main>
}
