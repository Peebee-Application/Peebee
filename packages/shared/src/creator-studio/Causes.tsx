"use client";

import type { CauseView } from "../index.js";
import { useCallback, useEffect, useState } from "react";
import { ProgressBar } from "./display.js";
import { Card, Notice } from "./ui.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { ugx } from "./format.js";

const STATUS: Record<string, string> = { draft: "Draft", submitted: "Waiting for approval", live: "Live", rejected: "Needs changes", ended: "Ended", closed: "Closed", frozen: "On hold" };

export default function CausesPage() {
  // Campaigns are created and managed in the Clarion workspace; the studio only lists them.
  const { api } = useStudio();
  const { channel, config, loading } = useMyChannel();
  const [causes, setCauses] = useState<CauseView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { api.myCauses().then((r) => setCauses(r.causes)).catch((e) => setError(errorMessage(e))); }, [api]);
  useEffect(() => { if (channel && config?.causes?.enabled) load(); }, [channel, config, load]);

  if (loading) return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;
  if (!channel) return <Notice tone="info">Open a channel first to raise money for a cause.</Notice>;
  if (!config?.causes?.enabled) return <Notice tone="info">Causes are not available yet.</Notice>;

  return (
    <div className="space-y-4">
      <h1 className="page-title">Causes</h1>
      {error && <Notice tone="error">{error}</Notice>}
      {causes?.length === 0 && <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-6 text-center text-sm text-ink-500">No causes yet.</p>}
      {causes?.map((c) => (
        <StudioLink key={c.id} href={`/clarion/campaigns/mine/${encodeURIComponent(c.id)}`} className="block">
          <Card>
            <div className="flex items-start justify-between gap-3"><h2 className="text-base font-bold text-ink">{c.title}</h2><span className="shrink-0 rounded-full bg-gold/15 px-3 py-1 text-xs font-bold text-gold">{STATUS[c.status] ?? c.status}</span></div>
            <ProgressBar percent={c.percent} />
            <p className="text-sm text-ink"><strong>{ugx(c.raisedUgx)}</strong> <span className="text-ink-500">of {ugx(c.goalUgx)} · {c.donorCount} donors{c.status === "live" ? ` · ${c.daysLeft} days left` : ""}</span></p>
          </Card>
        </StudioLink>
      ))}
    </div>
  );
}
