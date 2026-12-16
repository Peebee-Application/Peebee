"use client";

import { BedDouble, Clock3, MapPin } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { STAY_AREAS, type HostStayListing, type StayArea, type StayBlock, type StayListing, type StayQuote, type StaySelection } from "@peebee/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGuestAccess } from "../../lib/guest-access";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { formatUgx } from "../../lib/order-display";
import { rememberReturnTo } from "../../lib/return-to";

const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm";
const primary = "min-h-11 rounded-full bg-gold px-4 py-2 text-sm font-bold text-ink-gold disabled:opacity-50";
const secondary = "min-h-11 rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold";
const ugx = formatUgx;

export function StayCatalogue() {
  const [host, setHost] = useState(false);
  const [selected, setSelected] = useState<StayListing | null>(null);
  const [area, setArea] = useState("");
  const [listings, setListings] = useState<StayListing[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.stayListings(area).then(r => { if (active) setListings(r.listings); }).catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [area]);

  if (host) return <HostStays close={() => setHost(false)} />;
  if (selected) return <StayDetail listing={selected} close={() => setSelected(null)} />;
  return <div className="space-y-4">
    <div className="home-card space-y-3">
      <h2 className="text-lg font-bold">A few hours or a few nights</h2>
      <p className="text-sm text-ink-500">Browse accommodation and check pricing in Uganda time. Online bookings are not open yet.</p>
      <button className={secondary} onClick={() => setHost(true)}>Host a stay</button>
    </div>
    <label className="block space-y-1 text-sm font-semibold">Area
      <select className={field} value={area} onChange={e => { setListings(null); setError(""); setArea(e.target.value); }}>
        <option value="">All areas</option>{STAY_AREAS.map(a => <option key={a}>{a}</option>)}
      </select>
    </label>
    {error ? <p role="alert" className="text-sm">{error}</p> : !listings ? <p role="status">Finding stays…</p> : listings.length === 0 ? <p className="text-sm text-ink-500">No stays listed in this area yet.</p> : (
      <div className="grid gap-3 sm:grid-cols-2">
        {listings.map(listing => <button className="home-card flex flex-col gap-2 text-left" key={listing.id} onClick={() => setSelected(listing)}>
          <BedDouble className="text-gold" aria-hidden /><strong>{listing.title}</strong>
          <span className="flex items-center gap-1 text-sm text-ink-500"><MapPin size={15} aria-hidden />{listing.area} · Up to {listing.capacity} guests</span>
          {listing.hourlyUgx != null && <span className="text-sm">{ugx(listing.hourlyUgx)} / hour</span>}
          {listing.nightlyUgx != null && <span className="text-sm">{ugx(listing.nightlyUgx)} / night</span>}
        </button>)}
      </div>
    )}
  </div>;
}

function StayDetail({ listing, close }: { listing: StayListing; close: () => void }) {
  const [mode, setMode] = useState<StaySelection["mode"]>(listing.nightlyUgx == null ? "hourly" : "nightly");
  const [quote, setQuote] = useState<{ quote: StayQuote; selection: StaySelection; key: string } | null>(null);
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [reserving, setReserving] = useState(false);
  const reserveInFlight = useRef(false);
  const router = useRouter();
  const { openGate } = useGuestAccess();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [today] = useState(() => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10));

  useEffect(() => {
    let active = true;
    api.stayCheckoutCapabilities().then(r => { if (active) setCheckoutEnabled(r.checkoutReviewEnabled); }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function reserve() {
    if (!quote || !checkoutEnabled || reserveInFlight.current || !openGate({ returnTo: "/spaces/stay" })) return;
    reserveInFlight.current = true; setReserving(true); setError("");
    try {
      const { checkout } = await api.createStayCheckout(listing.id, {
        requestKey: quote.key, selection: quote.selection, acceptedAmountUgx: quote.quote.totalUgx,
      });
      router.push(`/orders/${encodeURIComponent(checkout.id)}/pay`);
    } catch (err) { setError(errorMessage(err)); }
    finally { reserveInFlight.current = false; setReserving(false); }
  }

  async function price(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setQuote(null); setError(""); setLoading(true);
    try {
      const selection: StaySelection = {
        mode, arrival: String(data.get("arrival")), departure: String(data.get("departure") ?? data.get("arrival")),
        time: mode === "hourly" ? String(data.get("time")) : undefined,
        hours: mode === "hourly" ? Number(data.get("hours")) : undefined,
        guests: Number(data.get("guests")), extras: data.getAll("extras").map(Number),
      };
      const result = await api.stayQuote(listing.id, selection);
      setQuote({ quote: result.quote, selection, key: crypto.randomUUID() });
    } catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  }

  return <div className="space-y-4">
    <button className={secondary} onClick={close}>All stays</button>
    <div className="home-card space-y-2"><h2 className="text-xl font-bold">{listing.title}</h2>
      <p className="text-sm text-ink-500">{listing.area} · Exact arrival details are private.</p>
      <p className="flex items-center gap-2 text-sm"><Clock3 size={17} aria-hidden /> Overnight check-in {listing.checkIn} · Check-out {listing.checkOut} EAT</p>
    </div>
    {listing.hourlyUgx != null && listing.nightlyUgx != null && <div className="filter-bar">
      <button aria-pressed={mode === "hourly"} disabled={loading || reserving} onClick={() => { setMode("hourly"); setQuote(null); setError(""); }}>By the hour</button>
      <button aria-pressed={mode === "nightly"} disabled={loading || reserving} onClick={() => { setMode("nightly"); setQuote(null); setError(""); }}>Overnight</button>
    </div>}
    <form key={mode} onSubmit={price} onChange={() => { setQuote(null); setError(""); }} className="home-card space-y-3">
      <fieldset disabled={loading || reserving} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Arrival date <input name="arrival" type="date" min={today} required className={field} /></label>
        {mode === "hourly" ? <>
          <label className="text-sm">Start time (EAT) <input name="time" type="time" required className={field} /></label>
          <label className="text-sm">Hours <input name="hours" type="number" min={listing.minimumHours} max={24} defaultValue={listing.minimumHours} required className={field} /></label>
        </> : <label className="text-sm">Departure date <input name="departure" type="date" min={today} required className={field} /></label>}
        <label className="text-sm">Guests <input name="guests" type="number" min={1} max={listing.capacity} defaultValue={1} required className={field} /></label>
        {listing.extras.map((extra, index) => (extra.unit !== "hour" || mode === "hourly") && (extra.unit !== "night" || mode === "nightly") ? (
          <label key={index} className="flex items-center gap-2 text-sm"><input type="checkbox" name="extras" value={index} />{extra.label} · {ugx(extra.priceUgx)} / {extra.unit}</label>
        ) : null)}
      </fieldset>
      <button className={primary} disabled={loading || reserving}>{loading ? "Checking…" : "Check availability and price"}</button>
    </form>
    {error && <p role="alert" className="text-sm">{error}</p>}
    {quote && <div className="home-card space-y-2" role="status">
      <h3 className="font-bold">Price estimate</h3>
      {quote.quote.lines.map((line, index) => <p key={index} className="flex justify-between gap-3 text-sm"><span>{line.label}</span><span>{ugx(line.amountUgx)}</span></p>)}
      <p className="flex justify-between gap-3 font-bold"><span>Total</span>{ugx(quote.quote.totalUgx)}</p>
      <p className="text-sm text-ink-500">No reservation was made and no payment was taken.</p>
      {checkoutEnabled && <button className={primary} type="button" onClick={() => void reserve()} disabled={reserving}>{reserving ? "Holding this time…" : "Continue to checkout review"}</button>}
    </div>}
  </div>;
}

function HostStays({ close }: { close: () => void }) {
  const [calendar, setCalendar] = useState<HostStayListing | null>(null);
  const [mine, setMine] = useState<HostStayListing[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [feeBps, setFeeBps] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(getStoredToken());
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    api.stayHostListings().then(data => { if (active) { setMine(data.listings); setFeeBps(data.hostFeeBps); } }).catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [signedIn]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "");
    setSaved(""); setError(""); setBusy(true);
    try {
      const { listing, ratePreview } = await api.createStayListing({
        title: read("title"), area: read("area") as StayArea, capacity: Number(read("capacity")),
        hourlyUgx: read("hourly") ? Number(read("hourly")) : null, nightlyUgx: read("nightly") ? Number(read("nightly")) : null,
        minimumHours: Number(read("minimumHours")), checkIn: read("checkIn"), checkOut: read("checkOut"),
        bufferMinutes: Number(read("buffer")), weeklyDiscountPercent: Number(read("weekly")), monthlyDiscountPercent: Number(read("monthly")),
        extras: read("extra") ? [{ label: read("extra"), unit: "booking", priceUgx: Number(read("extraPrice")) }] : [],
        arrivalInstructions: read("instructions"),
      });
      setMine(current => [listing, ...current]); form.reset(); setFeeBps(ratePreview.hostFeeBps);
      setSaved(`Draft saved for review. On the base ${ratePreview.unit} rate, Peebee’s fee is ${ugx(ratePreview.feeUgx)} and your share before any taxes is ${ugx(ratePreview.hostNetUgx)}.`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  if (calendar) return <HostCalendar listing={calendar} close={() => setCalendar(null)} />;
  return <div className="space-y-4">
    <button className={secondary} onClick={close}>All stays</button>
    {!signedIn ? <div className="home-card"><Link className="font-bold underline" href="/login" onClick={() => rememberReturnTo("/spaces/stay")}>Sign in to list a stay</Link></div> : <>
      <form className="home-card space-y-3" onSubmit={save}>
        <h2 className="text-lg font-bold">List your space</h2>
        <p className="text-sm text-ink-500">Save the listing for review. Don’t put phone numbers or exact addresses in the title or extra name.</p>
        {feeBps != null && <p className="text-sm text-ink-500">Current host-only Peebee fee: {feeBps / 100}%.</p>}
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Listing title <input name="title" className={field} required maxLength={70} /></label>
          <label className="text-sm">Area <select name="area" className={field}>{STAY_AREAS.map(area => <option key={area}>{area}</option>)}</select></label>
          {([
            ["capacity", "Guest capacity", 1, 50, 2], ["hourly", "Hourly rate (UGX)", 1, 10_000_000, undefined],
            ["nightly", "Nightly rate (UGX)", 1, 10_000_000, undefined], ["minimumHours", "Minimum hours", 1, 24, 3],
            ["buffer", "Turnaround (minutes)", 0, 1440, 60], ["weekly", "Weekly discount (%)", 0, 99, 0], ["monthly", "Monthly discount (%)", 0, 99, 0],
          ] as const).map(([name, label, min, max, value]) => (
            <label key={name} className="text-sm">{label}<input className={field} type="number" name={name} min={min} max={max} defaultValue={value} required={value !== undefined} /></label>
          ))}
          <label className="text-sm">Check-in time (EAT) <input className={field} name="checkIn" type="time" defaultValue="14:00" required /></label>
          <label className="text-sm">Check-out time (EAT) <input className={field} name="checkOut" type="time" defaultValue="11:00" required /></label>
          <label className="text-sm">Optional extra <input className={field} name="extra" maxLength={70} placeholder="e.g. Cleaning" /></label>
          <label className="text-sm">Extra price per booking (UGX) <input className={field} name="extraPrice" type="number" min={1} max={10_000_000} /></label>
          <label className="text-sm sm:col-span-2">Private arrival instructions <textarea className={field} name="instructions" required minLength={5} maxLength={1200} /></label>
        </fieldset>
        <button className={primary} disabled={busy}>{busy ? "Saving…" : "Save listing for review"}</button>
        {saved && <p role="status" className="text-sm">{saved}</p>}
      </form>
      {mine.length > 0 && <div className="home-card space-y-2"><h2 className="font-bold">Your listings</h2>
        {mine.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{item.title} · {item.status === "draft" ? "Awaiting review" : "Published"}</span><button className={secondary} onClick={() => setCalendar(item)}>Calendar</button></div>)}
      </div>}
    </>}
    {error && <p role="alert" className="text-sm">{error}</p>}
  </div>;
}

const eat = new Intl.DateTimeFormat("en-UG", { timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short" });

function HostCalendar({ listing, close }: { listing: HostStayListing; close: () => void }) {
  const [blocks, setBlocks] = useState<StayBlock[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api.stayHostBlocks(listing.id).then(r => { if (active) setBlocks(r.blocks); }).catch(e => { if (active) setError(errorMessage(e)); });
    return () => { active = false; };
  }, [listing.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setBusy(true);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const { block } = await api.addStayHostBlock(listing.id, {
        startDate: String(data.get("startDate")), startTime: String(data.get("startTime")),
        endDate: String(data.get("endDate")), endTime: String(data.get("endTime")),
      });
      setBlocks(current => [...current, block].sort((a, b) => a.startsAt - b.startsAt));
      form.reset();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function unblock(id: string) {
    setError(""); setBusy(true);
    try {
      await api.removeStayHostBlock(listing.id, id);
      setBlocks(current => current.filter(item => item.id !== id));
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <div className="space-y-4">
    <button className={secondary} onClick={close}>Your listings</button>
    <form onSubmit={save} className="home-card space-y-3">
      <h2 className="text-lg font-bold">{listing.title} calendar</h2>
      <p className="text-sm text-ink-500">Blocks apply to both hourly and overnight stays. All times are EAT.</p>
      <fieldset disabled={busy} className="grid grid-cols-2 gap-3">
        <label className="text-sm">Start date <input type="date" name="startDate" className={field} required /></label>
        <label className="text-sm">Start time <input type="time" name="startTime" className={field} required /></label>
        <label className="text-sm">End date <input type="date" name="endDate" className={field} required /></label>
        <label className="text-sm">End time <input type="time" name="endTime" className={field} required /></label>
      </fieldset>
      <button className={primary} disabled={busy}>Block this time</button>
    </form>
    {blocks.map(b => <div className="home-card flex flex-wrap items-center justify-between gap-2 text-sm" key={b.id}>
      <span>{eat.format(b.startsAt)} to {eat.format(b.endsAt)}</span><button className={secondary} disabled={busy} onClick={() => void unblock(b.id)}>Remove block</button>
    </div>)}
    {error && <p role="alert" className="text-sm">{error}</p>}
  </div>;
}
