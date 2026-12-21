"use client";

import { useState } from "react";
import { DEMO_ACTIONS } from "../clarion/clarion-practice-data";
import { WebDetailStory } from "./WebDetailFrame";
import type { Sample } from "./practice-examples";

function money(n: number) { return "UGX " + n.toLocaleString("en-UG"); }

export function WebPracticeDetail({ sample }: { sample: Sample }) {
  const [books, setBooks] = useState(10);
  const [offered, offer] = useState(0);
  const [received, receive] = useState<number | null>(null);
  const [confirmed, confirm] = useState(false);
  const [joined, join] = useState(false);
  const [actions, setActions] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [shared, share] = useState(false);
  const listing = sample.listing;
  const raised = (listing?.raised ?? 0) + (actions.includes("give") ? 10_000 : 0);
  const copies = async () => { try { await navigator.clipboard.writeText(location.href); share(true); } catch { setNote("Copy the address from your browser to share this fictional example."); } };
  return <WebDetailStory title={sample.title} label={sample.label} image={sample.image} action={<>
    <span className="cw-kicker">Practice only</span><h2>{sample.id === "books" ? "Offer books" : "Take part"}</h2>
    {sample.id === "books" ? <>
      <p role="status">{received ?? 0} received · {received === null ? offered : 0} promised · {30 - (received ?? offered)} still needed</p>
      {!offered ? <form className="cw-editor" onSubmit={event => { event.preventDefault(); if (Number.isInteger(books) && books > 0 && books <= 30) { offer(books); setNote("Offer recorded. Wait for the coordinator before travelling."); } }}><label>Number of books<input type="number" min={1} max={30} required value={books} onChange={event => setBooks(Number(event.target.value))} /></label><button className="cw-button" type="submit">Offer books</button></form>
      : received === null ? <><button className="cw-secondary" type="button" onClick={() => confirmed ? receive(Math.max(0,offered-2)) : (confirm(true),setNote("Demo confirmed: staffed Saturday drop-off, 10 a.m. to noon."))}>{confirmed ? "Simulate handover" : "Simulate coordinator confirmation"}</button><button className="cw-secondary" type="button" onClick={() => { offer(0);confirm(false);setNote("Demo offer cancelled."); }}>Cancel demo offer</button></>
      : <><p>{received} of {offered} books received.</p><button className="cw-secondary" type="button" onClick={() => setNote("Example count review requested. Public count unchanged.")}>Ask the coordinator to check the count</button></>}
    </> : sample.id === "circle" ? <><button className="cw-button" type="button" disabled={joined} onClick={() => { join(true);setNote("Approval pending. The example does not reveal a ledger or balances."); }}>Request demo approval</button></>
    : <>{listing?.goal ? <><p className="cw-total">{money(raised)}</p><p>of {money(listing.goal)} sample goal</p><progress value={Math.min(100,raised / listing.goal * 100)} max={100} aria-label="Example funding progress" /></> : null}
    {listing?.actions.map(action => <button key={action} className={action === listing.actions[0] ? "cw-button" : "cw-secondary"} type="button" disabled={actions.includes(action)} onClick={() => { setActions(a => [...a,action]);setNote(action === "give" ? "UGX 10,000 added to the sample. No payment was sent." : "Completed in this example. Nothing was sent."); }}>{actions.includes(action) ? DEMO_ACTIONS[action].selected : action === "give" ? "Simulate UGX 10,000 gift" : DEMO_ACTIONS[action].label}</button>)}</>}
    {note && <p role="status">{note}</p>}
    {sample.id !== "circle" && <button className="cw-secondary" type="button" onClick={() => void copies()}>{shared ? "Example link copied" : "Copy example link"}</button>}
  </>}>
    <section><h2>About this example</h2><p className="cw-storycopy">{sample.story}</p>{sample.area && <p>{sample.area}</p>}</section>
    {listing && <section><h2>Organizer</h2><p>{listing.organizer} · fictional</p></section>}
    {sample.update && <section><h2>Latest project update</h2><p>{sample.update}</p></section>}
  </WebDetailStory>;
}
