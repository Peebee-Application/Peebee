"use client";

import { BedDouble, Calendar, ChevronRight, Clock3, MapPin, Plus, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  STAY_AREAS,
  type HostStayListing,
  type StayArea,
  type StayBlock,
  type StayListing,
  type StayQuote,
  type StaySelection,
} from "@peebee/shared";
import { Select } from "@peebee/shared/select";
import { DatePicker, TimePicker } from "@peebee/shared/date-time-picker";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FilterSearchBar, FilterSearchDock } from "../FilterSearchBar";
import { useGuestAccess } from "../../lib/guest-access";
import { api, errorMessage, getStoredToken } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { formatUgx } from "../../lib/order-display";
import { stayQuoteWindow } from "../../lib/stay-quote-window";
import { rememberReturnTo } from "../../lib/return-to";
import { DEMO_STAY_PHOTOS } from "../../lib/practice/spaces";
import "./spaces.css";

const ugx = formatUgx;

export function StayCatalogue({ initialHost = false, onHostClose }: { initialHost?: boolean; onHostClose?: () => void } = {}) {
  const [requestedHours, setRequestedHours] = useState<number | null>(null);
  useEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get("homeHours"));
    if (Number.isInteger(n) && n > 0 && n <= 24) setRequestedHours(n);
  }, []);
  const [host, setHost] = useState(initialHost);
  const [selected, setSelected] = useState<StayListing | null>(null);
  const [area, setArea] = useState("");
  const [query, setQuery] = useState("");
  const [listings, setListings] = useState<StayListing[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api
      .stayListings(area)
      .then((r) => {
        if (active) setListings(r.listings);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [area]);

  const areaTabs = useMemo(
    () => [{ id: "", label: "All areas" }, ...STAY_AREAS.map((a) => ({ id: a, label: a }))],
    [],
  );

  const visible = useMemo(() => {
    if (!listings) return null;
    const q = query.trim().toLowerCase();
    const options = requestedHours ? listings.filter(l => l.hourlyUgx != null && l.minimumHours <= requestedHours) : listings;
    if (!q) return options;
    return options.filter((l) => `${l.title} ${l.area}`.toLowerCase().includes(q));
  }, [listings, query, requestedHours]);

  if (host) return <HostStays close={onHostClose ?? (() => setHost(false))} />;
  if (selected) return <StayDetail requestedHours={requestedHours} listing={selected} close={() => setSelected(null)} />;

  return (
    <div className="sp-stack">
      {requestedHours && <button type="button" className="min-h-11" onClick={() => setRequestedHours(null)}>Hourly · {requestedHours} h × Clear</button>}
      <FilterSearchDock>
        <FilterSearchBar
          tabs={areaTabs}
          activeId={area}
          onSelect={(next) => {
            if (next !== area) {
              setListings(null);
              setError("");
              setArea(next);
            }
          }}
          query={query}
          onQueryChange={setQuery}
          placeholder="Search stays by area or title…"
          ariaLabel="Stay areas"
          searchAriaLabel="Search stays"
        />
      </FilterSearchDock>

      <div className="sp-subbar">
        <span>
          {visible ? `${visible.length} ${visible.length === 1 ? "stay" : "stays"} listed` : "Checking Uganda EAT pricing…"}
        </span>
        <button type="button" className="sp-btn-sm" onClick={() => setHost(true)}>
          <Plus size={15} aria-hidden /> Host a stay
        </button>
      </div>

      {error ? (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      ) : !visible ? (
        <div role="status" className="sp-stack-sm">
          <div className="ph-skeleton h-52" />
          <div className="ph-skeleton h-52" />
          <span className="sr-only">Finding stays…</span>
        </div>
      ) : visible.length === 0 ? (
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <BedDouble size={22} aria-hidden />
          </span>
          <p className="text-sm text-ink-500">No stays listed in this area yet.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {visible.map((listing) => {
            const hasHourly = listing.hourlyUgx != null;
            const hasNightly = listing.nightlyUgx != null;
            const modeBadge = hasHourly && hasNightly ? "Hourly & Overnight" : hasHourly ? "Hourly" : "Overnight";
            return (
              <button
                type="button"
                key={listing.id}
                onClick={() => setSelected(listing)}
                className="sp-card sp-card--flush sp-card-btn flex flex-col"
              >
                <div className="sp-photo-banner sp-photo-banner--stay">
                  {DEMO_STAY_PHOTOS[listing.id] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={DEMO_STAY_PHOTOS[listing.id]} alt={listing.title} loading="lazy" />
                  )}
                  <div className="sp-photo-scrim" />
                  <div className="sp-photo-top">
                    <span className="sp-photo-chip">
                      <ShieldCheck size={13} aria-hidden /> Verified
                    </span>
                    <span className="sp-photo-chip sp-photo-chip--gold">{modeBadge}</span>
                  </div>
                  <div className="sp-photo-bottom">
                    <span className="sp-photo-loc">
                      <MapPin size={14} aria-hidden /> {listing.area} · Up to {listing.capacity} guests
                    </span>
                  </div>
                </div>
                <div className="flex flex-1 flex-col gap-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <strong className="text-[17px] font-bold leading-snug">{listing.title}</strong>
                    <ChevronRight size={18} className="mt-0.5 shrink-0 text-ink-500" aria-hidden />
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-ink-500">
                    <Clock3 size={14} aria-hidden /> Check-in {listing.checkIn} · Out {listing.checkOut} EAT
                  </p>
                  <div className="sp-divider mt-auto flex flex-wrap items-baseline justify-between gap-2 pt-2.5">
                    {hasHourly ? (
                      <span className="text-base font-bold">
                        {ugx(listing.hourlyUgx!)} <small className="text-xs font-normal text-ink-500">/ hour</small>
                      </span>
                    ) : hasNightly ? (
                      <span className="text-base font-bold">
                        {ugx(listing.nightlyUgx!)} <small className="text-xs font-normal text-ink-500">/ night</small>
                      </span>
                    ) : null}
                    {hasHourly && hasNightly && (
                      <span className="text-xs font-semibold text-ink-500">{ugx(listing.nightlyUgx!)} / night</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StayDetail({ listing, close, requestedHours }: { requestedHours: number | null; listing: StayListing; close: () => void }) {
  const [mode, setMode] = useState<StaySelection["mode"]>(requestedHours || listing.nightlyUgx == null ? "hourly" : "nightly");
  const [quote, setQuote] = useState<{ quote: StayQuote; selection: StaySelection; key: string } | null>(null);
  const [checkoutEnabled, setCheckoutEnabled] = useState(false);
  const [reserving, setReserving] = useState(false);
  const [pickedExtras, setPickedExtras] = useState<number[]>([]);
  const reserveInFlight = useRef(false);
  const router = useRouter();
  const { openGate } = useGuestAccess();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [today] = useState(() => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10));

  useRegisterNavBack(true, close);

  useEffect(() => {
    let active = true;
    api
      .stayCheckoutCapabilities()
      .then((r) => {
        if (active) setCheckoutEnabled(r.checkoutReviewEnabled);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function reserve() {
    if (!quote || !checkoutEnabled || reserveInFlight.current || !openGate({ returnTo: "/spaces/stay" })) return;
    reserveInFlight.current = true;
    setReserving(true);
    setError("");
    try {
      const { checkout } = await api.createStayCheckout(listing.id, {
        requestKey: quote.key,
        selection: quote.selection,
        acceptedAmountUgx: quote.quote.totalUgx,
      });
      router.push(`/orders/${encodeURIComponent(checkout.id)}/pay`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      reserveInFlight.current = false;
      setReserving(false);
    }
  }

  async function price(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setQuote(null);
    setError("");
    setLoading(true);
    try {
      const selection: StaySelection = {
        mode,
        arrival: String(data.get("arrival")),
        departure: String(data.get("departure") ?? data.get("arrival")),
        time: mode === "hourly" ? String(data.get("time")) : undefined,
        hours: mode === "hourly" ? Number(data.get("hours")) : undefined,
        guests: Number(data.get("guests")),
        extras: pickedExtras,
      };
      const result = await api.stayQuote(listing.id, selection);
      setQuote({ quote: result.quote, selection, key: crypto.randomUUID() });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }

  const reviewedWindow = quote ? stayQuoteWindow(quote.quote, quote.selection) : null;
  const eligibleExtras = listing.extras
    .map((extra, index) => ({ extra, index }))
    .filter(({ extra }) => (extra.unit !== "hour" || mode === "hourly") && (extra.unit !== "night" || mode === "nightly"));

  return (
    <div className="sp-stack">
      <div className="sp-subbar">
        <button type="button" className="sp-btn-sm" onClick={close}>
          All stays
        </button>
        <span className="sp-pill sp-pill--green">
          <ShieldCheck size={13} aria-hidden /> Verified stay
        </span>
      </div>

      <div className="sp-card sp-card--flush">
        <div className="sp-photo-banner sp-photo-banner--stay">
          {DEMO_STAY_PHOTOS[listing.id] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={DEMO_STAY_PHOTOS[listing.id]} alt={listing.title} />
          )}
          <div className="sp-photo-scrim" />
          <div className="sp-photo-top">
            <span className="sp-photo-chip">
              <MapPin size={13} aria-hidden /> {listing.area}
            </span>
            <span className="sp-photo-chip">Up to {listing.capacity} guests</span>
          </div>
          <div className="sp-photo-bottom">
            <h2 className="text-xl font-bold text-white">{listing.title}</h2>
          </div>
        </div>
        <div className="sp-stack-sm p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 size={16} className="shrink-0 text-gold" aria-hidden />
            Overnight check-in {listing.checkIn} · Check-out {listing.checkOut} EAT
          </p>
          <p className="text-xs text-ink-500">Exact arrival details are shared privately after booking.</p>
        </div>
      </div>

      {listing.hourlyUgx != null && listing.nightlyUgx != null && (
        <div className="filter-bar">
          <button
            type="button"
            aria-pressed={mode === "hourly"}
            disabled={loading || reserving}
            onClick={() => {
              setMode("hourly");
              setPickedExtras([]);
              setQuote(null);
              setError("");
            }}
          >
            By the hour
          </button>
          <button
            type="button"
            aria-pressed={mode === "nightly"}
            disabled={loading || reserving}
            onClick={() => {
              setMode("nightly");
              setPickedExtras([]);
              setQuote(null);
              setError("");
            }}
          >
            Overnight
          </button>
        </div>
      )}

      <form
        key={mode}
        onSubmit={price}
        onChange={() => {
          setQuote(null);
          setError("");
        }}
        className="sp-card sp-card--pad sp-stack-sm"
      >
        <fieldset disabled={loading || reserving} className="grid gap-3 sm:grid-cols-2">
          <label className="sp-label">
            Arrival date
            <DatePicker aria-label="Arrival date" name="arrival" min={today} required className="sp-field" />
          </label>
          {mode === "hourly" ? (
            <>
              <label className="sp-label">
                Start time (EAT)
                <TimePicker aria-label="Start time (EAT)" name="time" required className="sp-field" />
              </label>
              <label className="sp-label">
                Hours
                <input
                  name="hours"
                  type="number"
                  min={listing.minimumHours}
                  max={24}
                  defaultValue={requestedHours ?? listing.minimumHours}
                  required
                  className="sp-field"
                />
              </label>
            </>
          ) : (
            <label className="sp-label">
              Departure date
              <DatePicker aria-label="Departure date" name="departure" min={today} required className="sp-field" />
            </label>
          )}
          <label className="sp-label">
            Guests
            <input
              name="guests"
              type="number"
              min={1}
              max={listing.capacity}
              defaultValue={1}
              required
              className="sp-field"
            />
          </label>
        </fieldset>

        {eligibleExtras.length > 0 && (
          <div className="sp-stack-sm pt-1">
            <span className="text-xs font-semibold text-ink-500">Optional extras</span>
            {eligibleExtras.map(({ extra, index }) => {
              const on = pickedExtras.includes(index);
              return (
                <button
                  key={index}
                  type="button"
                  aria-pressed={on}
                  disabled={loading || reserving}
                  className="sp-choice"
                  onClick={() => {
                    setQuote(null);
                    setError("");
                    setPickedExtras((cur) => (cur.includes(index) ? cur.filter((x) => x !== index) : [...cur, index]));
                  }}
                >
                  <div>
                    <div className="text-sm font-bold">{extra.label}</div>
                    <div className="text-xs text-ink-500">Per {extra.unit}</div>
                  </div>
                  <span className="text-sm font-bold">+ {ugx(extra.priceUgx)}</span>
                </button>
              );
            })}
          </div>
        )}

        <button className="ph-primary" disabled={loading || reserving}>
          {loading ? "Checking…" : "Check availability and price"}
        </button>
      </form>

      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}

      {quote && (
        <div className="sp-card sp-card--pad sp-stack-sm" role="status">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold">Price estimate</h3>
            <span className="sp-pill sp-pill--green">Available when checked</span>
          </div>
          {reviewedWindow ? (
            <dl className="sp-kv-list">
              <div className="sp-kv-row"><dt>Stay</dt><dd>{reviewedWindow.mode} · {reviewedWindow.guests}</dd></div>
              <div className="sp-kv-row"><dt>Arrival (EAT)</dt><dd>{reviewedWindow.start}</dd></div>
              <div className="sp-kv-row"><dt>Departure (EAT)</dt><dd>{reviewedWindow.end}</dd></div>
            </dl>
          ) : (
            <p className="text-xs text-ink-500">The quoted stay details could not be displayed. Review the dates and times in checkout.</p>
          )}
          <div className="space-y-2 text-sm">
            {quote.quote.lines.map((line, index) => (
              <p key={index} className="flex justify-between gap-3">
                <span className="text-ink-500">{line.label}</span>
                <span>{ugx(line.amountUgx)}</span>
              </p>
            ))}
            <p className="sp-divider flex justify-between gap-3 pt-2.5 text-base font-bold">
              <span>Total</span>
              <span>{ugx(quote.quote.totalUgx)}</span>
            </p>
          </div>
          <p className="text-xs text-ink-500">No reservation was made and no payment was taken. Availability and price are checked again at checkout.</p>
          {checkoutEnabled && (
            <button
              className="ph-primary"
              type="button"
              onClick={() => void reserve()}
              disabled={reserving}
            >
              {reserving ? "Holding this time…" : "Continue to checkout review"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function HostStays({ close }: { close: () => void }) {
  const [calendar, setCalendar] = useState<HostStayListing | null>(null);
  const [mine, setMine] = useState<HostStayListing[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [feeBps, setFeeBps] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(getStoredToken());

  useRegisterNavBack(!calendar, close);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    api
      .stayHostListings()
      .then((data) => {
        if (active) {
          setMine(data.listings);
          setFeeBps(data.hostFeeBps);
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [signedIn]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "");
    setSaved("");
    setError("");
    setBusy(true);
    try {
      const { listing, ratePreview } = await api.createStayListing({
        title: read("title"),
        area: read("area") as StayArea,
        capacity: Number(read("capacity")),
        hourlyUgx: read("hourly") ? Number(read("hourly")) : null,
        nightlyUgx: read("nightly") ? Number(read("nightly")) : null,
        minimumHours: Number(read("minimumHours")),
        checkIn: read("checkIn"),
        checkOut: read("checkOut"),
        bufferMinutes: Number(read("buffer")),
        weeklyDiscountPercent: Number(read("weekly")),
        monthlyDiscountPercent: Number(read("monthly")),
        extras: read("extra") ? [{ label: read("extra"), unit: "booking", priceUgx: Number(read("extraPrice")) }] : [],
        arrivalInstructions: read("instructions"),
      });
      setMine((current) => [listing, ...current]);
      form.reset();
      setFeeBps(ratePreview.hostFeeBps);
      setSaved(
        `Draft saved for review. On the base ${ratePreview.unit} rate, Peebee’s fee is ${ugx(ratePreview.feeUgx)} and your share before any taxes is ${ugx(ratePreview.hostNetUgx)}.`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (calendar) return <HostCalendar listing={calendar} close={() => setCalendar(null)} />;

  return (
    <div className="sp-stack">
      <div className="sp-subbar">
        <button type="button" className="sp-btn-sm" onClick={close}>
          All stays
        </button>
        {feeBps != null && <span className="sp-pill sp-pill--gold">Host fee {feeBps / 100}%</span>}
      </div>

      {!signedIn ? (
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <BedDouble size={22} aria-hidden />
          </span>
          <p className="text-sm text-ink-500">Sign in to list your stay and manage availability.</p>
          <Link className="ph-primary" href="/login" onClick={() => rememberReturnTo("/spaces/stay")}>
            Sign in to list a stay
          </Link>
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <div className="sp-stack-sm">
              <h2 className="ph-section-title">Your listings</h2>
              <ul className="ph-list-rows">
                {mine.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 p-3.5">
                    <span className="ph-icon-chip">
                      <BedDouble size={20} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-[16px] font-semibold">{item.title}</strong>
                      <span className={`sp-pill mt-1 ${item.status === "draft" ? "sp-pill--gold" : "sp-pill--green"}`}>
                        {item.status === "draft" ? "Awaiting review" : "Published"}
                      </span>
                    </div>
                    <button type="button" className="sp-btn-sm" onClick={() => setCalendar(item)}>
                      <Calendar size={15} aria-hidden /> Calendar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form className="sp-card sp-card--pad sp-stack-sm" onSubmit={save}>
            <h2 className="text-lg font-bold">List your space</h2>
            <p className="text-sm text-ink-500">
              Save the listing for review. Don’t put phone numbers or exact addresses in the title or extra name.
            </p>
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
              <label className="sp-label">
                Listing title
                <input name="title" className="sp-field" required maxLength={70} />
              </label>
              <label className="sp-label">
                Area
                <Select
                  sizing="stretch"
                  name="area"
                  className="sp-field"
                  aria-label="Area"
                  defaultValue={STAY_AREAS[0]}
                >
                  {STAY_AREAS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </Select>
              </label>
              {(
                [
                  ["capacity", "Guest capacity", 1, 50, 2],
                  ["hourly", "Hourly rate (UGX)", 1, 10_000_000, undefined],
                  ["nightly", "Nightly rate (UGX)", 1, 10_000_000, undefined],
                  ["minimumHours", "Minimum hours", 1, 24, 3],
                  ["buffer", "Turnaround (minutes)", 0, 1440, 60],
                  ["weekly", "Weekly discount (%)", 0, 99, 0],
                  ["monthly", "Monthly discount (%)", 0, 99, 0],
                ] as const
              ).map(([name, label, min, max, value]) => (
                <label key={name} className="sp-label">
                  {label}
                  <input
                    className="sp-field"
                    type="number"
                    name={name}
                    min={min}
                    max={max}
                    defaultValue={value}
                    required={value !== undefined}
                  />
                </label>
              ))}
              <label className="sp-label">
                Check-in time (EAT)
                <TimePicker aria-label="Check-in time (EAT)" className="sp-field" name="checkIn" defaultValue="14:00" required />
              </label>
              <label className="sp-label">
                Check-out time (EAT)
                <TimePicker aria-label="Check-out time (EAT)" className="sp-field" name="checkOut" defaultValue="11:00" required />
              </label>
              <label className="sp-label">
                Optional extra
                <input className="sp-field" name="extra" maxLength={70} placeholder="e.g. Cleaning" />
              </label>
              <label className="sp-label">
                Extra price per booking (UGX)
                <input className="sp-field" name="extraPrice" type="number" min={1} max={10_000_000} />
              </label>
              <label className="sp-label sm:col-span-2">
                Private arrival instructions
                <textarea className="sp-field" name="instructions" required minLength={5} maxLength={1200} rows={3} />
              </label>
            </fieldset>
            <button className="ph-primary" disabled={busy}>
              {busy ? "Saving…" : "Save listing for review"}
            </button>
            {saved && (
              <div role="status" className="sp-banner sp-banner--green">
                {saved}
              </div>
            )}
          </form>
        </>
      )}

      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}
    </div>
  );
}

const eat = new Intl.DateTimeFormat("en-UG", {
  timeZone: "Africa/Kampala",
  dateStyle: "medium",
  timeStyle: "short",
});

function HostCalendar({ listing, close }: { listing: HostStayListing; close: () => void }) {
  const [blocks, setBlocks] = useState<StayBlock[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useRegisterNavBack(true, close);

  useEffect(() => {
    let active = true;
    api
      .stayHostBlocks(listing.id)
      .then((r) => {
        if (active) setBlocks(r.blocks);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [listing.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const { block } = await api.addStayHostBlock(listing.id, {
        startDate: String(data.get("startDate")),
        startTime: String(data.get("startTime")),
        endDate: String(data.get("endDate")),
        endTime: String(data.get("endTime")),
      });
      setBlocks((current) => [...current, block].sort((a, b) => a.startsAt - b.startsAt));
      form.reset();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function unblock(id: string) {
    setError("");
    setBusy(true);
    try {
      await api.removeStayHostBlock(listing.id, id);
      setBlocks((current) => current.filter((item) => item.id !== id));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sp-stack">
      <div className="sp-subbar">
        <button type="button" className="sp-btn-sm" onClick={close}>
          Your listings
        </button>
        <span className="sp-pill sp-pill--muted">EAT timezone</span>
      </div>

      <form onSubmit={save} className="sp-card sp-card--pad sp-stack-sm">
        <h2 className="text-lg font-bold">{listing.title} calendar</h2>
        <p className="text-sm text-ink-500">Blocks apply to both hourly and overnight stays. All times are EAT.</p>
        <fieldset disabled={busy} className="grid grid-cols-2 gap-3">
          <label className="sp-label">
            Start date
            <DatePicker aria-label="Start date" name="startDate" className="sp-field" required />
          </label>
          <label className="sp-label">
            Start time
            <TimePicker aria-label="Start time" name="startTime" className="sp-field" required />
          </label>
          <label className="sp-label">
            End date
            <DatePicker aria-label="End date" name="endDate" className="sp-field" required />
          </label>
          <label className="sp-label">
            End time
            <TimePicker aria-label="End time" name="endTime" className="sp-field" required />
          </label>
        </fieldset>
        <button className="ph-primary" disabled={busy}>
          Block this time
        </button>
      </form>

      {blocks.length > 0 && (
        <ul className="ph-list-rows">
          {blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3.5 text-sm">
              <span className="font-medium">
                {eat.format(b.startsAt)} to {eat.format(b.endsAt)}
              </span>
              <button type="button" className="sp-btn-sm" disabled={busy} onClick={() => void unblock(b.id)}>
                Remove block
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <div role="alert" className="sp-banner sp-banner--danger">
          {error}
        </div>
      )}
    </div>
  );
}
