"use client";

import { useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { api,errorMessage,getStoredToken } from "../../lib/api";
import { CHECKOUT_METHODS,CheckoutMethodCards,type CheckoutMethod } from "../CheckoutMethodCards";
import { BottomDrawer } from "../BottomDrawer";
import { CalendarDays, Gift, Heart, LockKeyhole, MapPin, MessageCircle } from "lucide-react";
import "./clarion-celebrations.css";
import { CelebrationCover } from "./CelebrationCover";
import { CodeQr } from "../CodeQr";

type GuestContent = {entries:{id:string;kind:"update"|"comment";text:string;name:string|null}[];wishes:{name:string;text:string;updated_at:string}[]};
const labels:Record<string,string> = {birthday:"Birthday",wedding:"Wedding",anniversary:"Anniversary",graduation:"Graduation",baby_shower:"Baby shower",retirement:"Retirement",memorial:"Remembrance",other:"Celebration"};
type GuestView = { birthdayReminderAvailable?:boolean; gift?:{recipientName:string}|null; occasion?:string;story?:string; template: "birthday" | "wedding"; title: string; startsAt: string; venue: string | null; guestName: string; rsvp: "invited" | "yes" | "no"; admitted: boolean; pass: string | null; passSeconds: number; wish: string | null };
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
  const lock=useRef(false);
  const [phone, setPhone] = useState("");
  const [email,setEmail]=useState("");
  const [addressType,setAddressType]=useState<"phone"|"email">("phone");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [wishDraft, setWishDraft] = useState("");
  const [view, setView] = useState<GuestView | null>(null);
  const [panel,setPanel]=useState<"Guestbook"|"Comments"|"Updates"|"Gift"|"Wish"|"RSVP"|null>(null);
  const [content,setContent]=useState<GuestContent|null>(null);
  const [comment,setComment]=useState("");
  const [giftAmount,setGiftAmount]=useState("");
  const [giftReview,setGiftReview]=useState(false);
  const [giftReference,setGiftReference]=useState("");
  const [giftReceipt,setGiftReceipt]=useState<{giftId:string;amountUgx:number}|null>(null);
  const [giftBalance,setGiftBalance]=useState<number|null>(null);
  const [giftStoreKey,setGiftStoreKey]=useState("");
  const [giftAttempted,setGiftAttempted]=useState(false);
  const [birthdayPush,setBirthdayPush]=useState(false);
  const [birthdayNotice,setBirthdayNotice]=useState("");
  const [giftMethod,setGiftMethod]=useState<CheckoutMethod>("wallet");
  const [giftCardAvailable,setGiftCardAvailable]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const address=addressType==="email"?{email}:{phone};
  const auth = { invite, ...address, proof };
  async function run(action: () => Promise<void>) {
    if(lock.current)return; lock.current=true;
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { lock.current=false;setBusy(false); }
  }
  async function requestCode(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const result = await send<{ challenge: string }>(path + "/code", { invite, ...address });
      setChallenge(result.challenge);
    });
  }
  async function verify(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const result = await send<{ proof: string }>("/public/phone-proof/verify", { challenge, code });
      const next = await send<GuestView>(path + "/view", { invite, ...address, proof: result.proof });
      setProof(result.proof); setView(next);
    });
  }
  async function rsvp(answer: "yes" | "no") {
    await run(async () => {
      await send(path + "/rsvp", { ...auth, answer });
      setView(await send<GuestView>(path + "/view", auth));setPanel(null);
    });
  }
  async function saveWish(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await send(path + "/wish", { ...auth, text: wishDraft });
      setView(await send<GuestView>(path + "/view", auth));setPanel(null);
    });
  }
  async function openContent(next:"Guestbook"|"Comments"|"Updates") {
    setPanel(next);setContent(null);
    await run(async()=>setContent(await send<GuestContent>(path+"/content",auth)));
  }
  async function subscribeBirthday(enabled:boolean) {
    if(!getStoredToken()){setBirthdayNotice("Sign in to Peebee in your browser, then return to this invitation.");return;}
    await run(async()=>{
      await api.setCelebrationBirthdayReminder(eventId,{invite,phone,proof,enabled,push:birthdayPush});
      setBirthdayNotice(enabled?"Birthday reminder saved.":"Birthday reminder turned off.");
    });
  }
  async function openGift() {
    setPanel("Gift");setError("");
    const hashed=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(invite)))).map(x=>x.toString(16).padStart(2,"0")).join("");
    const savedKey="peebee-celebration-gift:"+eventId+":"+hashed;
    setGiftStoreKey(savedKey);
    try {
      const raw=sessionStorage.getItem(savedKey);
      if(raw) {
        const saved=JSON.parse(raw) as {amount:string;reference:string;attempted:boolean;receipt?:{giftId:string;amountUgx:number}};
        if(/^cgift_[a-zA-Z0-9_-]{12,64}$/.test(saved.reference)&&Number.isSafeInteger(Number(saved.amount))&&Number(saved.amount)>0) {
          setGiftAmount(saved.amount);setGiftReference(saved.reference);setGiftReview(true);setGiftAttempted(saved.attempted);setGiftReceipt(saved.receipt??null);
        }
      }
    } catch {setError("Your checkout could not be restored. Check Wallet activity before starting again.");}
    if (!getStoredToken()) return;
    try {const [wallet,options]=await Promise.all([api.getWallet(),api.getPaymentOptions().catch(()=>({card:{available:false}}))]);setGiftBalance(wallet.balance);setGiftCardAvailable(!!options.card?.available);}
    catch(err){setError(errorMessage(err));}
  }
  async function payGift() {
    if(!giftReview||!giftReference||!Number.isSafeInteger(Number(giftAmount))||Number(giftAmount)<=0)return;
    setBusy(true);setError("");
    try {
      // Persist before the network call so an interrupted response is retried with the same reference.
      sessionStorage.setItem(giftStoreKey,JSON.stringify({amount:giftAmount,reference:giftReference,attempted:true}));
      setGiftAttempted(true);
      const result=await api.payCelebrationGift({amount:Number(giftAmount),idempotencyKey:giftReference,celebrationGift:{eventId,invite,phone,proof}});
      setGiftReceipt(result);
      try {sessionStorage.setItem(giftStoreKey,JSON.stringify({amount:giftAmount,reference:giftReference,attempted:true,receipt:result}));} catch { /* Receipt is already displayed and remains in Wallet activity. */ }
    } catch(err) {setError(errorMessage(err));}
    finally{setBusy(false);}
  }
  async function reopen() {
    await run(async () => setView(await send<GuestView>(path + "/view", auth)));
  }
  return <main className="clr celebration-guest text-[rgb(var(--color-ink))]">
    <meta name="referrer" content="no-referrer" />
    {!view&&<header className="celebration-hero celebration-live-hero"><div className="celebration-hero-copy"><LockKeyhole aria-hidden size={34}/><h1>Private invitation</h1><p>Verify your invited phone number or email to see the details. No Peebee installation required.</p></div></header>}
    {!eventId || !invite ? <p role="alert">This invitation link is incomplete.</p> : !view ? <>
      <form onSubmit={requestCode} className="space-y-3">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Verification method">{(["phone","email"] as const).map(type=><button key={type} type="button" className="clr-btn celebration-amount" aria-pressed={addressType===type} disabled={busy} onClick={()=>{setAddressType(type);setChallenge("");setCode("");setError("");}}>{type==="phone"?"Phone number":"Email address"}</button>)}</div>
        {addressType==="email"?<label className="block">Invited email address<input className="clr-field w-full" type="email" autoComplete="email" value={email} onChange={e=>{setEmail(e.target.value);setChallenge("");setCode("");}} required maxLength={254}/></label>:<label className="block">Invited phone number<input className="clr-field w-full" type="tel" autoComplete="tel" value={phone} onChange={e => {setPhone(e.target.value);setChallenge("");setCode("");}} required /></label>}
        <button className="clr-btn clr-btn--gold" type="submit" disabled={busy}>Send verification code</button>
      </form>
      {challenge && <form onSubmit={verify} className="space-y-3">
        <label className="block">Six digit code<input className="clr-field w-full" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={e => setCode(e.target.value)} required /></label>
        <button className="clr-btn clr-btn--gold" type="submit" disabled={busy}>Verify and open invitation</button>
      </form>}
    </> : <section className="space-y-4" aria-label="Your invitation">
      <header className="celebration-detail-head"><CelebrationCover occasion={view.occasion??view.template}/><span className="celebration-kind">{labels[view.occasion??view.template]??"Celebration"}</span><h1>{view.title}</h1>{view.story&&<p className="celebration-story">{view.story}</p>}<p><CalendarDays size={18} aria-hidden/> {new Date(view.startsAt).toLocaleString("en-UG",{timeZone:"Africa/Kampala"})}</p><p><MapPin size={18} aria-hidden/> {view.venue??"Venue shown after RSVP yes"}</p></header>
      <div className="clr-inset"><strong>Invited guest: {view.guestName}</strong><p role="status">{view.admitted?"Admitted":view.rsvp==="yes"?"RSVP yes · not admitted":view.rsvp==="no"?"RSVP no":"Invitation opened · RSVP pending"}</p></div>
      <div className="celebration-quicklinks">{(["Guestbook","Comments","Updates"] as const).map(name=><button type="button" key={name} className="clr-btn" aria-haspopup="dialog" onClick={()=>openContent(name)}>{name==="Guestbook"?<Heart size={18} aria-hidden/>:<MessageCircle size={18} aria-hidden/>}{name}</button>)}</div>
      {(view.template==="birthday"||view.rsvp!=="invited")&&<button className="clr-btn" type="button" onClick={()=>{setWishDraft(view.wish??"");setPanel("Wish");}}>{view.wish?"Edit wish":"Write a wish"}</button>}
      <BottomDrawer isOpen={panel==="Wish"} onClose={()=>setPanel(null)} title="Leave a wish"><form className="space-y-2" onSubmit={saveWish}><label className="block">{view.template==="birthday"?"Write a birthday wish":"Leave a message"}<textarea className="clr-field w-full" maxLength={1000} value={wishDraft} onChange={e=>setWishDraft(e.target.value)} required /></label><button className="clr-btn clr-btn--gold" disabled={busy}>Save wish</button></form>{error&&<p role="alert">{error}</p>}</BottomDrawer>
      <BottomDrawer isOpen={panel==="RSVP"} onClose={()=>setPanel(null)} title="Respond to invitation"><p>RSVP and admission are free. Optional gifts are separate.</p>{view.template==="birthday"&&!view.wish&&<p>Write a birthday wish before accepting.</p>}<button className="clr-btn clr-btn--gold" disabled={busy||(view.template==="birthday"&&!view.wish)} onClick={()=>rsvp("yes")}>RSVP yes</button><button className="clr-btn" disabled={busy} onClick={()=>rsvp("no")}>RSVP no</button>{error&&<p role="alert">{error}</p>}</BottomDrawer>
      {!view.admitted&&<div className="celebration-guest-dock"><button className="clr-btn" type="button" disabled={busy} onClick={reopen}>Refresh</button><button className="clr-btn clr-btn--gold" type="button" disabled={busy} onClick={()=>{if(view.template==="birthday"&&!view.wish){setWishDraft("");setPanel("Wish");}else setPanel("RSVP");}}>{view.template==="birthday"&&!view.wish?"Write a birthday wish":view.rsvp==="invited"?"RSVP":"Change RSVP"}</button>{view.template==="birthday"&&!view.wish&&<button className="clr-btn" disabled={busy} onClick={()=>setPanel("RSVP")}>Decline</button>}</div>}
      {view.birthdayReminderAvailable && <div className="clr-inset space-y-2"><p>Would you like a reminder on this birthday?</p><label className="celebration-choice"><input type="checkbox" checked={birthdayPush} onChange={e=>setBirthdayPush(e.target.checked)}/>Also notify my device if allowed</label><button type="button" className="clr-btn" disabled={busy} onClick={()=>subscribeBirthday(true)}>Remind me</button><button type="button" className="clr-btn" disabled={busy} onClick={()=>subscribeBirthday(false)}>Turn off</button>{birthdayNotice&&<p role="status">{birthdayNotice}</p>}{!getStoredToken()&&<a href="/login" target="_blank" rel="noreferrer" className="underline">Sign in to Peebee</a>}</div>}
      {view.gift && <button type="button" className="clr-btn" aria-haspopup="dialog" onClick={openGift}><Gift aria-hidden size={18}/> Send an optional gift</button>}
      <BottomDrawer isOpen={panel==="Gift"} onClose={()=>setPanel(null)} title="Optional gift">
        {giftReceipt ? <div role="status"><strong>Gift received</strong><p>UGX {giftReceipt.amountUgx.toLocaleString("en-UG")} · Reference {giftReceipt.giftId}</p><p>Both wallet entries are recorded. You can find your gift in Wallet activity.</p><button type="button" className="clr-btn" onClick={()=>{try{sessionStorage.removeItem(giftStoreKey);setGiftReceipt(null);setGiftReview(false);setGiftAttempted(false);setGiftReference("");setGiftAmount("");}catch{setError("Could not start another gift.");}}}>Send another gift</button></div> : <>
          <p>Recipient: <strong>{view.gift?.recipientName}</strong>. You can RSVP and write wishes without giving.</p>
          {!getStoredToken()? <p>To pay securely, <a className="underline" href="/login" target="_blank" rel="noreferrer">sign in to Peebee</a> in your browser, then return to this invitation. No installation is required.</p> : <>
            {!giftReview ? <><div className="flex flex-wrap gap-2">{[5000,10000,20000,50000].map(amount=><button key={amount} className="clr-btn celebration-amount" aria-pressed={Number(giftAmount)===amount} onClick={()=>setGiftAmount(String(amount))}>UGX {amount.toLocaleString("en-UG")}</button>)}</div><label className="block">Custom amount (UGX)<input className="clr-field w-full" inputMode="numeric" value={giftAmount} onChange={e=>setGiftAmount(e.target.value.replace(/[^0-9]/g,""))}/></label><button type="button" className="clr-btn clr-btn--gold" disabled={!giftStoreKey||!Number.isSafeInteger(Number(giftAmount))||Number(giftAmount)<=0} onClick={()=>{const reference="cgift_"+crypto.randomUUID().replace(/-/g,"");try {sessionStorage.setItem(giftStoreKey,JSON.stringify({amount:giftAmount,reference,attempted:false}));setGiftReference(reference);setGiftReview(true);}catch{setError("Checkout could not be saved securely. Please try again.");}}}>Continue to checkout</button></> : <><p>Pay UGX {Number(giftAmount).toLocaleString("en-UG")} from your Peebee wallet to {view.gift?.recipientName}.</p><p>Wallet balance: {giftBalance===null?"Unknown":"UGX "+giftBalance.toLocaleString("en-UG")}</p>{!giftAttempted && <CheckoutMethodCards methods={CHECKOUT_METHODS.filter(m=>m.id==="wallet"||m.id==="mobile_money"||(m.id==="card"&&giftCardAvailable))} method={giftMethod} onChange={setGiftMethod}/>}
          {!giftAttempted && giftBalance!==null && giftBalance<Number(giftAmount) && giftMethod!=="wallet" && <a className="clr-btn clr-btn--gold block text-center" href={"/wallet?"+new URLSearchParams({tab:"topup",amount:String(Number(giftAmount)-giftBalance),method:giftMethod,gift:"1"})} target="_blank" rel="noreferrer">Continue to {giftMethod==="card"?"card":"Mobile Money"} checkout</a>}
          {!giftAttempted && giftBalance!==null && giftBalance<Number(giftAmount) && <p>Top up the difference using the existing Peebee checkout, then return here and refresh. No payment is initiated just by opening checkout.</p>}<button type="button" className="clr-btn" onClick={openGift}>Refresh wallet balance</button><button type="button" className="clr-btn clr-btn--gold" disabled={busy||(!giftAttempted&&(giftBalance===null||giftBalance<Number(giftAmount)))} onClick={payGift}>Confirm gift</button>{!giftAttempted&&<button className="clr-btn" type="button" onClick={()=>{try{sessionStorage.removeItem(giftStoreKey);setGiftReview(false);setGiftReference("");}catch{setError("Could not close this checkout securely.");}}}>Change amount</button>}<p className="clr-meta">If a response is lost, retry the same confirmation. The reference prevents double payment.</p></>}
          </>}
        </>}
        {error && <p role="alert">{error}</p>}
      </BottomDrawer>
      <BottomDrawer isOpen={panel==="Guestbook"||panel==="Comments"||panel==="Updates"} onClose={()=>setPanel(null)} title={panel??""}>
        {panel==="Comments" && content && <form onSubmit={e=>{e.preventDefault();void run(async()=>{await send(path+"/comments",{...auth,text:comment});setComment("");setContent(await send<GuestContent>(path+"/content",auth));});}}><label className="block">Write a comment<textarea className="clr-field w-full" value={comment} onChange={e=>setComment(e.target.value)} maxLength={1000} required/></label><button className="clr-btn clr-btn--gold" disabled={busy}>Post comment</button></form>}
        {!content ? <p>{busy?"Loading…":"Content is not available."}</p> : panel==="Guestbook" ? content.wishes.map((row,i)=><article className="clr-inset" key={i}><strong>{row.name}</strong><p>{row.text}</p></article>) : content.entries.filter(row=>row.kind===(panel==="Updates"?"update":"comment")).map(row=><article className="clr-inset" key={row.id}><strong>{row.name??"Organizer"}</strong><p>{row.text}</p></article>)}
        {error && <p role="alert">{error}</p>}
      </BottomDrawer>
      {view.pass && !view.admitted && <div className="space-y-2">
        <p>Show this pass to staff. Passes are valid for up to {view.passSeconds} seconds after issuance; refresh before arriving.</p>
        <CodeQr value={view.pass} />
        <button className="clr-btn" disabled={busy} onClick={reopen}>Reopen fresh pass</button>
      </div>}
    </section>}
    {error && <p role="alert">{error}</p>}
    {view&&error&&<button type="button" className="clr-btn" disabled={busy} onClick={()=>{setView(null);setProof("");setChallenge("");setCode("");setPanel(null);setContent(null);setError("");}}>Verify invited number again</button>}
  </main>;
}
