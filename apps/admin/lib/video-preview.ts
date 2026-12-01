/** Derive player addresses from platform IDs, never from arbitrary iframe markup. */
export function videoPreview(url: string): { platform: "youtube" | "tiktok"; src: string } | null {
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
  } catch { /* No playable source. */ }
  return null;
}
