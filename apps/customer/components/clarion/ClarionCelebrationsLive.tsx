"use client";

import { useCallback, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { Cake, CalendarDays, ChevronRight, Heart, Plus, TicketCheck, UsersRound } from "lucide-react";
import { useRegisterNavPrimaryAction, useRegisterNavBack } from "../../lib/nav-primary-action";
import { ClarionWebSurface } from "../../lib/clarion-web-surface";
import { useClarionSingleView } from "./clarion-single-view";
import "./clarion-celebrations.css";
import { CelebrationCover } from "./CelebrationCover";
import { CelebrationInviteContact } from "./CelebrationInviteContact";
import { ClarionBirthdayReminders } from "./ClarionBirthdayReminders";
import { BottomDrawer } from "../BottomDrawer";
import { BookingDateTimePicker } from "../places/BookingDateTimePicker";
import { Select } from "@peebee/shared/select";
import { startQrCamera,type QrCameraHandle } from "@peebee/shared/qr";
import { shareLink } from "../../lib/channels";
import { api,getStoredToken } from "../../lib/api";

type EventSummary = { id: string; template: "birthday" | "wedding"; title: string; starts_at: string; status: string; occasion?: Occasion };
type Content = { entries: {id:string;kind:"update"|"comment";text:string;hidden:number;name:string|null}[]; wishes: {guest_id:string;name:string;text:string;hidden:number}[] };
const OCCASIONS = {birthday:"Birthday",wedding:"Wedding",anniversary:"Anniversary",graduation:"Graduation",baby_shower:"Baby shower",retirement:"Retirement",memorial:"Remembrance",other:"Other celebration"} as const;
type Occasion=keyof typeof OCCASIONS;
type EventDetail = {checkInStaff?:{id:string;name:string}[];birthdayReminderReady:boolean;birthdayReminderEnabled:boolean;giftsReady:boolean;giftsEnabled:boolean;gifts:{id:string;name:string;amount_ugx:number;created_at:string}[]; profile:{occasion:Occasion;story:string}|null; owner: boolean; contentReady:boolean; event: EventSummary & { venue: string|null }; guests: { id: string; name: string; status: string; invite_version: number; checked_in_at: string | null }[]; wishes: { name: string; text: string }[]; preview: { title: string; venue: null; attendees: null; guestState: string } };
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new Error("Sign in to manage a Celebration.");
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: "no-store",
  });
  if (!response.ok) throw new Error(response.status === 404 ? "Celebrations are not available yet." : "Could not complete that action.");
  return response.json() as Promise<T>;
}

export function ClarionCelebrationsLive({query=""}: {query?:string} = {}) {
  const web=useContext(ClarionWebSurface);
  const [creating,setCreating]=useState(false);
  const [loading,setLoading]=useState(true);
  const [inviteOpen,setInviteOpen]=useState(false);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [profilesReady,setProfilesReady]=useState(false);
  const [selected, setSelected] = useState("");
  const detailRequest = useRef(0);
  const actionLock = useRef(false);
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"Guestbook"|"Comments"|"Updates"|null>(null);
  const [content, setContent] = useState<Content|null>(null);
  const [kind,setKind] = useState<Occasion>("birthday");
  const [startsAt,setStartsAt] = useState<string|null>(null);
  const [ugandaInitial,setUgandaInitial]=useState(()=>new Date(Date.now()+3*60*60*1000+60*1000).toISOString().slice(0,16));
  const openCreate=()=>{setUgandaInitial(new Date(Date.now()+3*60*60*1000+60*1000).toISOString().slice(0,16));setCreating(true);};
  const [confirmCancel,setConfirmCancel] = useState(false);
  const [staffOpen,setStaffOpen]=useState(false);
  const [contacts,setContacts]=useState<{recipientId:string;name:string}[]>([]);
  const [staffId,setStaffId]=useState("");
  const [scannerOpen,setScannerOpen]=useState(false);
  const [scanError,setScanError]=useState("");
  const videoRef=useRef<HTMLVideoElement>(null);
  const scanHandlerRef=useRef<(raw:string)=>void>(()=>{});
  useEffect(()=>{
    if(!scannerOpen)return;
    let disposed=false;
    let handle:QrCameraHandle|null=null;
    if(!videoRef.current)return;
    void startQrCamera(videoRef.current,raw=>{if(!disposed)scanHandlerRef.current(raw);}).then(cam=>{if(disposed)cam.stop();else handle=cam;}).catch(()=>{if(!disposed)setScanError("Camera unavailable. Use the staffed roster instead.");});
    return()=>{disposed=true;handle?.stop();};
  },[scannerOpen]);
  const load = useCallback(async () => {
    try { const result=await request<{ events: EventSummary[]; profilesReady:boolean }>("/clarion/celebrations");setEvents(result.events);setProfilesReady(result.profilesReady); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load Celebrations."); }
    finally {setLoading(false);}
  }, []);
  const loadDetail = useCallback(async (eventId: string) => {
    const generation=++detailRequest.current;
    const next=await request<EventDetail>(`/clarion/celebrations/${encodeURIComponent(eventId)}`);
    if (generation===detailRequest.current) setDetail(next);
  }, []);
  useEffect(() => {
    let active = true;
    void request<{ events: EventSummary[];profilesReady:boolean }>("/clarion/celebrations")
      .then(result => { if (active) {setEvents(result.events);setProfilesReady(result.profilesReady);setLoading(false);} })
      .catch(e => { if (active) {setError(e instanceof Error ? e.message : "Could not load Celebrations.");setLoading(false);} });
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    if(actionLock.current)return; actionLock.current=true;
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { actionLock.current=false;setBusy(false); }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!startsAt) { setError("Choose an event date and time."); return; }
    const form = e.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      const result = await request<{ id: string }>("/clarion/celebrations", "POST", {
        template: kind==="birthday"?"birthday":"wedding", occasion:kind, ...(profilesReady?{story:data.get("story")} : {}), title: data.get("title"),
        startsAt: new Date(String(startsAt)+":00+03:00").toISOString(), venue: data.get("venue"),
      });
      form.reset(); setStartsAt(null); setCreating(false); await load(); setSelected(result.id); await loadDetail(result.id); setNotice("Draft created. Add guests, then publish.");
    });
  }
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      const result = await request<{ link: string }>(`/clarion/celebrations/${selected}/invites`, "POST", { name: data.get("name"), ...(data.get("savedContactId") ? {savedContactId:data.get("savedContactId")} : data.get("email") ? {email:data.get("email")} : {phone:data.get("phone")}) });
      setLink(new URL(result.link, window.location.origin).toString());
      setNotice("Invite link ready. It has not been sent."); setInviteOpen(false);
      form.reset(); await loadDetail(selected);
    });
  }
  async function loadContent(eventId: string) {
    setContent(await request<Content>(`/clarion/celebrations/${eventId}/content`));
  }
  async function openContent(next: "Guestbook"|"Comments"|"Updates") {
    setContent(null); setPanel(next);
    await run(async()=>loadContent(selected));
  }
  async function reissue(guestId:string) {
    await run(async()=>{
      const result = await request<{link:string}>(`/clarion/celebrations/${selected}/guests/${guestId}/reissue`,"POST");
      setLink(new URL(result.link,window.location.origin).toString());
      await loadDetail(selected); setNotice("New link ready. The previous link and pass no longer work.");
    });
  }
  async function shareInvite() {
    const result=await shareLink("Private Peebee invitation",new URL(link).pathname+new URL(link).search);
    setNotice(result==="shared"?"Share completed on this device. Delivery is not confirmed.":result==="copied"?"Link copied. Invitation has not been sent.":"Sharing was cancelled or unavailable.");
  }
  async function copyLink() {
    await run(async () => {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied. The invite has not been sent and no RSVP has been received.");
    });
  }
  async function admitPass(pass:string) {
    await run(async()=>{
      const result=await request<{result:string;name?:string}>(`/clarion/celebrations/${selected}/check-in`,"POST",{pass});
      setNotice(result.result==="admitted"?`${result.name} admitted.`:result.result==="already_admitted"?`${result.name} was already admitted.`:"Pass invalid or expired.");
      await loadDetail(selected);
    });
  }
  useEffect(()=>{
    scanHandlerRef.current=(raw:string)=>{
      setScannerOpen(false);
      void admitPass(raw.trim());
    };
  });
  async function checkIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const pass = String(new FormData(form).get("pass") ?? "").trim();
    await admitPass(pass);form.reset();
  }
  async function manual(guestId: string, version: number) {
    await run(async () => {
      const result = await request<{ result: string; name?: string }>(`/clarion/celebrations/${selected}/check-in/manual`, "POST", { guestId, version });
      setNotice(result.result === "admitted" ? `${result.name} admitted at the staffed desk.` : result.result === "already_admitted" ? `${result.name} was already admitted.` : "Admission refused. Refresh the roster.");
      await loadDetail(selected);
    });
  }
  function back(){if(actionLock.current)return;detailRequest.current++;setSelected("");setDetail(null);setLink("");setPanel(null);setNotice("");setError("");setConfirmCancel(false);setStaffOpen(false);setScannerOpen(false);setInviteOpen(false);}
  useClarionSingleView(!!selected);
  useRegisterNavBack(!!selected,back);
  useRegisterNavPrimaryAction(web?null:detail && selected ? (detail.event.status==="draft"&&detail.owner?{tone:"gold",label:"Publish privately",icon:Heart,disabled:busy,onClick:()=>run(async()=>{await request(`/clarion/celebrations/${selected}/publish`,"POST");await loadDetail(selected);await load();setNotice("Published privately. No invitations sent.");})}:detail.event.status==="published"?{tone:"gold",label:detail.owner?"Prepare invite":"Scan guest pass",icon:detail.owner?UsersRound:TicketCheck,disabled:busy,onClick:()=>detail.owner?setInviteOpen(true):(setScanError(""),setScannerOpen(true))}:null):!selected?{tone:"gold",label:"Create celebration",icon:Plus,onClick:openCreate}:null);
  const visibleEvents=events.filter(item=>item.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="celebration-live space-y-4" {...(selected?{"data-clarion-immersive":""}:{})}>
    {!selected&&<>
      <section className="celebration-hero celebration-live-hero"><div className="celebration-hero-copy"><Cake aria-hidden size={32}/><h2>Make the moment count</h2><p>Bring your loved ones together for the occasions that matter. Invite privately, collect wishes and manage your guests.</p></div>{web&&<button className="ph-primary" type="button" onClick={openCreate}>Create celebration</button>}</section>
      <ClarionBirthdayReminders/>
      <p className="clr-meta">Private invitations · Phone or email verification · Optional gifts</p>
    </>}
    <BottomDrawer isOpen={creating} onClose={()=>setCreating(false)} title="Create private Celebration">
    <form onSubmit={create} className="space-y-3" aria-label="Create private Celebration">
      <h2 className="clr-h3">Create private Celebration</h2>
      <div className="celebration-field"><span id="celebration-occasion-label">Occasion</span><Select value={kind} onValueChange={(value)=>setKind(value as Occasion)} aria-labelledby="celebration-occasion-label" aria-label="Occasion" sizing="stretch" className="celebration-select">{(Object.keys(OCCASIONS) as Occasion[]).filter(value=>profilesReady||value==="birthday"||value==="wedding").map(value=><option key={value} value={value}>{OCCASIONS[value]}</option>)}</Select></div>
      <label className="block">Title<input name="title" className="clr-field w-full" required maxLength={120} /></label>
      {profilesReady && <label className="block">Invitation story<textarea name="story" className="clr-field w-full" maxLength={2000}/></label>}
      <div className="celebration-field"><BookingDateTimePicker label="Date and time (Uganda)" value={startsAt} min="1900-01-01T00:00" max="2199-12-31T23:59" initial={ugandaInitial} quickNavigate onChange={setStartsAt}/><small>All event times are in East Africa Time (EAT).</small></div>
      <label className="block">Exact venue<input name="venue" className="clr-field w-full" required maxLength={240} /></label>
      <button className="clr-btn clr-btn--gold" disabled={busy||!startsAt}>Create draft</button>
    </form></BottomDrawer>
    {!selected&&<section className="space-y-3" aria-label="Your Celebrations">
      <h2 className="clr-h3">Your Celebrations</h2>
      {loading?<p role="status">Loading your celebrations…</p>:!error&&!visibleEvents.length?<p className="clr-empty">{events.length?"No matching celebrations.":"Your celebrations will appear here."}</p>:null}
      <div className="celebration-grid">{visibleEvents.map(item => <button key={item.id} type="button" className="celebration-event-card" disabled={busy} onClick={() => { setSelected(item.id); setDetail(null); setLink(""); setPanel(null); setError("");setNotice("");setConfirmCancel(false); void loadDetail(item.id).catch(e => setError(String(e))); }}><CelebrationCover occasion={item.occasion??item.template}/><div className="celebration-event-body"><div className="celebration-event-text"><span className="celebration-card-meta">{OCCASIONS[item.occasion??item.template]} <span className="celebration-status">{item.status}</span></span><strong>{item.title}</strong><span>{new Date(item.starts_at).toLocaleString("en-UG",{timeZone:"Africa/Kampala"})}</span></div><ChevronRight aria-hidden/></div></button>)}</div>
      {error&&<button className="clr-btn" type="button" onClick={()=>{setError("");setLoading(true);void load();}}>Try again</button>}
    </section>}
    {selected&&!detail&&<div className="clr-inset">{error?<button className="clr-btn" onClick={()=>{setError("");void loadDetail(selected).catch(e=>setError(String(e)));}}>Try again</button>:<p role="status">Opening celebration…</p>}</div>}
    {detail && selected && <section className="celebration-page space-y-4" aria-label="Manage Celebration">
      {web&&<button type="button" className="clr-btn" onClick={back} disabled={busy}>Back to celebrations</button>}<header className="celebration-detail-head"><CelebrationCover occasion={detail.profile?.occasion??detail.event.occasion??detail.event.template}/><span className="celebration-kind">{detail.profile?OCCASIONS[detail.profile.occasion]:OCCASIONS[detail.event.template]} · {detail.event.status}</span><h2>{detail.event.title}</h2><p><CalendarDays aria-hidden size={18}/> {new Date(detail.event.starts_at).toLocaleString()}</p>{detail.event.venue&&<p>{detail.event.venue}</p>}{detail.profile?.story && <p className="celebration-story">{detail.profile.story}</p>}</header>
      <div className="celebration-statgrid"><div><UsersRound aria-hidden/><strong>{detail.guests.length}</strong><span>Guests</span></div><div><Heart aria-hidden/><strong>{detail.guests.filter(g=>g.status==="yes").length}</strong><span>RSVP yes</span></div><div><TicketCheck aria-hidden/><strong>{detail.guests.filter(g=>g.checked_in_at).length}</strong><span>Admitted</span></div></div>
      {detail.owner && <><div className="clr-inset" aria-label="Organizer guest-view preview">
        <strong>Guest-view preview before verification</strong>
        <p>{detail.preview.title}</p><p>Venue and attendees hidden before verification. The exact venue follows the configured RSVP policy.</p>
      </div>
      
      {detail.event.status==="draft"&&web&&<button type="button" className="clr-btn clr-btn--gold" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/publish`,"POST");await loadDetail(selected);await load();setNotice("Published privately. No invitations sent.");})}>Publish privately</button>}
      {detail.event.status!=="cancelled" && <>{(web||detail.event.status==="draft")&&<button className="clr-btn" type="button" onClick={()=>setInviteOpen(true)}>Prepare invite</button>}<BottomDrawer isOpen={inviteOpen} onClose={()=>setInviteOpen(false)} title="Prepare guest invite"><form onSubmit={invite} className="space-y-2" aria-label="Prepare guest invite">
        <h3 className="clr-h3">Prepare invite</h3>
        {inviteOpen&&<CelebrationInviteContact busy={busy}/>}
        <button className="clr-btn clr-btn--gold" disabled={busy}>Create invite link</button>
      </form></BottomDrawer></>}
      {link && <div className="space-y-2"><p className="break-all">{link}</p><button className="clr-btn" type="button" onClick={copyLink}>Copy link</button><button type="button" className="clr-btn" onClick={shareInvite}>Share invitation</button></div>}{detail.event.status!=="cancelled" && <button type="button" className="clr-btn" onClick={()=>setConfirmCancel(true)}>Cancel celebration</button>}</>}
      {detail.owner && detail.event.status!=="cancelled" && <button type="button" className="clr-btn" onClick={()=>{setStaffOpen(true);void api.getWalletContacts().then(r=>setContacts(r.contacts)).catch(()=>setError("Saved contacts could not load."));}}>Manage check-in staff</button>}
      <BottomDrawer isOpen={staffOpen} onClose={()=>setStaffOpen(false)} title="Check-in staff">
        <p>Choose a saved Peebee contact. Staff can admit invited guests but cannot see gift records or manage the event.</p>
        {contacts.map(person=><label key={person.recipientId} className="celebration-choice"><input type="radio" name="celebration-staff" value={person.recipientId} checked={staffId===person.recipientId} onChange={()=>setStaffId(person.recipientId)}/><span>{person.name}</span></label>)}
        {!contacts.length&&<p>No saved contacts. Add the person in Peebee Wallet first.</p>}
        <button type="button" className="clr-btn clr-btn--gold" disabled={busy||!staffId} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/staff`,"POST",{userId:staffId,allow:true});await loadDetail(selected);setStaffId("");setNotice("Check-in access granted.");})}>Grant check-in access</button>
        {detail.checkInStaff?.map(person=><div key={person.id} className="flex gap-2 items-center justify-between"><span>{person.name}</span><button type="button" className="clr-btn" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/staff`,"POST",{userId:person.id,allow:false});await loadDetail(selected);})}>Remove</button></div>)}
        {error&&<p role="alert">{error}</p>}
      </BottomDrawer>
      {detail.event.status==="published" && <><h3 className="clr-h3">Staff check-in</h3>{(web||detail.owner)&&<button type="button" className="clr-btn" disabled={busy} onClick={()=>{setScanError("");setScannerOpen(true);}}>Scan guest pass</button>}
      <BottomDrawer isOpen={scannerOpen} onClose={()=>setScannerOpen(false)} title="Scan guest pass"><video ref={videoRef} className="w-full rounded-xl bg-black" playsInline muted aria-label="Guest pass camera"/><p>Point your camera at the guest’s Peebee pass. An online check is required.</p>{scanError&&<p role="alert">{scanError}</p>}</BottomDrawer>
      <form onSubmit={checkIn} className="space-y-2"><label className="block">Scan result or pass text<input name="pass" className="clr-field w-full" required /></label><button className="clr-btn" disabled={busy}>Check pass online</button></form>
      <p className="clr-meta">If the camera fails, staff can confirm the guest’s name and admit from this live roster. Offline admission is not supported.</p></>}
      <ul className="space-y-2">{detail.guests.map(g => <li className="clr-inset" key={g.id}><span>{g.name} · {g.checked_in_at ? "Admitted" : g.status === "yes" ? "RSVP yes" : g.status === "no" ? "RSVP no" : g.status==="revoked"?"Revoked":"Invite ready"}</span>{detail.event.status==="published" && g.status === "yes" && !g.checked_in_at && <button className="clr-btn ml-2" type="button" disabled={busy} onClick={() => manual(g.id, g.invite_version)}>Admit at desk</button>}{detail.owner && detail.event.status!=="cancelled" && !g.checked_in_at && <div className="flex flex-wrap gap-2 mt-2"><button type="button" className="clr-btn" disabled={busy} onClick={()=>reissue(g.id)}>Reissue link</button>{g.status!=="revoked" && <button type="button" className="clr-btn" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/guests/${g.id}/revoke`,"POST");await loadDetail(selected);setNotice("Invitation revoked.");})}>Revoke</button>}</div>}</li>)}</ul>
      {detail.owner && detail.birthdayReminderReady && detail.event.status==="published" && <section className="clr-inset space-y-2"><h3 className="clr-h3">Birthday reminders</h3><p>Invited guests can choose to receive a reminder on this birthday. It never makes the birthday public.</p><button type="button" className="celebration-toggle" role="switch" aria-checked={detail.birthdayReminderEnabled} aria-label="Allow guests to opt in to birthday reminders" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/birthday-reminder/settings`,"POST",{enabled:!detail.birthdayReminderEnabled});await loadDetail(selected);})}>{detail.birthdayReminderEnabled?"Turn off reminders":"Allow guests to opt in"}</button></section>}
      {detail.owner && (detail.giftsReady||detail.giftsEnabled||detail.gifts?.length>0) && <section className="clr-inset space-y-2" aria-label="Optional gifts"><h3 className="clr-h3">Optional gifts</h3><p>Gifts go to your own named Peebee wallet. Guests will see your name before confirming; RSVP and entry never require payment.</p>{(detail.giftsReady||detail.giftsEnabled) && detail.event.status!=="cancelled" && <button type="button" className="celebration-toggle" disabled={busy} role="switch" aria-checked={detail.giftsEnabled} aria-label="Accept optional gifts" onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/gifts/settings`,"POST",{enabled:!detail.giftsEnabled});await loadDetail(selected);setNotice("Gift preference saved.");})}>{detail.giftsEnabled?"Stop accepting gifts":"Accept optional gifts"}</button>}{detail.gifts?.map(g=><div className="flex justify-between gap-2" key={g.id}><span>{g.name}</span><strong>UGX {g.amount_ugx.toLocaleString("en-UG")}</strong></div>)}</section>}
      {detail.owner && detail.contentReady && <div className="flex flex-wrap gap-2">{(["Guestbook","Comments","Updates"] as const).map(name=><button key={name} type="button" className="clr-btn" onClick={()=>openContent(name)} aria-haspopup="dialog">{name}</button>)}</div>}
      {detail.owner && !detail.contentReady && detail.wishes.length>0 && <p className="clr-meta">Guestbook management is awaiting the content upgrade.</p>}
      <BottomDrawer isOpen={confirmCancel} onClose={()=>setConfirmCancel(false)} title="Cancel this celebration?"><p>All existing invitation links and passes will stop working. Records remain available to the organizer.</p><button type="button" className="clr-btn clr-btn--gold" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/cancel`,"POST");setConfirmCancel(false);setLink("");await loadDetail(selected);await load();setNotice("Celebration cancelled.");})}>Confirm cancellation</button></BottomDrawer>
      <BottomDrawer isOpen={!!panel} onClose={()=>setPanel(null)} title={panel??""}>
        {panel==="Updates" && detail.event.status==="published" && <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const text=new FormData(form).get("text");void run(async()=>{await request(`/clarion/celebrations/${selected}/updates`,"POST",{text});form.reset();await loadContent(selected);});}} className="space-y-2"><label className="block">New update<textarea name="text" required maxLength={2000} className="clr-field w-full"/></label><button className="clr-btn clr-btn--gold" disabled={busy}>Post update</button></form>}
        {!content ? <p>Loading content…</p> : panel==="Guestbook" ? content.wishes.length ? content.wishes.map(row=><article className="clr-inset" key={row.guest_id}><strong>{row.name}</strong><p>{row.text}</p><button type="button" className="clr-btn" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/content/moderate`,"POST",{kind:"wish",id:row.guest_id,hidden:!row.hidden});await loadContent(selected);})}>{row.hidden?"Restore":"Hide"}</button></article>):<p>No wishes yet.</p> : content.entries.filter(row=>row.kind===(panel==="Updates"?"update":"comment")).map(row=><article className="clr-inset" key={row.id}><strong>{row.name??"Organizer"}</strong><p>{row.text}</p><button type="button" className="clr-btn" disabled={busy} onClick={()=>run(async()=>{await request(`/clarion/celebrations/${selected}/content/moderate`,"POST",{kind:"entry",id:row.id,hidden:!row.hidden});await loadContent(selected);})}>{row.hidden?"Restore":"Hide"}</button></article>)}
        {error && <p role="alert">{error}</p>}
      </BottomDrawer>
    </section>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
