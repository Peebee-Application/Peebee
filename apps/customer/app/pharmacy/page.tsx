"use client";

import type { PharmacyPrescription } from "@peebee/shared";
import { ArrowRight, ChevronRight, HeartPulse, Pill, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BuySearchBar } from "../../components/buy/BuySearchBar";
import { BuyFilterSheet, activeFilterCount, radiusKmFromFilter, type BuyFilterValue } from "../../components/buy/BuyFilterSheet";
import { PharmacyFlipCard } from "../../components/pharmacy/PharmacyFlipCard";
import type { PharmacyWho } from "../../lib/buy-redesign";
import { RxSheet } from "../../components/pharmacy/RxSheet";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { addToCart, useCart } from "../../lib/cart";
import { useCartPushReveal } from "../../components/cart-push/CartPushReveal";
import { formatDistanceKm, useCustomerLocation } from "../../lib/location";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { pharmacyQuoteDisclosure } from "../../lib/pharmacy-quote";

interface PharmacyStore {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo_url: string | null;
  address?: string | null;
  distance_km?: number | null;
  supervising_pharmacist?: string;
  is_nda_verified?: boolean;
}

interface Medicine {
  id: string;
  store_id: string;
  store_name?: string;
  title: string;
  description: string | null;
  price: number;
  compare_at_price: number | null;
  image_url: string | null;
  category_name?: string | null;
  rx_required?: boolean;
  dosage_form?: string;
  pack_size?: string;
  active_ingredient?: string;
  not_suitable_for?: unknown;
  suitable_for?: unknown;
}

/** Preferred order for the category chips; only categories that have stock are shown. */
const CATEGORY_ORDER = ["Pain & Fever", "Cold & Allergy", "Vitamins & Wellness", "First Aid", "Digestion & Stomach", "Mother & Baby"];

const ugx = (amount: number) => `UGX ${Math.round(amount).toLocaleString("en-UG")}`;

const RX_STATUS: Record<PharmacyPrescription["status"], { label: string; tone: "" | "is-done" | "is-off" }> = {
  pending_review: { label: "Pharmacist reviewing", tone: "" },
  priced_ready: { label: "Quote ready", tone: "is-done" },
  dispensed: { label: "Dispensing recorded", tone: "is-done" },
  declined: { label: "Declined", tone: "is-off" },
  cancelled: { label: "Cancelled", tone: "is-off" },
};

function shortDate(ts: string) {
  const d = new Date(/Z|[+-]\d\d:\d\d$/.test(ts) ? ts : `${ts.replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-UG", { day: "numeric", month: "short" });
}

export default function PharmacyPage() {
  const { user, ready } = useAuth();
  const { lat, lng, label: locationLabel } = useCustomerLocation();
  const { items: cartItems } = useCart();
  const cartPush = useCartPushReveal();
  const [stores, setStores] = useState<PharmacyStore[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [prescriptions, setPrescriptions] = useState<PharmacyPrescription[]>([]);
  const [rxReadError, setRxReadError] = useState<string | null>(null);
  const [rxCancelError, setRxCancelError] = useState<string | null>(null);
  const [rxRefresh, setRxRefresh] = useState(0);
  const [cancellingRx, setCancellingRx] = useState<string | null>(null);
  const [showAllRx, setShowAllRx] = useState(false);
  const [rxOpen, setRxOpen] = useState(false);
  const [rxFor, setRxFor] = useState<Medicine | null>(null);
  const [filters, setFilters] = useState<BuyFilterValue>({});
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getMarketplaceStores("pharmacy", lat, lng)
      .then(async (res) => {
        const list: PharmacyStore[] = res.stores ?? [];
        const perStore = await Promise.all(
          list.slice(0, 4).map((s) =>
            api.getMarketplaceStoreProducts(s.id).then((r) => (r.products ?? []).map((p: Medicine) => ({ ...p, store_name: s.name }))).catch(() => [] as Medicine[]),
          ),
        );
        if (cancelled) return;
        setStores(list);
        setMedicines(perStore.flat());
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [lat, lng]);

  useEffect(() => {
    setPrescriptions([]);
    setRxReadError(null);
    setRxCancelError(null);
    if (!isCustomerUiPractice() && (!ready || !user?.id)) return;
    let current = true;
    api.getCustomerPrescriptions()
      .then((r) => { if (current) setPrescriptions(r.prescriptions); })
      .catch((err) => { if (current) setRxReadError(errorMessage(err)); });
    return () => { current = false; };
  }, [ready, user?.id, rxRefresh]);

  const categories = useMemo(() => {
    const present = new Set(medicines.map((m) => m.category_name).filter(Boolean) as string[]);
    const ordered = CATEGORY_ORDER.filter((c) => present.has(c));
    return ["All", ...ordered, ...[...present].filter((c) => !CATEGORY_ORDER.includes(c)).sort()];
  }, [medicines]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return medicines.filter((m) => {
      if (category !== "All" && m.category_name !== category) return false;
      const radius = radiusKmFromFilter(filters);
      const store = stores.find((s) => s.id === m.store_id);
      if (radius != null && store?.distance_km != null && store.distance_km > radius) return false;
      if (!q) return true;
      return [m.title, m.description, m.active_ingredient, m.category_name].some((v) => v?.toLowerCase().includes(q));
    });
  }, [medicines, category, query, filters, stores]);

  const quantityOf = (m: Medicine) => cartItems.find((i) => i.productId === m.id && !i.variantId)?.quantity ?? 0;

  function add(m: Medicine, who?: PharmacyWho) {
    addToCart({
      productId: m.id,
      storeId: m.store_id,
      storeName: m.store_name,
      title: m.title,
      price: m.price,
      compareAtPrice: m.compare_at_price ?? undefined,
      imageUrl: m.image_url ?? undefined,
      category: m.category_name ?? "Pharmacy",
      quantity: 1,
      ...(who ? { variantTitle: `For: ${who}` } : {}),
    });
    cartPush.reveal(`${m.id}:default`);
  }

  function openRx(m: Medicine | null) {
    setRxFor(m);
    setRxOpen(true);
  }

  async function cancelRx(id: string) {
    if (cancellingRx) return;
    setCancellingRx(id);
    setRxCancelError(null);
    try {
      await api.cancelPrescription(id);
      setPrescriptions((list) => list.map((rx) => (rx.id === id ? { ...rx, status: "cancelled" } : rx)));
    } catch (err) {
      setRxCancelError(errorMessage(err));
    } finally {
      setCancellingRx(null);
    }
  }

  const rxShown = showAllRx ? prescriptions : prescriptions.slice(0, 2);
  useEffect(() => { document.getElementById("pharmacy-title")?.focus(); }, []);

  return (
    <div className="rx-page buyx-page customer-nav-content-clearance mx-auto max-w-lg">
      <div className="buyx-title">
        <h1 id="pharmacy-title" tabIndex={-1} className="outline-none">Pharmacy &amp; Health</h1>
      </div>

      <button type="button" onClick={() => openRx(null)} className="buyx-rxh" aria-label="Have a prescription? Send your slip">
        <span className="buyx-rxh__th"><img src="/practice-buy/redesign/prescription-slip.webp" alt="" /></span>
        <span className="buyx-rxh__bd">
          <span>
            <span className="buyx-rxh__ey"><ShieldCheck size={14} strokeWidth={2.4} aria-hidden />Licensed pharmacists</span>
            <h2>Prescription</h2>
          </span>
          <span className="buyx-rxh__act"><span>Send your slip</span><span className="buyx-rxh__go"><ArrowRight size={20} strokeWidth={2.6} aria-hidden /></span></span>
        </span>
      </button>

      <BuySearchBar
        tabs={categories.map((c) => ({ id: c, label: c }))}
        activeId={category}
        onSelect={setCategory}
        query={query}
        onQueryChange={setQuery}
        placeholder="Search medicines, brands and pharmacies"
        ariaLabel="Categories"
        onFilterClick={() => setFilterOpen(true)}
        filterCount={activeFilterCount(filters)}
      />

      <div className="buyx-pad">
      {/* Your prescriptions (real, from the pharmacy service) */}
      {(prescriptions.length > 0 || rxReadError) && (
        <section className="space-y-2.5" aria-labelledby="rx-mine">
          <div className="flex items-baseline justify-between">
            <h2 id="rx-mine" className="text-[20px] font-extrabold tracking-tight text-ink">Your prescriptions</h2>
            {prescriptions.length > 2 && (
              <button type="button" onClick={() => setShowAllRx((v) => !v)} className="text-xs font-bold text-ink-500">{showAllRx ? "Show less" : `All ${prescriptions.length}`}</button>
            )}
          </div>
          {(rxReadError || rxCancelError) && <p role="alert" className="text-sm text-ink">{rxReadError || rxCancelError}</p>}
          <button type="button" onClick={() => setRxRefresh((attempt) => attempt + 1)} className="text-sm font-semibold text-ink underline">
            {rxReadError ? "Try again" : "Refresh prescriptions"}
          </button>
          <ul className="space-y-2">
            {rxShown.map((rx) => {
              const s = RX_STATUS[rx.status] ?? RX_STATUS.pending_review;
              const canCancel = rx.status === "pending_review" || rx.status === "priced_ready";
              const quote = pharmacyQuoteDisclosure(rx);
              return (
                <li key={rx.id} className="rx-row rounded-2xl px-4 py-3">
                  <div className="flex items-start gap-3">
                    <span className={`rx-status ${s.tone} mt-1.5 flex items-center`} aria-hidden><span className="rx-status-dot h-2 w-2 rounded-full" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-bold text-ink">{s.label}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-ink-500">{shortDate(rx.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-ink-500">{rx.pharmacyName}</span>
                        {canCancel && <button type="button" disabled={!!cancellingRx} onClick={() => void cancelRx(rx.id)} className="shrink-0 text-xs font-semibold text-ink-500 underline-offset-2 hover:underline disabled:opacity-50">{cancellingRx === rx.id ? "Cancelling…" : "Cancel"}</button>}
                      </span>
                    </span>
                  </div>
                  {rx.status === "priced_ready" && (
                    <div className="mt-2 space-y-1 border-t border-[var(--border-faint)] pt-2 text-xs text-ink-500">
                      <div className="flex justify-between gap-2"><span>Quoted medicine subtotal</span><strong className="text-ink">{quote.medicineSubtotal === null ? "Needs pharmacy review" : ugx(quote.medicineSubtotal)}</strong></div>
                      <div className="flex justify-between gap-2"><span>Delivery estimate (not booked)</span><span>{!quote.deliveryRequested ? "Not requested" : quote.deliveryEstimate === null ? "Not confirmed" : ugx(quote.deliveryEstimate)}</span></div>
                      <p>Quote only. No payment has been taken and delivery has not been booked. Final charges, if applicable, require separate confirmation.</p>
                    </div>
                  )}
                  {rx.status === "dispensed" && <p className="mt-2 text-xs text-ink-500">The pharmacy recorded dispensing. This status is not proof of payment or delivery.</p>}
                  {rx.status === "priced_ready" && (rx.dosageInstructions || rx.pharmacistNotes) && (
                    <p className="mt-2 line-clamp-2 border-t border-[var(--border-faint)] pt-2 text-xs text-ink-500">{rx.dosageInstructions || rx.pharmacistNotes}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      </div>

      {/* Everyday health: small quick picks, then the unified cards */}
      <section className="buyx-sec" aria-labelledby="rx-everyday">
        <div className="buyx-sh">
          <h2 id="rx-everyday">Everyday health</h2>
          {!loading && <span className="buyx-cnt">{visible.length} item{visible.length === 1 ? "" : "s"}</span>}
        </div>
        {loading ? (
          <div className="buyx-skel" aria-hidden="true"><i /><i /></div>
        ) : visible.length === 0 ? (
          <div className="buyx-empty">
            <HeartPulse className="mx-auto h-7 w-7 text-gold" strokeWidth={1.7} aria-hidden />
            <p className="mt-2">Nothing matches that</p>
          </div>
        ) : (
          <>
            <div className="buyx-row" role="list">
              {visible.filter((m) => !m.rx_required).slice(0, 6).map((m) => (
                <Link key={m.id} href={`/product/${m.id}`} className="buyx-mini" role="listitem">
                  {m.image_url ? <img src={m.image_url} alt="" loading="lazy" /> : <span className="buyx-lp__fb"><Pill className="h-5 w-5" aria-hidden /></span>}
                  <span className="min-w-0">
                    <span className="buyx-mini__n">{m.title}</span>
                    <span className="buyx-mini__p block">UGX <b>{Math.round(Number(m.price)).toLocaleString("en-UG")}</b></span>
                  </span>
                </Link>
              ))}
            </div>
            <ul className="buyx-grid" style={{ marginTop: 16 }}>
              {visible.map((m) => (
                <li key={m.id} className="min-w-0">
                  <PharmacyFlipCard
                    product={{ ...m, price: Number(m.price) }}
                    inCart={quantityOf(m)}
                    onAdd={(who) => add(m, who)}
                    onNeedsRx={() => openRx(m)}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* Verified pharmacies */}
      {stores.length > 0 && (
        <section className="buyx-sec" aria-labelledby="rx-stores">
          <div className="buyx-sh">
            <h2 id="rx-stores">Licensed pharmacies</h2>
            <span className="buyx-cnt">{stores.length} near you</span>
          </div>
          <div className="buyx-near">
            {stores.map((s) => (
              <Link key={s.id} href={`/store/${s.slug || s.id}`} className="buyx-lp">
                {s.logo_url ? <img src={s.logo_url} alt="" /> : <span className="buyx-lp__fb"><Pill className="h-5 w-5" aria-hidden /></span>}
                <span className="buyx-lp__b">
                  <span className="buyx-lp__t"><span className="truncate">{s.name}</span>{s.is_nda_verified && <ShieldCheck size={15} strokeWidth={2.4} aria-label="NDA verified" />}</span>
                  <span className="buyx-lp__m block">{[s.distance_km != null ? `${formatDistanceKm(s.distance_km)} away` : null, s.supervising_pharmacist].filter(Boolean).join(" · ") || s.address || s.description}</span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-ink-500/60" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      )}

      <BuyFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} value={filters} onChange={setFilters} resultCount={visible.length} />

      <RxSheet
        open={rxOpen}
        onClose={() => setRxOpen(false)}
        onSent={(rx) => setPrescriptions((list) => [rx, ...list])}
        medicine={rxFor?.title ?? null}
        preferredPharmacyId={rxFor?.store_id ?? null}
        defaultAddress={locationLabel || ""}
      />
    </div>
  );
}
