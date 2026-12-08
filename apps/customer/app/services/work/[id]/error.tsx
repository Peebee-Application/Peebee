"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Last-resort screen for the job page: a render error shows this instead of a blank page. */
export default function WorkJobError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Work job page failed to render", error);
  }, [error]);
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-4 px-5 text-center text-ink">
      <h1 className="page-title">We couldn&apos;t show this job</h1>
      <p className="text-sm text-ink-500">Something went wrong loading this job. Try again, or go back to your jobs.</p>
      <div className="flex gap-3">
        <button type="button" onClick={reset} className="rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream">Try again</button>
        <Link href="/services/work" className="rounded-full border border-[var(--border-faint)] px-5 py-3 text-sm font-bold text-ink">My jobs</Link>
      </div>
    </main>
  );
}
