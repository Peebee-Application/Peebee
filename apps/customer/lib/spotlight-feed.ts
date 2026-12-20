type Identified = { id: string };
export type SpotlightPosts<T> = { posts: T[]; nextCursor: number | null };

export function appendUnique<T extends Identified>(current: T[], incoming: T[]) {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  })];
}

export async function readSpotlightPages<T extends Identified>(
  fetchPage: (cursor: number) => Promise<SpotlightPosts<T>>,
  allowed: (post: T) => boolean,
  from: number,
  maxPages: number,
): Promise<SpotlightPosts<T>> {
  let posts: T[] = [];
  let cursor: number | null = from;
  const seenCursors = new Set<number>();
  for (let page = 0; page < maxPages && cursor !== null; page++) {
    seenCursors.add(cursor);
    const feed = await fetchPage(cursor);
    posts = appendUnique(posts, feed.posts.filter(allowed));
    cursor = feed.nextCursor !== null && !seenCursors.has(feed.nextCursor) ? feed.nextCursor : null;
    if (posts.length >= 6) break;
  }
  return { posts, nextCursor: cursor };
}

export async function settleSpotlightSources<T, U>(posts: Promise<T>, stores: Promise<U>) {
  const [postResult, storeResult] = await Promise.allSettled([posts, stores]);
  return {
    posts: postResult.status === "fulfilled" ? postResult.value : null,
    stores: storeResult.status === "fulfilled" ? storeResult.value : null,
    postsFailed: postResult.status === "rejected",
    storesFailed: storeResult.status === "rejected",
  };
}
