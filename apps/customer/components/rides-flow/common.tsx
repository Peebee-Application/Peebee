"use client";

import { kampalaCarpoolDate, type CarCategory } from "@peebee/shared";
import { CalendarClock, CalendarDays, ChevronDown, Clock } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { PlaceResult } from "../PlaceFlow";
import { api } from "../../lib/api";
import { categoryFare } from "../../lib/ride-home";
import { haversineKm } from "../../lib/ride-home";
import { loadSelfDriveRoute } from "../../lib/selfdrive-route";
import { cx, DAYPART_TIMES, daypartOf, IcoChip, Sheet, TimeChips, Tod, type Daypart } from "./ui";

export const plusDays = (n: number) => kampalaCarpoolDate(new Date(Date.now() + n * 86_400_000));
export const dayShort = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", timeZone: "UTC" }).replace(",", "");
export const dayLong = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
export const relDay = (day: string) => day === plusDays(0) ? "Today" : day === plusDays(1) ? "Tomorrow" : dayShort(day);
export const clock = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return `${h! % 12 || 12}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`; };
/** A Kampala date + "HH:MM" as an instant. */
export const kampalaInstant = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+03:00`);

export type RoutePoint = { label: string; lat: number; lng: number; area?: string; address?: string };
export type RideRoute = { pickup: RoutePoint; destination: RoutePoint };
const point = (p: PlaceResult["pickup"]): RoutePoint | null => p && p.lat != null && p.lng != null
  ? { label: p.label, lat: p.lat, lng: p.lng, area: p.area ?? undefined, address: p.address ?? undefined } : null;

/** The pick-up and drop-off chosen on the Rides home before this flow opened (undefined while loading). */
export function useRideRoute(): RideRoute | null | undefined {
  const [route, setRoute] = useState<RideRoute | null | undefined>(undefined);
  useEffect(() => {
    const r = loadSelfDriveRoute();
    const pickup = point(r?.pickup ?? null), destination = point(r?.destination ?? null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved trip from sessionStorage after hydration
    setRoute(pickup && destination ? { pickup, destination } : null);
  }, []);
  return route;
}

export function routeKm(route: RideRoute | null | undefined) {
  const p = route?.pickup, d = route?.destination;
  return p && d ? haversineKm(p.lat, p.lng, d.lat, d.lng) : null;
}

/** Car categories of one kind with their live quotes (the category's own rates until the quote arrives). */
export function useCategoryQuotes(route: RideRoute | null | undefined, pick: (c: CarCategory) => boolean, hireHours = 0) {
  const [categories, setCategories] = useState<CarCategory[] | null>(null);
  const [quotes, setQuotes] = useState<Record<string, number>>({});
  useEffect(() => { api.getCarConfig().then((c) => setCategories((c.categories ?? []).filter(pick))).catch(() => setCategories([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const km = routeKm(route);
  const p = route?.pickup, d = route?.destination;
  useEffect(() => {
    if (!categories || !p || !d) return;
    let live = true;
    for (const c of categories) {
      api.quoteCarCategory({ categoryId: c.id, ...(hireHours ? { hireHours } : {}), pickupLat: p.lat, pickupLng: p.lng, destinationLat: d.lat, destinationLng: d.lng })
        .then((q) => live && setQuotes((prev) => ({ ...prev, [`${c.id}:${hireHours}`]: q.fare }))).catch(() => undefined);
    }
    return () => { live = false; };
  }, [categories, p?.lat, p?.lng, d?.lat, d?.lng, hireHours]); // eslint-disable-line react-hooks/exhaustive-deps
  const fareOf = useMemo(() => (c: CarCategory, hours = hireHours) => quotes[`${c.id}:${hours}`] ?? categoryFare(km, c.rate_per_km, c.minimum_fare) + hours * Number(c.rate_per_hour ?? 0), [quotes, km, hireHours]);
  return { categories, fareOf, km };
}

export type When = { mode: "now" | "later"; day: string; time: string };
export const defaultWhen = (time = "09:00"): When => ({ mode: "later", day: plusDays(1), time });

/** Now / Schedule, then a day, Morning · Afternoon · Evening and a time. */
export function WhenPicker({ value, onChange, dayStyle = "card", times = 6 }: { value: When; onChange: (w: When) => void; dayStyle?: "card" | "chips"; times?: 4 | 6 }) {
  const [sheet, setSheet] = useState(false);
  const part = daypartOf(value.time);
  const list = DAYPART_TIMES[part].slice(0, times === 4 ? 4 : 6).filter((_, i, a) => times === 6 || a.length);
  const setPart = (p: Daypart) => onChange({ ...value, time: DAYPART_TIMES[p][times === 4 ? 2 : 2]! });
  const chips = [plusDays(0), plusDays(1), plusDays(2)];
  return (
    <>
      <div className="rd-seg" style={{ gridTemplateColumns: "1fr 1fr" }} role="radiogroup" aria-label="When">
        <button type="button" role="radio" aria-checked={value.mode === "now"} className={value.mode === "now" ? "on" : ""} onClick={() => onChange({ ...value, mode: "now" })}><Clock size={18} aria-hidden />Now</button>
        <button type="button" role="radio" aria-checked={value.mode === "later"} className={value.mode === "later" ? "on" : ""} onClick={() => onChange({ ...value, mode: "later" })}><CalendarClock size={18} aria-hidden />Schedule</button>
      </div>
      {value.mode === "later" && (
        <>
          {dayStyle === "card" ? (
            <button type="button" className="rfx-card" style={{ padding: 14 }} onClick={() => setSheet(true)} aria-haspopup="dialog">
              <div className="rfx-row"><IcoChip icon={CalendarDays} /><div className="rfx-sp" style={{ textAlign: "left" }}><div className="rfx-s">Date</div><div className="rfx-t">{dayLong(value.day)}</div></div><ChevronDown size={22} aria-hidden /></div>
            </button>
          ) : (
            <div className="rr-fit rr-fitdates" role="radiogroup" aria-label="Day">
              {chips.map((d) => <button key={d} type="button" role="radio" aria-checked={value.day === d} className={cx("rfx-chip", value.day === d && "on")} onClick={() => onChange({ ...value, day: d })}>{d === plusDays(1) ? `Tomorrow · ${dayShort(d)}` : relDay(d)}</button>)}
              <button type="button" className={cx("rfx-chip", !chips.includes(value.day) && "on")} onClick={() => setSheet(true)}><CalendarDays size={16} aria-hidden />{chips.includes(value.day) ? "Pick date" : dayShort(value.day)}</button>
            </div>
          )}
          <Tod value={part} onChange={setPart} />
          <TimeChips times={list} value={value.time} onChange={(t) => onChange({ ...value, time: t })} />
        </>
      )}
      {sheet && (
        <Sheet title="Pick a date" icon={CalendarDays} onClose={() => setSheet(false)}>
          <div className="rfx-grid g3">
            {Array.from({ length: 12 }, (_, i) => plusDays(i)).map((d) => <button key={d} type="button" className={cx("rfx-choice", d === value.day && "on")} onClick={() => { onChange({ ...value, day: d }); setSheet(false); }}>{relDay(d)}<small>{dayLong(d).split(" ").slice(1).join(" ")}</small></button>)}
          </div>
        </Sheet>
      )}
    </>
  );
}

export function whenText(w: When) {
  return w.mode === "now" ? "Now" : `${dayShort(w.day)} · ${clock(w.time)}`;
}

/** Stock photos for categories (Practice uses the same files). */
export function categoryPhoto(c: { name: string; cargo_type?: string | null }) {
  const n = c.name.toLowerCase();
  const t = c.cargo_type ?? "";
  if (t === "van" || n.includes("van")) return "/vehicles/practice/toyota-hiace-panel-van.webp";
  if (t === "pickup" || n.includes("pickup")) return "/vehicles/practice/isuzu-dmax-pickup.webp";
  if (t === "truck_7t" || n.includes("7 ton") || n.includes("heavy")) return "/vehicles/practice/hino-500-truck.webp";
  if (t.startsWith("truck") || n.includes("truck")) return "/vehicles/practice/isuzu-npr-box-truck.webp";
  if (n.includes("limo")) return "/vehicles/practice/lincoln-town-car-limousine.webp";
  if (n.includes("suv")) return "/vehicles/practice/range-rover-vogue.webp";
  if (n.includes("executive") || n.includes("transfer")) return "/vehicles/practice/lexus-es-300h.webp";
  return "/vehicles/practice/mercedes-s-class.webp";
}
