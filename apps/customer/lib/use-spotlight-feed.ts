import type { PostView, PublisherType } from "@peebee/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { type SpotlightFilter } from "./spotlight-filter";
import type { SpotlightItem } from "../components/spotlight/SpotlightCard";
import { appendUnique, readSpotlightPages, settleSpotlightSources, type SpotlightPosts } from "./spotlight-feed";

const PUBLISHERS: Record<SpotlightFilter, PublisherType[] | null> = {
  foryou: null,
  following: null,
  creators: ["channel", "personal"],
  market: ["store", "restaurant"],
  learn: ["learn"],
  other: ["driver"],
};

function readPosts(filter: SpotlightFilter, from: number, maxPages: number) {
  const allowed = PUBLISHERS[filter];
  return readSpotlightPages(
    (cursor) => api.spotlightFeed(filter === "following" ? "following" : "all", cursor),
    (post) => !allowed || (post.publisher !== null && allowed.includes(post.publisher.type)),
    from,
    maxPages,
  );
}

type Scope = { filter: SpotlightFilter; showsStores: boolean; showsPosts: boolean; accountId: string | null; practice: boolean };
type Feed = SpotlightPosts<PostView> & {
  scope: Scope;
  items: SpotlightItem[];
  postsFailed: boolean;
  storesFailed: boolean;
  pageFailed: boolean;
  loading: boolean;
};

export function useSpotlightFeed(filter: SpotlightFilter, channelsOn: boolean, accountId: string | null, practice: boolean) {
  const scope = useMemo<Scope>(() => ({
    filter, accountId, practice,
    showsStores: filter === "foryou" || filter === "market",
    showsPosts: channelsOn && (filter !== "following" || !!accountId || practice),
  }), [filter, channelsOn, accountId, practice]);
  const request = useRef<{ scope: Scope; paging: boolean } | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const active = feed?.scope === scope ? feed : null;

  const reload = useCallback(async () => {
    const current = { scope, paging: false };
    request.current = current;
    setFeed((prev) => ({
      scope,
      posts: prev?.scope === scope ? prev.posts : [],
      items: prev?.scope === scope ? prev.items : [],
      nextCursor: null, postsFailed: false, storesFailed: false, pageFailed: false, loading: true,
    }));

    const result = await settleSpotlightSources(
      scope.showsPosts ? readPosts(scope.filter, 0, 5) : Promise.resolve(null),
      scope.showsStores ? api.getMarketplaceSpotlight("all").then((r) => r.spotlight ?? []) : Promise.resolve([]),
    );
    if (request.current !== current) return;
    setFeed((prev) => ({
      scope,
      posts: result.posts?.posts ?? (prev?.scope === scope ? prev.posts : []),
      items: result.stores ?? (prev?.scope === scope ? prev.items : []),
      nextCursor: result.posts?.nextCursor ?? null,
      postsFailed: result.postsFailed,
      storesFailed: result.storesFailed,
      pageFailed: false, loading: false,
    }));
  }, [scope]);

  useEffect(() => {
    void reload();
    return () => { request.current = null; };
  }, [reload]);

  const more = useCallback(async (retry = false) => {
    const current = request.current;
    if (!current || current.scope !== scope || current.paging || !active || active.nextCursor === null || (active.pageFailed && !retry)) return;
    const cursor = active.nextCursor;
    current.paging = true;
    try {
      const page = await readPosts(scope.filter, cursor, 2);
      if (request.current !== current) return;
      setFeed((prev) => prev?.scope === scope ? {
        ...prev, posts: appendUnique(prev.posts, page.posts), nextCursor: page.nextCursor, pageFailed: false,
      } : prev);
    } catch {
      if (request.current === current) {
        setFeed((prev) => prev?.scope === scope ? { ...prev, pageFailed: true } : prev);
      }
    } finally {
      current.paging = false;
    }
  }, [active, scope]);

  return { feed: active, reload, more, disabled: !scope.showsPosts && !scope.showsStores, showsStores: scope.showsStores };
}
