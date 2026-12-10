export const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString()}`;

/** "5m", "3h", "2d" — how long ago, kept short for cards. */
export function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const t = new Date(`${iso.replace(" ", "T")}${/Z|[+-]\d\d:?\d\d$/.test(iso) ? "" : "Z"}`).getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 2_592_000) return `${Math.floor(s / 86_400)}d`;
  return new Date(t).toLocaleDateString();
}

export const compactNumber = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(n));

