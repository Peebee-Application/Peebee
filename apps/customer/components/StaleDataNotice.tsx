"use client";

import { useSyncExternalStore } from "react";
import { serverStaleSnapshot, staleSnapshot, subscribeStale } from "../lib/stale-cache";
import { useNetworkStatus } from "../lib/use-network-status";

/** A quiet line under the offline banner. It does not change the header or the nav. */
export function StaleDataNotice() {
  const online = useNetworkStatus();
  const saved = useSyncExternalStore(subscribeStale, staleSnapshot, serverStaleSnapshot);
  if (!online || (!saved.public && !saved.personal)) return null;
  return (
    <div role="status" className="bg-[rgb(var(--surface-muted))] px-3 py-1.5 text-center text-xs font-semibold text-ink-500">
      {saved.personal
        ? "Showing your saved orders and wallet. Payments and changes wait until Peebee is back."
        : "Showing saved Peebee while we reconnect."}
    </div>
  );
}
