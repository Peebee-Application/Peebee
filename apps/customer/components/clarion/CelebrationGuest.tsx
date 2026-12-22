"use client";

import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BottomDrawer } from "../BottomDrawer";
import { CodeQr } from "../CodeQr";

type GuestContent = {entries:{id:string;kind:"update"|"comment";text:string;name:string|null}[];wishes:{name:string;text:string;updated_at:string}[]};
const labels:Record<string,string> = {birthday:"Birthday",wedding:"Wedding",anniversary:"Anniversary",graduation:"Graduation",baby_shower:"Baby shower",retirement:"Retirement",memorial:"Remembrance",other:"Celebration"};
type GuestView = { occasion?:string;story?:string; template: "birthday" | "wedding"; title: string; startsAt: string; venue: string | null; guestName: string; rsvp: "invited" | "yes" | "no"; admitted: boolean; pass: string | null; passSeconds: number; wish: string | null };
async function send<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("This invitation could not be opened. Check the details and try again.");
  return response.json() as Promise<T>;
}

export function CelebrationGuest() {
  const params = useSearchParams();
  const eventId = params.get("event") ?? "";
  const invite = params.get("invite") ?? "";
  const path = `/guest/celebration/${encodeURIComponent(eventId)}`;
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [wishDraft, setWishDraft] = useState("");
  const [view, setView] = useState<GuestView | null>(null);
  const [panel,setPanel]=useState<"Guestbook"|"Comments"|"Updates"|null>(null);
  const [content,setContent]=useState<GuestContent|null>(null);
  const [comment,setComment]=useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const auth = { invite, phone, proof };
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { setBusy(false); }
  }
  async function requestCode(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const result = await send<{ challenge: string }>(path + "/code", { invite, phone });
      setChallenge(result.challenge);
    });
  }
  async function verify(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const result = await send<{ proof: string }>("/public/phone-proof/verify", { challenge, code });
      const next = await send<GuestView>(path + "/view", { invite, phone, proof: result.proof });
      setProof(result.proof); setView(next);
    });
  }
  async function rsvp(answer: "yes" | "no") {
    await run(async () => {
      await send(path + "/rsvp", { ...auth, answer });
      setView(await send<GuestView>(path + "/view", auth));
    });
  }
  async function saveWish(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await send(path + "/wish", { ...auth, text: wishDraft });
      setView(await send<GuestView>(path + "/view", auth));
    });
  }
  async function openContent(next:"Guestbook"|"Comments"|"Updates") {
    setPanel(next);setContent(null);
    await run(async()=>setContent(await send<GuestContent>(path+"/content",auth)));
  }
  async function reopen() {
    await run(async () => setView(await send<GuestView>(path + "/view", auth)));
  }
  return <main className="clr mx-auto max-w-xl space-y-5 p-5 text-[rgb(var(--ink))]">
    <meta name="referrer" content="no-referrer" />
    <h1 className="text-2xl font-bold">Private invitation</h1>
    <p>Verify the invited phone number to see the details. You can open this link in a browser without installing Peebee.</p>
    {!eventId || !invite ? <p role="alert">This invitation link is incomplete.</p> : !view ? <>
      <form onSubmit={requestCode} className="space-y-3">
        <label className="block">Invited phone number<input className="clr-field w-full" type="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} required /></label>
        <button className="clr-btn clr-btn--gold" type="submit" disabled={busy}>Send verification code</button>
      </form>
      {challenge && <form onSubmit={verify} className="space-y-3">
        <label className="block">Six digit code<input className="clr-field w-full" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value)} required /></label>
        <button className="clr-btn clr-btn--gold" type="submit" disabled={busy}>Verify and open invitation</button>
      </form>}
    </> : <section className="space-y-4" aria-label="Your invitation">
      <p className="clr-meta">{(labels[view.occasion??view.template]??"Celebration")+(view.template==="birthday"?" · wish first":" · RSVP first")}</p>
      <h2 className="text-xl font-semibold">{view.title}</h2>
      {view.story && <p>{view.story}</p>}<p>{new Date(view.startsAt).toLocaleString()}</p>
      <p><strong>Venue:</strong> {view.venue ?? "Shown after RSVP yes"}</p>
      <p><strong>Invited guest:</strong> {view.guestName}</p>
      <p role="status">{view.admitted ? "Admitted" : view.rsvp === "yes" ? "RSVP yes · not admitted" : view.rsvp === "no" ? "RSVP no" : "Invitation opened · RSVP pending"}</p>
      {(view.template === "birthday" || view.rsvp !== "invited") && (view.wish ? <p><strong>Your wish:</strong> {view.wish}</p> : <form className="space-y-2" onSubmit={saveWish}><label className="block">{view.template==="birthday"?"Write a birthday wish":view.occasion==="wedding" || !view.occasion?"Leave a wedding wish":"Leave a message"}<textarea className="clr-field w-full" maxLength={1000} value={wishDraft} onChange={e => setWishDraft(e.target.value)} required /></label><button className="clr-btn clr-btn--gold" disabled={busy}>Save wish</button></form>)}
      {!view.admitted && <div className="flex gap-2">
        {(view.template === "wedding" || view.wish) && <button className="clr-btn clr-btn--gold" disabled={busy} onClick={() => rsvp("yes")}>RSVP yes</button>}
        <button className="clr-btn" disabled={busy} onClick={() => rsvp("no")}>RSVP no</button>
      </div>}
      <div className="flex flex-wrap gap-2">{(["Guestbook","Comments","Updates"] as const).map(name=><button type="button" key={name} className="clr-btn" aria-haspopup="dialog" onClick={()=>openContent(name)}>{name}</button>)}</div>
      <BottomDrawer isOpen={!!panel} onClose={()=>setPanel(null)} title={panel??""}>
        {panel==="Comments" && content && <form onSubmit={e=>{e.preventDefault();void run(async()=>{await send(path+"/comments",{...auth,text:comment});setComment("");setContent(await send<GuestContent>(path+"/content",auth));});}}><label className="block">Write a comment<textarea className="clr-field w-full" value={comment} onChange={e=>setComment(e.target.value)} maxLength={1000} required/></label><button className="clr-btn clr-btn--gold" disabled={busy}>Post comment</button></form>}
        {!content ? <p>{busy?"Loading…":"Content is not available."}</p> : panel==="Guestbook" ? content.wishes.map((row,i)=><article className="clr-inset" key={i}><strong>{row.name}</strong><p>{row.text}</p></article>) : content.entries.filter(row=>row.kind===(panel==="Updates"?"update":"comment")).map(row=><article className="clr-inset" key={row.id}><strong>{row.name??"Organizer"}</strong><p>{row.text}</p></article>)}
        {error && <p role="alert">{error}</p>}
      </BottomDrawer>
      {view.pass && !view.admitted && <div className="space-y-2">
        <p>Show this pass to staff. It expires in {view.passSeconds} seconds.</p>
        <CodeQr value={view.pass} />
        <button className="clr-btn" disabled={busy} onClick={reopen}>Reopen fresh pass</button>
      </div>}
    </section>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
