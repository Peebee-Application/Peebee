"use client";

import "./store-details-sheet.css";
import dynamic from "next/dynamic";
import { Bike, Check, ChevronRight, MapPin, Megaphone, Navigation, Plus, ShieldCheck, Star, Store as StoreIcon, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { formatDeliveryEta, groupOpeningHours, storeOpenState, type StoreDetailsData } from "@peebee/shared";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRequireAccount } from "../../lib/guest-access";
import { formatDistanceKm } from "../../lib/location";
import { homeFont } from "../home/home-font";

const StoreMiniMap = dynamic(() => import("./StoreMiniMap"), { ssr: false, loading: () => <div className="h-full w-full bg-[rgb(var(--surface-muted))]" aria-hidden /> });

/** The public store fields the sheet reads. No phone numbers: customers reach a store through Peebee. */
export type StoreSheetStore = {
  id: string;
  name: string;
  category?: string | null;
  sub_category?: string | null;
  description?: string | null;
  announcement?: string | null;
  logo_url?: string | null;
  banner_url?: string | null;
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  distance_km?: number | null;
  is_open?: number | boolean | null;
  delivery_enabled?: number | boolean | null;
  pickup_enabled?: number | boolean | null;
  min_order_amount?: number | null;
};

type Snap = "half" | "full";

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-US")}`;
const off = (v: unknown) => v === 0 || v === false;
const coord = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const CATEGORY: Record<string, string> = { groceries: "Groceries & fresh food", stores: "Shop & boutique", pharmacy: "Pharmacy" };
const FOCUSABLE = 'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Two-letter monogram for a store without a logo: "Nakato Fashions" -> "NF". */
export function storeInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

function Logo({ store, className }: { store: StoreSheetStore; className: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`ss-logo ${className}`} aria-hidden>
      {store.logo_url && !failed ? <img src={store.logo_url} alt="" onError={() => setFailed(true)} /> : <b>{storeInitials(store.name)}</b>}
    </span>
  );
}

/**
 * Store details sheet: opens from the store avatar on /store/[id]. Half-open shows who the store is, whether
 * it's open, the numbers that matter and the two actions; drag up (or tap the handle) for hours, location,
 * delivery, the announcement, about and reviews. Every part hides when its data is missing.
 * Mount it only while open (`{open && <StoreDetailsSheet … />}`) so each opening starts half-open.
 */
export function StoreDetailsSheet({ open, onClose, store, details, initialSnap = "half" }: {
  open: boolean;
  onClose: () => void;
  store: StoreSheetStore;
  details: StoreDetailsData | null;
  initialSnap?: Snap;
}) {
  const [snap, setSnap] = useState<Snap>(initialSnap);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [vh, setVh] = useState(0);
  const [halfHeight, setHalfHeight] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const halfRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const start = useRef<{ y: number; t: number; scroll: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => { setVh(window.innerHeight); setHalfHeight(halfRef.current?.offsetHeight ?? 0); };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, snap]);

  // Esc, focus trap, no page scroll behind, focus back to the avatar after.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => closeRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !sheetRef.current.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; previous?.focus(); };
  }, [open, onClose]);

  const { user } = useAuth();
  const requireAccount = useRequireAccount();
  const [following, setFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const followEnabled = Boolean(details?.follow);
  useEffect(() => {
    if (!open || !followEnabled || !user) return;
    let live = true;
    api.getStoreFollow(store.id).then((r) => live && setFollowing(r.following)).catch(() => {});
    return () => { live = false; };
  }, [open, followEnabled, user, store.id]);
  const toggleFollow = useCallback(async () => {
    if (followBusy || !requireAccount({ returnTo: `/store/${store.id}` })) return;
    const next = !following;
    setFollowing(next);
    setFollowBusy(true);
    try { setFollowing((await api.setStoreFollow(store.id, next)).following); } catch { setFollowing(!next); } finally { setFollowBusy(false); }
  }, [followBusy, following, requireAccount, store.id]);

  if (!open) return null;

  // Geometry: full sits just under the header; half shows the summary above the bottom nav.
  const fullTop = 78;
  const navReserve = 96;
  const halfTop = vh ? Math.min(Math.max(fullTop, vh - navReserve - halfHeight - 34), Math.round(vh * 0.62)) : 440;
  const restOffset = snap === "half" ? halfTop - fullTop : 0;
  const offset = Math.max(0, restOffset + drag);

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    const scroll = bodyRef.current?.scrollTop ?? 0;
    // Expanded and scrolled: the content scrolls; only the handle drags.
    if (snap === "full" && scroll > 0 && !(e.target as HTMLElement).closest(".ss-grab-zone")) return;
    start.current = { y: e.clientY, t: performance.now(), scroll };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    if (!dragging && Math.abs(dy) < 6) return;
    if (snap === "full" && dy < 0 && !dragging) { start.current = null; return; }
    if (!dragging) { setDragging(true); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); }
    setDrag(snap === "full" ? Math.max(0, dy) : dy);
  }
  function onPointerUp(e: ReactPointerEvent<HTMLElement>) {
    const s = start.current;
    start.current = null;
    if (!s || !dragging) return;
    const dy = e.clientY - s.y;
    const fast = Math.abs(dy) / Math.max(1, performance.now() - s.t) > 0.6;
    setDragging(false);
    setDrag(0);
    if (snap === "half") {
      if (dy < -50 || (fast && dy < 0)) setSnap("full");
      else if (dy > 70 || (fast && dy > 0)) onClose();
    } else if (dy > 90 || (fast && dy > 0)) {
      if (offset > halfTop - fullTop + 80) onClose(); else setSnap("half");
    }
  }

  const sLat = coord(store.lat);
  const sLng = coord(store.lng);
  const hasPin = sLat != null && sLng != null;
  const directionsHref = hasPin
    ? `https://www.google.com/maps/dir/?api=1&destination=${sLat},${sLng}`
    : store.address?.trim() ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(store.address.trim())}` : null;

  const hours = details?.opening_hours ?? null;
  const manualClosed = off(store.is_open);
  const state = hours ? storeOpenState(hours) : null;
  const isOpen = !manualClosed && (state ? state.open : true);
  const pillDetail = manualClosed
    ? null
    : state?.open ? `Closes ${state.closesAt}`
    : state && !state.open && state.opensAt ? `Opens ${state.opensAt}${state.opensDay ? ` ${state.opensDay === "tomorrow" ? "tomorrow" : state.opensDay.slice(0, 3)}` : ""}` : null;

  const eta = details?.delivery_eta ? formatDeliveryEta(details.delivery_eta.min, details.delivery_eta.max) : null;
  const fee = details?.delivery_estimate?.fee ?? null;
  const rating = details?.rating ?? null;
  const deliveryOn = !off(store.delivery_enabled);
  const pickupOn = Boolean(store.pickup_enabled) && !off(store.pickup_enabled);
  const stats = [
    rating ? { key: "rating", value: <><Star size={16} className="ss-star" aria-hidden />{rating.average.toFixed(1)}</>, label: `${rating.count.toLocaleString("en-US")} review${rating.count === 1 ? "" : "s"}`, sr: `Rated ${rating.average.toFixed(1)} out of 5 from ${rating.count} reviews` } : null,
    deliveryOn && fee != null ? { key: "fee", value: ugx(fee), label: "Delivery fee", sr: `Delivery fee about ${ugx(fee)}` } : null,
    deliveryOn && eta ? { key: "eta", value: eta, label: "Delivery time", sr: `Delivery time ${eta}` } : null,
  ].filter((s): s is NonNullable<typeof s> => Boolean(s));

  const subtitle = [store.sub_category?.trim() || (store.category ? CATEGORY[store.category] : null), store.distance_km != null ? formatDistanceKm(store.distance_km) : null].filter(Boolean).join(" · ");
  const showCover = snap === "full" && Boolean(store.banner_url) && !bannerFailed;
  const addressLines = (store.address ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const deliveryDetail = [eta, store.min_order_amount ? `Min. ${ugx(store.min_order_amount)}` : null].filter(Boolean).join(" · ");
  const reviews = rating ? details?.reviews ?? [] : [];

  const closeButton = (glass: boolean) => (
    <button ref={closeRef} type="button" className={`ss-close${glass ? " ss-close--glass" : ""}`} onClick={onClose} aria-label="Close store details">
      <X size={20} strokeWidth={2} aria-hidden />
    </button>
  );

  return (
    <div className={`ss-root ${homeFont.className}`}>
      <div className="ss-dim" onClick={onClose} aria-hidden />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ss-title"
        className={`ss-sheet${dragging ? " is-dragging" : ""}`}
        data-snap={snap}
        style={{ top: fullTop, transform: `translateY(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {snap === "full" && scrolled ? <div className="ss-topfade" aria-hidden /> : null}
        <div className="ss-grab-zone">
          <button type="button" className="ss-grab" onClick={() => setSnap(snap === "half" ? "full" : "half")} aria-label={snap === "half" ? "Show all store details" : "Show less"} aria-expanded={snap === "full"}>
            <span aria-hidden />
          </button>
        </div>
        <div ref={bodyRef} className="ss-body" data-scroll={snap === "full" ? "" : undefined} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}>
          <div ref={halfRef}>
            {showCover ? (
              <>
                <div className="ss-cover"><img src={store.banner_url!} alt="" onError={() => setBannerFailed(true)} />{closeButton(true)}</div>
                <div className="ss-id ss-id--over">
                  <Logo store={store} className="ss-logo--lg" />
                  <div className="ss-idtxt"><h2 id="ss-title">{store.name}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>
                </div>
              </>
            ) : (
              <div className="ss-id">
                <Logo store={store} className="ss-logo--lg" />
                <div className="ss-idtxt"><h2 id="ss-title">{store.name}</h2>{subtitle ? <p>{subtitle}</p> : null}</div>
                {closeButton(false)}
              </div>
            )}

            <div className="ss-pills">
              <span className={`ss-open${isOpen ? "" : " is-closed"}`}><i aria-hidden />{isOpen ? "Open now" : "Closed"}{pillDetail ? <span>· {pillDetail}</span> : null}</span>
            </div>

            {stats.length ? (
              <dl className="ss-card ss-stats" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
                {stats.map((s) => (
                  <div key={s.key} className="ss-stat">
                    <dt className="sr-only">{s.sr}</dt>
                    <dd className="ss-stat-v" aria-hidden>{s.value}</dd>
                    <dd className="ss-stat-l" aria-hidden>{s.label}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {directionsHref || followEnabled ? (
              <div className="ss-actions">
                {directionsHref ? (
                  <a className="ss-primary" href={directionsHref} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${store.name} (opens maps)`}>
                    <Navigation size={20} strokeWidth={2.2} aria-hidden />Directions
                  </a>
                ) : null}
                {followEnabled ? (
                  <button type="button" className={`ss-secondary${directionsHref ? "" : " is-wide"}`} aria-pressed={following} disabled={followBusy} onClick={toggleFollow}
                    aria-label={following ? `Following ${store.name}. Tap to unfollow` : `Follow ${store.name}`}>
                    {following ? <Check size={20} strokeWidth={2.4} aria-hidden /> : <Plus size={20} strokeWidth={2.4} aria-hidden />}{following ? "Following" : "Follow"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {snap === "full" ? (
            <div className="ss-more">
              {hours ? (
                <section className="ss-sec" aria-labelledby="ss-hours">
                  <div className="ss-sec-h"><h3 id="ss-hours">Opening hours</h3><span>{isOpen ? "Open now" : "Closed now"}</span></div>
                  <ul className="ss-card ss-rows ss-hours">
                    {groupOpeningHours(hours).map((r) => (
                      <li key={r.label} className={r.today ? "is-today" : undefined} aria-current={r.today ? "date" : undefined}>
                        <span className="ss-day">{r.label}</span><span className="ss-time">{r.hours}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {hasPin || addressLines.length ? (
                <section className="ss-sec" aria-labelledby="ss-location">
                  <div className="ss-sec-h"><h3 id="ss-location">Location</h3>{store.distance_km != null ? <span>{formatDistanceKm(store.distance_km).replace(/ away$/, "")}</span> : null}</div>
                  <div className="ss-card ss-loc">
                    {hasPin ? <div className="ss-map"><StoreMiniMap lat={sLat!} lng={sLng!} /></div> : null}
                    {addressLines.length || directionsHref ? (
                      directionsHref ? (
                        <a className="ss-addr" href={directionsHref} target="_blank" rel="noopener noreferrer" aria-label={`Open ${store.name} in maps`}>
                          <span className="ss-chip"><MapPin size={20} strokeWidth={1.9} aria-hidden /></span>
                          <span className="ss-t"><strong>{addressLines[0] ?? "Store location"}</strong>{addressLines.length > 1 ? <small>{addressLines.slice(1).join(", ")}</small> : <small>Open in maps</small>}</span>
                          <ChevronRight size={20} className="ss-muted" aria-hidden />
                        </a>
                      ) : null
                    ) : null}
                  </div>
                </section>
              ) : null}

              <section className="ss-sec" aria-labelledby="ss-delivery">
                <div className="ss-sec-h"><h3 id="ss-delivery">{deliveryOn && pickupOn ? "Delivery & pickup" : pickupOn ? "Pickup" : deliveryOn ? "Delivery" : "Buying"}</h3></div>
                <ul className="ss-card ss-rows">
                  {deliveryOn ? (
                    <li><span className="ss-chip"><Bike size={20} strokeWidth={1.75} aria-hidden /></span><span className="ss-t"><strong>Delivery</strong>{deliveryDetail ? <small>{deliveryDetail}</small> : <small>A Peebee rider brings it to you</small>}</span>{fee != null ? <span className="ss-rt">{ugx(fee)}</span> : null}</li>
                  ) : null}
                  {pickupOn ? (
                    <li><span className="ss-chip"><StoreIcon size={20} strokeWidth={1.75} aria-hidden /></span><span className="ss-t"><strong>Pickup</strong><small>Collect it from the store</small></span><span className="ss-rt">Free</span></li>
                  ) : null}
                  <li><span className="ss-chip"><ShieldCheck size={20} strokeWidth={1.75} aria-hidden /></span><span className="ss-t"><strong>Escrow protected</strong><small>Paid out once you confirm delivery</small></span></li>
                </ul>
              </section>

              {store.announcement?.trim() ? (
                <section className="ss-sec" aria-label="Announcement">
                  <div className="ss-ann"><span className="ss-chip ss-chip--strong"><Megaphone size={20} strokeWidth={1.75} aria-hidden /></span><p>{store.announcement}</p></div>
                </section>
              ) : null}

              {store.description?.trim() ? (
                <section className="ss-sec" aria-labelledby="ss-about">
                  <div className="ss-sec-h"><h3 id="ss-about">About</h3></div>
                  <p className="ss-about">{store.description}</p>
                </section>
              ) : null}

              {rating && reviews.length ? (
                <section className="ss-sec" aria-labelledby="ss-reviews">
                  <div className="ss-sec-h"><h3 id="ss-reviews">Reviews</h3><span>{rating.average.toFixed(1)} · {rating.count.toLocaleString("en-US")}</span></div>
                  <div className="ss-card">
                    {reviews.map((r) => (
                      <div key={r.id} className="ss-rev">
                        <div className="ss-rev-top">{r.name}<span className="ss-rev-stars" role="img" aria-label={`${r.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} size={14} className={i < r.rating ? "ss-star" : "ss-star is-off"} aria-hidden />)}</span></div>
                        <p>{r.comment}</p>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
              <div className="ss-end" aria-hidden />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
