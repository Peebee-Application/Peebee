"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type {
  CareDisplayToken,
  CareFacilityService,
  CareServiceAvailability,
  CareServiceCategory,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

export function Wave1PartnerPanel({ facilityId }: { facilityId: string }) {
  const [tokens, setTokens] = useState<CareDisplayToken[]>([]);
  const [services, setServices] = useState<CareFacilityService[]>([]);
  const [analytics, setAnalytics] = useState<{
    total_appointments: number;
    confirmation_rate_percent: number;
    no_show_rate_percent: number;
    walk_in_count: number;
    avg_delay_minutes: number;
  } | null>(null);
  const [roomLabel, setRoomLabel] = useState("Main Waiting Room");
  const [svcCategory, setSvcCategory] = useState<CareServiceCategory>("laboratory");
  const [svcName, setSvcName] = useState("");
  const [svcPrice, setSvcPrice] = useState("25000");
  const [svcPrep, setSvcPrep] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!facilityId) return;
    setError(null);
    try {
      const [tRes, sRes, aRes] = await Promise.all([
        api.carePartnerDisplayTokens(facilityId),
        api.carePartnerFacilityServices(facilityId),
        api.carePartnerAnalytics(facilityId).catch(() => null),
      ]);
      setTokens(tRes.tokens ?? []);
      setServices(sRes.services ?? []);
      setAnalytics(aRes);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [facilityId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!facilityId) {
    return <p className="rounded-2xl bg-white p-6 text-sm text-neutral-600">Register and select a facility first to manage TV displays and diagnostic services.</p>;
  }

  return (
    <section className="space-y-5">
      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      {analytics && (
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-semibold">Facility Operational Analytics (Anonymized — Zero PII)</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-center">
            <div className="rounded-xl border p-3"><p className="text-xl font-bold">{analytics.total_appointments}</p><p className="text-[11px] text-neutral-500">Total Visits</p></div>
            <div className="rounded-xl border p-3"><p className="text-xl font-bold">{analytics.confirmation_rate_percent}%</p><p className="text-[11px] text-neutral-500">Confirmed</p></div>
            <div className="rounded-xl border p-3"><p className="text-xl font-bold">{analytics.no_show_rate_percent}%</p><p className="text-[11px] text-neutral-500">No-Show Rate</p></div>
            <div className="rounded-xl border p-3"><p className="text-xl font-bold">{analytics.walk_in_count}</p><p className="text-[11px] text-neutral-500">Walk-Ins</p></div>
            <div className="rounded-xl border p-3"><p className="text-xl font-bold">{analytics.avg_delay_minutes}m</p><p className="text-[11px] text-neutral-500">Avg Delay</p></div>
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Waiting-Room Queue Display (TV / Tablet Mode)</h2>
        <p className="text-xs text-neutral-600">Generate a zero-login display link for your waiting room screen. Shows only anonymized ticket numbers—never patient names.</p>
        <div className="flex flex-wrap gap-2">
          <input type="text" value={roomLabel} onChange={(e) => setRoomLabel(e.target.value)} placeholder="Room label" className="flex-1 rounded-xl border px-3 py-2 text-sm" />
          <button
            type="button"
            onClick={async () => {
              try {
                await api.carePartnerCreateDisplayToken({ facility_id: facilityId, room_label: roomLabel });
                setNotice("Waiting-room display token created.");
                await load();
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
            className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white"
          >
            Generate Display Link
          </button>
        </div>

        {tokens.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
            <div>
              <p className="font-semibold">{t.room_label}</p>
              <p className="font-mono text-neutral-500">{t.token}</p>
            </div>
            <div className="flex gap-2">
              <Link
                href={`/care/display/${facilityId}?token=${encodeURIComponent(t.token)}`}
                target="_blank"
                className="rounded-lg bg-neutral-900 px-3 py-1 text-white"
              >
                Open TV Screen
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await api.carePartnerRevokeDisplayToken(t.id);
                  setNotice("Display token revoked.");
                  await load();
                }}
                className="rounded-lg border border-red-300 px-3 py-1 text-red-700"
              >
                Revoke
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Diagnostics, Lab, Imaging & Clinic Services Catalogue</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.carePartnerAddService(facilityId, {
                category: svcCategory,
                service_name: svcName.trim(),
                price_ugx: Number(svcPrice) || 0,
                prep_instructions: svcPrep.trim(),
              });
              setSvcName("");
              setSvcPrep("");
              setNotice("Service added to verified directory.");
              await load();
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
          className="grid grid-cols-1 gap-2 sm:grid-cols-4"
        >
          <select value={svcCategory} onChange={(e) => setSvcCategory(e.target.value as CareServiceCategory)} className="rounded-xl border px-3 py-2 text-sm">
            <option value="laboratory">Laboratory</option>
            <option value="imaging">Imaging</option>
            <option value="dental">Dental</option>
            <option value="optical">Optical</option>
            <option value="vaccination">Vaccination</option>
          </select>
          <input type="text" required placeholder="Service (e.g. CBC, Ultrasound)" value={svcName} onChange={(e) => setSvcName(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
          <input type="number" required placeholder="Price (UGX)" value={svcPrice} onChange={(e) => setSvcPrice(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">Add Service</button>
        </form>

        <div className="space-y-2">
          {services.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
              <div>
                <p className="font-semibold">{s.service_name} ({s.category})</p>
                <p className="text-neutral-600">UGX {Number(s.price_ugx).toLocaleString()} · Status: {s.availability_status.replace("_", " ")}</p>
              </div>
              <select
                aria-label={`Availability for ${s.service_name}`}
                value={s.availability_status}
                onChange={async (e) => {
                  const next = e.target.value as CareServiceAvailability;
                  await api.carePartnerUpdateServiceAvailability(s.id, next);
                  setNotice(`Updated ${s.service_name} to ${next}.`);
                  await load();
                }}
                className="rounded-lg border px-2 py-1 text-xs"
              >
                <option value="available">Available</option>
                <option value="reagents_out">Reagents Out</option>
                <option value="equipment_maintenance">Equipment Maintenance</option>
                <option value="unavailable">Unavailable</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
