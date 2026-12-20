"use client";

import { ChevronLeft, ChevronRight, Heart, MessageCircle, Plus, Share2, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useIdleReveal } from "./useIdleReveal";

export interface SpotlightItem {
  id: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  store_logo: string;
  store_category: "groceries" | "stores";
  type: "live" | "video" | "image" | "carousel";
  media_url: string;
  poster_url?: string;
  carousel_images?: string[];
  title: string;
  description: string;
  product: {
    id: string;
    title: string;
    price: number;
    compare_at_price?: number;
    image_url: string;
    badge?: string;
  };
  viewer_count?: number;
  likes_count: number;
  comments_count: number;
}

const ugx = (val: number) => `UGX ${Number(val).toLocaleString()}`;

type Props = {
  item: SpotlightItem;
  isMuted: boolean;
  practice: boolean;
  carouselIdx: number;
  topInset: ReactNode;
  bottomPad: number;
  onCarouselNav: (direction: "prev" | "next", total: number) => void;
};

export function SpotlightCard({ item, isMuted, practice, carouselIdx, topInset, bottomPad, onCarouselNav }: Props) {
  const isLive = item.type === "live";
  const idle = useIdleReveal();
  const [playback, setPlayback] = useState<"connecting" | "playing" | "waiting" | "ended" | "failed">("connecting");
  const [playbackAttempt, setPlaybackAttempt] = useState(0);
  const [shareStatus, setShareStatus] = useState("");
  const carouselList = item.carousel_images && item.carousel_images.length > 0 ? item.carousel_images : [item.media_url];
  const productPath = `/product/${encodeURIComponent(item.product.id)}`;
  const share = () => {
    if (practice) return;
    const url = new URL(productPath, window.location.origin).href;
    if (navigator.share) {
      void navigator.share({ title: item.product.title, url }).catch(() => {});
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(url).then(() => setShareStatus("Product link copied.")).catch(() => setShareStatus("Couldn’t copy the product link."));
    }
  };
  const fade = isLive && playback === "playing" ? "sl-idle" : "";

  return (
    <section aria-label={item.title} className="sl-stage relative h-full w-full snap-start overflow-hidden bg-black">
      <div
        className="absolute inset-0 overflow-hidden bg-black"
        data-active={idle.active}
        {...(isLive ? idle.bind : {})}
      >
        <div className="absolute inset-0">
          {item.type === "live" || item.type === "video" ? (
            <video
              key={playbackAttempt}
              src={item.media_url}
              poster={item.poster_url}
              autoPlay loop={!isLive} muted={isMuted} playsInline
              onPlaying={() => setPlayback("playing")}
              onWaiting={() => setPlayback((prev) => prev === "connecting" ? prev : "waiting")}
              onStalled={() => setPlayback((prev) => prev === "connecting" ? prev : "waiting")}
              onEnded={() => setPlayback("ended")}
              onError={() => setPlayback("failed")}
              className="h-full w-full object-cover"
            />
          ) : (
            <img src={item.type === "carousel" ? carouselList[carouselIdx % carouselList.length] : item.media_url} alt={item.title} className="h-full w-full object-cover transition duration-300" draggable={false} />
          )}
          {/* Soft vignettes: just enough for legible text. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/45 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
        </div>

        {/* Top: shared feed controls + live/viewer pill */}
        <div className={`absolute inset-x-0 top-0 z-20 ${fade}`} style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
          {topInset}
          {practice && <p className="mx-4 mt-3 w-fit rounded-full bg-black/65 px-3 py-1 text-xs font-semibold text-gold">Practice · sample showcase</p>}
          {isLive && !practice && (
            <div className="mt-3 px-4">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/35 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                {playback === "playing" ? (
                  <>
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" aria-hidden />
                    LIVE{item.viewer_count != null ? ` · ${item.viewer_count} watching` : ""}
                  </>
                ) : playback === "ended" ? "Stream ended" : playback === "failed" ? "Video unavailable" : playback === "waiting" ? "Reconnecting…" : "Connecting…"}
              </span>
            </div>
          )}
        </div>

        {/* Carousel controls */}
        {item.type === "carousel" && carouselList.length > 1 && (
          <>
            <button type="button" onClick={() => props.onCarouselNav("prev", carouselList.length)} aria-label="Previous image" className="absolute left-3 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white/90 backdrop-blur-md">
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button type="button" onClick={() => props.onCarouselNav("next", carouselList.length)} aria-label="Next image" className="absolute right-[72px] top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/25 text-white/90 backdrop-blur-md">
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </>
        )}

        {/* Right action rail */}
        <aside className={`absolute right-3 z-20 flex flex-col items-center gap-5 ${fade}`} style={{ bottom: bottomPad + (isLive ? 215 : 150) }}>
          <Link href={`/store/${item.store_id}`} aria-label={`Visit ${item.store_name}`} className="relative transition active:scale-95">
            <span className="block h-11 w-11 overflow-hidden rounded-full border border-white/40 bg-neutral-900">
              <img src={item.store_logo} alt="" className="h-full w-full object-cover" />
            </span>
            <span className="absolute -bottom-1.5 left-1/2 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full bg-gold text-ink-gold">
              <Plus className="h-3 w-3" aria-hidden />
            </span>
          </Link>
          {/* Marketplace showcases have no interaction endpoints. Render only supplied counts. */}
          {item.likes_count != null && <span className="flex items-center gap-1 text-xs" aria-label={`${item.likes_count} likes`}><Heart className="h-4 w-4" aria-hidden />{item.likes_count}</span>}
          {item.comments_count != null && <span className="flex items-center gap-1 text-xs" aria-label={`${item.comments_count} comments`}><MessageCircle className="h-4 w-4" aria-hidden />{item.comments_count}</span>}
          {!practice && <button type="button" aria-label="Share product" onClick={share} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15"><Share2 className="h-[18px] w-[18px]" aria-hidden /></button>}
        </aside>

        {/* The product page handles the real availability, current price and variant choice. */}
        <div className={`absolute inset-x-0 bottom-0 z-20 space-y-3 px-4 ${fade}`} style={{ paddingBottom: bottomPad + 16 }}>
          <div className="pr-16">
            <Link href={`/store/${item.store_id}`} className="text-sm font-semibold text-white [text-shadow:0_1px_2px_rgb(0_0_0/.5)]">
              {item.store_name}
            </Link>
            {!isLive && (
              <>
                <h2 className="mt-1 line-clamp-1 text-[15px] font-semibold leading-snug text-white">{item.title}</h2>
                {item.description && <p className="mt-0.5 line-clamp-1 text-xs text-white/70">{item.description}</p>}
              </>
            )}
            {item.type === "carousel" && carouselList.length > 1 && (
              <div className="mt-2 flex gap-1.5" aria-hidden>
                {carouselList.map((_, d) => (
                  <span key={d} className={`h-1 rounded-full transition-all ${d === carouselIdx ? "w-4 bg-gold" : "w-1.5 bg-white/40"}`} />
                ))}
              </div>
            )}
          </div>

          {item.product && (
            <div className="flex items-center gap-3 rounded-[20px] bg-black/35 p-2 pr-2 backdrop-blur-md">
              <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[14px] bg-white/10">
                {item.product.image_url ? (
                  <img src={item.product.image_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <ShoppingBag className="m-3 h-5 w-5 text-white/60" aria-hidden />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-white">{item.product.title}</p>
                <p className="text-xs text-white/80">
                  <span className="font-semibold text-gold">{ugx(item.product.price)}</span>
                  {item.product.compare_at_price && <span className="ml-1.5 text-white/45 line-through">{ugx(item.product.compare_at_price)}</span>}
                </p>
              </div>
              <Link href={productPath}
                aria-label={`View product: ${item.product.title}`}
                className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-gold px-4 text-xs font-semibold text-ink-gold active:scale-95"
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden />
                View product
              </Link>
            </div>
          )}

          {shareStatus && <p role="status" className="text-xs text-white/80">{shareStatus}</p>}
          {(playback === "failed" || playback === "waiting") && (
            <button type="button" onClick={() => { setPlayback("connecting"); setPlaybackAttempt((val) => val + 1); }} className="rounded-full bg-white/15 px-4 py-2 text-xs font-semibold">
              Retry video
            </button>
          )}
        </div>

      </div>
    </section>
  );
}
