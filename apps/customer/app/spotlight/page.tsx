"use client";

import { isPracticeMode, type PostView } from "@peebee/shared";
import { Plus, Radio, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useCart } from "../../lib/cart";
import { CartDrawer } from "../../components/CartDrawer";
import { SpotlightCard, type SpotlightItem } from "../../components/spotlight/SpotlightCard";
import { PostSpotlightCard } from "../../components/channels/PostSpotlightCard";
import { useAuth } from "../../lib/auth-context";
import { useChannelsConfig } from "../../lib/channels";
import { setSpotlightFilter, useSpotlightFilter, type SpotlightFilter } from "../../lib/spotlight-filter";
import "../../components/spotlight/spotlight.css";
import { useSpotlightFeed } from "../../lib/use-spotlight-feed";

const ugx = (val: number) => `UGX ${Number(val).toLocaleString()}`;

/** Room the floating menu takes at the bottom of each card. */
const NAV_CLEARANCE = 96;

/** One thing in the feed: a store's post (with a product to buy) or a post from anyone else on Peebee. */
type FeedEntry = { kind: "store"; item: SpotlightItem } | { kind: "post"; post: PostView };

/** Shows creators' posts and store posts one after the other, so neither crowds out the other. */
function interleave(posts: PostView[], stores: SpotlightItem[]): FeedEntry[] {
  const out: FeedEntry[] = [];
  const max = Math.max(posts.length, stores.length);
  for (let i = 0; i < max; i++) {
    if (posts[i]) out.push({ kind: "post", post: posts[i]! });
    if (stores[i]) out.push({ kind: "store", item: stores[i]! });
  }
  return out;
}

export default function SpotlightPage() {
  const filter = useSpotlightFilter();
  const { user } = useAuth();
  const { config: channelsConfig } = useChannelsConfig();
  // Practice mode has its own demo posts from every kind of publisher, so the feed is on there even though real Channels are not.
  const practice = useSyncExternalStore(() => () => undefined, isPracticeMode, () => false);
  const channelsOn = channelsConfig?.enabled === true || practice;
  const { feed, reload, more, disabled, showsStores } = useSpotlightFeed(filter, channelsOn, user?.id ?? null, practice);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [isMuted, setIsMuted] = useState(true);
  const { totalQuantity: cartItemCount, total: cartTotal } = useCart();
  const [cartOpen, setCartOpen] = useState(false);
  const [carouselIndices, setCarouselIndices] = useState<Record<string, number>>({});
  const onlyCategory = useSyncExternalStore(() => () => undefined, () => new URLSearchParams(window.location.search).get("category"), () => null);

  useEffect(() => {
    let current = true;
    setFollowed(new Set());
    if (channelsOn && user) {
      void api.followingChannels().then((r) => {
        if (current) setFollowed(new Set(r.channels.map((c) => c.id)));
      }).catch(() => undefined);
    }
    return () => { current = false; };
  }, [channelsOn, user]);

  function handleCarouselNav(itemId: string, direction: "prev" | "next", total: number) {
    setCarouselIndices((prev) => {
      const current = prev[itemId] || 0;
      const nextIndex = direction === "next" ? (current + 1) % total : (current - 1 + total) % total;
      return { ...prev, [itemId]: nextIndex };
    });
  }

  // Room reserved at the bottom of each card for the floating cart pill.
  const bottomPad = NAV_CLEARANCE + (cartItemCount > 0 ? 72 : 0);

  // A store that is live on camera already has its live post in the feed: drop its store card so it is not shown twice.
  const posts = feed?.posts ?? [];
  const items = feed?.items ?? [];
  const loading = feed == null || feed.loading;
  const failed = !!(feed?.postsFailed || feed?.storesFailed);
  const offline = (failed || feed?.pageFailed) && typeof navigator !== "undefined" && !navigator.onLine;
  const liveStores = new Set(posts.filter((p) => p.liveStatus === "live" && p.publisher?.type === "store").map((p) => p.publisher!.id));
  const storeItems = items.filter((i) => !liveStores.has(i.store_id) && (!onlyCategory || (i as { store_category?: string }).store_category === onlyCategory));
  // Opened from a Buy section's pull-down (e.g. Groceries): only that section's shop posts.
  const entries: FeedEntry[] = onlyCategory ? storeItems.map((item) => ({ kind: "store" as const, item })) : showsStores ? interleave(posts, storeItems) : posts.map((post) => ({ kind: "post" as const, post }));

  const topControls = (
    <div className="flex items-center justify-end gap-3 px-4">
      {channelsOn && !practice && channelsConfig?.live?.enabled && (
        <Link href="/live" aria-label="Go live" className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-3.5 text-xs font-extrabold text-white transition active:scale-95">
          <Radio className="h-4 w-4" aria-hidden /> Live
        </Link>
      )}
      {channelsOn && !practice && (
        <Link href="/studio/new" aria-label="Create a post" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-ink-gold transition active:scale-95">
          <Plus className="h-5 w-5" aria-hidden />
        </Link>
      )}
      <button
        type="button"
        onClick={() => setIsMuted((prev) => !prev)}
        aria-label={isMuted ? "Unmute" : "Mute"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/30 text-white backdrop-blur-md transition active:scale-95"
      >
        {isMuted ? <VolumeX className="h-[18px] w-[18px]" aria-hidden /> : <Volume2 className="h-[18px] w-[18px] text-gold" aria-hidden />}
      </button>
    </div>
  );

  return (
    <div className="sl-root relative h-dvh w-full overflow-hidden bg-black text-white">
      {loading && entries.length === 0 ? (
        <div className="flex h-full w-full items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-gold border-t-transparent" />
            <p className="text-xs text-white/60">Loading Stream…</p>
          </div>
        </div>
      ) : entries.length === 0 ? (
        <div className="flex h-full w-full flex-col">
          <div className="pt-3">{topControls}</div>
          <div className="flex flex-1 flex-col items-center justify-center space-y-3 p-6 text-center">
            <h2 className="text-base font-semibold">{offline ? "You’re offline" : failed ? "Stream couldn’t load" : disabled ? (filter === "following" && !user && channelsOn ? "Sign in to see Following" : "This part of Stream is unavailable") : filter === "following" ? "No posts from channels you follow" : "Nothing in Stream yet"}</h2>
            <p className="max-w-xs text-xs text-white/60">
              {failed ? "Check your connection and try again." : "Try another button on the menu or check back shortly for new posts."}
            </p>
            {filter === "following" && !user && !practice && channelsOn ? (
              <Link href="/login" className="rounded-full bg-gold px-5 py-2.5 text-xs font-semibold text-ink-gold">Sign in</Link>
            ) : (
              <button type="button" onClick={() => failed ? void reload() : (feed?.nextCursor != null ? void more(true) : setSpotlightFilter("foryou"))} className="rounded-full bg-gold px-5 py-2.5 text-xs font-semibold text-ink-gold">
                {failed || feed?.pageFailed ? "Retry" : feed?.nextCursor != null ? "Look for more posts" : "Show everything"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          className="no-scrollbar h-full w-full snap-y snap-mandatory overflow-y-scroll"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop + el.clientHeight * 2.5 >= el.scrollHeight) void more();
          }}
        >
          {entries.map((entry) =>
            entry.kind === "post" ? (
              <PostSpotlightCard
                key={`post-${entry.post.id}`}
                post={entry.post}
                muted={isMuted}
                topInset={topControls}
                bottomPad={bottomPad}
                following={entry.post.publisher?.type === "channel" && followed.has(entry.post.publisher.id)}
                onFollowChange={(id, now) => setFollowed((prev) => { const next = new Set(prev); if (now) next.add(id); else next.delete(id); return next; })}
              />
            ) : (
              <SpotlightCard
                key={`${entry.item.id}:${entry.item.media_url}`}
                item={entry.item}
                isMuted={isMuted}
                practice={practice}
                carouselIdx={carouselIndices[entry.item.id] || 0}
                topInset={topControls}
                bottomPad={bottomPad}
                onCarouselNav={(dir, total) => handleCarouselNav(entry.item.id, dir, total)}
              />
            ),
          )}
        </div>
      )}

      {cartItemCount > 0 && (
        <div className="absolute inset-x-4 z-40 mx-auto max-w-md animate-slide-up" style={{ bottom: `calc(env(safe-area-inset-bottom, 0px) + ${NAV_CLEARANCE + 12}px)` }}>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={`View cart, ${cartItemCount} items`}
            className="flex h-14 w-full items-center justify-between rounded-full bg-[rgb(var(--surface-card))] pl-2 pr-5 text-ink shadow-[var(--shadow-float-capsule)] transition active:scale-[0.98]"
          >
            <span className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gold text-sm font-bold text-ink-gold">{cartItemCount}</span>
              <span className="text-sm font-semibold">View cart</span>
            </span>
            <span className="text-sm font-bold">{ugx(cartTotal)}</span>
          </button>
        </div>
      )}

      {entries.length > 0 && (failed || feed?.pageFailed) && (
        <div role="status" className="absolute inset-x-4 top-20 z-30 mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl bg-black/80 p-3 text-xs">
          <span>{offline ? "You’re offline." : failed ? "Some of Stream couldn’t load." : "Couldn’t load more posts."}</span>
          <button type="button" onClick={() => failed ? void reload() : void more(true)} className="rounded-full bg-gold px-4 py-2 font-semibold text-ink-gold">Retry</button>
        </div>
      )}

      <CartDrawer isOpen={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
}
