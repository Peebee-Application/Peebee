/** Avatar with initials when there is no picture. */
export function Avatar({ name, url, size = 40 }: { name: string; url: string | null; size?: number }) {
  const initials = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-gold/20 text-xs font-bold text-gold" style={{ width: size, height: size }} aria-hidden>{initials}</span>
  );
}

/** The money bar shared by a cause card and a cause page. */
export function ProgressBar({ percent, label }: { percent: number; label?: string }) {
  return (
    <div role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progress towards the goal"} className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
      <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${Math.max(2, percent)}%` }} />
    </div>
  );
}

