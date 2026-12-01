import { z } from "zod";
import { getRawSetting } from "../lib/settings.js";

export const importPlatformSchema = z.enum(["youtube", "tiktok", "x", "instagram", "facebook"]);
export type ImportPlatform = z.infer<typeof importPlatformSchema>;
export function socialUrl(value: string, videoOnly = false): { platform: ImportPlatform; id: string; url: string } | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
      const id = host === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed)\/([\w-]+)\/?$/)?.[1];
      if (id && /^[\w-]{11}$/.test(id)) return { platform: "youtube", id, url: `https://www.youtube.com/watch?v=${id}` };
      if (!videoOnly && host === "youtube.com" && (/^\/@[\w.-]+(?:\/shorts)?\/?$/.test(u.pathname) || /^\/channel\/[\w-]+(?:\/shorts)?\/?$/.test(u.pathname) || (u.pathname === "/playlist" && /^[\w-]+$/.test(u.searchParams.get("list") ?? "")))) return { platform: "youtube", id: "", url: u.href };
    }
    if (host === "tiktok.com") {
      const match = u.pathname.match(/^\/@([\w.-]+)\/video\/(\d+)\/?$/);
      if (match) return { platform: "tiktok", id: match[2]!, url: `https://www.tiktok.com/@${match[1]}/video/${match[2]}` };
      if (!videoOnly && /^\/@[\w.-]+\/?$/.test(u.pathname)) return { platform: "tiktok", id: "", url: u.href };
    }
    if (["x.com", "twitter.com", "mobile.twitter.com"].includes(host)) {
      const match = u.pathname.match(/^\/(?:[\w]{1,15}|i\/web)\/status\/(\d+)(?:\/video\/\d+)?\/?$/);
      if (match) return { platform: "x", id: match[1]!, url: `https://x.com/i/web/status/${match[1]}` };
    }
    if (host === "instagram.com") {
      const match = u.pathname.match(/^\/(?:reel|reels|p)\/([\w-]+)\/?$/);
      if (match) return { platform: "instagram", id: match[1]!, url: `https://www.instagram.com/reel/${match[1]}/` };
    }
    if (["facebook.com", "m.facebook.com", "web.facebook.com"].includes(host)) {
      const id = u.pathname.match(/^\/reel\/(\d+)\/?$/)?.[1] ?? u.pathname.match(/^\/[\w.-]+\/videos\/(\d+)\/?$/)?.[1] ?? (u.pathname === "/watch/" || u.pathname === "/watch" ? u.searchParams.get("v") : null);
      if (id && /^\d+$/.test(id)) return { platform: "facebook", id, url: `https://www.facebook.com/reel/${id}/` };
    }
  } catch { /* invalid URL */ }
  return null;
}

const integer = (min: number, max: number, fallback: number) => z.number().int().min(min).max(max).default(fallback);
export const searchFiltersSchema = z.object({
  maxDurationSeconds: integer(5, 3600, 180),
  minViews: integer(0, 1_000_000_000, 0),
  maxAgeDays: integer(0, 3650, 0),
  verticalOnly: z.boolean().default(false),
  excludeKeywords: z.string().max(300).default(""),
  sort: z.enum(["relevance", "views", "newest"]).default("relevance"),
}).strict();
export type SearchFilters = z.infer<typeof searchFiltersSchema>;
export type SearchVideo = { url: string; title: string; creator: string; duration: number | null; views: number | null; width: number | null; height: number | null; timestamp: number | null; thumbnail: string | null };
export const searchVideoSchema = z.object({
  url: z.string().max(500), title: z.string().max(300), creator: z.string().max(160),
  duration: z.number().nonnegative().nullable().default(null), views: z.number().nonnegative().nullable().default(null),
  width: z.number().nonnegative().nullable().default(null), height: z.number().nonnegative().nullable().default(null),
  timestamp: z.number().nonnegative().nullable().default(null), thumbnail: z.string().max(2000).nullable().default(null),
}).strict();
export function filterVideos(videos: SearchVideo[], filters: SearchFilters) {
  const excluded = filters.excludeKeywords.toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  const result = videos.filter(v => v.duration !== null && v.duration > 0 && v.duration <= filters.maxDurationSeconds && (!filters.minViews || (v.views !== null && v.views >= filters.minViews)) && (!filters.maxAgeDays || (v.timestamp !== null && v.timestamp >= Date.now() / 1000 - filters.maxAgeDays * 86400)) && (!filters.verticalOnly || (v.width !== null && v.height !== null && v.height > v.width)) && !excluded.some(word => `${v.title} ${v.creator}`.toLowerCase().includes(word)));
  if (filters.sort === "views") result.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
  if (filters.sort === "newest") result.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  return result;
}
export const streamImportsSchema = z.object({
  enabled: z.boolean().default(false),
  reviewRequired: z.boolean().default(true),
  includeSourceCredit: z.boolean().default(true),
  maxVideosPerBotPerDay: integer(1, 100, 2),
  maxDurationSeconds: integer(5, 3600, 180),
  maxVideoMb: integer(1, 100, 40),
  maxHeight: integer(144, 2160, 720),
  discoveryLimit: integer(1, 100, 20),
  searchResultLimit: integer(1, 50, 12),
  searchMode: z.enum(["interactive", "runner"]).default("interactive"),
  searchTimeoutSeconds: integer(10, 120, 60),
  jobsPerRun: integer(1, 100, 4),
  checkIntervalMinutes: integer(2, 10080, 30),
  retryMinutes: integer(1, 1440, 30),
  maxAttempts: integer(1, 10, 3),
  leaseMinutes: integer(2, 120, 20),
  downloadTimeoutSeconds: integer(10, 1800, 300),
  uploadTimeoutSeconds: integer(10, 1800, 300),
  sources: z.array(z.object({
    id: z.string().regex(/^[\w-]{1,60}$/).refine(id => id !== "manual", "That source ID is reserved."),
    botId: z.string().min(1).max(100),
    url: z.string().max(500).default(""),
    query: z.string().trim().max(200).default(""),
    platform: importPlatformSchema.default("youtube"),
    filters: searchFiltersSchema.default(() => searchFiltersSchema.parse({})),
    selectCount: integer(1, 50, 2),
    intervalMinutes: integer(5, 10080, 60),
    enabled: z.boolean().default(true),
  }).strict().refine(s => s.query ? !s.url : socialUrl(s.url) !== null, "Enter either a search query or a supported source URL.")).max(100).default([]),
}).strict().superRefine((v, ctx) => {
  if (new Set(v.sources.map(s => s.id)).size !== v.sources.length) ctx.addIssue({ code: "custom", message: "Source IDs must be unique.", path: ["sources"] });
  if (v.leaseMinutes * 60 <= v.downloadTimeoutSeconds + v.uploadTimeoutSeconds + 180) ctx.addIssue({ code: "custom", message: "Lease must exceed both transfer timeouts plus three minutes.", path: ["leaseMinutes"] });
});
export type StreamImportsConfig = z.infer<typeof streamImportsSchema>;
export async function getStreamImportsConfig(): Promise<StreamImportsConfig> {
  try {
    const raw = await getRawSetting("stream_imports_config");
    return streamImportsSchema.parse(raw ? JSON.parse(raw) : {});
  } catch { return streamImportsSchema.parse({}); }
}
