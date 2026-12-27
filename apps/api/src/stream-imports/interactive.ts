import { ChannelsError } from "../channels/common.js";
import { parsePublicHttpsUrl } from "../video/url-guard.js";
import { socialUrl, type ImportPlatform, type SearchVideo, type StreamImportsConfig } from "./settings.js";

type Item = Record<string, any>;
const number = (v: unknown): number | null => (typeof v === "string" || typeof v === "number") && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
function duration(v: unknown) {
  if (typeof v === "string" && /^\d+(?::\d{2}){1,2}$/.test(v)) return v.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return number(v);
}
const timestamp = (v: unknown) => number(v) ?? (typeof v === "string" && Number.isFinite(Date.parse(v)) ? Date.parse(v) / 1000 : null);

export function providerInput(query: string, platform: ImportPlatform, limit: number) {
  switch (platform) {
    case "youtube": return { actor: "streamers~youtube-scraper", input: { searchQueries: [query], maxResults: 0, maxResultsShorts: limit, maxResultStreams: 0 } };
    case "tiktok": return { actor: "clockworks~tiktok-scraper", input: { searchQueries: [query], searchSection: "/video", resultsPerPage: limit, shouldDownloadVideos: false } };
    case "x": return { actor: "apidojo~twitter-scraper-lite", input: { searchTerms: [`(${query}) filter:videos -filter:retweets`], maxItems: limit, sort: "Top" } };
    case "instagram": return { actor: "apify~instagram-search-scraper", input: { search: query.replace(/,/g, " "), searchType: "popular", searchLimit: limit } };
    case "facebook": return { actor: "apify~facebook-search-scraper", input: { categories: [query], searchType: "reels", resultsLimit: limit } };
  }
}

export function normalizeSearchItems(items: unknown[], platform: ImportPlatform, limit: number): SearchVideo[] {
  const videos: SearchVideo[] = [];
  for (const raw of items.slice(0, limit)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const i = raw as Item;
    if (i.error) continue;
    let v: Item;
    if (platform === "youtube") v = { url: i.url, title: i.title, creator: i.channelName, duration: duration(i.duration), views: i.viewCount, timestamp: timestamp(i.date), thumbnail: i.thumbnailUrl };
    else if (platform === "tiktok") v = { url: i.webVideoUrl, title: i.text, creator: i.authorMeta?.name, duration: i.videoMeta?.duration, views: i.playCount, width: i.videoMeta?.width, height: i.videoMeta?.height, timestamp: timestamp(i.createTime), thumbnail: i.videoMeta?.coverUrl };
    else if (platform === "instagram") {
      if (i.type !== "Video" && !i.videoUrl) continue;
      v = { url: i.url, title: i.caption, creator: i.ownerUsername ?? i.ownerFullName, duration: i.videoDuration, views: i.videoPlayCount ?? i.videoViewCount, width: i.dimensionsWidth, height: i.dimensionsHeight, timestamp: timestamp(i.timestamp), thumbnail: i.displayUrl };
    } else if (platform === "facebook") v = { url: i.url, title: i.caption, creator: i.authorName, duration: number(i.durationMs) === null ? null : Number(i.durationMs) / 1000, views: i.playCount, width: i.width, height: i.height, timestamp: timestamp(i.timestamp), thumbnail: i.thumbnailUrl };
    else {
      const media = (i.extendedEntities ?? i.extended_entities ?? i.entities)?.media;
      const clip = Array.isArray(media) ? media.find((m: Item) => m?.type === "video") : null;
      if (!clip) continue;
      const info = clip.video_info ?? clip.videoInfo ?? {};
      const millis = number(info.duration_millis ?? info.durationMillis);
      v = { url: i.url ?? i.twitterUrl, title: i.text, creator: i.author?.userName, duration: millis === null ? null : millis / 1000, views: i.viewCount, width: clip.original_info?.width, height: clip.original_info?.height, timestamp: timestamp(i.createdAt), thumbnail: clip.media_url_https };
    }
    const parsed = socialUrl(String(v.url ?? ""), true);
    if (!parsed || parsed.platform !== platform || videos.some(video => video.url === parsed.url)) continue;
    const thumb = typeof v.thumbnail === "string" ? parsePublicHttpsUrl(v.thumbnail)?.toString().slice(0, 2000) ?? null : null;
    videos.push({ url: parsed.url, title: String(v.title ?? "Video").slice(0, 300), creator: String(v.creator ?? "").slice(0, 160), duration: number(v.duration), views: number(v.views), width: number(v.width), height: number(v.height), timestamp: number(v.timestamp), thumbnail: thumb });
  }
  return videos;
}

/** Interactive discovery stays on the request; GitHub cron handles transfers and saved rules. */
export async function interactiveSearch(query: string, platform: ImportPlatform, config: StreamImportsConfig) {
  const token = process.env.STREAM_IMPORT_APIFY_TOKEN?.trim();
  if (!token) throw new ChannelsError("search_not_configured", "Connect the search provider in Stream Studio setup.", 503);
  const { actor, input } = providerInput(query, platform, config.searchResultLimit);
  let response: Response;
  try {
    response = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=${config.searchTimeoutSeconds}`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(config.searchTimeoutSeconds * 1000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "Peebee-Stream-Importer/1.0" }, body: JSON.stringify(input),
    });
  } catch { throw new ChannelsError("search_timeout", "The search provider did not respond in time. Try a narrower search or another source.", 503); }
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403 ? "The search provider rejected its credential or permissions. Check the Apify connection." : response.status === 408 || response.status === 504 ? "The search timed out. Try a narrower search or another source." : response.status === 402 ? "The search provider needs available credit." : "The search provider is unavailable. Please try again.";
    throw new ChannelsError("search_provider_failed", message, 503);
  }
  const items: unknown = await response.json().catch(() => null);
  if (!Array.isArray(items)) throw new ChannelsError("search_provider_failed", "The search provider returned an invalid response.", 502);
  if (items.some(i => i && typeof i === "object" && i.error && i.error !== "no_items")) throw new ChannelsError("search_provider_failed", "The provider could not complete this search. Try another phrase.", 502);
  return normalizeSearchItems(items, platform, config.searchResultLimit);
}
