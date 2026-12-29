"use client";

import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { CareDisplaySnapshot } from "@peebee/shared";
import { api, errorMessage } from "../../../../lib/api";

/**
 * Zero-login Waiting-Room Queue Display (TV / Tablet Mode).
 * Privacy rule: renders ONLY anonymized ticket numbers, room label, and clinic delay.
 * Never displays patient names, phone numbers, booking refs, or clinical reasons.
 */
export default function CareWaitingRoomDisplayPage() {
  const params = useParams<{ facilityId: string }>();
  const searchParams = useSearchParams();
  const facilityId = params?.facilityId ?? "";
  const token = searchParams.get("token") ?? "";

  const [snapshot, setSnapshot] = useState<CareDisplaySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>("");

  const refresh = useCallback(async () => {
    if (!facilityId || !token) {
      setError("Missing facility ID or display pairing token.");
      return;
    }
    try {
      const data = await api.careDisplayQueue(facilityId, token);
      setSnapshot(data);
      setError(null);
      setLastUpdated(new Date().toLocaleTimeString("en-UG", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [facilityId, token]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return (
    <main className="min-h-screen bg-neutral-950 px-6 py-8 text-white">
      <header className="mx-auto mb-8 flex max-w-6xl flex-wrap items-center justify-between gap-4 border-b border-neutral-800 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">Peebee Care · Live Waiting Room</p>
          <h1 className="text-3xl font-bold">{snapshot?.facility_name ?? "Clinic Queue Display"}</h1>
          {snapshot?.room_label && <p className="text-sm text-neutral-400">{snapshot.room_label} · {snapshot.date} ({snapshot.timezone})</p>}
        </div>
        <div className="text-right">
          {snapshot && snapshot.max_delay_minutes > 0 && (
            <div className="mb-1 rounded-xl bg-amber-500/20 px-4 py-2 text-sm font-semibold text-amber-300">
              Estimated clinic delay: +{snapshot.max_delay_minutes} min
            </div>
          )}
          {lastUpdated && <p className="text-xs text-neutral-500">Updated {lastUpdated}</p>}
        </div>
      </header>

      {error && (
        <div role="alert" className="mx-auto mb-6 max-w-6xl rounded-2xl border border-red-500/40 bg-red-950/60 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-emerald-500/30 bg-emerald-950/30 p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-widest text-emerald-300">Now Serving</h2>
          {!snapshot || snapshot.now_serving.length === 0 ? (
            <p className="text-xl text-neutral-400">Stand by for the next call…</p>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {snapshot.now_serving.map((item) => (
                <div key={item.ticket_number} className="rounded-2xl bg-emerald-500/20 p-6 text-center">
                  <p className="text-5xl font-black tracking-wider text-white">{item.ticket_number}</p>
                  <p className="mt-2 text-xs font-semibold uppercase tracking-widest text-emerald-200">{item.status}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-neutral-800 bg-neutral-900/70 p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-widest text-neutral-400">Waiting Queue</h2>
          {!snapshot || snapshot.waiting.length === 0 ? (
            <p className="text-lg text-neutral-500">No tickets currently waiting.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {snapshot.waiting.map((item) => (
                <div key={item.ticket_number} className="rounded-2xl border border-neutral-700 bg-neutral-800/80 p-4 text-center">
                  <p className="text-2xl font-bold">{item.ticket_number}</p>
                  {item.is_priority && <p className="mt-1 text-[10px] font-semibold uppercase text-amber-300">Priority</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
