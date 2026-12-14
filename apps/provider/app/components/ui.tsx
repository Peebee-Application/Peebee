import type { Tone } from "./services";

export function StatusChip({ label, tone }: { label: string; tone: Tone }) {
  return <span className={`pv-chip pv-chip--${tone}`}><span className="pv-dot" aria-hidden />{label}</span>;
}

export function StatusDot({ tone, label }: { tone: Tone | "none"; label?: string }) {
  return <span className={`pv-dot pv-dot--${tone}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export function SkeletonRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return <div className="pv-card pv-skeleton-card" role="status" aria-label={label}>
    {Array.from({ length: rows }, (_, index) => <div className="pv-skeleton-row" key={index}>
      <span className="pv-skel pv-skel--icon" /><span className="pv-skel-lines"><span className="pv-skel pv-skel--line" /><span className="pv-skel pv-skel--short" /></span>
    </div>)}
  </div>;
}

export function SkeletonTiles({ count = 6 }: { count?: number }) {
  return <div className="pv-tiles" aria-hidden>{Array.from({ length: count }, (_, index) => <div className="pv-tile pv-tile--skeleton" key={index}><span className="pv-skel pv-skel--icon" /><span className="pv-skel-lines"><span className="pv-skel pv-skel--line" /><span className="pv-skel pv-skel--short" /></span></div>)}</div>;
}
