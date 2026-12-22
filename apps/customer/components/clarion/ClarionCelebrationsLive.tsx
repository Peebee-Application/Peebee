"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getStoredToken } from "../../lib/api";

type EventSummary = { id: string; template: "birthday" | "wedding"; title: string; starts_at: string; status: string };
type EventDetail = { event: EventSummary & { venue: string }; guests: { id: string; name: string; status: string; invite_version: number; checked_in_at: string | null }[]; wishes: { name: string; text: string }[]; preview: { title: string; venue: null; attendees: null; guestState: string } };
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

export function ClarionCelebrationsLive() {
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [link, setLink] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wishesOpen, setWishesOpen] = useState(false);
  const load = useCallback(async () => {
    try { setEvents((await request<{ events: EventSummary[] }>("/clarion/celebrations")).events); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load Celebrations."); }
  }, []);
  const loadDetail = useCallback(async (eventId: string) => {
    setDetail(await request<EventDetail>(`/clarion/celebrations/${encodeURIComponent(eventId)}`));
  }, []);
  useEffect(() => {
    let active = true;
    void request<{ events: EventSummary[] }>("/clarion/celebrations")
      .then(result => { if (active) setEvents(result.events); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load Celebrations."); });
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { setBusy(false); }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      const result = await request<{ id: string }>("/clarion/celebrations", "POST", {
        template: data.get("template"), title: data.get("title"),
        startsAt: new Date(String(data.get("startsAt"))).toISOString(), venue: data.get("venue"),
      });
      form.reset(); await load(); setSelected(result.id); await loadDetail(result.id); setNotice("Draft created. Add guests, then publish.");
    });
  }
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      const result = await request<{ link: string }>(`/clarion/celebrations/${selected}/invites`, "POST", { name: data.get("name"), phone: data.get("phone") });
      setLink(new URL(result.link, window.location.origin).toString());
      setNotice("Invite link ready. It has not been sent.");
      form.reset(); await loadDetail(selected);
    });
  }
  async function copyLink() {
    await run(async () => {
      await navigator.clipboard.writeText(link);
      setNotice("Link copied. The invite has not been sent and no RSVP has been received.");
    });
  }
  async function checkIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const pass = String(new FormData(form).get("pass") ?? "").trim();
    await run(async () => {
      const result = await request<{ result: string; name?: string }>(`/clarion/celebrations/${selected}/check-in`, "POST", { pass });
      setNotice(result.result === "admitted" ? `${result.name} admitted.` : result.result === "already_admitted" ? `${result.name} was already admitted.` : "Pass invalid or expired.");
      form.reset(); await loadDetail(selected);
    });
  }
  async function manual(guestId: string, version: number) {
    await run(async () => {
      const result = await request<{ result: string; name?: string }>(`/clarion/celebrations/${selected}/check-in/manual`, "POST", { guestId, version });
      setNotice(result.result === "admitted" ? `${result.name} admitted at the staffed desk.` : result.result === "already_admitted" ? `${result.name} was already admitted.` : "Admission refused. Refresh the roster.");
      await loadDetail(selected);
    });
  }
  return <div className="space-y-5">
    <p className="clr-meta">Private Celebrations · Guest access requires phone verification. No gifts or messages are sent here.</p>
    <form onSubmit={create} className="clr-inset space-y-3" aria-label="Create private Celebration">
      <h2 className="clr-h3">Create private Celebration</h2>
      <label className="block">Kind<select name="template" className="clr-field w-full"><option value="birthday">Birthday</option><option value="wedding">Wedding</option></select></label>
      <label className="block">Title<input name="title" className="clr-field w-full" required maxLength={120} /></label>
      <label className="block">Date and time<input name="startsAt" type="datetime-local" className="clr-field w-full" required /></label>
      <label className="block">Exact venue<input name="venue" className="clr-field w-full" required maxLength={240} /></label>
      <button className="clr-btn clr-btn--gold" disabled={busy}>Create draft</button>
    </form>
    <section className="space-y-2" aria-label="Your Celebrations">
      <h2 className="clr-h3">Your Celebrations</h2>
      {events.map(item => <button key={item.id} type="button" className="clr-btn block w-full text-left" onClick={() => { setSelected(item.id); setLink(""); void loadDetail(item.id).catch(e => setError(String(e))); }}>{item.title} · {item.status}</button>)}
    </section>
    {detail && selected && <section className="clr-inset space-y-4" aria-label="Manage Celebration">
      <h2 className="clr-h3">{detail.event.title}</h2>
      <p>{detail.event.status} · {new Date(detail.event.starts_at).toLocaleString()} · {detail.event.venue}</p>
      <div className="clr-inset" aria-label="Organizer guest-view preview">
        <strong>Guest-view preview before verification</strong>
        <p>{detail.preview.title}</p><p>Venue and attendees hidden until the invited guest verifies.</p>
      </div>
      {detail.event.status === "draft" && <button type="button" className="clr-btn clr-btn--gold" disabled={busy} onClick={() => run(async () => { await request(`/clarion/celebrations/${selected}/publish`, "POST"); await loadDetail(selected); await load(); setNotice("Published privately. No invitations sent."); })}>Publish privately</button>}
      <form onSubmit={invite} className="space-y-2" aria-label="Prepare guest invite">
        <h3 className="clr-h3">Prepare invite</h3>
        <label className="block">Guest name<input name="name" className="clr-field w-full" required /></label>
        <label className="block">Invited phone<input name="phone" type="tel" className="clr-field w-full" required /></label>
        <button className="clr-btn" disabled={busy}>Create invite link</button>
      </form>
      {link && <div className="space-y-2"><p className="break-all">{link}</p><button className="clr-btn" type="button" onClick={copyLink}>Copy link</button></div>}
      <h3 className="clr-h3">Staff check-in</h3>
      <form onSubmit={checkIn} className="space-y-2"><label className="block">Scan result or pass text<input name="pass" className="clr-field w-full" required /></label><button className="clr-btn" disabled={busy}>Check pass online</button></form>
      <p className="clr-meta">If the camera fails, staff can confirm the guest’s name and admit from this live roster. Offline admission is not supported.</p>
      <ul className="space-y-2">{detail.guests.map(g => <li className="clr-inset" key={g.id}><span>{g.name} · {g.checked_in_at ? "Admitted" : g.status === "yes" ? "RSVP yes" : g.status === "no" ? "RSVP no" : "Invite ready"}</span>{g.status === "yes" && !g.checked_in_at && <button className="clr-btn ml-2" type="button" disabled={busy} onClick={() => manual(g.id, g.invite_version)}>Admit at desk</button>}</li>)}</ul>
      {detail.event.template === "birthday" && <><button className="clr-btn" type="button" aria-expanded={wishesOpen} onClick={() => setWishesOpen(v => !v)}>Guestbook · {detail.wishes.length} wishes</button>{wishesOpen && <section className="clr-inset space-y-2" aria-label="Private guestbook"><h3 className="clr-h3">Guestbook</h3>{detail.wishes.length ? detail.wishes.map((wish, i) => <p key={i}><strong>{wish.name}:</strong> {wish.text}</p>) : <p>No wishes yet.</p>}</section>}</>}
    </section>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
