"use client";

import { donationCountLabel } from "../../lib/fundraiser-count";

import type { CauseView } from "@peebee/shared";
import Link from "next/link";
import { ugx } from "../../lib/channels";

import { ProgressBar } from "@peebee/shared/creator-studio/display";
export { ProgressBar };

export function CauseCard({ cause }: { cause: CauseView }) {
  return (
    <Link href={`/give/${cause.slug}`} className="block overflow-hidden rounded-3xl bg-[rgb(var(--surface-card))] shadow-sm transition active:scale-[0.99]">
      {cause.coverUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={cause.coverUrl} alt="" className="h-40 w-full object-cover" />}
      <div className="space-y-2 p-4">
        <h2 className="text-base font-bold text-ink">{cause.title}</h2>
        <ProgressBar percent={cause.percent} />
        <p className="text-sm text-ink"><strong>{ugx(cause.raisedUgx)}</strong> <span className="text-ink-500">of {ugx(cause.goalUgx)} · {donationCountLabel(cause.donorCount)}{cause.status === "live" ? ` · ${cause.daysLeft} days left` : ""}</span></p>
      </div>
    </Link>
  );
}
