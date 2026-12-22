"use client";
import { useEffect,useState } from "react";
import { Cake } from "lucide-react";
import { api,errorMessage,getStoredToken } from "../../lib/api";
import { BottomDrawer } from "../BottomDrawer";

type Reminder={event_id:string;title:string;starts_at:string;today:number};
export function ClarionBirthdayReminders({todayOnly=false}:{todayOnly?:boolean}){
  const [rows,setRows]=useState<Reminder[]>([]);
  const [selected,setSelected]=useState<Reminder|null>(null);
  const [wish,setWish]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!getStoredToken())return;
    let active=true;
    void api.getCelebrationBirthdayReminders().then(r=>{if(active)setRows(r.reminders);}).catch(()=>undefined);
    return()=>{active=false;};
  },[]);
  const visible=rows.filter(r=>!todayOnly||r.today);
  if(!visible.length)return null;
  return <section className="space-y-3" aria-label="Your private birthday reminders">
    <div className="clr-sec"><h2><Cake aria-hidden/>Birthday reminders</h2></div>
    <div className="clr-rail">{visible.map(r=><article key={r.event_id} className="clr-card p-4 space-y-2"><span className="clr-meta">{r.today?"Today":"Upcoming"}</span><strong className="clr-title">{r.title}</strong><p className="clr-meta">{new Date(r.starts_at).toLocaleDateString("en-UG",{timeZone:"Africa/Kampala"})}</p><button type="button" className="clr-btn clr-btn--gold" onClick={()=>{setSelected(r);setWish("");setMessage("");}}>Write a wish</button><button type="button" className="clr-btn" disabled={busy} onClick={async()=>{setBusy(true);try{await api.disableCelebrationBirthdayReminder(r.event_id);setRows(previous=>previous.filter(x=>x.event_id!==r.event_id));}catch(e){setMessage(errorMessage(e));}finally{setBusy(false);}}}>Mute reminder</button></article>)}</div>
    <BottomDrawer isOpen={!!selected} onClose={()=>setSelected(null)} title="Birthday wish">
      <p>{selected?.title}</p><label className="block">Your wish<textarea className="clr-field w-full" value={wish} maxLength={1000} onChange={e=>setWish(e.target.value)}/></label>
      <button type="button" className="clr-btn clr-btn--gold" disabled={busy||!wish.trim()} onClick={async()=>{if(!selected)return;setBusy(true);setMessage("");try{await api.writeBirthdayReminderWish(selected.event_id,wish);setMessage("Your wish was saved.");}catch(e){setMessage(errorMessage(e));}finally{setBusy(false);}}}>Send wish</button>
      {message&&<p role="status">{message}</p>}
    </BottomDrawer>
    {!selected&&message&&<p role="status">{message}</p>}
  </section>;
}
