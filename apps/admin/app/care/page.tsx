"use client";

import { useCallback, useEffect, useState } from "react";
import type { CareAdminIncident, CareBookingPolicies, CareFeatureFlags, CareSubscriptionPlan } from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

type AdminTab = "verifications" | "flags" | "plans" | "dashboard" | "history";

export default function AdminCarePage() {
  const [tab, setTab] = useState<AdminTab>("verifications");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [flags, setFlags] = useState<CareFeatureFlags | null>(null);
  const [policies, setPolicies] = useState<CareBookingPolicies | null>(null);
  const [plans, setPlans] = useState<CareSubscriptionPlan[]>([]);
  const [pending, setPending] = useState<{
    facilities: Array<{ id: string; name: string; facility_type: string; license_number: string; district: string }>;
    practitioners: Array<{ id: string; full_name: string; registration_number: string; practitioner_type: string }>;
    affiliations: Array<{ id: string; practitioner_name: string; facility_name: string; consultation_fee_ugx: number }>;
  }>({ facilities: [], practitioners: [], affiliations: [] });
  const [history, setHistory] = useState<Array<{ id: string; entity_type: string; entity_id: string; previous_status: string | null; new_status: string; notes: string; created_at: string }>>([]);
  const [dashboard, setDashboard] = useState<{ appointments_by_status: Array<{ status: string; cnt: number }>; open_incidents: number }>({
    appointments_by_status: [],
    open_incidents: 0,
  });
  const [incidents, setIncidents] = useState<CareAdminIncident[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [flagRes, polRes, planRes, pendRes, histRes, dashRes, incRes] = await Promise.all([
        api.careAdminFeatureFlags(),
        api.careAdminPolicies(),
        api.careSubscriptionPlans(),
        api.careAdminPendingVerifications(),
        api.careAdminVerificationHistory(),
        api.careAdminDashboard(),
        api.careAdminIncidents(),
      ]);
      setFlags(flagRes.flags);
      setPolicies(polRes.policies);
      setPlans(planRes.plans ?? []);
      setPending(pendRes);
      setHistory(histRes.history ?? []);
      setDashboard(dashRes);
      setIncidents(incRes.incidents ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleVerify = async (entityType: "facility" | "practitioner" | "affiliation", id: string, status: "verified" | "rejected" | "suspended") => {
    setError(null);
    try {
      await api.careAdminVerify(entityType, id, { status, notes: `Admin marked ${status}` });
      setNotice(`${entityType} ${id} set to ${status}.`);
      await loadAll();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleToggleFlag = async (key: keyof CareFeatureFlags, value: boolean) => {
    setError(null);
    try {
      const res = await api.careAdminUpdateFeatureFlags({ [key]: value });
      setFlags(res.flags);
      setNotice(`Feature flag ${key} updated to ${String(value)}.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policies) return;
    setError(null);
    try {
      const res = await api.careAdminUpdatePolicies(policies);
      setPolicies(res.policies);
      setNotice("Booking and queue policies saved.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleResolveIncident = async (id: string) => {
    setError(null);
    try {
      await api.careAdminResolveIncident(id, { status: "resolved", resolution_notes: "Resolved by Care Admin" });
      setNotice(`Incident ${id} resolved.`);
      await loadAll();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Peebee Care — Admin Control Centre</h1>
        <button type="button" onClick={() => void loadAll()} className="rounded-xl border px-3 py-1.5 text-xs font-medium">
          Refresh
        </button>
      </div>

      <div className="filter-bar" role="tablist" aria-label="Admin Care sections">
        {(
          [
            ["verifications", `Verifications (${pending.facilities.length + pending.practitioners.length + pending.affiliations.length})`],
            ["flags", "Feature Gates & Policies"],
            ["plans", "Subscription Plans"],
            ["dashboard", "Dashboard & Incidents"],
            ["history", "Verification History"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className="px-4 py-2 text-sm font-medium whitespace-nowrap"
          >
            {label}
          </button>
        ))}
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}
      {loading && <p className="text-sm text-neutral-500">Loading Care administration data…</p>}

      {tab === "verifications" && (
        <section className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Pending Facilities ({pending.facilities.length})</h2>
            {pending.facilities.length === 0 ? (
              <p className="text-sm text-neutral-500">No pending facilities.</p>
            ) : (
              pending.facilities.map((f) => (
                <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                  <div>
                    <p className="font-medium text-sm">{f.name} ({f.facility_type})</p>
                    <p className="text-xs text-neutral-500">License: {f.license_number} · {f.district}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void handleVerify("facility", f.id, "verified")} className="rounded-lg bg-neutral-900 px-3 py-1 text-xs text-white">Verify</button>
                    <button type="button" onClick={() => void handleVerify("facility", f.id, "rejected")} className="rounded-lg border border-red-300 px-3 py-1 text-xs text-red-700">Reject</button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Pending Practitioners ({pending.practitioners.length})</h2>
            {pending.practitioners.length === 0 ? (
              <p className="text-sm text-neutral-500">No pending practitioners.</p>
            ) : (
              pending.practitioners.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                  <div>
                    <p className="font-medium text-sm">{p.full_name} ({p.practitioner_type})</p>
                    <p className="text-xs text-neutral-500">Reg: {p.registration_number}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void handleVerify("practitioner", p.id, "verified")} className="rounded-lg bg-neutral-900 px-3 py-1 text-xs text-white">Verify</button>
                    <button type="button" onClick={() => void handleVerify("practitioner", p.id, "rejected")} className="rounded-lg border border-red-300 px-3 py-1 text-xs text-red-700">Reject</button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Pending Affiliations ({pending.affiliations.length})</h2>
            {pending.affiliations.length === 0 ? (
              <p className="text-sm text-neutral-500">No pending affiliations.</p>
            ) : (
              pending.affiliations.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                  <div>
                    <p className="font-medium text-sm">{a.practitioner_name} @ {a.facility_name}</p>
                    <p className="text-xs text-neutral-500">Fee: UGX {Number(a.consultation_fee_ugx).toLocaleString()}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void handleVerify("affiliation", a.id, "verified")} className="rounded-lg bg-neutral-900 px-3 py-1 text-xs text-white">Approve</button>
                    <button type="button" onClick={() => void handleVerify("affiliation", a.id, "rejected")} className="rounded-lg border border-red-300 px-3 py-1 text-xs text-red-700">Reject</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {tab === "flags" && (
        <section className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Server-Enforced Feature Gates (Phase 2 Clinical Default OFF)</h2>
            {flags && (
              <div className="space-y-2">
                {(Object.entries(flags) as Array<[keyof CareFeatureFlags, boolean]>).map(([k, v]) => (
                  <label key={k} className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm">
                    <span>{k}</span>
                    <input type="checkbox" checked={v} onChange={(e) => void handleToggleFlag(k, e.target.checked)} />
                  </label>
                ))}
              </div>
            )}
          </div>

          {policies && (
            <form onSubmit={handleSavePolicies} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
              <h2 className="text-base font-semibold">Booking & Queue Policies</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs space-y-1">
                  <span>Min notice (mins)</span>
                  <input type="number" value={policies.min_notice_minutes} onChange={(e) => setPolicies({ ...policies, min_notice_minutes: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
                <label className="text-xs space-y-1">
                  <span>Free cancel window (hours)</span>
                  <input type="number" value={policies.free_cancel_hours} onChange={(e) => setPolicies({ ...policies, free_cancel_hours: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
                <label className="text-xs space-y-1">
                  <span>Subscription grace period (days)</span>
                  <input type="number" value={policies.grace_period_days} onChange={(e) => setPolicies({ ...policies, grace_period_days: Number(e.target.value) })} className="w-full rounded-xl border px-3 py-2 text-sm" />
                </label>
              </div>
              <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
                Save Policies
              </button>
            </form>
          )}
        </section>
      )}

      {tab === "plans" && (
        <section className="space-y-3">
          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Software Subscription Packages (Fixed SaaS — Zero Consultation Commissions)</h2>
            {plans.length === 0 ? (
              <p className="text-sm text-neutral-500">No subscription plans loaded.</p>
            ) : (
              plans.map((p, idx) => (
                <div key={p.code} className="rounded-xl border p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">{p.name} <span className="text-xs font-mono text-neutral-500">({p.code})</span></p>
                      <p className="text-xs text-neutral-500">Target: {p.target_type}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await api.careAdminUpdatePlan(p.code, {
                            monthly_fee_ugx: Number(p.monthly_fee_ugx),
                            sms_allowance: Number(p.sms_allowance),
                            additional_sms_fee_ugx: Number(p.additional_sms_fee_ugx),
                            max_staff_seats: Number(p.max_staff_seats),
                            max_doctors: Number(p.max_doctors),
                          });
                          setNotice(`Saved subscription plan ${p.name}.`);
                          await loadAll();
                        } catch (e) {
                          setError(errorMessage(e));
                        }
                      }}
                      className="rounded-xl bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      Save Plan
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                    <label className="space-y-1">
                      <span>Monthly UGX</span>
                      <input
                        type="number"
                        value={p.monthly_fee_ugx}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, monthly_fee_ugx: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-lg border px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>SMS Cap</span>
                      <input
                        type="number"
                        value={p.sms_allowance}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, sms_allowance: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-lg border px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>Extra SMS UGX</span>
                      <input
                        type="number"
                        value={p.additional_sms_fee_ugx}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, additional_sms_fee_ugx: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-lg border px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>Max Staff</span>
                      <input
                        type="number"
                        value={p.max_staff_seats}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, max_staff_seats: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-lg border px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="space-y-1">
                      <span>Max Doctors</span>
                      <input
                        type="number"
                        value={p.max_doctors}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, max_doctors: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full rounded-lg border px-2 py-1 text-sm"
                      />
                    </label>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {tab === "dashboard" && (
        <section className="space-y-4">
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-2 text-base font-semibold">Operational Overview (Metadata Only — No Clinical Data)</h2>
            <p className="text-sm text-neutral-600">Open incidents: {dashboard.open_incidents}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {dashboard.appointments_by_status.map((row) => (
                <div key={row.status} className="rounded-xl border px-3 py-2 text-xs">
                  <span className="font-semibold uppercase">{row.status}:</span> {row.cnt}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
            <h2 className="text-base font-semibold">Complaints & Incidents ({incidents.length})</h2>
            {incidents.length === 0 ? (
              <p className="text-sm text-neutral-500">No operational incidents reported.</p>
            ) : (
              incidents.map((inc) => (
                <div key={inc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                  <div>
                    <p className="text-sm font-medium">{inc.category} · {inc.status.toUpperCase()}</p>
                    <p className="text-xs text-neutral-600">{inc.description}</p>
                  </div>
                  {inc.status !== "resolved" && inc.status !== "closed" && (
                    <button type="button" onClick={() => void handleResolveIncident(inc.id)} className="rounded-lg bg-neutral-900 px-3 py-1 text-xs text-white">
                      Resolve
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {tab === "history" && (
        <section className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
          <h2 className="text-base font-semibold">Verification Audit Trail</h2>
          {history.length === 0 ? (
            <p className="text-sm text-neutral-500">No verification records yet.</p>
          ) : (
            history.map((h) => (
              <div key={h.id} className="rounded-xl border p-3 text-xs">
                <p className="font-medium">
                  {h.entity_type} {h.entity_id}: {h.previous_status ?? "none"} → {h.new_status}
                </p>
                <p className="text-neutral-500">{h.notes} · {h.created_at}</p>
              </div>
            ))
          )}
        </section>
      )}
    </main>
  );
}
