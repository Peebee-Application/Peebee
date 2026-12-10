"use client";
import { customerScrollTop } from "../../lib/customer-scroll";

import { DEFAULT_PRODUCT_VARIATIONS, resolveProductVariations, type OrderRow, type ProductOption, type ProductVariationSettings } from "@peebee/shared";
import {
  ArrowLeftRight, Camera, Check, ChevronRight, Flame, Loader2, Mic, Play, Plus, ShieldCheck, Store,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, getStoredToken } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import {
  BUY_DEALS_HREF, BUY_NEARBY_HREF, BUY_SPOTLIGHT_PULL_MAX, buyCategoryNames, buyFeaturedSpots,
  buyHeroSlidesFromCatalog, cleanVoiceSearchQuery, extractImageFilenameQuery, filterAndSortBuyProducts,
  shoppingStageLabel, spotlightPullDecision,
} from "../../lib/buy-home";
import { addToCart, useCart, useEarlierCarts, type CartItem } from "../../lib/cart";
import { CartDrawer } from "../CartDrawer";
import { CartPushProvider, useCartPushReveal } from "../cart-push/CartPushReveal";
import { FilterSearchBar } from "../FilterSearchBar";
import { VoiceSearchWave } from "../VoiceSearchWave";
import { Crossfade, PushLink, SnapDots, useBuyHomeChrome, useFadeImages, useHeroAutoplay, useSnapTrack, useStickyExpand } from "./motion";
import { formatDistanceKm, haversineKm, useCustomerLocation } from "../../lib/location";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { productPricing, type MarketVariant } from "../../lib/product-pricing";
import { addSpotlightItemToCart } from "../../lib/spotlight-cart";
import { useVoiceNoteMaxSeconds } from "../../lib/useVoiceNoteMaxSeconds";
import { ShoppingExtras } from "../shopping/ShoppingExtras";
import { ProductFlipCard } from "./ProductFlipCard";
import { FeaturedProductSlider } from "../marketplace/FeaturedProductSlider";
import { MarketProductCard } from "../marketplace/MarketplaceUI";
import { ProductCardTitle } from "../marketplace/ProductCardTitle";

type MStore = {
  id: string; name: string; slug?: string; category?: string; logo_url?: string | null; banner_url?: string | null;
  lat?: number | null; lng?: number | null; distance_km?: number | null; is_open?: number | boolean; is_live?: number | boolean;
  live_channel_title?: string | null; live_viewer_count?: number; min_order_amount?: number | null; delivery_enabled?: number | boolean; pickup_enabled?: number | boolean;
};
type MProduct = {
  description?: string | null;
  id: string; store_id: string; store_name?: string; store_slug?: string; store_category?: string; title: string; price: number;
  compare_at_price?: number | null; image_url?: string | null; inventory_quantity?: number | null; variants?: MarketVariant[] | null;
  options?: ProductOption[] | null;
  category_name?: string | null; badge?: string | null;
};
type Spot = {
  id: string; store_id: string; store_name: string; store_slug?: string; store_logo?: string; store_category?: string;
  type: "live" | "video" | "image" | "carousel"; poster_url?: string; title: string; viewer_count?: number; likes_count?: number;
  product?: { id: string; title: string; price: number; compare_at_price?: number | null; image_url?: string | null } | null;
};

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;
const truthy = (v: unknown) => v === true || v === 1 || v === "1";
/** Only same-origin images: the demo feed's remote images may not load (offline, practice, data saver). */
const localImg = (...urls: Array<string | null | undefined>) => urls.find((u) => !!u && u.startsWith("/")) ?? urls.find((u) => !!u) ?? null;

type SpeechRecognitionResultItem = {
  isFinal?: boolean;
  length: number;
  [index: number]: { transcript: string } | undefined;
};
type SpeechRecognitionInstance = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<SpeechRecognitionResultItem> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  start(): void;
  stop(): void;
  abort?: () => void;
};
type SpeechCtor = new () => SpeechRecognitionInstance;

const PREFERRED_AUDIO_MIMES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return PREFERRED_AUDIO_MIMES.find((mime) => {
    try { return MediaRecorder.isTypeSupported(mime); } catch { return false; }
  });
}

async function compressSearchImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
      return blob ?? file;
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

/** Pull down from the top of Buy home to open Spotlight. Released early, it springs back.
 * The Spotlight button on this page is the non-gesture path. */
function useSpotlightPull(blocked: boolean) {
  const rootRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const router = useRouter();

  useEffect(() => {
    document.documentElement.classList.add("buy-pull-page");
    return () => document.documentElement.classList.remove("buy-pull-page");
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let startY = 0;
    let startX = 0;
    let armed = false;
    let dragging = false;
    let pulled = 0;

    const atTop = () => customerScrollTop() <= 0 && !blocked && !document.documentElement.classList.contains("customer-drawer-expanded");
    const say = (text: string) => {
      const node = statusRef.current;
      if (node && node.textContent !== text) node.textContent = text;
    };
    const paint = (px: number) => {
      pulled = px;
      el.style.setProperty("--buy-pull", `${px}px`);
      const ready = spotlightPullDecision(px) === "commit";
      el.toggleAttribute("data-pull-ready", ready);
      say(ready ? "Release to open Stream" : "");
    };
    const springBack = () => {
      el.classList.remove("is-pulling");
      const go = () => paint(0);
      if (reduce.matches) go();
      else requestAnimationFrame(go);
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-buy-no-pull]")) { armed = false; return; }
      if (!atTop()) { armed = false; return; }
      startY = e.touches[0]!.clientY;
      startX = e.touches[0]!.clientX;
      armed = true;
      dragging = false;
    };
    const onMove = (e: TouchEvent) => {
      if (!armed || e.touches.length !== 1) return;
      const dy = e.touches[0]!.clientY - startY;
      const dx = e.touches[0]!.clientX - startX;
      if (!dragging) {
        if (dy < 12) {
          if (dy < -6 || Math.abs(dx) > Math.abs(dy) + 4) armed = false;
          return;
        }
        if (!atTop()) { armed = false; return; }
        dragging = true;
        el.classList.add("is-pulling");
      }
      if (!atTop()) { armed = false; dragging = false; springBack(); return; }
      if (e.cancelable) e.preventDefault();
      paint(Math.max(0, Math.min(BUY_SPOTLIGHT_PULL_MAX, (dy - 12) * 0.7)));
    };
    const onEnd = () => {
      if (!armed && !dragging) return;
      const commit = dragging && spotlightPullDecision(pulled) === "commit";
      armed = false;
      dragging = false;
      if (commit) {
        el.classList.remove("is-pulling");
        paint(reduce.matches ? 0 : BUY_SPOTLIGHT_PULL_MAX);
        say("");
        router.push("/spotlight");
        return;
      }
      springBack();
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      el.classList.remove("is-pulling");
      el.style.removeProperty("--buy-pull");
      el.removeAttribute("data-pull-ready");
    };
  }, [router, blocked]);

  return { rootRef, statusRef };
}

export function BuyHome() {
  const { lat, lng } = useCustomerLocation();
  const { user } = useAuth();
  const maxVoiceSeconds = useVoiceNoteMaxSeconds();
  const cart = useCart();
  const cartPush = useCartPushReveal();
  const { carts: earlier } = useEarlierCarts();

  // ---- data -------------------------------------------------------------
  const [stores, setStores] = useState<MStore[]>([]);
  const [products, setProducts] = useState<MProduct[]>([]);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [active, setActive] = useState<OrderRow | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [productLoadKey, setProductLoadKey] = useState("");
  const [variationSettings, setVariationSettings] = useState<ProductVariationSettings>(DEFAULT_PRODUCT_VARIATIONS);
  const [category, setCategory] = useState("All");

  useEffect(() => {
    let cancelled = false;
    const requestKey = `${lat ?? ""}:${lng ?? ""}`;
    (async () => {
      // Every call is optional: any of them can fail (e.g. the marketplace tables missing) and the page still renders.
      const [g, s, live, spot, act, settings] = await Promise.all([
        api.getMarketplaceStores("groceries", lat, lng).catch(() => ({ stores: [] as MStore[] })),
        api.getMarketplaceStores("stores", lat, lng).catch(() => ({ stores: [] as MStore[] })),
        api.getMarketplaceLiveChannels().catch(() => ({ liveChannels: [] as MStore[] })),
        api.getMarketplaceSpotlight().catch(() => ({ spotlight: [] as Spot[] })),
        api.getActiveOrder().catch(() => null),
        api.getSettings().catch(() => null),
      ]);
      if (cancelled) return;
      const liveIds = new Set((live.liveChannels ?? []).map((c: MStore) => c.id));
      const seen = new Set<string>();
      let all: MStore[] = [...(g.stores ?? []), ...(s.stores ?? [])]
        .filter((x: MStore) => x?.id && x.category !== "pharmacy" && !seen.has(x.id) && !!seen.add(x.id))
        .map((x: MStore) => {
          let d = x.distance_km ?? null;
          if (d == null && lat != null && lng != null && x.lat != null && x.lng != null) d = Math.round(haversineKm(lat, lng, Number(x.lat), Number(x.lng)) * 10) / 10;
          return { ...x, distance_km: d, is_live: truthy(x.is_live) || liveIds.has(x.id) };
        });
      all = all.sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9));
      setStores(all);
      setSpots(Array.isArray(spot.spotlight) ? spot.spotlight : []);
      if (act?.activeOrder && act.activeOrder.type === "shopping" && !act.activeOrder.restaurant_id) setActive(act.activeOrder);
      if (settings?.settings?.productVariations) setVariationSettings(resolveProductVariations(settings.settings.productVariations));
      setLoaded(true);
      // Load nearby shop catalogs so typing, voice, image search, and category tabs return rich product cards.
      try {
        const lists = await Promise.all(
          all.slice(0, 12).map((st) =>
            api.getMarketplaceStoreProducts(st.id)
              .then((r) => (r.products ?? []).map((p: MProduct) => ({ ...p, store_id: st.id, store_name: st.name, store_slug: st.slug, store_category: st.category, price: Number(p.price) || 0 })))
              .catch(() => [] as MProduct[]),
          ),
        );
        if (!cancelled) setProducts(lists.flat());
      } finally {
        if (!cancelled) setProductLoadKey(requestKey);
      }
    })();
    return () => { cancelled = true; };
  }, [lat, lng]);

  // ---- multimodal product search (text, voice wave + auto-transcode, image) ----
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [voiceState, setVoiceState] = useState<"idle" | "listening" | "processing">("idle");
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [interimText, setInterimText] = useState("");
  const [searchHint, setSearchHint] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const voiceCancelledRef = useRef(false);
  const voiceStopRef = useRef<(() => void) | null>(null);
  const voiceCleanupRef = useRef<(() => void) | null>(null);
  const imagePreviewRef = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchBarRef = useRef<HTMLElement>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const { rootRef, statusRef } = useSpotlightPull(bagOpen);
  useBuyHomeChrome();
  useFadeImages(rootRef);
  useStickyExpand(searchBarRef, 70);

  const clearImagePreview = useCallback(() => {
    if (imagePreviewRef.current) {
      URL.revokeObjectURL(imagePreviewRef.current);
      imagePreviewRef.current = null;
    }
    setImagePreviewUrl(null);
  }, []);

  const teardownVoiceResources = useCallback(() => {
    const cleanup = voiceCleanupRef.current;
    voiceCleanupRef.current = null;
    cleanup?.();
    voiceStopRef.current = null;
    setVoiceAnalyser(null);
  }, []);

  useEffect(() => {
    return () => {
      voiceCancelledRef.current = true;
      voiceStopRef.current?.();
      teardownVoiceResources();
      if (imagePreviewRef.current) {
        URL.revokeObjectURL(imagePreviewRef.current);
        imagePreviewRef.current = null;
      }
    };
  }, [teardownVoiceResources]);

  const stopVoiceSearch = useCallback(() => {
    voiceCancelledRef.current = false;
    voiceStopRef.current?.();
  }, []);

  const cancelVoiceSearch = useCallback(() => {
    voiceCancelledRef.current = true;
    voiceStopRef.current?.();
    teardownVoiceResources();
    setVoiceState("idle");
    setVoiceStatus(null);
    setInterimText("");
    setVoiceSeconds(0);
  }, [teardownVoiceResources]);

  async function startVoiceSearch() {
    if (voiceState === "listening") {
      stopVoiceSearch();
      return;
    }
    if (voiceState === "processing") return;

    setSearchOpen(true);
    setSearchHint(null);
    setVoiceStatus(null);
    setInterimText("");
    clearImagePreview();
    voiceCancelledRef.current = false;

    const hasAuth = Boolean(user) || Boolean(getStoredToken());
    const canRecord = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
    const w = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const SpeechCtorImpl = w.SpeechRecognition ?? w.webkitSpeechRecognition;

    // Signed-in users (or browsers without SpeechRecognition) record with Web Audio AnalyserNode + Whisper transcription.
    if (canRecord && (hasAuth || !SpeechCtorImpl)) {
      const AudioCtx = w.AudioContext ?? w.webkitAudioContext;
      let audioCtx: AudioContext | null = null;
      if (AudioCtx) {
        try {
          audioCtx = new AudioCtx();
          void audioCtx.resume().catch(() => {});
        } catch {
          audioCtx = null;
        }
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (voiceCancelledRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          void audioCtx?.close().catch(() => {});
          return;
        }

        let analyser: AnalyserNode | null = null;
        if (audioCtx) {
          try {
            const source = audioCtx.createMediaStreamSource(stream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.65;
            source.connect(analyser);
          } catch {
            analyser = null;
          }
        }

        const mimeType = pickSupportedAudioMime();
        const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        const chunks: Blob[] = [];
        mr.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        let elapsed = 0;
        setVoiceSeconds(0);
        setVoiceAnalyser(analyser);
        setVoiceState("listening");

        const clockId = window.setInterval(() => {
          elapsed += 1;
          setVoiceSeconds(elapsed);
          if (elapsed >= maxVoiceSeconds) {
            voiceStopRef.current?.();
          }
        }, 1000);

        // Auto-stop shortly after the user finishes speaking so recording flows straight into search.
        let speechTicks = 0;
        let quietTicks = 0;
        const timeBuf = analyser ? new Uint8Array(analyser.fftSize) : null;
        const silenceId = analyser && timeBuf
          ? window.setInterval(() => {
              analyser.getByteTimeDomainData(timeBuf);
              let sum = 0;
              for (let i = 0; i < timeBuf.length; i++) {
                const v = (timeBuf[i]! - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / timeBuf.length);
              if (rms > 0.045) {
                speechTicks += 1;
                quietTicks = 0;
              } else if (speechTicks >= 2 && rms < 0.022) {
                quietTicks += 1;
                if (quietTicks >= 14) {
                  voiceStopRef.current?.();
                }
              }
            }, 120)
          : null;

        voiceCleanupRef.current = () => {
          window.clearInterval(clockId);
          if (silenceId !== null) window.clearInterval(silenceId);
          stream.getTracks().forEach((t) => t.stop());
          void audioCtx?.close().catch(() => {});
        };

        mr.onstop = async () => {
          teardownVoiceResources();
          if (voiceCancelledRef.current) {
            setVoiceState("idle");
            return;
          }
          if (!hasAuth) {
            setVoiceState("idle");
            setSearchHint("Sign in to transcribe voice search in this browser, or type to search.");
            return;
          }
          const blob = new Blob(chunks, { type: mr.mimeType || mimeType || "audio/webm" });
          if (blob.size === 0) {
            setVoiceState("idle");
            setSearchHint("Didn't catch that. Tap the mic to try again.");
            return;
          }
          setVoiceState("processing");
          setVoiceStatus("Transcribing…");
          try {
            const res = await api.transcribeVoiceNote(blob, { extractItems: false });
            if (voiceCancelledRef.current) return;
            const cleaned = cleanVoiceSearchQuery(res.transcript ?? "");
            if (cleaned) {
              setQuery(cleaned);
              setSearchOpen(true);
              setSearchHint(null);
            } else {
              setSearchHint("Didn't catch that. Tap the mic to try again.");
            }
          } catch {
            if (!voiceCancelledRef.current) {
              setSearchHint("Couldn't transcribe that recording. Try again or type to search.");
            }
          } finally {
            setVoiceState("idle");
            setVoiceStatus(null);
            setVoiceSeconds(0);
          }
        };

        voiceStopRef.current = () => {
          if (mr.state !== "inactive") {
            try { mr.stop(); } catch { /* already stopped */ }
          }
        };
        mr.start(250);
        return;
      } catch {
        void audioCtx?.close().catch(() => {});
        teardownVoiceResources();
        // If getUserMedia was denied or unavailable, fall through to SpeechRecognition if present, else inform user.
        if (!SpeechCtorImpl) {
          setVoiceState("idle");
          setSearchHint("Allow microphone access to search by voice, or type to search.");
          return;
        }
      }
    }

    // Guest path (or fallback when MediaRecorder isn't available): browser SpeechRecognition with live wave bars.
    if (SpeechCtorImpl) {
      try {
        const rec = new SpeechCtorImpl();
        rec.lang = navigator.language || "en-US";
        rec.interimResults = true;
        rec.continuous = false;

        let captured = "";
        let elapsed = 0;
        let errored = false;
        setVoiceSeconds(0);
        setVoiceAnalyser(null);
        setVoiceState("listening");

        const clockId = window.setInterval(() => {
          elapsed += 1;
          setVoiceSeconds(elapsed);
          if (elapsed >= maxVoiceSeconds) {
            voiceStopRef.current?.();
          }
        }, 1000);

        voiceCleanupRef.current = () => {
          window.clearInterval(clockId);
        };

        rec.onresult = (e) => {
          const parts: string[] = [];
          for (let i = 0; i < e.results.length; i++) {
            const alt = e.results[i]?.[0]?.transcript;
            if (alt) parts.push(alt);
          }
          captured = parts.join(" ").trim();
          setInterimText(captured);
        };

        rec.onerror = (e) => {
          errored = true;
          teardownVoiceResources();
          setVoiceState("idle");
          setInterimText("");
          setVoiceSeconds(0);
          if (voiceCancelledRef.current || e?.error === "aborted") return;
          if (e?.error === "not-allowed" || e?.error === "service-not-allowed") {
            setSearchHint("Allow microphone access to search by voice.");
          } else {
            setSearchHint("Couldn't hear that. Tap the mic to try again or type to search.");
          }
        };

        rec.onend = () => {
          teardownVoiceResources();
          setVoiceState("idle");
          setInterimText("");
          setVoiceSeconds(0);
          if (voiceCancelledRef.current || errored) return;
          const cleaned = cleanVoiceSearchQuery(captured);
          if (cleaned) {
            setQuery(cleaned);
            setSearchOpen(true);
            setSearchHint(null);
          } else {
            setSearchHint("Didn't catch that. Tap the mic to try again.");
          }
        };

        voiceStopRef.current = () => {
          try {
            if (voiceCancelledRef.current && rec.abort) rec.abort();
            else rec.stop();
          } catch {
            /* ignore stop race */
          }
        };

        rec.start();
        return;
      } catch {
        teardownVoiceResources();
        setVoiceState("idle");
      }
    }

    setSearchHint("Voice search isn't available in this browser. Type to search.");
  }

  async function handleImageSearch(file: File | undefined) {
    if (!file) return;
    if (voiceState === "listening") cancelVoiceSearch();

    setSearchOpen(true);
    setSearchHint(null);
    clearImagePreview();

    const preview = URL.createObjectURL(file);
    imagePreviewRef.current = preview;
    setImagePreviewUrl(preview);

    const hasAuth = Boolean(user) || Boolean(getStoredToken());
    const fallbackNameQuery = extractImageFilenameQuery(file.name);

    if (!hasAuth) {
      if (fallbackNameQuery) {
        setQuery(fallbackNameQuery);
        setSearchHint(null);
      } else {
        setSearchHint("Sign in to search by photo, or type a product name.");
      }
      return;
    }

    voiceCancelledRef.current = false;
    setVoiceState("processing");
    setVoiceStatus("Identifying image…");
    try {
      const compressed = await compressSearchImage(file);
      const res = await api.describeSearchImage(compressed);
      if (voiceCancelledRef.current) return;
      const next = cleanVoiceSearchQuery(res.query ?? "");
      if (next) {
        setQuery(next);
        setSearchHint(null);
      } else if (fallbackNameQuery) {
        setQuery(fallbackNameQuery);
        setSearchHint(null);
      } else {
        setSearchHint("Couldn't identify a product in that photo. Type a keyword to search.");
      }
    } catch {
      if (voiceCancelledRef.current) return;
      if (fallbackNameQuery) {
        setQuery(fallbackNameQuery);
        setSearchHint(null);
      } else {
        setSearchHint("Couldn't identify that photo. Type a product name to search.");
      }
    } finally {
      setVoiceState("idle");
      setVoiceStatus(null);
    }
  }

  function handleQueryChange(next: string) {
    setQuery(next);
    if (searchHint) setSearchHint(null);
    if (next === "" && imagePreviewUrl) clearImagePreview();
  }

  function clearSearch() {
    setQuery("");
    setSearchHint(null);
    clearImagePreview();
    setSearchOpen(false);
  }

  // ---- derived sections ----------------------------------------------------
  /** A same-origin picture for a Spotlight item: its product, another product from that shop, or the shop logo. */
  const spotImg = (sp: Spot) => {
    const product = sp.product;
    const own = product ? products.find((p) => p.id === product.id)?.image_url : undefined;
    const key = product?.title.toLowerCase().replace(/\(.*\)/, "").split(/\s+/).filter((w) => w.length > 3).slice(-1)[0]?.replace(/s$/, "");
    const byTitle = key ? products.find((p) => p.image_url?.startsWith("/") && p.title.toLowerCase().includes(key))?.image_url : null;
    const sameStore = products.find((p) => p.store_id === sp.store_id && p.image_url?.startsWith("/"))?.image_url;
    const store = stores.find((x) => x.id === sp.store_id);
    return own || product?.image_url || localImg(byTitle, sp.poster_url, sameStore, store?.banner_url, store?.logo_url, sp.store_logo);
  };
  const slides = useMemo(() => {
    const featured = buyFeaturedSpots(spots);
    return featured.length > 0 ? featured : buyHeroSlidesFromCatalog(stores, products);
  }, [spots, stores, products]);
  const reels = useMemo(() => {
    const lead = spots.find((s) => s.type === "live");
    return spots.filter((s) => s !== lead).slice(0, 8);
  }, [spots]);
  const rings = useMemo(() => {
    const list = stores.map((s) => ({ id: s.id, name: s.name, logo: s.logo_url, live: truthy(s.is_live), viewers: s.live_viewer_count, href: `/store/${s.id}` }));
    if (!list.length) {
      const seen = new Set<string>();
      for (const s of spots) if (!seen.has(s.store_id)) { seen.add(s.store_id); list.push({ id: s.store_id, name: s.store_name, logo: s.store_logo ?? null, live: s.type === "live", viewers: s.viewer_count, href: `/store/${s.store_id}` }); }
    }
    return list.sort((a, b) => Number(b.live) - Number(a.live)).slice(0, 10);
  }, [stores, spots]);

  const categories = useMemo(() => buyCategoryNames(products), [products]);
  const activeCategory = category !== "All" && categories.includes(category) ? category : "All";
  const catNames = ["All", ...categories];

  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length > 0;
  const isCategoryFiltered = activeCategory !== "All";
  const discountOf = useCallback((p: MProduct) => productPricing(p).discount, []);

  const filteredProducts = useMemo(
    () => filterAndSortBuyProducts(products, activeCategory, trimmedQuery, discountOf).map((p) => ({ p, pr: productPricing(p) })),
    [products, activeCategory, trimmedQuery, discountOf],
  );
  const allCategoryMatches = useMemo(
    () => (isSearching && isCategoryFiltered ? filterAndSortBuyProducts(products, "All", trimmedQuery, discountOf) : []),
    [isSearching, isCategoryFiltered, products, trimmedQuery, discountOf],
  );
  const deals = useMemo(() => filteredProducts.slice(0, 4), [filteredProducts]);

  const buyAgain = useMemo(() => {
    const seen = new Set<string>();
    const out: CartItem[] = [];
    for (const c of [...earlier].sort((a, b) => b.savedAt - a.savedAt)) for (const it of c.items) {
      if (seen.has(it.productId)) continue;
      seen.add(it.productId); out.push(it);
    }
    return out.slice(0, 8);
  }, [earlier]);
  const shopCount = new Set(cart.items.filter((i) => i.selected).map((i) => i.storeId)).size;

  // ---- nav ------------------------------------------------------------------
  const navAction = cart.totalQuantity > 0
    ? {
        tone: "cart" as const, label: "View cart", detail: ugx(cart.total),
        sublabel: `${cart.selectedCount} item${cart.selectedCount === 1 ? "" : "s"}${shopCount > 1 ? ` · ${shopCount} shops` : ""}`,
        onClick: () => setBagOpen(true),
      }
    : null;
  useRegisterNavPrimaryAction(navAction);

  const productsLoaded = productLoadKey === `${lat ?? ""}:${lng ?? ""}`;
  const nothingLoaded = loaded && productsLoaded && !stores.length && !spots.length;
  const dealTitle = deals.some((d) => d.pr.discount > 0) ? "Deals today" : "Popular deals";
  const previewSpots = spots.slice(0, 3);
  const featuredInset = (
    <FeaturedProductSlider
      items={deals}
      itemKey={({ p }) => p.id}
      renderItem={({ p, pr }) => <DealCard p={p} pr={pr} settings={variationSettings} featured />}
    />
  );


  return (
    <CartPushProvider lines={cart.items.map((row) => ({ key: row.id, name: row.title, unitPrice: row.price, quantity: row.quantity, choiceNames: row.variantTitle ? [row.variantTitle] : [], imageUrl: row.imageUrl }))}>
    <div ref={rootRef} className="buy-home customer-nav-content-clearance mx-auto max-w-lg">
      <p ref={statusRef} className="sr-only" role="status" />
      <h1 className="page-title sr-only">Buy</h1>
      <div className="buy-pull" aria-hidden="true">
        <div className="buy-pull__card">
          <p className="buy-pull__top"><Flame className="h-4 w-4" aria-hidden />Stream</p>
          <p className="buy-pull__label"><span className="is-rest">Pull down to open the feed</span><span className="is-ready">Release to open Stream</span></p>
          {previewSpots.length > 0 && (
            <div className="buy-pull__clips">
              {previewSpots.map((sp) => {
                const img = spotImg(sp);
                return <span key={sp.id} className="buy-pull__clip">{img ? <img src={img} alt="" /> : <Store className="h-5 w-5" aria-hidden />}</span>;
              })}
            </div>
          )}
        </div>
      </div>

      {!loaded && <div className="buy-skel" aria-hidden="true"><i /><i /></div>}
      {slides.length > 0 ? (
        <HeroCarousel key={slides.map((s) => s.id).join("|")} slides={slides} imageFor={spotImg} onAdd={(sp) => (sp.product ? addSpotlightItemToCart({ ...sp, product: sp.product }, (id) => api.getMarketplaceProduct(id)) : Promise.resolve())} />
      ) : loaded ? (
        <section className="buy-hero buy-hero--empty" aria-label="Featured from nearby shops">
          <Store className="h-6 w-6 buy-gold" aria-hidden />
          <p>Nothing featured right now</p>
          <span>Nearby shops will show here when they have something on offer.</span>
        </section>
      ) : null}

      <section
        ref={searchBarRef}
        className="buy-composer is-sticky"
        data-sticky-top-bar=""
        aria-label="Categories and product search"
      >
        <FilterSearchBar
          tabs={catNames.map((name) => ({ id: name, label: name }))}
          activeId={activeCategory}
          onSelect={setCategory}
          query={query}
          onQueryChange={handleQueryChange}
          inputId="buy-search"
          placeholder="Search products or shops…"
          ariaLabel="Categories"
          searchAriaLabel="Search products"
          open={searchOpen}
          onOpenChange={setSearchOpen}
          keepOpenWhen={voiceState !== "idle" || !!imagePreviewUrl || !!searchHint}
          containerRef={searchBarRef}
          onImagePaste={(file) => void handleImageSearch(file)}
          leadingPreview={
            imagePreviewUrl ? (
              <span className="filter-search-thumb">
                <img src={imagePreviewUrl} alt="Searched product" />
              </span>
            ) : undefined
          }
          activeOverlay={
            voiceState !== "idle" ? (
              <VoiceSearchWave
                mode={voiceState}
                analyser={voiceAnalyser}
                seconds={voiceSeconds}
                interimText={interimText}
                statusText={voiceStatus ?? undefined}
                onStop={stopVoiceSearch}
                onCancel={cancelVoiceSearch}
              />
            ) : undefined
          }
          trailingActions={
            <>
              <button
                type="button"
                className="filter-search-action"
                aria-label="Search by image"
                onClick={() => { setSearchOpen(true); fileRef.current?.click(); }}
              >
                <Camera className="h-[19px] w-[19px]" aria-hidden />
              </button>
              <button
                type="button"
                className="filter-search-action"
                aria-label="Search by voice"
                onClick={() => void startVoiceSearch()}
              >
                <Mic className="h-[19px] w-[19px]" aria-hidden />
              </button>
            </>
          }
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handleImageSearch(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {searchHint && (
          <p className="buy-search-hint" role="status">{searchHint}</p>
        )}
      </section>

      {isSearching ? (
        <section aria-label="Search results">
          <div className="buy-section">
            <h2>
              {!productsLoaded
                ? "Searching…"
                : `${filteredProducts.length} result${filteredProducts.length === 1 ? "" : "s"}`}
            </h2>
            <button type="button" className="buy-section__action" onClick={clearSearch}>Clear</button>
          </div>
          {!productsLoaded && stores.length > 0 ? (
            <div className="buy-skel buy-skel--row" aria-hidden="true"><i /><i /></div>
          ) : filteredProducts.length === 0 ? (
            <div className="buy-note">
              <p>No products matching &ldquo;{trimmedQuery}&rdquo;{isCategoryFiltered ? ` in ${activeCategory}` : ""}.</p>
              {allCategoryMatches.length > 0 && (
                <button
                  type="button"
                  className="buy-note__btn"
                  onClick={() => setCategory("All")}
                >
                  Search all categories ({allCategoryMatches.length})
                </button>
              )}
            </div>
          ) : (
            <Crossfade id={`${activeCategory}:${trimmedQuery.toLowerCase()}`}>
              {featuredInset}
              <div className="buy-deals">
                {filteredProducts.map(({ p, pr }) => (
                  <DealCard key={p.id} p={p} pr={pr} settings={variationSettings} />
                ))}
              </div>
            </Crossfade>
          )}
        </section>
      ) : (
        <>
          {isCategoryFiltered && (
            <section aria-label={`${activeCategory} products`}>
              <div className="buy-section">
                <h2>{activeCategory}</h2>
                <button type="button" className="buy-section__action" onClick={() => setCategory("All")}>
                  All items
                </button>
              </div>
              {!productsLoaded && stores.length > 0 ? (
                <div className="buy-skel buy-skel--row" aria-hidden="true"><i /><i /></div>
              ) : filteredProducts.length === 0 ? (
                <p className="buy-note">Nothing in {activeCategory} from nearby shops right now.</p>
              ) : (
                <Crossfade id={activeCategory}>
                  {featuredInset}
                  <div className="buy-deals">
                    {filteredProducts.map(({ p, pr }) => (
                      <DealCard key={p.id} p={p} pr={pr} settings={variationSettings} />
                    ))}
                  </div>
                </Crossfade>
              )}
            </section>
          )}

          <Link href="/spotlight" className="buy-quick"><Flame className="h-[22px] w-[22px]" aria-hidden />Stream</Link>
          <ShoppingExtras />

          {active && (
            <Link href={`/orders/${active.id}`} className="buy-card buy-order" aria-label="Your shopping order">
              <span className="buy-avatar">{(active.rider_name ?? "P").charAt(0)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{active.rider_name ? `${active.rider_name.split(" ")[0]} · ${shoppingStageLabel(active.stage)}` : shoppingStageLabel(active.stage)}</span>
                <span className="block truncate text-[12.5px] font-semibold text-ink-500">{active.store_name ?? active.destination_area ?? "Your list"}{active.eta_minutes ? ` · about ${active.eta_minutes} min` : ""}</span>
              </span>
              <span className="buy-swap"><ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />Track</span>
            </Link>
          )}

          {rings.length > 0 && (
            <>
              <SectionHead title="Live now" />
              <div className="buy-scroll" role="list">
                {rings.map((r) => (
                  <PushLink key={r.id} href={r.href} role="listitem" className="buy-ring" aria-label={`${r.name}${r.live ? ", live now" : ""}`}>
                    <span className={`buy-ring__o ${r.live ? "is-live" : ""}`}>
                      {r.logo ? <img src={r.logo} alt="" /> : <Store className="h-6 w-6" aria-hidden />}
                      {r.live && <span className="buy-live buy-ring__tag">LIVE{r.viewers ? ` ${r.viewers}` : ""}</span>}
                    </span>
                    <span className="buy-ring__name">{r.name.split(" ")[0]}</span>
                  </PushLink>
                ))}
              </div>
            </>
          )}

          {!isCategoryFiltered && deals.length > 0 && (
            <>
              <SectionHead title={dealTitle} href={BUY_DEALS_HREF} />
              <Crossfade id={activeCategory}>
                {featuredInset}
                <div className="buy-deals">
                  {deals.map(({ p, pr }) => <DealCard key={p.id} p={p} pr={pr} settings={variationSettings} />)}
                </div>
              </Crossfade>
            </>
          )}
          {!isCategoryFiltered && loaded && !productsLoaded && stores.length > 0 && <div className="buy-skel buy-skel--row" aria-hidden="true"><i /><i /></div>}

          {stores.length > 0 && (
            <>
              <SectionHead title="Open near you" href={BUY_NEARBY_HREF} />
              <div className="buy-near-list">
                {stores.slice(0, 3).map((s) => {
                  const banner = s.banner_url?.startsWith("/") ? s.banner_url : products.find((p) => p.store_id === s.id && p.image_url?.startsWith("/"))?.image_url ?? s.banner_url;
                  const open = truthy(s.is_open ?? 1);
                  const service = [truthy(s.delivery_enabled ?? 1) ? "Delivery" : null, truthy(s.pickup_enabled) ? "Pickup" : null, "Escrow"].filter(Boolean).join(" · ");
                  return (
                    <PushLink key={s.id} href={`/store/${s.id}`} className="buy-card buy-near">
                      <span className="buy-near__img">{banner ? <img src={banner} alt="" loading="lazy" /> : <Store className="h-6 w-6" aria-hidden />}</span>
                      <span className="buy-near__body">
                        <b>{s.name}</b>
                        <span className="buy-near__meta">
                          <span className={open ? "is-open" : "is-closed"}>{open ? "Open" : "Closed"}</span>
                          {s.distance_km != null && <span> · {formatDistanceKm(s.distance_km)}</span>}
                          {s.min_order_amount ? <span className="buy-near__min"> · Min {ugx(s.min_order_amount)}</span> : null}
                        </span>
                        <span className="buy-near__sub">{service}</span>
                      </span>
                    </PushLink>
                  );
                })}
              </div>
            </>
          )}

          {buyAgain.length > 0 && (
            <>
              <SectionHead title="Buy again" href="/cart" />
              <div className="buy-scroll" role="list">
                {buyAgain.map((it) => (
                  <div key={it.id} role="listitem" className="buy-again">
                    <MarketProductCard
                      photoStyle
                      product={{
                        id: it.productId,
                        title: it.title,
                        price: it.price,
                        compare_at_price: it.compareAtPrice,
                        image_url: it.imageUrl,
                      }}
                      onAdd={() => { addToCart({ ...it, quantity: 1 }); cartPush.reveal(it.id); }}
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {reels.length > 0 && (
            <>
              <SectionHead title="Reels, replays & picks" />
              <div className="buy-scroll" role="list">
                {reels.map((r) => (
                  <PushLink key={r.id} href={r.product?.id ? `/product/${r.product.id}` : `/store/${r.store_id}`} reelFor={r.product?.id} chrome={r.product?.id ? "reel" : "none"} role="listitem" className="buy-reel" aria-label={`${r.title} from ${r.store_name}`}>
                    {spotImg(r) && <img src={spotImg(r)!} alt="" loading="lazy" />}
                    {r.type === "video" ? <span className="buy-reel__play"><Play className="h-3 w-3 fill-current" aria-hidden /></span> : r.product != null && <span className="buy-reel__price">{ugx(r.product.price)}</span>}
                    <span className="buy-reel__t"><b>{r.product?.title || r.title}</b><small>{r.store_name}</small></span>
                  </PushLink>
                ))}
              </div>
            </>
          )}

          {nothingLoaded && (
            <section className="buy-card buy-empty">
              <Store className="mx-auto h-6 w-6 buy-gold" aria-hidden />
              <p className="mt-2 text-[15px] font-bold">Shops will show here soon</p>
              <p className="mt-1 text-[13px] font-semibold text-ink-500">Check back in a moment for nearby products and shops.</p>
            </section>
          )}
        </>
      )}

      <p className="buy-trustline"><ShieldCheck className="mr-1 inline h-3.5 w-3.5" aria-hidden />Shops are paid only after you receive your order</p>

      <CartDrawer isOpen={bagOpen} onClose={() => setBagOpen(false)} />
      {!loaded && <p className="sr-only" role="status">Loading shops</p>}
    </div>
    </CartPushProvider>
  );
}

function HeroCarousel({ slides, imageFor, onAdd }: { slides: Spot[]; imageFor: (sp: Spot) => string | null; onAdd: (sp: Spot) => Promise<unknown> }) {
  const ref = useRef<HTMLDivElement>(null);
  const loop = slides.length > 1;
  const { index, moving, go } = useSnapTrack(ref, slides.length, { loop });
  const [paused, setPaused] = useState(false);
  const progress = useHeroAutoplay(loop, index % slides.length, moving, paused, go, slides.length);
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const shown = index % slides.length;
    go(e.key === "ArrowRight" ? shown + 1 : shown - 1);
  }
  function slide(sp: Spot, i: number, clone = false) {
    const copy = heroText(sp);
    const img = imageFor(sp);
    const product = sp.product;
    const shopHref = product?.id ? `/product/${product.id}` : `/store/${sp.store_id}`;
    return (
      <article key={clone ? `${sp.id}-loop` : sp.id} data-product-source={clone ? undefined : sp.product?.id || undefined} className="buy-hero__slide" aria-hidden={clone || undefined} aria-label={copy.title}>
        <div className="buy-hero__copy">
          <p className="buy-hero__title">{copy.title}</p>
          {copy.sub && <p className="buy-hero__sub">{copy.sub}</p>}
          {product && product.price > 0 && <p className="buy-hero__price"><sup>UGX</sup> {product.price.toLocaleString("en-UG")}</p>}
          <div className="buy-hero__actions">
            <PushLink href={shopHref} className="buy-shop" tabIndex={clone ? -1 : undefined}>Shop now</PushLink>
            {product?.id && <AddButton label={`Add ${product.title}`} tabIndex={clone ? -1 : undefined} onAdd={() => onAdd(sp)} />}
          </div>
        </div>
        <div className="buy-hero__media">
          <PushLink href={shopHref} className="buy-hero__photo" tabIndex={-1} aria-label={`View ${sp.product?.title || sp.store_name}`}>
            {img && <img src={img} alt="" loading={i === 0 && !clone ? "eager" : "lazy"} />}
          </PushLink>
        </div>
      </article>
    );
  }

  return (
    <section
      className="buy-hero"
      aria-roledescription="carousel"
      aria-label="Featured from nearby shops"
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={(event) => setPaused(event.currentTarget.contains(document.activeElement))}
      onPointerDown={() => setPaused(true)}
      onPointerUp={(event) => setPaused(event.currentTarget.contains(document.activeElement))}
      onPointerCancel={(event) => setPaused(event.currentTarget.contains(document.activeElement))}
    >
      <div ref={ref} className="buy-hero__track" onKeyDown={onKey} tabIndex={0}>
        {slides.map((sp, i) => slide(sp, i))}
        {loop && slide(slides[0]!, 0, true)}
      </div>
      <SnapDots count={slides.length} index={index} moving={moving} progress={progress} labels={slides.map((sp) => `Show ${sp.store_name}`)} onPick={go} />
    </section>
  );
}

function heroText(sp: Spot): { title: string; sub: string } {
  return { title: sp.product?.title || sp.title?.trim() || sp.store_name, sub: sp.store_name };
}

function SectionHead({ title, href }: { title: string; href?: string }) {
  return (
    <div className="buy-section">
      <h2>{title}</h2>
      {href && <PushLink href={href}>See all<ChevronRight className="h-4 w-4" aria-hidden /></PushLink>}
    </div>
  );
}

/** One product card on the Buy home. Products with card options flip 180deg in 3D to reveal them on the back face. */
function DealCard({ p, pr, settings, featured = false }: { p: MProduct; pr: ReturnType<typeof productPricing>; settings: ProductVariationSettings; featured?: boolean }) {
  const cartPush = useCartPushReveal();
  const [picked, setPicked] = useState<{ price: number; compareAt: number | null } | null>(null);
  const tag = pr.discount > 0 ? "DEAL" : p.badge?.trim() || null;
  const price = picked ? picked.price : pr.price;
  const compareAt = picked ? (picked.compareAt != null && picked.compareAt > picked.price ? picked.compareAt : null) : pr.compareAt;
  return (
    <ProductFlipCard
      product={{ id: p.id, price: p.price, variants: p.variants as never, options: p.options, inventory_quantity: p.inventory_quantity }}
      title={p.title}
      settings={settings}
      featured={featured}
      onPrice={(next, was) => setPicked(next == null ? null : { price: next, compareAt: was })}
      onAdd={(v) => { addToCart({ productId: p.id, storeId: p.store_id, storeName: p.store_name, storeSlug: p.store_slug, title: p.title, variantId: v?.id, variantTitle: v?.title, price: v ? Number(v.price) : p.price, compareAtPrice: (v ? v.compare_at_price : p.compare_at_price) ?? undefined, imageUrl: (v?.image_url || p.image_url) ?? undefined, category: p.store_category }); cartPush.reveal(`${p.id}:${v?.id || "default"}`); }}
      renderFront={({ busy, done, onTrigger }) => (
        <article data-product-source={p.id} className={`buy-card buy-product buy-product--photo market-product-card--photo${featured ? " is-featured" : ""}`}>
          <PushLink href={`/product/${p.id}`} className="buy-thumb" aria-label={`View ${p.title}`}>
            {p.image_url && (
              <>
                <img src={p.image_url} alt="" loading="lazy" />
                <img src={p.image_url} alt="" aria-hidden="true" loading="lazy" decoding="async" className="market-product-card__blurred-photo" />
              </>
            )}
            {tag && <span className="buy-deal">{tag}</span>}
          </PushLink>
          <div className="buy-product__row">
            <PushLink href={`/product/${p.id}`} className="market-product-card__copy">
              <ProductCardTitle title={p.title} as="p" />
              {featured && p.description && <p className="market-product-card__description">{p.description}</p>}
              <p className="market-product-card__photo-price">
                <span className="market-product-card__amount">
                  <span className="market-product-card__currency">{!picked && pr.from ? "From UGX" : "UGX"}</span>
                  {price.toLocaleString("en-UG")}
                </span>
                {compareAt != null && <s>{compareAt.toLocaleString("en-UG")}</s>}
              </p>
              {p.inventory_quantity != null && p.inventory_quantity > 0 && p.inventory_quantity <= 10 && <p className="sr-only">Only {p.inventory_quantity} left</p>}
            </PushLink>
            <button
              type="button"
              aria-label={done ? `${p.title} added to cart` : `Add ${p.title}`}
              disabled={busy}
              className={`buy-add market-product-card__photo-add${done ? " is-added" : ""}`}
              onClick={onTrigger}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : done ? <Check className="h-5 w-5" aria-hidden /> : <><Plus className="h-5 w-5" strokeWidth={2.6} aria-hidden />{featured && <span>add</span>}</>}
            </button>
          </div>
        </article>
      )}
    />
  );
}

function AddButton({ label, onAdd, small, className = "", tabIndex }: { label: string; onAdd: () => unknown; small?: boolean; className?: string; tabIndex?: number }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  return (
    <button
      type="button" aria-label={label} disabled={state === "busy"} tabIndex={tabIndex}
      onClick={async (e) => { e.preventDefault(); e.stopPropagation(); setState("busy"); try { await onAdd(); setState("done"); window.setTimeout(() => setState("idle"), 1200); } catch { setState("idle"); } }}
      className={`buy-add ${small ? "is-small" : ""} ${state === "done" ? "is-done" : ""} ${className}`}
    >
      {state === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-5 w-5" strokeWidth={2.6} aria-hidden />}
    </button>
  );
}
