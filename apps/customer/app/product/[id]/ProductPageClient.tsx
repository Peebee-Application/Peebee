"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, Check, ChevronRight, Heart, Minus, Play, Plus, RotateCcw, ShieldCheck, ShoppingBag, Star, Store, Truck, Zap,
} from "lucide-react";
import {
  defaultSelection, findVariant, resolveShoppingFeatures, selectValue,
  type ProductOption, type ProductReviewSummary, type Selection, type ShoppingFeatureSettings,
} from "@peebee/shared";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { useRequireAccount } from "../../../lib/guest-access";
import { ProductImage } from "../../../components/ProductImage";
import { addToCart, useCart } from "../../../lib/cart";
import { CartDrawer } from "../../../components/CartDrawer";
import { ShareButton } from "../../../components/ShareButton";
import { clearReel, navigateWithPush, productArmedFor, reelArmedFor } from "../../../lib/buy-motion";
import { OptionPicker } from "../../../components/buy/OptionPicker";
import { ProductReviews } from "../../../components/buy/product/ProductReviews";
import { StoreLogoButton } from "../../../components/buy/StoreLogoButton";
import { DishCartReveal, DishNavCartButton, type DishRevealLine } from "../../../components/food/DishCartReveal";
import { DishReviewsButton, DishReviewsDrawer } from "../../../components/food/DishReviewsDrawer";
import { useProductFeedback } from "../../../lib/product-feedback";
import { NavAction } from "../../../components/NavAction";
import { ChevronLeft } from "lucide-react";
import { CART_REVEAL_MS } from "../../../lib/dish-cart-reveal";
import "../../../components/food/dish-cart-reviews.css";

interface ProductVariant {
  id: string;
  title: string;
  price: number;
  compare_at_price?: number;
  inventory_quantity?: number;
  image_url?: string | null;
  values?: string[];
  option1_name?: string | null; option1_value?: string | null;
  option2_name?: string | null; option2_value?: string | null;
  option3_name?: string | null; option3_value?: string | null;
}

interface ProductData {
  id: string;
  store_id: string;
  title: string;
  slug?: string;
  description?: string | null;
  price: number;
  compare_at_price?: number | null;
  badge?: string | null;
  image_url?: string | null;
  /** The full photo gallery from the add-item wizard; the first one is image_url. */
  images?: string[];
  video_url?: string | null;
  delivery?: { delivery?: boolean; pickup?: boolean; sameDay?: boolean; readyInDays?: number; returnsDays?: number } | null;
  category_name?: string | null;
  inventory_quantity?: number;
  track_inventory?: number | boolean | null;
  has_variants?: number | boolean;
  variants?: ProductVariant[];
  options?: ProductOption[];
}

/** Only what the page shows. Never a store's subscription, plan or tier: customers do not see that. */
interface StoreData {
  id: string;
  name: string;
  slug?: string;
  logo_url?: string | null;
  address?: string | null;
  is_open?: number | boolean;
  delivery_enabled?: number | boolean;
  category?: string;
}

interface RelatedProduct { id: string; title: string; price: number; image_url?: string | null; has_variants?: number | boolean; status?: string }

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-US")}`;
const LOW_STOCK = 5;

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "P";
}

export function ProductPageClient() {
  const params = useParams();
  const router = useRouter();
  const productId = params?.id as string;
  const { user } = useAuth();
  const requireAccount = useRequireAccount();

  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState<ProductData | null>(null);
  const [store, setStore] = useState<StoreData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(null);
  const [selection, setSelection] = useState<Selection>({});
  const [quantity, setQuantity] = useState(1);
  const [showFullDesc, setShowFullDesc] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [compact, setCompact] = useState(false);
  // After Add to cart the page lifts to uncover the cart panel (the dish screen's reveal); the reviews drawer slides it left.
  const [push, setPush] = useState<"cart" | "reviews" | null>(null);
  const [reveal, setReveal] = useState<{ addedKey: string | null; run: number }>({ addedKey: null, run: 0 });

  const [features, setFeatures] = useState<ShoppingFeatureSettings | null>(null);
  const [reviewsFor, setReviewsFor] = useState<{ id: string; data: ProductReviewSummary | null }>({ id: "", data: null });
  const [relatedFor, setRelatedFor] = useState<{ id: string; items: RelatedProduct[] }>({ id: "", items: [] });
  const [savedFor, setSavedFor] = useState<{ id: string; saved: boolean }>({ id: "", saved: false });

  const galleryRef = useRef<HTMLDivElement>(null);
  const pdpRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const { items, totalQuantity } = useCart();

  useEffect(() => {
    let active = true;
    async function fetchProduct() {
      if (!productId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await api.getMarketplaceProduct(productId);
        if (!active) return;
        if (res && res.product) {
          setProduct(res.product);
          setStore(res.store || null);
          setPhotoIndex(0);
          setQuantity(1);
          if (res.product.variants && res.product.variants.length > 0) {
            const options: ProductOption[] = res.product.options ?? [];
            const tracked = res.product.track_inventory == null || !!res.product.track_inventory;
            if (options.length > 0) {
              const start = defaultSelection(res.product.variants, options, tracked);
              setSelection(start);
              setSelectedVariant(findVariant(res.product.variants, options, start) ?? res.product.variants[0]);
            } else {
              setSelectedVariant(res.product.variants[0]);
            }
          } else {
            setSelectedVariant(null);
          }
        } else {
          setError("Product not found");
        }
      } catch (err) {
        if (!active) return;
        setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void fetchProduct();
    return () => { active = false; };
  }, [productId]);

  useEffect(() => {
    let live = true;
    api.getSettings().then(({ settings }) => { if (live) setFeatures(resolveShoppingFeatures(settings.shoppingFeatures)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const loadReviews = useCallback(async () => {
    try { setReviewsFor({ id: productId, data: await api.getProductReviews(productId) }); } catch { setReviewsFor({ id: productId, data: null }); }
  }, [productId]);

  useEffect(() => {
    if (!product || !features?.productReviewsEnabled) return;
    let live = true;
    api.getProductReviews(product.id).then((r) => { if (live) setReviewsFor({ id: product.id, data: r }); }).catch(() => { if (live) setReviewsFor({ id: product.id, data: null }); });
    return () => { live = false; };
  }, [product, features?.productReviewsEnabled, user]);

  useEffect(() => {
    if (!product || !features?.moreFromStoreEnabled) return;
    let live = true;
    api.getMarketplaceStoreProducts(product.store_id)
      .then(({ products }) => {
        if (!live) return;
        setRelatedFor({ id: product.id, items: (products as RelatedProduct[]).filter((p) => p.id !== product.id && (!p.status || p.status === "active")).slice(0, 10) });
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [product, features?.moreFromStoreEnabled]);

  useEffect(() => {
    if (!product || !user || !features?.savedProductsEnabled) return;
    let live = true;
    api.getProductSaved(product.id).then((s) => { if (live) setSavedFor({ id: product.id, saved: s.available && s.saved }); }).catch(() => undefined);
    return () => { live = false; };
  }, [product, user, features?.savedProductsEnabled]);

  // The compact top bar takes over once the gallery has scrolled away.
  useEffect(() => {
    const onScroll = () => {
      const h = galleryRef.current?.offsetHeight ?? 400;
      const y = pdpRef.current ? pdpRef.current.scrollTop : window.scrollY;
      setCompact(y > h - 110);
    };
    onScroll();
    // The dish-style page scrolls inside itself (so the push panels can be uncovered); fall back to the window.
    const scroller: HTMLElement | Window = pdpRef.current ?? window;
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [product]);

  const feedbackState = useProductFeedback(productId);
  useEffect(() => {
    if (push !== "cart") return;
    const timeout = window.setTimeout(() => setPush((current) => (current === "cart" ? null : current)), CART_REVEAL_MS);
    return () => window.clearTimeout(timeout);
  }, [push, reveal.run]);

  const media = (() => {
    const photos = product?.images?.length ? product.images : product?.image_url ? [product.image_url] : [];
    const list: { kind: "image" | "video"; src: string }[] = photos.map((src) => ({ kind: "image" as const, src }));
    if (selectedVariant?.image_url) {
      if (list[0]) list[0] = { kind: "image", src: selectedVariant.image_url };
      else list.push({ kind: "image", src: selectedVariant.image_url });
    }
    if (product?.video_url) list.push({ kind: "video", src: product.video_url });
    return list;
  })();

  const showPhoto = (i: number) => {
    setPhotoIndex(i);
    const track = trackRef.current;
    if (track) track.scrollTo({ left: i * track.clientWidth, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const onTrackScroll = () => {
    const track = trackRef.current;
    if (!track || !track.clientWidth) return;
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== photoIndex) setPhotoIndex(i);
  };

  if (loading) {
    return (
      <div className="pdp pdp--loading" aria-busy="true">
        <div className="pdp-gallery pdp-skel" />
        <div className="pdp-sheet">
          <div className="pdp-skel pdp-skel--line" style={{ width: "40%" }} />
          <div className="pdp-skel pdp-skel--title" />
          <div className="pdp-skel pdp-skel--line" style={{ width: "30%" }} />
          <p role="status" className="pdp-fine">Loading product…</p>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="pdp pdp-empty">
        <span className="pdp-iconchip pdp-iconchip--lg" aria-hidden="true"><ShoppingBag size={28} strokeWidth={1.75} /></span>
        <h1>Product not found</h1>
        <p>{error && error !== "Product not found" ? error : "This item may have been moved or is no longer sold."}</p>
        <Link href="/stores" className="pdp-cta pdp-cta--small">Explore stores</Link>
        <button type="button" className="pdp-link" onClick={() => router.back()}>Go back</button>
      </div>
    );
  }

  const reviews = features?.productReviewsEnabled && reviewsFor.id === product.id ? reviewsFor.data : null;
  const related = features?.moreFromStoreEnabled && relatedFor.id === product.id ? relatedFor.items : [];
  const saved = !!user && savedFor.id === product.id && savedFor.saved;
  const setSaved = (next: boolean) => setSavedFor({ id: product.id, saved: next });
  const hasVariants = !!product.variants && product.variants.length > 0;
  const tracked = product.track_inventory == null || !!product.track_inventory;
  const noCombination = hasVariants && !selectedVariant;
  const activePrice = selectedVariant ? selectedVariant.price : product.price;
  const activeCompareAt = selectedVariant ? selectedVariant.compare_at_price : product.compare_at_price;
  const discountPercent = activeCompareAt && activeCompareAt > activePrice ? Math.round(((activeCompareAt - activePrice) / activeCompareAt) * 100) : null;
  // One source of truth for stock: the chosen variant when there is one, otherwise the product.
  const stockRaw = selectedVariant ? selectedVariant.inventory_quantity : product.inventory_quantity;
  const stock = !tracked || stockRaw == null ? Infinity : Math.max(0, Number(stockRaw));
  const lineId = `${product.id}:${selectedVariant?.id || "default"}`;
  const inBag = items.find((i) => i.id === lineId)?.quantity ?? 0;
  const canAdd = Number.isFinite(stock) ? Math.max(0, stock - inBag) : 99;
  const qty = Math.max(1, Math.min(quantity, canAdd || 1));
  const soldOut = !noCombination && stock <= 0;
  const allInBag = !noCombination && !soldOut && canAdd <= 0;
  const stockState: "out" | "low" | "in" = noCombination ? "in" : soldOut ? "out" : stock <= LOW_STOCK ? "low" : "in";
  const stockLabel = stockState === "out" ? "Out of stock" : stockState === "low" ? `Only ${stock} left` : "In stock";
  const area = store?.address?.split(",")[0]?.trim();
  const delivery = product.delivery;
  const deliveryCards = delivery ? [
    delivery.delivery !== false && { icon: Truck, title: "Delivery", sub: "To your door" },
    delivery.pickup !== false && { icon: Store, title: "Pickup", sub: "From the store" },
    delivery.sameDay ? { icon: Zap, title: "Same day", sub: "Order early" }
      : (delivery.readyInDays ?? 0) > 0 && { icon: Zap, title: `Ready in ${delivery.readyInDays} ${delivery.readyInDays === 1 ? "day" : "days"}`, sub: "Made for you" },
    (delivery.returnsDays ?? 0) > 0 && { icon: RotateCcw, title: `${delivery.returnsDays}-day returns`, sub: "If it is not right" },
  ].filter(Boolean) as { icon: typeof Truck; title: string; sub: string }[] : [];
  const rated = !!reviews?.available && reviews.ratingCount > 0 && reviews.averageRating != null;
  const variantLabel = selectedVariant && product.options?.length ? Object.values(selection).filter(Boolean).join(" · ") : selectedVariant?.title;

  const goBack = () => {
    if (reelArmedFor(product.id)) {
      clearReel();
      void navigateWithPush(router, "", "back", "reel");
    } else if (productArmedFor(product.id)) {
      void navigateWithPush(router, "", "back", "card");
    } else if (window.history.length > 1) router.back();
    else router.push(store?.id ? `/store/${store.id}` : "/stores");
  };

  const toggleSaved = async () => {
    if (!requireAccount({ returnTo: `/product/${product.id}` })) return;
    const next = !saved;
    setSaved(next);
    if (!features?.savedProductsEnabled) return;
    try {
      const res = await api.setProductSaved(product.id, next);
      if (res.available) setSaved(res.saved);
    } catch {
      // Saving is not live yet (or offline): keep the heart as tapped for this visit.
    }
  };

  const handleAddToCart = () => {
    if (noCombination || soldOut || allInBag) return;
    addToCart({
      productId: product.id,
      storeId: product.store_id,
      storeName: store?.name || "Marketplace Partner",
      storeSlug: store?.slug,
      title: product.title,
      variantId: selectedVariant?.id,
      variantTitle: selectedVariant?.title,
      price: activePrice,
      compareAtPrice: activeCompareAt || undefined,
      imageUrl: selectedVariant?.image_url || product.image_url || undefined,
      category: product.category_name || undefined,
      quantity: qty,
    });
    setReveal((current) => ({ addedKey: lineId, run: current.run + 1 }));
    setPush("cart");
    setQuantity(1);
  };

  const shareTarget = {
    url: `/product/${encodeURIComponent(product.id)}`,
    title: product.title,
    text: `${product.title} for ${ugx(activePrice)}${store?.name ? ` at ${store.name}` : ""} on Peebee`,
  };
  const heartLabel = saved ? `Remove ${product.title} from saved` : `Save ${product.title}`;

  const revealLines: DishRevealLine[] = items.map((row) => ({ key: row.id, name: row.title, unitPrice: row.price, quantity: row.quantity, choiceNames: row.variantTitle ? [row.variantTitle] : [] }));

  return (
    <div ref={pdpRef} className="pdp pdp--dish" data-push={push ?? undefined}>
      {/* Compact bar once the gallery has scrolled off */}
      <div className={`pdp-compact${compact ? " is-on" : ""}`} aria-hidden={!compact}>
        <button type="button" className="pdp-cbtn" onClick={goBack} aria-label="Back" tabIndex={compact ? 0 : -1}><ArrowLeft size={20} strokeWidth={1.75} /></button>
        <p className="pdp-compact__t">{product.title}</p>
        <button type="button" className={`pdp-cbtn${saved ? " is-saved" : ""}`} onClick={() => void toggleSaved()} aria-label={heartLabel} aria-pressed={saved} tabIndex={compact ? 0 : -1}><Heart size={20} strokeWidth={1.75} fill={saved ? "currentColor" : "none"} /></button>
        <button type="button" className="pdp-cbtn" onClick={() => setCartDrawerOpen(true)} aria-label={`Open bag, ${totalQuantity} items`} tabIndex={compact ? 0 : -1}>
          <ShoppingBag size={20} strokeWidth={1.75} />{totalQuantity > 0 && <span className="pdp-count">{totalQuantity}</span>}
        </button>
      </div>

      <div ref={galleryRef} className="pdp-gallery" data-product-hero="" data-reel-vt={reelArmedFor(product.id) ? "" : undefined}>
        <div ref={trackRef} className="pdp-track" onScroll={onTrackScroll} aria-roledescription="carousel" aria-label={`${product.title} photos`}>
          {media.length === 0 && (
            <div className="pdp-slide"><ProductImage src={null} alt={product.title} category={product.category_name || undefined} priority className="w-full h-full object-cover" /></div>
          )}
          {media.map((m, i) => (
            <div key={`${m.kind}-${m.src}-${i}`} className="pdp-slide" aria-roledescription="slide" aria-label={`${i + 1} of ${media.length}`}>
              {m.kind === "video"
                ? <video src={m.src} controls playsInline muted preload="metadata" />
                : <ProductImage src={m.src} alt={i === 0 ? product.title : `${product.title}, photo ${i + 1}`} category={product.category_name || undefined} priority={i === 0} className="w-full h-full object-cover" />}
            </div>
          ))}
        </div>
        <div className="pdp-scrim-top" aria-hidden="true" />
        <div className="pdp-scrim-bot" aria-hidden="true" />
        <div className="pdp-gtop buy-rise">
          <StoreLogoButton storeId={store?.id} name={store?.name} logoUrl={store?.logo_url} />
          <div className="pdp-gright">
            <ShareButton target={shareTarget} label={`Share ${product.title}`} className="menu-item-back-trigger" />
            <DishReviewsButton rating={feedbackState.feedback?.ratingCount ? feedbackState.feedback.averageRating : null} open={push === "reviews"} onClick={() => setPush((current) => (current === "reviews" ? null : "reviews"))} />
          </div>
        </div>
        {media.length > 1 && (
          <div className="pdp-dots" aria-hidden="true">
            {media.map((m, i) => <span key={`${m.src}-${i}`} className={i === photoIndex ? "is-on" : ""} />)}
          </div>
        )}
      </div>

      <div className={`pdp-sheet${productArmedFor(product.id) ? " buy-card-follow" : ""}`}>
        {media.length > 1 && (
          <div className="pdp-thumbs" data-product-gallery="">
            {media.map((m, i) => (
              <button key={`${m.src}-${i}`} type="button" onClick={() => showPhoto(i)} aria-label={m.kind === "video" ? "Play video" : `Photo ${i + 1}`} aria-pressed={i === photoIndex} className={`pdp-thumb${i === photoIndex ? " is-on" : ""}`}>
                {m.kind === "video"
                  ? <span className="pdp-thumb__play"><Play size={18} strokeWidth={1.75} fill="currentColor" /></span>
                  : <ProductImage src={m.src} alt="" className="w-full h-full object-cover" />}
              </button>
            ))}
          </div>
        )}

        <div className="pdp-meta">
          <div className="pdp-badges">
            {product.badge ? <span className="pdp-badge pdp-badge--gold">{product.badge}</span>
              : product.category_name ? <span className="pdp-badge pdp-badge--plain">{product.category_name}</span> : null}
            {discountPercent && <span className="pdp-badge pdp-badge--off">{discountPercent}% off</span>}
          </div>
          {!noCombination && <p className={`pdp-stock is-${stockState}`}><i aria-hidden="true" />{stockLabel}</p>}
        </div>

        <h1 className="pdp-title">{product.title}</h1>
        <p className="pdp-price">
          <b>{ugx(activePrice)}</b>
          {activeCompareAt && activeCompareAt > activePrice ? <s><span className="sr-only">Was </span>{ugx(activeCompareAt)}</s> : null}
        </p>
        <div className="pdp-qty">
          <span className="pdp-qty__l">Quantity</span>
          <div className="pdp-step" role="group" aria-label="Quantity">
            <button type="button" onClick={() => setQuantity(Math.max(1, qty - 1))} disabled={qty <= 1 || soldOut || noCombination} aria-label="Decrease quantity"><Minus size={20} strokeWidth={2} /></button>
            <span className="pdp-step__n" aria-live="polite">{qty}</span>
            <button type="button" onClick={() => setQuantity(Math.min(canAdd, qty + 1))} disabled={qty >= canAdd || soldOut || noCombination} aria-label="Increase quantity"><Plus size={20} strokeWidth={2} /></button>
          </div>
        </div>

        {rated && (
          <a href="#reviews" className="pdp-rating">
            <Star size={18} strokeWidth={1.75} fill="currentColor" className="pdp-star" aria-hidden="true" />
            <b>{reviews!.averageRating!.toFixed(1)}</b>
            <span>({reviews!.ratingCount} {reviews!.ratingCount === 1 ? "review" : "reviews"})</span>
          </a>
        )}

        {store && (
          <Link href={`/store/${store.id}`} className="pdp-card pdp-store">
            {store.logo_url
              ? <span className="pdp-avatar pdp-avatar--img"><ProductImage src={store.logo_url} alt="" className="w-full h-full object-cover" /></span>
              : <span className="pdp-avatar" aria-hidden="true">{initials(store.name)}</span>}
            <span className="pdp-store__t">
              <strong>{store.name}</strong>
              <small>
                {area && <span>{area}</span>}
                {area && store.is_open != null && <span aria-hidden="true">·</span>}
                {store.is_open != null && (store.is_open ? <em>Open now</em> : <span>Closed</span>)}
              </small>
            </span>
            <ChevronRight size={20} strokeWidth={1.75} className="pdp-chev" aria-hidden="true" />
          </Link>
        )}

        {hasVariants && (product.options?.length ?? 0) > 0 && (
          <section className="pdp-sec pdp-opts" aria-label="Options">
            <OptionPicker
              options={product.options!}
              variants={product.variants!}
              selection={selection}
              tracked={tracked}
              idPrefix="pdp"
              onSelect={(key, value) => {
                const next = selectValue(product.variants!, product.options!, selection, key, value);
                setSelection(next);
                setSelectedVariant(findVariant(product.variants!, product.options!, next));
                setQuantity(1);
              }}
            />
            {noCombination && <p className="pdp-note-warn" role="status">That combination is not available. Pick another option.</p>}
          </section>
        )}
        {hasVariants && !(product.options?.length) && (
          <section className="pdp-sec pdp-opts" aria-labelledby="pdp-variant-l">
            <p id="pdp-variant-l" className="buy-opt__label">Option<b>{selectedVariant?.title}</b></p>
            <div role="radiogroup" aria-labelledby="pdp-variant-l" className="buy-opt__row">
              {product.variants!.map((v) => {
                const on = selectedVariant?.id === v.id;
                const off = tracked && v.inventory_quantity != null && v.inventory_quantity <= 0;
                return (
                  <button key={v.id} type="button" role="radio" aria-checked={on} aria-label={`${v.title}${off ? ", out of stock" : ""}`} className={`buy-chip${on ? " is-on" : ""}${off ? " is-off" : ""}`} onClick={() => { setSelectedVariant(v); setQuantity(1); }}>
                    {v.title}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {product.description && (
          <section className="pdp-sec" aria-labelledby="pdp-about-h">
            <div className="pdp-sec-h"><h2 id="pdp-about-h">About this item</h2></div>
            <p className={`pdp-desc${showFullDesc ? "" : " is-clamped"}`}>{product.description}</p>
            {product.description.length > 140 && (
              <button type="button" className="pdp-more" aria-expanded={showFullDesc} onClick={() => setShowFullDesc(!showFullDesc)}>{showFullDesc ? "Show less" : "Read more"}</button>
            )}
          </section>
        )}

        {deliveryCards.length > 0 && (
          <section className="pdp-sec" aria-labelledby="pdp-del-h" data-product-delivery="">
            <div className="pdp-sec-h"><h2 id="pdp-del-h">Delivery &amp; returns</h2></div>
            <div className="pdp-grid2">
              {deliveryCards.map(({ icon: Icon, title, sub }) => (
                <div key={title} className="pdp-card pdp-svc">
                  <span className="pdp-iconchip" aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></span>
                  <span><strong>{title}</strong><small>{sub}</small></span>
                </div>
              ))}
            </div>
          </section>
        )}

        {features?.productReviewsEnabled && <ProductReviews key={`${reviews?.myReview?.id ?? "new"}-${reviews?.eligibleOrderId ?? ""}`} productId={product.id} summary={reviews} onSaved={loadReviews} />}

        {related.length > 0 && store && (
          <section className="pdp-sec" aria-labelledby="pdp-more-h">
            <div className="pdp-sec-h">
              <h2 id="pdp-more-h">More from this store</h2>
              <Link href={`/store/${store.id}`} className="pdp-sec-link">See all<ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" /></Link>
            </div>
            <div className="pdp-rail">
              {related.map((p) => (
                <Link key={p.id} href={`/product/${encodeURIComponent(p.id)}`} className="pdp-card pdp-tile">
                  <span className="pdp-tile__ph"><ProductImage src={p.image_url} alt="" className="w-full h-full object-cover" /></span>
                  <strong>{p.title}</strong>
                  <span>{ugx(Number(p.price) || 0)}</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="pdp-dishbar">
        <div className="customer-nav-shell flex w-full items-stretch">
          <div className="customer-nav-anchor"><button type="button" aria-label="Back" onClick={goBack} className="customer-nav-anchor-button"><ChevronLeft aria-hidden /></button></div>
          {totalQuantity > 0 && <DishNavCartButton count={totalQuantity} onClick={() => { setPush(null); setCartDrawerOpen(true); }} />}
          <NavAction action={noCombination
            ? { label: "Pick another option", detail: "This combination is not available", disabled: true, onClick: () => {} }
            : soldOut
              ? { label: "Out of stock", detail: "Check back soon", disabled: true, onClick: () => {} }
              : allInBag
                ? { label: `All ${stock} in your bag`, detail: "View bag", tone: "cart", onClick: () => setCartDrawerOpen(true) }
                : { label: "Add to cart", detail: ugx(activePrice * qty), onClick: handleAddToCart }} />
        </div>
      </div>
      {push && <button type="button" className="dish-push-catch" aria-label={push === "cart" ? "Back to the product" : "Close reviews"} onClick={() => setPush(null)} />}

      <CartDrawer isOpen={cartDrawerOpen} onClose={() => setCartDrawerOpen(false)} />
      <DishCartReveal run={reveal.run} open={push === "cart"} lines={revealLines} addedKey={reveal.addedKey} renderPhoto={(line) => {
        const full = items.find((row) => row.id === line.key);
        return <ProductImage src={full?.imageUrl ?? null} alt="" className="h-full w-full object-cover" />;
      }} />
      <DishReviewsDrawer open={push === "reviews"} itemName={product.title} state={feedbackState} reactions={false} noun="item" onClose={() => setPush(null)} />

    </div>
  );
}
