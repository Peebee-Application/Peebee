import { practiceSpotlightPosts } from "@peebee/shared";
import { sampleCause } from "./practice/channels";
/**
 * Server-side data for channel, cause and post pages: what search engines and link previews read, and
 * the first thing a person sees when they open a shared link without an account. Public endpoints only.
 */
import type { CauseView, ChannelView, PostView } from "@peebee/shared";
import { SITE_URL } from "./public-share";

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");

async function getJson<T>(path: string, practice = false): Promise<T | null> {
  try {
    if (practice) {
      if (path === "/public/causes") return { causes: [sampleCause()] } as T;
      if (path.startsWith("/public/causes/")) return { cause: sampleCause() } as T;
      return practiceSpotlightPosts(`/v1${path}`, "GET", new URLSearchParams()) as T | null;
    }
    const res = await fetch(`${API_URL}/v1${path}`, { next: { revalidate: 60 } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const channelPath = (handle: string) => `/c/${encodeURIComponent(handle)}`;
export const causePath = (slug: string) => `/give/${encodeURIComponent(slug)}`;
export const postPath = (id: string) => `/post/${encodeURIComponent(id)}`;

export async function fetchPublicChannel(handle: string, practice = false): Promise<{ channel: ChannelView } | null> {
  return getJson<{ channel: ChannelView }>(`/public/channels/${encodeURIComponent(handle)}`, practice);
}
export async function fetchPublicCause(slug: string, practice = false): Promise<{ cause: CauseView } | null> {
  return getJson<{ cause: CauseView }>(`/public/causes/${encodeURIComponent(slug)}`, practice);
}
export async function fetchPublicCauses(practice = false): Promise<{ causes: CauseView[] } | null> {
  return getJson<{ causes: CauseView[] }>(`/public/causes`, practice);
}
export async function fetchPublicPost(id: string, practice = false): Promise<{ post: PostView } | null> {
  return getJson<{ post: PostView }>(`/posts/${encodeURIComponent(id)}`, practice);
}

export function clipText(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length)}…`;
}

export const siteUrl = (path: string) => `${SITE_URL}${path}`;
