import { getStoredToken, onUnauthorized } from "./api";

export const IMPORT_PLATFORMS = ["youtube", "tiktok", "x", "instagram", "facebook"] as const;
export type ImportPlatform = typeof IMPORT_PLATFORMS[number];
export const PLATFORM_LABELS: Record<ImportPlatform, string> = { youtube: "YouTube / Shorts", tiktok: "TikTok", x: "X videos", instagram: "Instagram Reels", facebook: "Facebook Reels" };

export type ImportFilters = { maxDurationSeconds: number; minViews: number; maxAgeDays: number; verticalOnly: boolean; excludeKeywords: string; sort: "relevance" | "views" | "newest" };
export type ImportVideo = { url: string; title: string; creator: string; duration: number | null; views: number | null; width: number | null; height: number | null; timestamp: number | null; thumbnail: string | null };
export type ImportSource = { id: string; botId: string; url: string; query: string; platform: ImportPlatform; filters: ImportFilters; selectCount: number; intervalMinutes: number; enabled: boolean };
export type ImportSettings = {
  enabled: boolean; reviewRequired: boolean; includeSourceCredit: boolean;
  maxVideosPerBotPerDay: number; maxDurationSeconds: number; maxVideoMb: number; maxHeight: number;
  searchMode: "interactive" | "runner"; searchTimeoutSeconds: number;
  discoveryLimit: number; searchResultLimit: number; jobsPerRun: number; checkIntervalMinutes: number; retryMinutes: number;
  maxAttempts: number; leaseMinutes: number; downloadTimeoutSeconds: number; uploadTimeoutSeconds: number;
  sources: ImportSource[];
};
export type ImportBot = { user_id: string; name: string; gender: string; category: string; active: number; handle: string };
export type ImportJob = { id: string; title: string; bot_id: string; status: string; attempts: number; error: string | null; original_url: string; post_id: string | null };
export type ImportOverview = { migrationApplied: boolean; socialPlatformsReady?: boolean; searchConfigured?: boolean; runnerConfigured: boolean; runnerWakeConfigured?: boolean; bots: ImportBot[]; jobs: ImportJob[]; sources: { id: string; next_check_at: string; last_error: string | null }[] };

export async function importRequest<T>(path: string, body?: unknown, method?: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { Authorization: `Bearer ${getStoredToken() ?? ""}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (response.status === 401) { onUnauthorized(); throw new Error("Please sign in again."); }
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "The import action could not be completed.");
  return result as T;
}
