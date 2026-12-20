"use client";

import { BookingPlaceChip, BookingPlaceField, BookingPlaceRail, bookingPlaceIcon, sameBookingSpot } from "./places/BookingPlaceField";
import type { RidePassenger, SavedLocation, SavedPassenger } from "@peebee/shared";
import { ArrowLeft, Briefcase, Clock, History, Home, Loader2, Map as MapIcon, MapPin, Navigation, Search, X, ArrowUpDown } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import { useTranslate, type TranslationKey } from "../lib/i18n";
import { registerLocationFlow } from "../lib/location-flow-state";
import { BottomNav } from "./BottomNav";
import { useRegisterNavPrimaryAction, useRegisterNavBack } from "../lib/nav-primary-action";
import {
  cachedPosition,
  currentLocationPlace,
  distanceMeters,
  isCoordinateAddress,
  loadPlaces,
  placeFromSaved,
  placeSubtitle,
  readRecentSearches,
  rememberSearch,
  reverseGeocode,
  searchPlaces,
  subtitleOf,
  type Place,
  type PlacesBootstrap,
} from "../lib/places";
import { useFriendlyPlaces } from "../lib/use-friendly-places";
import { ListRow, ListRows } from "./ui/ListRow";
import { WhoIsRiding } from "./WhoIsRiding";

const PlaceMap = dynamic(() => import("./maps/PlaceMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-[rgb(var(--surface-muted))]" aria-hidden />,
});

/** Same flow everywhere; only the wording changes with what's being ordered. */
export type PlaceConcept = "ride" | "parcel" | "shopping" | "food" | "stop";
/** `passenger` is set when a ride is booked for someone else (null = the booker rides). */
export type PlaceResult = { pickup: Place | null; destination: Place; passenger?: RidePassenger | null };
type Field = "pickup" | "destination";
type View = "landing" | "search" | "map";

const CONFIRM_KEY: Record<PlaceConcept, TranslationKey> = {
  ride: "place_confirm_ride",
  parcel: "place_confirm_parcel",
  shopping: "place_confirm_delivery",
  food: "place_confirm_delivery",
  stop: "place_confirm_stop",
};

function savedIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes("work") || l.includes("office")) return Briefcase;
  if (l.includes("home")) return Home;
  return MapPin;
}

/** Saved places: one is a full-width tab; several slide sideways, each ~70%
 * wide so the next one peeks in and shows there's more to the right. */
function SavedSlider({ saved, onPick, heading }: { saved: SavedLocation[]; onPick: (p: Place) => void; heading: string }) {
  const places = useFriendlyPlaces(saved.map(placeFromSaved));
  if (saved.length === 0) return null;
  const many = saved.length > 1;
  return (
    <section className="space-y-2">
      <h3 className="px-4 text-sm font-bold text-ink-500">{heading}</h3>
      <div className="edge-carousel edge-carousel-flush flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
        {places.map((place, i) => {
          const loc = saved[i];
          const Icon = savedIcon(loc.label);
          const sub = subtitleOf(place.area, place.address) || (isCoordinateAddress(loc.address) ? "Current location" : "");
          return (
            <button
              key={loc.id}
              type="button"
              onClick={() => onPick(place)}
              className={`flex shrink-0 snap-start items-center gap-3 rounded-2xl border border-[var(--border-faint)] glass-panel px-3.5 py-3 text-left active:bg-[rgb(var(--surface-muted))] ${
                many ? "w-[70%]" : "w-full"
              }`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-ink">
                <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold text-ink">{loc.label}</span>
                {sub && <span className="block truncate text-xs text-ink-500">{sub}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function PlaceRows({ heading, places: raw, icon, onPick }: { heading: string; places: Place[]; icon: React.ReactNode; onPick: (p: Place) => void }) {
  const places = useFriendlyPlaces(raw, true);
  if (places.length === 0) return null;
  return (
    <section>
      <h3 className="px-4 pb-1 text-sm font-bold text-ink-500">{heading}</h3>
      <div className="px-4">
        <ListRows>
          {places.map((p, i) => (
            <li key={`${p.address ?? p.label}-${i}`}>
              <ListRow icon={icon} title={p.label} subtitle={placeSubtitle(p) || undefined} onClick={() => onPick(p)} />
            </li>
          ))}
        </ListRows>
      </div>
    </section>
  );
}

/** One field in the route card. In search mode the active one is a real
 * input; in map mode it's a tap target. The right-hand icon swaps: a map
 * icon while searching ("pick this on the map"), a search icon while on the
 * map ("go back to searching"). */
function FieldRow({
  field,
  place,
  placeholder,
  active,
  searchMode,
  query,
  onQuery,
  onActivate,
  onIcon,
  inputRef,
}: {
  field: Field;
  place: Place | null;
  placeholder: string;
  active: boolean;
  searchMode: boolean;
  query: string;
  onQuery: (q: string) => void;
  onActivate: () => void;
  onIcon: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const showInput = searchMode && active;
  return (
    <div
      className={`field-box flex min-h-12 items-center gap-3 rounded-2xl border-2 px-3.5 ${
        active ? "border-gold" : "border-[var(--border-faint)]"
      }`}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden>
        {field === "pickup" ? (
          <span className="h-3 w-3 rounded-full bg-ink ring-4 ring-[rgb(var(--color-ink)/0.15)]" />
        ) : (
          <MapPin className="h-5 w-5 text-gold" strokeWidth={2.25} />
        )}
      </span>
      {showInput ? (
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={place?.label ?? placeholder}
          enterKeyHint="search"
          className="min-w-0 flex-1 bg-transparent py-2.5 text-base font-semibold text-ink outline-none placeholder:font-normal placeholder:text-ink-500"
        />
      ) : (
        <button type="button" onClick={onActivate} className="min-w-0 flex-1 py-2.5 text-left">
          <span className={`block truncate text-base ${place ? "font-semibold text-ink" : "text-ink-500"}`}>{place?.label ?? placeholder}</span>
        </button>
      )}
      <button
        type="button"
        onClick={onIcon}
        aria-label={searchMode ? "Pick on map" : "Search"}
        className="flex h-9 w-9 shrink-0 items-center justify-center text-ink active:opacity-60"
      >
        {searchMode ? <MapIcon className="h-[18px] w-[18px]" strokeWidth={2} /> : <Search className="h-[18px] w-[18px]" strokeWidth={2.25} />}
      </button>
    </div>
  );
}

/**
 * The location step for every order type — rides, parcels, shopping and
 * food. Three ways in: tap the map, search, or a saved place.
 *  - "landing": the map, with a Search bar and Saved places below it.
 *  - "search": the bar stretches to full height; pickup and destination
 *    fields, then saved places, recently gone to, recently searched.
 *  - "map": full-height map with the fields hovering at the bottom; tapping
 *    the map fills the active field and hops to the other one.
 * Rides and parcels need pickup + destination; shopping and food only a
 * delivery location.
 */
export function PlaceFlow({
  concept,
  initial,
  onDone,
  onClose,
  onBack,
  labels,
  emergencyNotice,
}: {
  concept: PlaceConcept;
  initial?: { destinationQuery?: string; pickup?: Place | null; destination?: Place | null; passenger?: RidePassenger | null };
  onDone: (result: PlaceResult) => void;
  onClose: () => void;
  /** Nav Back out of the picker; defaults to onClose. */
  onBack?: () => void;
  /** Optional copy overrides — laundry uses "Pickup from?" / "Return to?" / "Use this place". */
  labels?: { destination?: string; confirm?: string; search?: string };
  /** Only ambulance selection shows an emergency action above the location sheet. */
  emergencyNotice?: React.ReactNode;
}) {
  const t = useTranslate();
  const route = concept === "ride" || concept === "parcel";
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState<View>(initial?.destinationQuery ? "search" : "landing");
  const [returnTo, setReturnTo] = useState<"landing" | "map">("landing");
  const [active, setActive] = useState<Field>("destination");
  const [pickup, setPickup] = useState<Place | null>(initial?.pickup ?? null);
  const [destination, setDestination] = useState<Place | null>(initial?.destination ?? null);
  const [query, setQuery] = useState(initial?.destinationQuery ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [data, setData] = useState<PlacesBootstrap>({ saved: [], recent: [] });
  const [searches, setSearches] = useState<Place[]>([]);
  const [viewportH, setViewportH] = useState(700);
  const pickupInput = useRef<HTMLInputElement>(null);
  const destinationInput = useRef<HTMLInputElement>(null);
  const searchSeq = useRef(0);
  // Booking a ride for someone else (Uber-style): who rides, and whether to ask.
  const [passenger, setPassenger] = useState<RidePassenger | null>(initial?.passenger ?? null);
  const [passengers, setPassengers] = useState<SavedPassenger[]>([]);
  const [forOther, setForOther] = useState<{ enabled: boolean; distanceM: number }>({ enabled: false, distanceM: 500 });
  const [who, setWho] = useState<"prompt" | "sheet" | null>(null);
  const answered = useRef(false);
  const confirmAfterWho = useRef(false);

  useEffect(() => {
    setMounted(true);
    setViewportH(window.innerHeight);
    document.body.style.overflow = "hidden";
    const unregisterLocationFlow = registerLocationFlow();
    // A ride/parcel starts from wherever the phone last put the customer.
    if (route && !initial?.pickup) setPickup((p) => p ?? currentLocationPlace());
    setSearches(readRecentSearches());
    void loadPlaces().then(setData);
    if (concept === "ride") {
      void Promise.all([api.getPassengers(), api.getSettings()])
        .then(([p, s]) => {
          setPassengers(p.passengers);
          setForOther({ enabled: p.enabled, distanceM: s.settings.rideForOtherDistanceM });
        })
        .catch(() => {});
    }
    return () => {
      document.body.style.overflow = "";
      unregisterLocationFlow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Search as they type (debounced, newest request wins).
  useEffect(() => {
    if (view !== "search") return;
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      setSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    const timer = setTimeout(async () => {
      setSearching(true);
      const found = await searchPlaces(q, cachedPosition()).catch(() => []);
      if (seq === searchSeq.current) {
        setResults(found);
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query, view]);

  // Put the cursor in whichever field is active.
  useEffect(() => {
    if (view !== "search") return;
    (active === "pickup" ? pickupInput : destinationInput).current?.focus();
  }, [view, active]);

  const other = (f: Field): Field => (f === "pickup" ? "destination" : "pickup");
  const setField = (f: Field, p: Place | null) => (f === "pickup" ? setPickup(p) : setDestination(p));
  const placeOf = (f: Field) => (f === "pickup" ? pickup : destination);
  const titleFor = (f: Field) =>
    f === "pickup"
      ? t("place_pickup")
      : labels?.destination
        ? labels.destination
        : concept === "ride"
          ? t("place_destination")
          : concept === "stop"
            ? t("place_stop")
            : t("place_delivery");
  const ready = route ? !!pickup && !!destination : !!destination;

  function openSearch(f: Field) {
    setReturnTo(view === "map" ? "map" : "landing");
    setActive(f);
    setQuery("");
    setView("search");
  }

  /** A saved place or a dropped pin never jumps ahead on its own: the place is
   * shown on the map with the confirm button, so the next step is always one
   * deliberate tap. (`saved` is only needed for shopping/food, where a search
   * result still finishes straight away.) */
  function choose(place: Place, fromSearch = false, saved = false) {
    if (fromSearch) {
      rememberSearch(place);
      setSearches(readRecentSearches());
    }
    setQuery("");
    setResults([]);
    setField(active, place);
    if (!route && !saved) {
      onDone({ pickup: null, destination: place });
      return;
    }
    // From the landing sheet, show the pick on the map with its confirm button.
    if (saved && (view === "landing" || !route)) setView("map");
    if (!route) return;
    // Move on to whichever field is still empty.
    if (!placeOf(other(active))) setActive(other(active));
  }

  async function pickOnMap(lat: number, lng: number) {
    const field = active;
    setField(field, { label: t("place_locating"), area: null, address: null, lat, lng });
    if (view === "landing") setView("map");
    if (route && !placeOf(other(field))) setActive(other(field));
    const resolved = await reverseGeocode(lat, lng);
    // Only fill it in if that pin is still what the field holds.
    const apply = (p: Place | null) => (p && p.lat === lat && p.lng === lng ? resolved : p);
    if (field === "pickup") setPickup(apply);
    else setDestination(apply);
  }

  /** Ask "is this ride for someone else?" when the customer is somewhere other
   * than the pickup — the admin sets how far counts as "somewhere else". */
  function pickupIsAway(p: Place | null): boolean {
    const me = cachedPosition();
    return forOther.enabled && concept === "ride" && !passenger && !!me && p?.lat != null && p.lng != null && distanceMeters(me, { lat: p.lat, lng: p.lng }) > forOther.distanceM;
  }

  function swap() {
    if (!pickup && !destination) return;
    setPickup(destination);
    setDestination(pickup);
    if (pickupIsAway(destination)) {
      confirmAfterWho.current = false;
      setWho("prompt");
    }
  }

  function finish(rider: RidePassenger | null) {
    if (!destination) return;
    onDone({ pickup: route ? pickup : null, destination, passenger: rider });
  }

  function confirm() {
    if (!destination) return;
    if (!answered.current && pickupIsAway(pickup)) {
      confirmAfterWho.current = true;
      setWho("prompt");
      return;
    }
    finish(passenger);
  }

  function answerWho(rider: RidePassenger | null) {
    answered.current = true;
    setPassenger(rider);
    setWho(null);
    if (confirmAfterWho.current) {
      confirmAfterWho.current = false;
      finish(rider);
    }
  }

  // The confirm step lives in the bottom nav's right capsule (white in light,
  // grey in dark) instead of an in-sheet button; it stays disabled until a
  // place is chosen.
  useRegisterNavPrimaryAction({ tone: "step", label: labels?.confirm ?? t(CONFIRM_KEY[concept]), disabled: !ready, onClick: confirm }, 1);
  // Nav Back = one step back out of the picker (the caller decides where).
  useRegisterNavBack(true, () => (view === "search" ? setView(returnTo) : (onBack ?? onClose)()), 1);

  if (!mounted) return null;

  const frameInset = view === "landing" ? Math.round(viewportH * 0.42) : route ? 230 : 160;
  const mapTitle = view === "landing" ? t("place_select_on_map") : titleFor(active);

  const fieldRows = (searchMode: boolean) => (
    <div className="flex items-center gap-2">
    <div className="min-w-0 flex-1 space-y-2">
      {route && (
        <FieldRow
          field="pickup"
          place={pickup}
          placeholder={t("place_pickup")}
          active={active === "pickup"}
          searchMode={searchMode}
          query={query}
          onQuery={setQuery}
          onActivate={() => setActive("pickup")}
          onIcon={() => (searchMode ? (setActive("pickup"), setView("map")) : openSearch("pickup"))}
          inputRef={pickupInput}
        />
      )}
      <FieldRow
        field="destination"
        place={destination}
        placeholder={titleFor("destination")}
        active={active === "destination"}
        searchMode={searchMode}
        query={query}
        onQuery={setQuery}
        onActivate={() => setActive("destination")}
        onIcon={() => (searchMode ? (setActive("destination"), setView("map")) : openSearch("destination"))}
        inputRef={destinationInput}
      />
    </div>
    {route && (
      <button
        type="button"
        onClick={swap}
        aria-label={t("place_swap")}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink active:bg-[rgb(var(--surface-muted))]"
      >
        <ArrowUpDown className="h-5 w-5" strokeWidth={2.25} aria-hidden />
      </button>
    )}
    </div>
  );

  const current = currentLocationPlace();

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-cream" role="dialog" aria-modal="true" aria-label={mapTitle}>
      {/* The map is always there underneath; the sheets/fields sit over it. */}
      <div className="absolute inset-0 isolate mx-auto max-w-lg">
        <PlaceMap
          pickup={pickup?.lat != null && pickup.lng != null ? { lat: pickup.lat, lng: pickup.lng } : null}
          destination={destination?.lat != null && destination.lng != null ? { lat: destination.lat, lng: destination.lng } : null}
          onPick={(lat, lng) => void pickOnMap(lat, lng)}
          bottomInset={frameInset}
        />
      </div>

      {view !== "search" && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 mx-auto flex max-w-lg items-start justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full glass-panel text-ink shadow-[var(--shadow-float-capsule)] active:scale-95"
          >
            <X className="h-5 w-5" strokeWidth={2.25} />
          </button>
          <span className="pointer-events-none mt-1 rounded-full glass-panel px-4 py-2.5 text-[15px] font-bold text-ink shadow-[var(--shadow-float-capsule)]">
            {mapTitle}
          </span>
          <span className="h-11 w-11" aria-hidden />
        </div>
      )}

      {emergencyNotice && view !== "search" && (
        <div className="absolute inset-x-3 z-30 mx-auto max-w-lg top-[calc(max(0.75rem,env(safe-area-inset-top))+3.25rem)]">
          {emergencyNotice}
        </div>
      )}

      {view === "landing" && (
        <div className="soft-drawer customer-nav-content-clearance absolute inset-x-0 bottom-0 z-20 mx-auto max-w-lg space-y-4 pt-3">
          <span className="mx-auto block h-1.5 w-10 rounded-full bg-[rgb(var(--color-ink-500)/0.25)]" aria-hidden />
          <div className="px-4">
            <BookingPlaceField
              label={labels?.search ?? (concept === "parcel" ? "Send to?" : t("place_search"))}
              onSearch={() => openSearch("destination")}
            />
          </div>
          {data.saved.length || data.recent.length ? (
            <div className="px-4">
              <BookingPlaceRail>
                {data.saved.map((location) => (
                  <BookingPlaceChip key={location.id} label={location.label} icon={bookingPlaceIcon(location.label)}
                    tag={location.area && location.area !== location.label ? `Saved · ${location.area}` : "Saved"}
                    onClick={() => choose(placeFromSaved(location), false, true)} />
                ))}
                {data.recent.filter((place) => place.lat != null && place.lng != null && !data.saved.some((saved) => sameBookingSpot(placeFromSaved(saved), place))).slice(0, Math.max(0, 7 - data.saved.length)).map((place, index) => (
                  <BookingPlaceChip key={`recent-${index}`} label={place.label} icon={History}
                    tag={place.area && place.area !== place.label ? `Recent · ${place.area}` : "Recent"}
                    onClick={() => choose(place, false, true)} />
                ))}
              </BookingPlaceRail>
            </div>
          ) : null}
        </div>
      )}

      {view === "map" && (
        <div className="customer-nav-content-clearance absolute inset-x-0 bottom-0 z-20 mx-auto max-w-lg px-3">
          <div className="space-y-2.5 rounded-3xl glass-panel p-3 shadow-[var(--shadow-float-capsule)]">
            {fieldRows(false)}
          </div>
        </div>
      )}

      {view === "search" && (
        <div className="absolute inset-0 z-30 mx-auto flex max-w-lg animate-drawer-in flex-col glass-panel">
          <div className="shrink-0 space-y-3 border-b border-[var(--border-faint)] px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setView(returnTo)}
                aria-label="Back"
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink active:bg-[rgb(var(--surface-muted))]"
              >
                <ArrowLeft className="h-5 w-5" strokeWidth={2.25} />
              </button>
              <h2 className="text-lg font-bold text-ink">{route ? t("place_route") : titleFor("destination")}</h2>
            </div>
            {fieldRows(true)}
          </div>

          <div className={`min-h-0 flex-1 space-y-4 overflow-y-auto py-3 customer-nav-content-clearance`}>
            {query.trim().length >= 3 ? (
              <div className="px-4">
                {searching && (
                  <p className="flex items-center gap-2 py-3 text-sm text-ink-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("place_searching")}
                  </p>
                )}
                {!searching && results.length === 0 && <p className="py-3 text-sm text-ink-500">{t("place_no_results")}</p>}
                <ListRows>
                  {results.map((p, i) => (
                    <li key={`${p.address}-${i}`}>
                      <ListRow
                        icon={<MapPin className="h-5 w-5" strokeWidth={1.75} aria-hidden />}
                        title={p.label}
                        subtitle={placeSubtitle(p) || undefined}
                        onClick={() => choose(p, true)}
                      />
                    </li>
                  ))}
                </ListRows>
              </div>
            ) : (
              <>
                {active === "pickup" && current && (
                  <div className="px-4">
                    <ListRows>
                      <li>
                        <ListRow
                          icon={<Navigation className="h-5 w-5" strokeWidth={1.75} aria-hidden />}
                          title={t("place_current_location")}
                          subtitle={current.area ?? undefined}
                          onClick={() => choose(current)}
                        />
                      </li>
                    </ListRows>
                  </div>
                )}
                <SavedSlider saved={data.saved} onPick={(p) => choose(p, false, true)} heading={t("place_saved")} />
                <PlaceRows
                  heading={t("place_recent_trips")}
                  places={data.recent}
                  icon={<History className="h-5 w-5" strokeWidth={1.75} aria-hidden />}
                  onPick={(p) => choose(p)}
                />
                <PlaceRows
                  heading={t("place_recent_searches")}
                  places={searches}
                  icon={<Clock className="h-5 w-5" strokeWidth={1.75} aria-hidden />}
                  onPick={(p) => choose(p)}
                />
              </>
            )}
          </div>

        </div>
      )}

      <BottomNav overlay />

      {who === "prompt" && (
        <div className="absolute inset-0 z-[40] flex items-end justify-center bg-black/40" role="alertdialog" aria-modal="true" aria-label={t("who_prompt_title")}>
          <div className="soft-drawer w-full max-w-lg space-y-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-ink">{t("who_prompt_title")}</h2>
              <p className="text-base text-ink-500">{t("who_prompt_body")}</p>
            </div>
            <button type="button" onClick={() => setWho("sheet")} className="min-h-12 w-full rounded-full bg-gold px-4 text-base font-bold text-ink-gold shadow-[0_4px_12px_rgba(201,162,39,0.35)]">
              {t("who_prompt_yes")}
            </button>
            <button type="button" onClick={() => answerWho(null)} className="min-h-12 w-full rounded-full border border-[var(--border-faint)] px-4 text-base font-bold text-ink">
              {t("who_prompt_no")}
            </button>
          </div>
        </div>
      )}

      {who === "sheet" && (
        <WhoIsRiding passenger={passenger} saved={passengers} onSaved={setPassengers} onPick={answerWho} onClose={() => { confirmAfterWho.current = false; setWho(null); }} />
      )}
    </div>,
    document.body,
  );
}

