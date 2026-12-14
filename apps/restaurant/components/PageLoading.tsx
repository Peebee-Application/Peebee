/** A calm skeleton while a screen loads, instead of a line of plain text. */
export function PageLoading({ label, inline = false }: { label: string; inline?: boolean }) {
  return (
    <div role="status" aria-live="polite" className={inline ? "grid gap-3" : "grid gap-3 px-4 py-6"}>
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map(row => (
        <div key={row} aria-hidden className="h-24 animate-pulse rounded-3xl bg-[rgb(var(--surface-muted))]" />
      ))}
    </div>
  );
}
