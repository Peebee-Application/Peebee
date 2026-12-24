"use client";
import {useEffect,useState} from "react";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
export function SproutsSafety({canManage}:{canManage:boolean}){
 const [ready,setReady]=useState(false),[minutes,setMinutes]=useState(30),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{adminRequest<{ready:boolean;pickupMinutes:number}>("/admin/sprouts-safety").then(v=>{setReady(v.ready);setMinutes(v.pickupMinutes)}).catch(e=>setMessage(requestErrorMessage(e)))},[]);
 async function save(){setBusy(true);setMessage("");try{await adminRequest("/admin/sprouts-safety",{method:"PUT",body:{pickupMinutes:minutes}});setMessage("Sandbox token window saved.")}catch(e){setMessage(requestErrorMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Sprouts pickup pass</h2><p className="text-sm text-ink-500">Sandbox-only. Previously verified collector, same-day guardian permission and independent staff identity check are mandatory regardless of this window.</p><label className="block">Maximum validity (minutes)<input type="number" min={1} max={120} step={1} value={minutes} disabled={!ready||!canManage||busy} onChange={e=>setMinutes(Number(e.target.value))} className="w-full rounded-xl border p-3"/></label><button disabled={!ready||!canManage||busy} onClick={()=>void save()} className="rounded-xl bg-gold px-4 py-3 font-semibold text-black disabled:opacity-50">Save window</button>{message&&<p role="status">{message}</p>}</section>
}
