"use client";

import type { PharmacyPrescription } from "@peebee/shared";
import { ChevronRight, FileText, HeartPulse, MapPin, Pill, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { FilterSearchBar } from "../../components/FilterSearchBar";
import { useStickyExpand } from "../../components/buy/motion";
import { FeaturedProductSlider } from "../../components/marketplace/FeaturedProductSlider";
import { ProductCardTitle } from "../../components/marketplace/ProductCardTitle";
import { ProductImage } from "../../components/ProductImage";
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
  const [popped, setPopped] = useState<string | null>(null);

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
      if (!q) return true;
      return [m.title, m.description, m.active_ingredient, m.category_name].some((v) => v?.toLowerCase().includes(q));
    });
  }, [medicines, category, query]);

  const quantityOf = (m: Medicine) => cartItems.find((i) => i.productId === m.id && !i.variantId)?.quantity ?? 0;

  function add(m: Medicine) {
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
    });
    setPopped(m.id);
    window.setTimeout(() => setPopped((id) => (id === m.id ? null : id)), 300);
    cartPush.reveal(`${m.id}:default`);
  }

  function openRx(m: Medicine | null) {
    setRxFor(m);
    setRxOpen(true);
  }

  function renderMedicine(m: Medicine, featured = false) {
    const quantity = quantityOf(m);
    const price = Number(m.price);
    const previousPrice = Number(m.compare_at_price);
    const details = [m.active_ingredient, m.dosage_form, m.pack_size].filter(Boolean).join(" · ");
    return (
      <article className={`market-product-card--photo${featured ? " is-featured" : ""}${m.rx_required ? " market-product-card--rx" : ""}`}>
        <div className="market-product-card__photo">
          <ProductImage src={m.image_url} alt="" className="h-full w-full object-cover" blurBase />
        </div>
        {m.rx_required && <span className="market-product-card__badge">Rx</span>}
        <div className="market-product-card__copy">
          <ProductCardTitle title={m.title} />
          {featured && details && <p className="market-product-card__description">{details}</p>}
          <p className="market-product-card__photo-price">
            <span className="market-product-card__amount">
              <span className="market-product-card__currency">UGX</span>
              {Math.round(price).toLocaleString("en-UG")}
            </span>
            {previousPrice > price && <s>{Math.round(previousPrice).toLocaleString("en-UG")}</s>}
          </p>
        </div>
        <button
          type="button"
          onClick={() => m.rx_required ? openRx(m) : add(m)}
          aria-label={m.rx_required ? `${m.title} needs a prescription. Send yours` : quantity > 0 ? `Add another ${m.title}, ${quantity} in bag` : `Add ${m.title} to bag`}
          className={`market-product-card__photo-add${popped === m.id ? " is-added" : ""}`}
        >
          {m.rx_required ? (
            <span className="text-xs">Send Rx</span>
          ) : (
            <>
              {quantity > 0 ? <span className="tabular-nums">{quantity}</span> : <Plus className="h-[18px] w-[18px]" aria-hidden />}
              {featured && <span>add</span>}
            </>
          )}
        </button>
      </article>
    );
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
  const filterBarRef = useRef<HTMLDivElement>(null);
  useStickyExpand(filterBarRef, 70);
  useEffect(() => { document.getElementById("pharmacy-title")?.focus(); }, []);

  return (
    <div className="rx-page mx-auto max-w-lg space-y-7 px-5 pb-8 pt-6">
      {/* Title */}
      <header>
        <h1 id="pharmacy-title" tabIndex={-1} className="page-title outline-none">Pharmacy &amp; Health</h1>
      </header>

      <div ref={filterBarRef} className="buy-collection__bar !mt-4" data-sticky-top-bar="">
        <FilterSearchBar
          tabs={categories.map((c) => ({ id: c, label: c }))}
          activeId={category}
          onSelect={setCategory}
          query={query}
          onQueryChange={setQuery}
          placeholder="Search medicines…"
          ariaLabel="Categories"
          searchAriaLabel="Search medicines"
        />
      </div>

      {/* Doctor's slip */}
      <button type="button" onClick={() => openRx(null)} className="rx-hero flex w-full items-center gap-4 rounded-[26px] p-4 text-left">
        <span className="rx-hero-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"><FileText className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-extrabold leading-tight text-ink">Have a prescription?</span>
          <span className="mt-1 block text-[13px] leading-snug text-ink-500">Send a photo of your doctor&apos;s slip. A licensed pharmacist prices it for you.</span>
        </span>
        <span className="rx-hero-go flex h-9 w-9 shrink-0 items-center justify-center rounded-full"><ChevronRight className="h-5 w-5" aria-hidden /></span>
      </button>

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

      {/* Everyday health */}
      <section className="space-y-3.5" aria-labelledby="rx-everyday">
        <div className="flex items-baseline justify-between">
          <h2 id="rx-everyday" className="text-[20px] font-extrabold tracking-tight text-ink">Everyday health</h2>
          {!loading && <span className="text-xs text-ink-500">{visible.length} item{visible.length === 1 ? "" : "s"}</span>}
        </div>

        {loading ? (
          <div className="market-product-grid grid grid-cols-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="rx-card h-64 animate-pulse rounded-[22px]" />)}
          </div>
        ) : visible.length === 0 ? (
          <div className="rx-row flex flex-col items-center rounded-3xl px-6 py-10 text-center">
            <HeartPulse className="h-8 w-8 text-gold" strokeWidth={1.7} aria-hidden />
            <p className="mt-3 text-sm font-bold text-ink">Nothing matches that</p>
            <p className="mt-1 text-xs text-ink-500">Try another name or ingredient, or send your prescription instead.</p>
          </div>
        ) : (
          <>
            <FeaturedProductSlider items={visible.slice(0, 4)} itemKey={(m) => m.id} renderItem={(m) => renderMedicine(m, true)} />
            <ul className="market-product-grid grid grid-cols-2">
              {visible.map((m) => <li key={m.id} className="min-w-0">{renderMedicine(m)}</li>)}
            </ul>
          </>
        )}
      </section>

      {/* Verified pharmacies */}
      {stores.length > 0 && (
        <section className="space-y-3" aria-labelledby="rx-stores">
          <div className="flex items-baseline justify-between">
            <h2 id="rx-stores" className="text-[20px] font-extrabold tracking-tight text-ink">Licensed pharmacies</h2>
            <span className="text-xs text-ink-500">{stores.length} near you</span>
          </div>
          <ul className="space-y-2.5">
            {stores.map((s) => (
              <li key={s.id}>
                <Link href={`/store/${s.slug || s.id}`} className="rx-row flex items-center gap-3.5 rounded-[22px] p-3">
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-[rgb(var(--surface-muted))]">
                    {s.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.logo_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-ink-500"><Pill className="h-5 w-5" aria-hidden /></span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-ink">{s.name}</span>
                      {s.is_nda_verified && <ShieldCheck className="h-4 w-4 shrink-0 text-gold" aria-label="NDA verified" />}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink-500">
                      {[s.distance_km != null ? `${formatDistanceKm(s.distance_km)} away` : null, s.supervising_pharmacist].filter(Boolean).join(" · ") || s.address || s.description}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-500/50" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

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
