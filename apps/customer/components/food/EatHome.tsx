"use client";
/* eslint-disable @next/next/no-img-element -- demo and authenticated blob photos are rendered directly. */

import { haversineKm, type FoodNearbyItem, type Restaurant } from "@peebee/shared";
import { demoFoodPhotoPath, demoRestaurantPhotoPath } from "@peebee/shared/demo-food";
import { Beef, ChefHat, Clock, CloudOff, Coffee, Croissant, CupSoda, Drumstick, EggFried, LayoutGrid, LocateFixed, MapPin, Navigation, Pizza, Plus, SlidersHorizontal, Soup, Store, UtensilsCrossed, Wheat, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { FilterSearchBar, FilterSearchDock } from "../FilterSearchBar";
import { api, errorMessage } from "../../lib/api";
import { EAT_CHIPS, EAT_RADII, type EatChipId, dishHref, eatSections, kmLabel, railIndex, ugx } from "../../lib/eat-home";
import { formatDistanceKm, getStoredCustomerCoordinates, setCachedCustomerCoordinates } from "../../lib/location";
import { DeliveryDistanceSheet } from "./DeliveryDistanceSheet";
import { CartPushProvider } from "../cart-push/CartPushReveal";
import { menuItemForNearby, useFoodQuickAdd } from "../../lib/use-food-quick-add";

const CHIP_ICONS: Record<EatChipId, LucideIcon> = { all: LayoutGrid, rolex: EggFried, pilau: Soup, burger: Beef, pizza: Pizza, chicken: Drumstick, juice: CupSoda, chapati: Wheat };

const CAFE_MATCH = /cafe|café|coffee/i;
const EAT_VENUE_CATEGORIES: { id: string; label: string; href: string; matches: (venue: Restaurant) => boolean; icon: LucideIcon }[] = [
  { id: "restaurant", label: "Restaurants", href: "/restaurants", icon: UtensilsCrossed, matches: (venue) => (venue.business_type ?? "restaurant") === "restaurant" && !CAFE_MATCH.test(`${venue.name} ${venue.cuisine ?? ""} ${venue.description ?? ""}`) },
  { id: "kitchen", label: "Kitchens", href: "/kitchens", icon: ChefHat, matches: (venue) => venue.business_type === "kitchen" },
  { id: "street_food", label: "Street food", href: "/streetfood", icon: UtensilsCrossed, matches: (venue) => venue.business_type === "street_food" },
  { id: "bakery", label: "Bakeries", href: "/bakeries", icon: Croissant, matches: (venue) => venue.business_type === "bakery" },
  { id: "cafe", label: "Cafes", href: "/cafes", icon: Coffee, matches: (venue) => (venue.business_type ?? "restaurant") === "restaurant" && CAFE_MATCH.test(`${venue.name} ${venue.cuisine ?? ""} ${venue.description ?? ""}`) },
  { id: "juices", label: "Juice bars", href: "/juices", icon: CupSoda, matches: (venue) => venue.business_type === "juices" },
];

function useNearbyPhoto(item: FoodNearbyItem | undefined) {
  const demo = item ? demoFoodPhotoPath(item.id) : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!item || demo || !item.photoKey) return;
    let live = true, objectUrl: string | null = null;
    const rev = item.updatedAt ? Date.parse(item.updatedAt.includes("T") ? item.updatedAt : item.updatedAt.replace(" ", "T") + "Z") : undefined;
    api.menuItemPhotoBlob(item.id, rev).then((blob) => { if (!live || !blob.type.startsWith("image/")) return; objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item?.id, item?.photoKey, item?.updatedAt, demo]);
  return demo ?? (item?.photoKey ? url : null);
}

/** Real coordinates only (geolocation now, or the last place the phone reported); never a default city. */
function useEatLocation() {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [state, setState] = useState<"locating" | "ready" | "none">("locating");
  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => { const next = { lat: pos.coords.latitude, lng: pos.coords.longitude }; setCachedCustomerCoordinates(next); setCoords(next); setState("ready"); },
      () => {},
      { timeout: 8000, maximumAge: 300000 },
    );
  }, []);
  useEffect(() => {
    queueMicrotask(() => {
      const stored = getStoredCustomerCoordinates();
      // Without a stored place, show what's open now and refine once the phone answers.
      if (stored) setCoords(stored);
      setState(stored ? "ready" : "none");
      locate();
    });
  }, [locate]);
  return { coords, state, locate };
}

/** Small "UGX" on its own line above the bold amount. */
function Price({ item }: { item: FoodNearbyItem }) {
  return <div className="eh-price"><small>{item.from ? "From UGX" : "UGX"}</small><b>{ugx(item.price)}</b></div>;
}

function Place({ item }: { item: FoodNearbyItem }) {
  const km = kmLabel(item.distanceKm);
  return <div className="eh-place"><MapPin aria-hidden="true" /><b>{item.restaurantName}</b>{km && <span>{km}</span>}</div>;
}

function Photo({ src }: { src: string | null }) {
  return src ? <img src={src} alt="" loading="lazy" decoding="async" /> : <span className="eh-noimg" aria-hidden="true"><UtensilsCrossed /></span>;
}

/** The listed food card, portrait 2:2.7: photo, prep time, frosted panel with name, place, price and add. */
function NearbyCartThumb({ item }: { item: FoodNearbyItem | undefined }) {
  const photo = useNearbyPhoto(item);
  return photo ? <img src={photo} alt="" decoding="async" /> : null;
}

function useVenuePhoto(venue: Restaurant) {
  const demo = venue.is_demo ? demoRestaurantPhotoPath(venue.id) ?? null : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (demo || !venue.cover_key) return;
    let live = true, objectUrl: string | null = null;
    api.restaurantCoverBlob(venue.id).then((blob) => {
      if (!live || !blob.type.startsWith("image/")) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {});
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [venue.id, venue.cover_key, demo]);
  return demo ?? (venue.cover_key ? url : null);
}

function VenueMiniCard({ venue, distanceKm }: { venue: Restaurant; distanceKm: number | null }) {
  const photo = useVenuePhoto(venue);
  const Icon = venue.business_type === "street_food" || venue.business_type === "kitchen" ? ChefHat : Store;
  return (
    <Link className="eh-venue-card" href={`/restaurants/${encodeURIComponent(venue.id)}`}>
      <span className="eh-venue-photo">{photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <Icon aria-hidden="true" />}</span>
      <span className="eh-venue-copy">
        <b>{venue.name}</b>
        <span className="eh-venue-meta"><span className={venue.is_open ? "is-open" : "is-closed"}>{venue.is_open ? "Open" : "Closed"}</span>{distanceKm != null && <> · {formatDistanceKm(distanceKm)}</>}</span>
        <span className="eh-venue-sub">{venue.cuisine?.trim() || venue.description?.trim() || "View menu"}</span>
      </span>
    </Link>
  );
}

function VenueCarousel({ slides }: { slides: { id: string; label: string; href: string; icon: LucideIcon; venues: { venue: Restaurant; distanceKm: number | null }[] }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const onScroll = () => {
    const track = ref.current;
    if (track) setActive(Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / track.clientWidth))));
  };
  return (
    <section className="eh-venue-section" aria-label="Food places near you">
      <div className="eh-sec"><h2>Near you</h2><small>Swipe categories</small></div>
      <div className="eh-venue-track" ref={ref} onScroll={onScroll} role="region" aria-roledescription="carousel" aria-label="Nearby food categories">
        {slides.map((slide) => {
          const Icon = slide.icon;
          return (
            <section key={slide.id} className="eh-venue-slide" aria-roledescription="slide" aria-label={slide.label}>
              <div className="eh-venue-heading"><span><Icon aria-hidden="true" /><b>{slide.label}</b></span><Link href={slide.href}>See all <span aria-hidden="true">›</span></Link></div>
              <div className="eh-venue-grid">{slide.venues.map(({ venue, distanceKm }) => <VenueMiniCard key={venue.id} venue={venue} distanceKm={distanceKm} />)}</div>
            </section>
          );
        })}
      </div>
      {slides.length > 1 && <div className="eh-venue-dots" role="group" aria-label="Choose food category slide">{slides.map((slide, index) => <button key={slide.id} type="button" aria-label={`${slide.label}${index === active ? ", current slide" : ""}`} aria-current={index === active ? "true" : undefined} onClick={() => ref.current?.children[index]?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" })} />)}</div>}
    </section>
  );
}

type EatQuickCtx = { add: (item: FoodNearbyItem) => void; countFor: (restaurantId: string, itemId: string) => number };
const EatQuickContext = createContext<EatQuickCtx | null>(null);

/** The round gold + on a /food card: adds one portion to that venue's Eat cart (required choices
 * use their first choice) and plays the cart push; once in the cart it shows "(n) +". */
function QuickPlus({ item }: { item: FoodNearbyItem }) {
  const quick = useContext(EatQuickContext);
  const count = quick ? quick.countFor(item.restaurantId, item.id) : 0;
  return (
    <button
      type="button"
      className={`eh-add eh-add--quick ${count > 0 ? "is-counted" : ""}`}
      aria-label={count > 0 ? `Add another ${item.name}, ${count} in cart` : `Add ${item.name}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); quick?.add(item); }}
    >
      {count > 0 && <span>({count})</span>}
      <Plus aria-hidden="true" />
    </button>
  );
}

function RailCard({ item }: { item: FoodNearbyItem }) {
  const photo = useNearbyPhoto(item);
  return (
    <article className="eh-bc">
      <Link href={dishHref(item)} className="eh-hit" aria-label={`View ${item.name} from ${item.restaurantName}`} />
      <Photo src={photo} />
      {item.prepTimeMinutes ? <span className="eh-gpill"><Clock aria-hidden="true" />{item.prepTimeMinutes} min</span> : null}
      <div className="eh-frost">
        <h3>{item.name}</h3>
        {item.description && <p>{item.description}</p>}
        <div className="eh-frow"><Price item={item} /><QuickPlus item={item} /></div>
      </div>
    </article>
  );
}

function GridCard({ item }: { item: FoodNearbyItem }) {
  const photo = useNearbyPhoto(item);
  return (
    <article className="eh-gc">
      <Link href={dishHref(item)} className="eh-hit" aria-label={`View ${item.name} from ${item.restaurantName}`} />
      <Photo src={photo} />
      {item.prepTimeMinutes ? <span className="eh-gpill"><Clock aria-hidden="true" />{item.prepTimeMinutes} min</span> : null}
      <div className="eh-frost">
        <h3>{item.name}</h3>
        <Place item={item} />
        <div className="eh-frow"><Price item={item} /><QuickPlus item={item} /></div>
      </div>
    </article>
  );
}

/** A full-bleed swipe row: runs to the screen edges, the first card on the page's left margin, the next one peeking. */
function Rail({ items, label, onIndex }: { items: FoodNearbyItem[]; label: string; onIndex?: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onScroll = () => {
    const el = ref.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (el && first && onIndex) onIndex(railIndex(el.scrollLeft, first.offsetWidth, 12, items.length));
  };
  return (
    <div className="eh-rail" ref={ref} onScroll={onIndex ? onScroll : undefined} role="list" aria-label={label}>
      {items.map((i) => <div key={i.id} role="listitem" className="eh-rail-item"><RailCard item={i} /></div>)}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="eh-skel" role="status" aria-label="Finding food near you">
      <i className="eh-skel-h" />
      <div className="eh-skel-row"><i /><i /></div>
      <i className="eh-skel-h" />
      <div className="eh-skel-row"><i /><i /></div>
    </div>
  );
}

export function EatHome() {
  const { coords, state, locate } = useEatLocation();
  const [radiusKm, setRadiusKm] = useState<number>(5);
  const [chip, setChip] = useState<EatChipId>("all");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("homeQuery");
    if (q) setQuery(q.slice(0, 150));
  }, []);
  const [term, setTerm] = useState("");
  const [distanceOpen, setDistanceOpen] = useState(false);
  const [rates, setRates] = useState<{ ratePerKm: number; minimum: number } | null>(null);
  const [result, setResult] = useState<{ items: FoodNearbyItem[]; located: boolean; paused?: boolean } | null>(null);
  const [venues, setVenues] = useState<Restaurant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [slide, setSlide] = useState(0);

  // Admin → Pricing: the delivery rate per km and minimum fee, for the distance sheet's estimate.
  useEffect(() => {
    let live = true;
    api.getSettings().then(({ settings }) => { if (live) setRates({ ratePerKm: settings.deliveryRatePerKm, minimum: settings.minimumDeliveryFee }); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const closeDistance = useCallback(() => setDistanceOpen(false), []);

  useEffect(() => {
    let live = true;
    api.listRestaurants().then((res) => { if (live) setVenues(res.restaurants); }).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => { const t = setTimeout(() => setTerm(query.trim()), 300); return () => clearTimeout(t); }, [query]);

  const chipQ = EAT_CHIPS.find((c) => c.id === chip)?.q ?? "";
  const q = term || chipQ;
  useEffect(() => {
    if (state === "locating") return;
    let live = true;
    api.foodNearbyItems({ lat: coords?.lat, lng: coords?.lng, radiusKm, q })
      .then((res) => { if (live) { setResult(res); setError(null); } })
      .catch((err) => { if (live) setError(errorMessage(err)); });
    return () => { live = false; };
  }, [coords?.lat, coords?.lng, state, radiusKm, q, retry]);

  const located = !!result?.located;
  const items = result?.items ?? [];
  const { slider, best, more } = eatSections(items, (i) => !!demoFoodPhotoPath(i.id) || !!i.photoKey);
  const latitude = coords?.lat;
  const longitude = coords?.lng;
  const hasCoordinates = latitude != null && longitude != null;
  const venueSlides = useMemo(() => EAT_VENUE_CATEGORIES.flatMap((category) => {
    const categoryVenues = venues.filter((venue) => category.matches(venue) && !!venue.is_open)
      .map((venue) => ({ venue, distanceKm: hasCoordinates && venue.lat != null && venue.lng != null ? haversineKm(latitude, longitude, Number(venue.lat), Number(venue.lng)) : null }))
      .filter(({ venue, distanceKm }) => (!hasCoordinates || (distanceKm != null && distanceKm <= radiusKm)) && (!term || `${venue.name} ${venue.cuisine ?? ""} ${venue.description ?? ""}`.toLowerCase().includes(term.toLowerCase())))
      .sort((a, b) => (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY))
      .slice(0, 4);
    return categoryVenues.length ? [{ ...category, venues: categoryVenues }] : [];
  }), [venues, latitude, longitude, hasCoordinates, radiusKm, term]);
  const within = `Within ${radiusKm} km`;
  const tryAgain = () => { setError(null); setResult(null); setRetry((n) => n + 1); };
  const pickChip = (id: EatChipId) => { setChip(id); setQuery(""); setTerm(""); setSlide(0); };
  const quick = useFoodQuickAdd();
  const quickValue = useMemo<EatQuickCtx>(() => ({
    add: (item) => { void menuItemForNearby(item).then((full) => quick.add({ restaurantId: item.restaurantId, restaurantName: item.restaurantName }, full)); },
    countFor: quick.countFor,
  }), [quick]);

  return (
    <EatQuickContext.Provider value={quickValue}>
    <CartPushProvider
      lines={quick.pushLines.map((row) => ({ key: row.key, name: row.name, unitPrice: row.unitPrice, quantity: row.quantity, choiceNames: row.choiceNames }))}
      renderPhoto={(line) => <NearbyCartThumb item={items.find((i) => i.id === quick.pushLines.find((row) => row.key === line.key)?.menuItemId)} />}
    >
    <div className="eh">
      <div className="eh-titlerow">
        <h1 className="page-title">Eat</h1>
        <button type="button" className="eh-rad" aria-label={`Delivery distance: ${within}`} aria-haspopup="dialog" aria-expanded={distanceOpen} onClick={() => setDistanceOpen(true)}>
          {located ? <Navigation aria-hidden="true" /> : <SlidersHorizontal aria-hidden="true" />}
          {within}
        </button>
      </div>

      <FilterSearchDock className="mt-4">
        <FilterSearchBar
          tabs={EAT_CHIPS.map((c) => {
            const Icon = CHIP_ICONS[c.id];
            return { id: c.id, label: c.label, icon: <Icon aria-hidden="true" /> };
          })}
          activeId={term ? "" : chip}
          onSelect={(id) => pickChip(id as EatChipId)}
          query={query}
          onQueryChange={(next) => { setQuery(next); if (next) setChip("all"); }}
          maxLength={60}
          placeholder="Search dishes or places"
          ariaLabel="Food"
          searchAriaLabel="Search dishes or places"
        />
      </FilterSearchDock>
      {distanceOpen && (
        <DeliveryDistanceSheet
          km={radiusKm}
          stops={EAT_RADII}
          coords={coords}
          located={located}
          ratePerKm={rates?.ratePerKm ?? null}
          minimumFee={rates?.minimum ?? null}
          onApply={(km) => { setRadiusKm(km); setDistanceOpen(false); }}
          onClose={closeDistance}
          onLocate={locate}
        />
      )}

      {state !== "locating" && !located && result && !result.paused && (
        <div className="eh-prompt" role="status">
          <LocateFixed aria-hidden="true" />
          <div><b>Set your location</b><p>We’ll show dishes within {radiusKm} km. For now, here’s what’s open.</p></div>
          <button type="button" onClick={locate}>Use my location</button>
        </div>
      )}
      {!result?.paused && venueSlides.length > 0 && <VenueCarousel slides={venueSlides} />}
      {result?.paused && <div role="status" className="eh-state"><span className="eh-state-ic"><UtensilsCrossed aria-hidden="true" /></span><b>Food ordering is paused</b><p>The platform has paused food orders for now.</p></div>}
      {error && (
        <div role="alert" className="eh-state">
          <span className="eh-state-ic"><CloudOff aria-hidden="true" /></span>
          <b>Couldn’t load dishes</b>
          <p title={error}>Check your connection and try again.</p>
          <button type="button" onClick={tryAgain}>Try again</button>
        </div>
      )}
      {!error && !result && <Skeleton />}
      {!error && result && !result.paused && items.length === 0 && (
        <div className="eh-state" role="status">
          <span className="eh-state-ic"><UtensilsCrossed aria-hidden="true" /></span>
          <b>{q ? `No ${q} ${located ? `within ${radiusKm} km` : "right now"}` : located ? `Nothing open within ${radiusKm} km yet` : "Nothing open right now"}</b>
          <p>{located && radiusKm < 10 ? "Try a wider distance or another dish." : "Try another dish or check back soon."}</p>
        </div>
      )}

      {slider.length > 0 && (
        <section aria-label="Featured">
          <div className="eh-sec"><h2>Featured</h2>{slider.length > 1 && <small>Swipe for more</small>}</div>
          <Rail key={q} items={slider} label="Featured dishes" onIndex={setSlide} />
          {slider.length > 1 && <div className="eh-dots" aria-hidden="true">{slider.map((i, n) => <i key={i.id} className={n === slide ? "is-on" : ""} />)}</div>}
        </section>
      )}
      {best.length > 0 && (
        <section aria-label={located ? "Best food near you" : "Open now"}>
          <div className="eh-sec"><h2>{located ? "Best food near you" : "Open now"}</h2>{located && <small>{within}</small>}</div>
          <Rail key={q} items={best} label={located ? "Best food near you" : "Open now"} />
        </section>
      )}
      {more.length > 0 && (
        <section aria-label={located ? `More within ${radiusKm} km` : "More to try"}>
          <div className="eh-sec"><h2>{located ? `More within ${radiusKm} km` : "More to try"}</h2><small>{more.length} dish{more.length === 1 ? "" : "es"}</small></div>
          <div className="eh-grid">{more.map((i) => <GridCard key={i.id} item={i} />)}</div>
        </section>
      )}
    </div>
    </CartPushProvider>
    </EatQuickContext.Provider>
  );
}

