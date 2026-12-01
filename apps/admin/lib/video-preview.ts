import type { ImportPlatform } from "./stream-imports";
/** Derive player addresses from platform IDs, never from arbitrary iframe markup. */
export function videoPreview(url: string): { platform: ImportPlatform; src: string } | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const host = u.hostname.replace(/^www\./, "");
    if (["youtube.com", "m.youtube.com", "youtu.be"].includes(host)) {
      const id = host === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v") ?? u.pathname.match(/^\/shorts\/([\w-]+)\/?$/)?.[1];
      if (id && /^[\w-]{11}$/.test(id)) return { platform: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0` };
    }
    const id = host === "tiktok.com" ? u.pathname.match(/^\/@[\w.-]+\/video\/(\d+)\/?$/)?.[1] : null;
    if (id) return { platform: "tiktok", src: `https://www.tiktok.com/player/v1/${id}?autoplay=1&description=0&music_info=0` };
    const tweet = ["x.com", "twitter.com", "mobile.twitter.com"].includes(host) ? u.pathname.match(/^\/(?:[\w]{1,15}|i\/web)\/status\/(\d+)(?:\/video\/\d+)?\/?$/)?.[1] : null;
    if (tweet) return { platform: "x", src: `https://platform.twitter.com/embed/Tweet.html?id=${tweet}&dnt=true` };
    const reel = host === "instagram.com" ? u.pathname.match(/^\/(?:reel|reels|p)\/([\w-]+)\/?$/)?.[1] : null;
    if (reel) return { platform: "instagram", src: `https://www.instagram.com/reel/${reel}/embed/` };
    const facebook = ["facebook.com", "m.facebook.com", "web.facebook.com"].includes(host) ? u.pathname.match(/^\/reel\/(\d+)\/?$/)?.[1] ?? u.pathname.match(/^\/[\w.-]+\/videos\/(\d+)\/?$/)?.[1] ?? (u.pathname === "/watch/" || u.pathname === "/watch" ? u.searchParams.get("v") : null) : null;
    if (facebook && /^\d+$/.test(facebook)) return { platform: "facebook", src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(`https://www.facebook.com/reel/${facebook}/`)}&show_text=false&autoplay=true` };
  } catch { /* No playable source. */ }
  return null;
}
