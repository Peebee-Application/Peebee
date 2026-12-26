"use client";

import { ArrowRight, Armchair, CalendarDays, Car, Check, ChevronLeft, CircleDot, FileText, IdCard, MapPin, MessageCircle, Navigation, Phone, Plus, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  RIDESHARE_DAY_SHORT, isPracticeMode, practiceRideshareRoutesRequest, rideshareScheduleLabel,
  type RideshareDriverChecks, type RideshareDriverRoute, type RideshareMyRoutes, type RideshareRouteInput, type RideshareUpcomingTrip,
} from "@peebee/shared";
import {
  Avatar, B4Row, BeforeYouPay, DropField, ErrorNote, Head, OD, Ok, OkTick, Pill, PickList, SecHead, Sheet, Slider, Stepper, TimeChips, Tod, Toggle,
  cx, daypartOf, timeLabel, ugx, type Daypart,
} from "@peebee/shared/rides-flow-ui";
import { api, errorMessage } from "../../lib/api";

/** Towns a regular route can start or end in, with a point the route search uses. */
const TOWNS: Record<string, { lat: number; lng: number; stops: string[] }> = {
  Entebbe: { lat: 0.0512, lng: 32.4637, stops: ["Kajjansi", "Freedom City", "Kibuye"] },
  Kampala: { lat: 0.3136, lng: 32.5811, stops: ["Kibuye", "Kajjansi", "Mukono", "Mpigi"] },
  Jinja: { lat: 0.4244, lng: 33.2042, stops: ["Mukono", "Lugazi"] },
  Mukono: { lat: 0.3533, lng: 32.7553, stops: ["Seeta", "Kireka"] },
  Masaka: { lat: -0.3338, lng: 31.7341, stops: ["Mpigi", "Lukaya"] },
  Mbarara: { lat: -0.6072, lng: 30.6545, stops: ["Masaka", "Lyantonde"] },
  Gulu: { lat: 2.7724, lng: 32.2881, stops: ["Luweero", "Karuma"] },
  "Fort Portal": { lat: 0.6710, lng: 30.2750, stops: ["Mubende", "Kyenjojo"] },
  Mbale: { lat: 1.0821, lng: 34.1750, stops: ["Jinja", "Tororo"] },
};
const TOWN_NAMES = Object.keys(TOWNS);
const DRIVER_TIMES: Record<Daypart, string[]> = {
  Morning: ["06:00", "06:30", "07:00", "07:30"],
  Afternoon: ["12:00", "13:00", "14:00", "15:00"],
  Evening: ["17:00", "17:30", "18:00", "18:30"],
};
const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

type Step = "mine" | "add" | "publish" | "trip";
interface Draft { from: string; to: string; stops: string[]; extraStops: string[]; days: number[]; time: string; seats: number; price: number }
const DRAFT: Draft = { from: "Entebbe", to: "Kampala", stops: ["Freedom City"], extraStops: [], days: [0, 1, 2, 3, 4], time: "06:30", seats: 3, price: 6_000 };
const KEY = "peebee_driver_routes_flow_v1";

/** Practice answers come from the shared practice world, so the demo looks exactly like the live screens. */
async function practiceCall<T>(path: string, method = "GET", body: Record<string, unknown> = {}): Promise<T> {
  const res = practiceRideshareRoutesRequest(path, method, body, new URLSearchParams());
  if (!res) throw new Error("Not available in practice.");
  return (await res.json()) as T;
}

function Dock({ onBack, sec, cta }: { onBack: () => void; sec?: { label: string; icon?: typeof Plus; onClick: () => void }; cta: { label: string; sub?: string; icon?: typeof Plus; arrow?: boolean; disabled?: boolean; busy?: boolean; onClick: () => void } }) {
  const SecIcon = sec?.icon;
  const CtaIcon = cta.icon;
  return (
    <nav className="rfx-dock" aria-label="Route actions">
      <button type="button" className="anc" aria-label="Back" onClick={onBack}><ChevronLeft size={26} /></button>
      {sec && <button type="button" className="sec" onClick={sec.onClick}>{SecIcon && <SecIcon size={20} />}{sec.label}</button>}
      <button type="button" className={cx("cta", cta.arrow && "arrow", cta.sub && "col")} disabled={cta.disabled || cta.busy} onClick={cta.onClick}>
        {CtaIcon && !cta.arrow && <CtaIcon size={20} />}
        <span>{cta.busy ? "Please wait…" : cta.label}{cta.sub && <small>{cta.sub}</small>}</span>
        {cta.arrow && <span className="ar"><ArrowRight size={20} /></span>}
      </button>
    </nav>
  );
}

function DayRow({ days, time }: { days: number[]; time: string }) {
  return <div className="rr-days">{LETTERS.map((d, k) => <i key={k} className={days.includes(k) ? "on" : ""}>{d}</i>)}<span>{timeLabel(time)}</span></div>;
}

function RouteCard({ r, onToggle }: { r: RideshareDriverRoute; onToggle: () => void }) {
  const live = r.status === "live";
  const next = r.nextDepartAt ? new Date(r.nextDepartAt) : null;
  const booked = live ? `${r.bookedToday} booked today` : next ? `Next ${next.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "Africa/Kampala" })}` : "Paused";
  return (
    <div className="rfx-card rr-mine">
      <div className="rfx-row">
        <div className="rr-od rfx-sp"><span>{r.from}</span><ArrowRight size={18} /><span>{r.to}</span></div>
        <button type="button" className={cx("rfx-pill", live && "green")} onClick={onToggle} aria-label={live ? "Pause route" : "Make route live"}>{live ? "Live" : "Paused"}</button>
      </div>
      <DayRow days={r.days} time={r.departTime} />
      <div className="rr-mine-f"><span><Armchair size={15} />{r.seats} seats</span><span><Users size={15} />{booked}</span><b>{ugx(r.seatPrice)}<small> /seat</small></b></div>
    </div>
  );
}

function checkRight(status: RideshareDriverChecks["permit"]["status"], fix: string): ReactNode {
  if (status === "verified") return <Ok>Verified</Ok>;
  return <Link href={fix} className="rfx-pill gold">{status === "pending" ? "In review" : status === "expired" ? "Renew" : "Add"}</Link>;
}

export default function DriverRoutesPage() {
  const router = useRouter();
  const [step, setStepRaw] = useState<Step>("mine");
  const [draft, setDraftRaw] = useState<Draft>(DRAFT);
  const [mine, setMine] = useState<RideshareMyRoutes | null>(null);
  const [checks, setChecks] = useState<RideshareDriverChecks | null>(null);
  const [upcoming, setUpcoming] = useState<RideshareUpcomingTrip | null | undefined>(undefined);
  const [insurance, setInsurance] = useState(false);
  const [terms, setTerms] = useState(false);
  const [sheet, setSheet] = useState<null | "from" | "to" | "stop">(null);
  const [stopText, setStopText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { step?: Step; draft?: Draft };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the step from sessionStorage after hydration
        if (saved.step) setStepRaw(saved.step);
        if (saved.draft) setDraftRaw({ ...DRAFT, ...saved.draft });
      }
    } catch { /* Storage can be unavailable; start fresh. */ }
  }, []);
  const persist = (next: { step: Step; draft: Draft }) => { try { window.sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ } };
  const setStep = (s: Step) => { setStepRaw(s); setError(null); persist({ step: s, draft }); window.scrollTo({ top: 0 }); };
  const setDraft = (patch: Partial<Draft>) => setDraftRaw((d) => { const next = { ...d, ...patch }; persist({ step, draft: next }); return next; });

  const load = useCallback(async () => {
    try {
      const [m, c, u] = isPracticeMode()
        ? await Promise.all([practiceCall<RideshareMyRoutes>("/v1/car/rideshare/my-routes"), practiceCall<RideshareDriverChecks>("/v1/car/rideshare/driver-checks"), practiceCall<{ trip: RideshareUpcomingTrip | null }>("/v1/car/rideshare/upcoming")])
        : await Promise.all([api.rideshareMyRoutes(), api.rideshareDriverChecks(), api.rideshareUpcoming()]);
      setMine(m?.routes ? m : { routes: [], stats: { routes: 0, seatsBooked: 0, earnedWeek: 0 } });
      setChecks(c?.permit && c?.vehicle ? c : null);
      setUpcoming(u?.trip ?? null);
    } catch (e) {
      setError(errorMessage(e));
      setMine((x) => x ?? { routes: [], stats: { routes: 0, seatsBooked: 0, earnedWeek: 0 } });
      setUpcoming((x) => x ?? null);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load routes, checks and the next trip when the screen opens
  useEffect(() => { void load(); }, [load]);

  const schedule = rideshareScheduleLabel(draft.days);
  const suggestions = useMemo(() => Array.from(new Set([...(TOWNS[draft.from]?.stops ?? []), ...draft.extraStops])).filter((s) => s !== draft.to && s !== draft.from), [draft.from, draft.to, draft.extraStops]);
  const long = useMemo(() => {
    const a = TOWNS[draft.from], b = TOWNS[draft.to];
    if (!a || !b) return false;
    return Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180)) * 111 >= 80;
  }, [draft.from, draft.to]);
  const priceMax = long ? 80_000 : 20_000;
  const maxSeats = checks?.maxSeats ?? 6;
  const checksOk = checks?.permit.status === "verified" && checks?.vehicle.status === "verified";

  async function toggleStatus(r: RideshareDriverRoute) {
    const status = r.status === "live" ? "paused" : "live";
    setMine((m) => m && { ...m, routes: m.routes.map((x) => (x.id === r.id ? { ...x, status } : x)) });
    try {
      if (isPracticeMode()) await practiceCall(`/v1/car/rideshare/my-routes/${r.id}/status`, "POST", { status });
      else await api.rideshareSetRouteStatus(r.id, status);
    } catch (e) { setError(errorMessage(e)); void load(); }
  }

  async function publish() {
    const a = TOWNS[draft.from], b = TOWNS[draft.to];
    if (!a || !b) return;
    const input: RideshareRouteInput = {
      originLabel: draft.from, originLat: a.lat, originLng: a.lng, destLabel: draft.to, destLat: b.lat, destLng: b.lng,
      stops: draft.stops, days: [...draft.days].sort(), departTime: draft.time, seats: draft.seats, seatPrice: draft.price,
      insuranceConfirmed: insurance, termsAccepted: terms,
    };
    setBusy(true); setError(null);
    try {
      if (isPracticeMode()) await practiceCall("/v1/car/rideshare/my-routes", "POST", input as unknown as Record<string, unknown>);
      else await api.rideshareAddRoute(input);
      setNotice(`${draft.from} → ${draft.to} is live`);
      setInsurance(false); setTerms(false);
      setDraftRaw(DRAFT); persist({ step: "mine", draft: DRAFT }); setStepRaw("mine");
      await load();
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  const driverTag = <Pill icon={Car} tone="gold">Driver</Pill>;
  const sheetEl = sheet === "from" || sheet === "to" ? (
    <Sheet title={sheet === "from" ? "Leaving from" : "Going to"} icon={sheet === "from" ? CircleDot : MapPin} onClose={() => setSheet(null)}>
      <PickList items={TOWN_NAMES.filter((t) => t !== (sheet === "from" ? draft.to : draft.from))} value={sheet === "from" ? draft.from : draft.to} onPick={(v) => { setDraft(sheet === "from" ? { from: v, stops: [] } : { to: v, stops: draft.stops.filter((s) => s !== v) }); setSheet(null); }} />
    </Sheet>
  ) : sheet === "stop" ? (
    <Sheet title="Add a stop" icon={MapPin} onClose={() => setSheet(null)}>
      <input className="rfx-field" autoFocus value={stopText} placeholder="Stop name" maxLength={40} onChange={(e) => setStopText(e.target.value)} aria-label="Stop name" />
      <button type="button" className="rfx-btn primary" disabled={!stopText.trim()} onClick={() => { const s = stopText.trim(); setDraft({ extraStops: [...draft.extraStops, s], stops: [...draft.stops, s] }); setStopText(""); setSheet(null); }}><Plus size={20} />Add stop</button>
    </Sheet>
  ) : null;

  if (step === "add") {
    return (
      <div className="rfx rfx-driver">
        <Head title="Add route" right={driverTag} />
        <div className="rfx-grid g2">
          <div className="rr-fld"><DropField label="From" value={draft.from} icon={CircleDot} onOpen={() => setSheet("from")} /></div>
          <div className="rr-fld"><DropField label="To" value={draft.to} icon={MapPin} onOpen={() => setSheet("to")} /></div>
        </div>
        <div>
          <span className="rfx-label">Stops along the route</span>
          <div className="rr-stopchips">
            {suggestions.map((s) => {
              const on = draft.stops.includes(s);
              return <button key={s} type="button" aria-pressed={on} className={cx("rfx-chip", on && "on")} onClick={() => setDraft({ stops: on ? draft.stops.filter((x) => x !== s) : [...draft.stops, s] })}>{s}</button>;
            })}
            <button type="button" className="rfx-chip rr-add" onClick={() => setSheet("stop")}><Plus size={16} />Add stop</button>
          </div>
        </div>
        <div>
          <span className="rfx-label">Days</span>
          <div className="rr-daychips">
            {RIDESHARE_DAY_SHORT.map((d, k) => {
              const on = draft.days.includes(k);
              return <button key={d} type="button" aria-pressed={on} className={cx("rfx-chip", on && "on")} onClick={() => setDraft({ days: on ? draft.days.filter((x) => x !== k) : [...draft.days, k] })}>{d}</button>;
            })}
          </div>
        </div>
        <div>
          <span className="rfx-label">Departure</span>
          <Tod value={daypartOf(draft.time)} onChange={(p) => setDraft({ time: DRIVER_TIMES[p][0]! })} />
        </div>
        <TimeChips times={DRIVER_TIMES[daypartOf(draft.time)]} value={draft.time} onChange={(time) => setDraft({ time })} />
        <div className="rfx-card rr-seats"><span className="rfx-label" style={{ margin: 0 }}>Seats offered</span><div className="rr-seats-step"><Stepper value={Math.min(draft.seats, maxSeats)} label="seats" min={1} max={maxSeats} onChange={(seats) => setDraft({ seats })} /></div></div>
        <div className="rfx-card rr-slider">
          <div className="rfx-row"><span className="rfx-label rfx-sp" style={{ margin: 0 }}>Price per seat</span><b className="rr-price-v">{ugx(draft.price)}</b></div>
          <Slider value={Math.min(draft.price, priceMax)} min={1_000} max={priceMax} step={500} label="Price per seat" onChange={(price) => setDraft({ price })} />
        </div>
        {sheetEl}
        <Dock onBack={() => setStep("mine")} cta={{ label: "Continue", sub: draft.days.length ? `${schedule} · ${timeLabel(draft.time)}` : "Pick the days you drive", arrow: true, disabled: !draft.days.length || draft.from === draft.to, onClick: () => setStep("publish") }} />
      </div>
    );
  }

  if (step === "publish") {
    return (
      <div className="rfx rfx-driver">
        <Head title="Before you publish" right={driverTag} />
        <div className="rfx-card rr-sum">
          <div className="rfx-row"><div className="rr-od rfx-sp"><span>{draft.from}</span><ArrowRight size={18} /><span>{draft.to}</span></div><button type="button" className="rd-chg" onClick={() => setStep("add")}>Edit</button></div>
          <DayRow days={draft.days} time={draft.time} />
          <div className="rr-mine-f"><span><Armchair size={15} />{draft.seats} seats</span><span>{draft.stops.length} {draft.stops.length === 1 ? "stop" : "stops"}</span><b>{ugx(draft.price)}<small> /seat</small></b></div>
        </div>
        <BeforeYouPay title="Driver checks">
          <B4Row icon={IdCard} title="Driving permit" sub={checks?.permit.detail ?? null} right={checks ? checkRight(checks.permit.status, "/") : <span className="rfx-s">…</span>} />
          <B4Row icon={Car} title="Vehicle papers" sub={checks?.vehicle.detail ?? "Logbook & insurance"} right={checks ? checkRight(checks.vehicle.status, "/vehicles") : <span className="rfx-s">…</span>} />
          <B4Row icon={ShieldCheck} title="Passenger insurance" right={<OkTick on={insurance} onClick={() => setInsurance(!insurance)} label="My passengers are insured" />} />
          <B4Row icon={FileText} title={"I agree to the driver\u00a0terms"} right={<Toggle on={terms} onChange={setTerms} label="I agree to the driver terms" />} />
        </BeforeYouPay>
        <ErrorNote message={error} />
        <Dock onBack={() => setStep("add")} cta={{ label: "Publish route", icon: Check, busy, disabled: !checksOk || !insurance || !terms, onClick: () => void publish() }} />
      </div>
    );
  }

  if (step === "trip") {
    const t = upcoming;
    const depart = t ? new Date(t.departAt) : null;
    const isToday = depart ? depart.toDateString() === new Date().toDateString() : false;
    return (
      <div className="rfx rfx-driver">
        <Head title="Upcoming trip" right={t ? <Pill tone="gold">{isToday ? "Today" : depart!.toLocaleDateString("en-GB", { weekday: "short", timeZone: "Africa/Kampala" })}</Pill> : undefined} />
        {t === undefined ? null : !t ? (
          <div className="rfx-card rfx-empty"><CalendarDays size={32} /><b>No trips coming up</b><span className="rfx-s">Add a route and passengers can book its seats.</span></div>
        ) : (
          <>
            <div className="rfx-card rr-up">
              <div className="rfx-row">
                <div className="rd-time">{depart!.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Kampala" })}<small>{depart!.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Kampala" })}</small></div>
                <OD a={t.from} b={t.to} />
              </div>
              <div className="rr-seatbar">
                <div className="rfx-row"><span className="rfx-t" style={{ fontSize: 15 }}>{t.seatsTaken} of {t.seatsTotal} seats booked</span><b className="rr-amt">{ugx(t.earned)}</b></div>
                <div className="rfx-track"><i style={{ width: `${t.seatsTotal ? Math.round((t.seatsTaken / t.seatsTotal) * 100) : 0}%` }} /></div>
              </div>
            </div>
            <SecHead title="Passengers" right={String(t.passengers.length)} />
            {t.passengers.length ? (
              <div className="rfx-card rr-paxlist">
                {t.passengers.map((p) => (
                  <div key={p.id} className="rr-pax">
                    <Avatar src={p.photo} name={p.name} />
                    <div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 15 }}>{p.name}</div><div className="rfx-s" style={{ fontSize: 13 }}>{p.pickup} · {p.seats} {p.seats === 1 ? "seat" : "seats"}</div></div>
                    <Link href="/trips" className="rfx-ico sm grey" aria-label={`Message ${p.name}`}><MessageCircle size={18} /></Link>
                    <Link href="/trips" className="rfx-ico sm grey" aria-label={`Call ${p.name}`}><Phone size={18} /></Link>
                  </div>
                ))}
              </div>
            ) : <div className="rfx-card rfx-s">No seats booked yet.</div>}
            <div className="rfx-card rr-stops">
              <div className="rr-stop"><span className="rr-dot a" /><div className="rfx-sp"><small>Start</small><b>{t.start}</b></div><span className="rfx-s">{timeLabel(depart!.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Kampala" }))}</span></div>
              {t.stops.length > 0 && <div className="rr-stop"><span className="rr-dot m" /><div className="rfx-sp"><small>Stops</small><b>{t.stops.join(" · ")}</b></div></div>}
              <div className="rr-stop"><span className="rr-dot b" /><div className="rfx-sp"><small>End</small><b>{t.end}</b></div>{t.arriveAt && <span className="rfx-s">{timeLabel(new Date(t.arriveAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Kampala" }))}</span>}</div>
            </div>
          </>
        )}
        <Dock onBack={() => setStep("mine")} sec={t ? { label: "Message all", icon: MessageCircle, onClick: () => router.push("/trips") } : undefined} cta={t ? { label: "Start trip", icon: Navigation, onClick: () => router.push("/trips") } : { label: "Add route", icon: Plus, onClick: () => setStep("add") }} />
      </div>
    );
  }

  return (
    <div className="rfx rfx-driver">
      <Head title="My routes" right={driverTag} />
      {notice && <div className="rfx-card rfx-notice"><Check size={20} />{notice}</div>}
      {mine && (
        <div className="rr-stats">
          <div><b>{mine.stats.routes}</b><small>Routes</small></div>
          <div><b>{mine.stats.seatsBooked}</b><small>Active seats</small></div>
          <div>
            <b>{ugx(mine.stats.earnedWeek)}</b>
            <small>{mine.stats.heldWeek ? `Settled · ${ugx(mine.stats.heldWeek)} held` : "Settled (7d)"}</small>
          </div>
        </div>
      )}
      {mine?.routes.map((r) => <RouteCard key={r.id} r={r} onToggle={() => void toggleStatus(r)} />)}
      {mine && !mine.routes.length && (
        <div className="rfx-card rfx-empty"><Navigation size={32} /><b>No routes yet</b><span className="rfx-s">Add the trip you drive every week.</span></div>
      )}
      <ErrorNote message={error} />
      <Dock onBack={() => router.push("/")} sec={{ label: "Upcoming trips", icon: CalendarDays, onClick: () => setStep("trip") }} cta={{ label: "Add route", icon: Plus, onClick: () => { setNotice(null); setStep("add"); } }} />
    </div>
  );
}
