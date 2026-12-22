"use client";

import { Cake, CalendarCheck, Gift, Heart, MessageCircle, Ticket } from "lucide-react";
import { useState } from "react";

const currency = (n: number) => "UGX " + n.toLocaleString("en-UG");

export function WebCelebrationExample({ kind, title, image }: { kind: "birthday" | "wedding"; title: string; image: string }) {
  const birthday = kind === "birthday";
  const [rsvp, setRsvp] = useState<boolean | null>(null);
  const [pass, setPass] = useState(false);
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState("");
  const [wishes, addWishes] = useState<string[]>([]);
  const [amount, setAmount] = useState(birthday ? 25000 : 100000);
  const [pledged, setPledged] = useState(0);
  const [received, setReceived] = useState(0);
  const [notice, setNotice] = useState("");
  const EventIcon = birthday ? Cake : Heart;
  return <div className={"cw-occasion cw-occasion--" + kind}>
    <section className="cw-occasion-hero" aria-labelledby="cw-event-title">
      {birthday && <img src={image} alt="" />}
      {!birthday && <span className="cw-monogram" aria-hidden>M<span>&amp;</span>D</span>}
      <div className="cw-event-lead"><span><EventIcon size={17} aria-hidden /> {birthday ? "Birthday" : "Wedding"} · fictional example</span><h1 id="cw-event-title">{title}</h1><p>{birthday ? "A little more joy, a lot more love." : "Come celebrate a new chapter together."}</p>
      <a className="cw-button" href="#event-rsvp">Respond to invitation</a></div>
    </section>
    <div className="cw-detail-columns cw-event-columns">
      <div className="cw-story">
        <section aria-labelledby="event-rsvp"><div className="cw-event-label"><CalendarCheck size={22} aria-hidden /><h2 id="event-rsvp">Will you be there?</h2></div><p>RSVP separately from giving. This example has no real venue or guest list.</p>
          <div className="cw-actions"><button className="cw-button" aria-pressed={rsvp === true} type="button" onClick={() => { setRsvp(true);setNotice("Your example RSVP is confirmed."); }}>I’m coming</button><button className="cw-secondary" aria-pressed={rsvp === false} type="button" onClick={() => {setRsvp(false);setPass(false);setNotice("Your example RSVP is saved.");}}>Can’t make it</button>
          {rsvp && <button className="cw-secondary" type="button" onClick={() => setPass(p => !p)}><Ticket size={17} aria-hidden />{pass ? "Hide example pass" : "Show example pass"}</button>}</div>
          {pass && <div className="cw-example-pass"><strong>Example pass · Not valid for entry</strong>{checked ? <p>Demo pass already checked in.</p> : <button type="button" className="cw-secondary" onClick={() => setChecked(true)}>Simulate check-in</button>}</div>}
          {notice && <p className="cw-event-note" role="status">{notice}</p>}
        </section>
        <section aria-labelledby="event-guestbook"><div className="cw-event-label"><MessageCircle size={22} aria-hidden /><h2 id="event-guestbook">{birthday ? "Birthday wishes" : "Wedding guestbook"}</h2></div>
          <p>Write a sample wish or comment. It stays in this page and isn’t sent to anyone.</p>
          <form className="cw-editor cw-event-wish" onSubmit={e => { e.preventDefault(); const clean = message.trim(); if (!clean || wishes.length >= 12) return; addWishes(prev => [...prev,clean]); setMessage(""); }}>
            <label>{birthday ? "Your birthday wish" : "Your wedding wish"}<textarea required rows={3} maxLength={280} value={message} onChange={e => setMessage(e.target.value)} placeholder={birthday ? "Happy birthday, Amina!" : "Wishing you both a beautiful life together."} /></label>
            <button className="cw-secondary" type="submit" disabled={wishes.length >= 12}>Post sample wish</button>
          </form>
          <ul className="cw-wishes" aria-live="polite"><li><strong>{birthday ? "Kato · example" : "Nadia · example"}</strong><p>{birthday ? "Here’s to all the good things coming your way this year." : "A lifetime of laughter to you both."}</p></li>
          {wishes.map((wish,index) => <li key={index}><strong>You · sample</strong><p>{wish}</p></li>)}</ul>
        </section>
      </div>
      <aside className="cw-actionbox" aria-labelledby="event-giving"><div className="cw-event-label"><Gift size={22} aria-hidden /><h2 id="event-giving">{birthday ? "Send a sample gift" : "Make a sample pledge"}</h2></div><p>Totally optional. No money moves.</p>
        {!pledged ? <form className="cw-editor" onSubmit={e => {e.preventDefault();if(Number.isSafeInteger(amount) && amount >= 1000 && amount <= 500000){setPledged(amount);if(birthday)setReceived(amount);}}}>
          <label>Sample amount (UGX)<input type="number" required min={1000} max={500000} value={amount} onChange={e => setAmount(Number(e.target.value))} /></label><button className="cw-button" type="submit">{birthday ? "Simulate gift" : "Simulate pledge"}</button>
        </form> : <div role="status"><strong>{currency(received)} {birthday ? "sample gift recorded" : "received"}</strong>{!birthday && <p>{currency(pledged-received)} outstanding</p>}</div>}
        {!birthday && pledged > received && <button className="cw-secondary" type="button" onClick={() => setReceived(n => Math.min(pledged,n + 40000))}>Simulate {currency(Math.min(40000,pledged-received))} installment</button>}
      </aside>
    </div>
  </div>;
}
