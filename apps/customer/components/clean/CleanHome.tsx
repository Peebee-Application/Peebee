"use client";

import type { SavedLocation, WorkNearby, WorkPublicSettings, WorkService } from "@peebee/shared";
import { Armchair, Bug, Building2, Car, Home, Sparkles, Trees, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  categoryPrice, CLEAN_BOOK, CLEAN_TILES, cleanBookHref, cleanDays, slotPillLabel, tilePriceLabel,
  type CleanCategoryId, type CleanSlot,
} from "../../lib/clean-home";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { goUpFromModule } from "../../lib/nav-up";
import { toLocalInput, workFailure, type WorkFailure } from "../work/work-utils";
import { Notice, UnavailablePanel } from "../work/WorkUI";
import { PlaceFlow } from "../PlaceFlow";
import { BookingSlotChoices } from "../places/BookingSlotChoices";
import { defaultLaundryPlace, pickedFromSearch, type PickedPlace } from "../laundry/LaundryLocations";
import { RideLiveMap } from "../ride/RideLiveMap";
import { BookingPlaceField } from "../places/BookingPlaceField";
import { loadPlaces, type Place } from "../../lib/places";
import { CleanPlaces } from "./CleanPlaces";
import { CleanSlider } from "./CleanSlider";

const TILE_ICON: Record<CleanCategoryId, LucideIcon> = {
  house: Home,
  office: Building2,
  car: Car,
  household: Armchair,
  fumigation: Bug,
  compound: Trees,
};

type Catalog = { services: WorkService[]; settings: WorkPublicSettings };
type CatalogState = { kind: "loading" } | { kind: "ready"; data: Catalog } | { kind: "closed"; message: string } | { kind: "error"; failure: WorkFailure };

const EMPTY_PLACE: PickedPlace = { locationId: null, address: "", area: "" };

/**
 * Clean home: a snapping hero carousel (hero, "Come to?", nearby cleaners), then what needs cleaning.
 * Whatever is chosen here (place, time, category) is carried into the booking form at /services/clean/book.
 */
export function CleanHome() {
  const router = useRouter();
  useRegisterNavBack(true, () => goUpFromModule(router, window.location.pathname));
  const [catalog, setCatalog] = useState<CatalogState>({ kind: "loading" });
  const [place, setPlace] = useState<PickedPlace>(EMPTY_PLACE);
  const [slot, setSlot] = useState<CleanSlot | null>(null);
  const [whenOpen, setWhenOpen] = useState(false);
  const [placeFlow, setPlaceFlow] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const onSlideIndex = useCallback((index: number) => {
    setSlideIndex(index);
    if (index !== 1) setWhenOpen(false);
  }, []);
  const [nearby, setNearby] = useState<WorkNearby | null>(null);

  // Links from the Hive sheet already carry a time or matching choice: go straight to booking with them.
  useEffect(() => {
    const q = window.location.search;
    if (/[?&](when|matching)=/.test(q)) router.replace(`${CLEAN_BOOK}${q}`);
  }, [router]);

  const fetchCatalog = useCallback(() => {
    api
      .workCatalog("clean")
      .then((data) => setCatalog(data.settings.enabled && data.settings.serviceTypes.includes("clean")
        ? { kind: "ready", data }
        : { kind: "closed", message: "This service isn't open right now. Please check back soon." }))
      .catch((err) => {
        const f = workFailure(err);
        setCatalog(f.disabled || f.upgradePending ? { kind: "closed", message: f.upgradePending ? f.message : "This service isn't open right now. Please check back soon." } : { kind: "error", failure: f });
      });
  }, []);
  useEffect(fetchCatalog, [fetchCatalog]);
  const retry = () => { setCatalog({ kind: "loading" }); fetchCatalog(); };

  // Same default as laundry: the last used saved place, else the first one. A pick by the customer wins.
  const onSaved = useCallback((saved: SavedLocation[]) => {
    setPlace((cur) => (cur.address || cur.lat != null ? cur : (defaultLaundryPlace(saved) ?? cur)));
  }, []);
  const choosePlace = useCallback((p: PickedPlace) => setPlace(p), []);

  const onPosition = useCallback((lat: number, lng: number) => {
    api.workNearby(lat, lng).then(setNearby).catch(() => setNearby(null));
  }, []);

  const settings = catalog.kind === "ready" ? catalog.data.settings : null;
  const services = catalog.kind === "ready" ? catalog.data.services : [];
  const days = useMemo(() => cleanDays(new Date(), settings?.maxAdvanceDays ?? 14), [settings?.maxAdvanceDays]);
  const minLead = settings?.minLeadMinutes ?? 60;

  const choice = (category?: CleanCategoryId) => ({
    category: category ?? null,
    address: place.address || null,
    area: place.area || null,
    lat: place.lat ?? null,
    lng: place.lng ?? null,
    at: slot ? toLocalInput(slot.startsAt) : null,
  });

  async function applyFromFlow(dest: Place) {
    const { saved } = await loadPlaces(true).catch(() => ({ saved: [] as SavedLocation[] }));
    choosePlace(pickedFromSearch(dest, saved));
    setPlaceFlow(false);
  }

  const pins = (nearby?.pins ?? []).filter((p) => p.type === "clean");
  const cleaners = nearby?.counts?.clean ?? pins.length;
  const mapLabel = cleaners > 0 ? `${cleaners} cleaner${cleaners === 1 ? "" : "s"} nearby` : "Cleaners near you";

  const slides = [
    {
      key: "hero",
      label: "A cleaner comes to you",
      card: true,
      node: (
        <section className="cl-hero" aria-label="A cleaner comes to you">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/home-hero/cleaning-laundry.webp" alt="" />
          <div className="cl-hero-shade" />
          <span className="cl-hero-tag"><Sparkles size={16} strokeWidth={2.4} aria-hidden />A cleaner comes to you</span>
          <h2>Home, office<br />or car — on site</h2>
          <Link href={cleanBookHref(choice())} className="cl-cta">Book a clean</Link>
        </section>
      ),
    },
    {
      key: "where",
      expanded: whenOpen,
      label: "Come to?",
      node: (
        <div className="cl-where cl-where-slide">
          <BookingPlaceField
            label="Come to?"
            onSearch={() => setPlaceFlow(true)}
            whenLabel={slot ? slotPillLabel(slot.startsAt) : "Now"}
            whenOpen={whenOpen}
            whenControls="clean-home-when"
            onToggleWhen={() => setWhenOpen((o) => !o)}
          />
          {whenOpen ? (
            <BookingSlotChoices
              id="clean-home-when"
              days={days}
              minLeadMinutes={minLead}
              nowSub="As soon as a cleaner can come"
              chosen={slot}
              onNow={() => { setSlot(null); setWhenOpen(false); }}
              onPick={(slot) => { setSlot(slot); setWhenOpen(false); }}
            />
          ) : null}
          <CleanPlaces value={place} onChange={choosePlace} onSaved={onSaved} />
        </div>
      ),
    },
    {
      key: "map",
      label: "Cleaners near you",
      card: true,
      node: (
        <section className="cl-map" aria-label="Cleaners near you">
          {slideIndex >= 1 ? <RideLiveMap pins={pins} onPosition={onPosition} bottomInset={0} /> : null}
          <span className="cl-map-pill"><span className="cl-live" aria-hidden />{mapLabel}</span>
        </section>
      ),
    },
  ];

  const tiles = CLEAN_TILES.map((t) => ({ ...t, price: categoryPrice(services, t.id) })).filter((t) => t.price);

  return (
    <main className="cl-home">
      <div className="cl-head">
        <h1 className="page-title">Clean</h1>
      </div>

      {catalog.kind === "closed" ? (
        <UnavailablePanel title="Clean isn't available yet" message={catalog.message} />
      ) : (
        <>
          <CleanSlider slides={slides} label="Clean highlights" paused={whenOpen || placeFlow} onIndex={onSlideIndex} />

          <section aria-labelledby="cl-need">
            <div className="ph-section-heading"><h2 id="cl-need">What needs cleaning?</h2></div>
            {catalog.kind === "error" ? (
              <div className="space-y-3">
                <Notice failure={catalog.failure} />
                <button type="button" className="ph-primary" onClick={retry}>Try again</button>
              </div>
            ) : catalog.kind === "loading" ? (
              <div className="cl-tiles" aria-busy="true" aria-label="Loading prices">
                {CLEAN_TILES.map((t) => <div key={t.id} className="cl-tile-skeleton" />)}
              </div>
            ) : (
              <div className="cl-tiles">
                {tiles.map((t) => {
                  const Icon = TILE_ICON[t.id];
                  return (
                    <Link key={t.id} href={cleanBookHref(choice(t.id))} className="cl-tile">
                      <span className="cl-tile-chip"><Icon aria-hidden /></span>
                      <span className="cl-tile-text">
                        <span className="cl-tile-name">{t.label}</span>
                        <span className="cl-tile-price">{tilePriceLabel(t.price!)}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {placeFlow && (
        <PlaceFlow
          concept="shopping"
          initial={place.address.trim() ? { destination: { label: place.area || place.address, area: place.area || null, address: place.address || null, lat: place.lat ?? null, lng: place.lng ?? null } } : undefined}
          labels={{ destination: "Come to?", confirm: "Use this place", search: "Come to?" }}
          onDone={(r) => { void applyFromFlow(r.destination); }}
          onClose={() => setPlaceFlow(false)}
        />
      )}
    </main>
  );
}
