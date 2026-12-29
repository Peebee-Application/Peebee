"use client";

import type {
  CareAdminIncident,
  CareBookingPolicies,
  CareFeatureFlags,
} from "@peebee/shared";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  Link2,
  Stethoscope,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  KpiCard,
  SectionCard,
  SegmentedControl,
  StatusPill,
  ToolbarSearch,
} from "../../components/ui/AdminKit";
import { Switch } from "../../components/ui/Switch";
import { api, errorMessage } from "../../lib/api";

type TopTab = "verification" | "settings";
type QueueStatus = "pending" | "approved" | "rejected";
type ApplicantKind = "all" | "facility" | "practitioner" | "affiliation";

export default function AdminCarePage() {
  const [topTab, setTopTab] = useState<TopTab>("verification");
  const [statusTab, setStatusTab] = useState<QueueStatus>("pending");
  const [kindFilter, setKindFilter] = useState<ApplicantKind>("all");
  const [kindOpen, setKindOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [flags, setFlags] = useState<CareFeatureFlags | null>(null);
  const [policies, setPolicies] = useState<CareBookingPolicies | null>(null);
  const [pending, setPending] = useState<{
    facilities: Array<{ id: string; name: string; facility_type: string; license_number: string; district: string }>;
    practitioners: Array<{ id: string; full_name: string; registration_number: string; practitioner_type: string }>;
    affiliations: Array<{ id: string; practitioner_name: string; facility_name: string; consultation_fee_ugx: number }>;
  }>({ facilities: [], practitioners: [], affiliations: [] });
  const [history, setHistory] = useState<
    Array<{
      id: string;
      entity_type: string;
      entity_id: string;
      previous_status: string | null;
      new_status: string;
      notes: string;
      created_at: string;
    }>
  >([]);
  const [incidents, setIncidents] = useState<CareAdminIncident[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [flagRes, polRes, pendRes, histRes, incRes] = await Promise.all([
        api.careAdminFeatureFlags(),
        api.careAdminPolicies(),
        api.careAdminPendingVerifications(),
        api.careAdminVerificationHistory(),
        api.careAdminIncidents(),
      ]);
      setFlags(flagRes.flags);
      setPolicies(polRes.policies);
      setPending(pendRes);
      setHistory(histRes.history ?? []);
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

  const handleVerify = async (
    entityType: "facility" | "practitioner" | "affiliation",
    id: string,
    status: "verified" | "rejected"
  ) => {
    setError(null);
    try {
      await api.careAdminVerify(entityType, id, { status, notes: `Admin marked ${status}` });
      setNotice(`Applicant marked ${status}.`);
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
      setNotice("Feature gate updated.");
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
      setNotice("Care booking policies saved.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const verifiedCount = useMemo(
    () => history.filter((h) => h.new_status === "verified").length,
    [history]
  );

  const pendingRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [
      ...pending.facilities.map((f) => ({
        id: f.id,
        kind: "facility" as const,
        name: f.name,
        typeLabel: "Facility",
        area: f.district || f.facility_type,
        submitted: f.license_number ? `Lic. ${f.license_number}` : "Pending",
      })),
      ...pending.practitioners.map((p) => ({
        id: p.id,
        kind: "practitioner" as const,
        name: p.full_name,
        typeLabel: "Practitioner",
        area: p.practitioner_type,
        submitted: p.registration_number ? `Reg. ${p.registration_number}` : "Pending",
      })),
      ...pending.affiliations.map((a) => ({
        id: a.id,
        kind: "affiliation" as const,
        name: `${a.practitioner_name} @ ${a.facility_name}`,
        typeLabel: "Affiliation",
        area: `UGX ${Number(a.consultation_fee_ugx).toLocaleString()}`,
        submitted: "Pending",
      })),
    ];
    return list.filter((row) => {
      if (kindFilter !== "all" && row.kind !== kindFilter) return false;
      if (q && !`${row.name} ${row.typeLabel} ${row.area}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pending, kindFilter, search]);

  const historyRows = useMemo(() => {
    const target = statusTab === "approved" ? "verified" : "rejected";
    const q = search.trim().toLowerCase();
    return history.filter((h) => {
      if (h.new_status !== target) return false;
      if (kindFilter !== "all" && h.entity_type !== kindFilter) return false;
      if (q && !`${h.entity_id} ${h.entity_type} ${h.notes}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [history, statusTab, kindFilter, search]);

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="People & Access"
        title="Peebee Care"
        actions={
          <SegmentedControl
            label="Care view"
            value={topTab}
            onChange={setTopTab}
            options={[
              { id: "verification", label: "Verification" },
              { id: "settings", label: "Settings" },
            ]}
          />
        }
      />

      {notice && (
        <div className="rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* 4 KPI Cards matching care.png */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          icon={Building2}
          label="Facilities pending"
          value={pending.facilities.length}
          sub={pending.facilities.length > 0 ? "Awaiting review" : "All clear"}
          subTone={pending.facilities.length > 0 ? "gold" : "muted"}
        />
        <KpiCard
          icon={Stethoscope}
          label="Practitioners pending"
          value={pending.practitioners.length}
          sub={pending.practitioners.length > 0 ? "Awaiting review" : "All clear"}
          subTone={pending.practitioners.length > 0 ? "gold" : "muted"}
        />
        <KpiCard
          icon={Link2}
          label="Affiliations pending"
          value={pending.affiliations.length}
          sub={`${incidents.filter((i) => i.status !== "resolved").length} open incidents`}
        />
        <KpiCard
          icon={CheckCircle2}
          label="Verified"
          value={verifiedCount}
          sub="Approved records"
          subTone="green"
        />
      </div>

      {topTab === "verification" ? (
        <>
          {/* Toolbar */}
          <div className="admin-toolbar">
            <ToolbarSearch
              value={search}
              onChange={setSearch}
              placeholder="Search applicants"
            />
            <div className="relative">
              <button
                type="button"
                onClick={() => setKindOpen((v) => !v)}
                className="admin-btn-secondary h-10 px-3.5 text-xs"
              >
                <span className="text-ink-500">Type</span>
                <span className="font-bold text-ink capitalize">{kindFilter}</span>
                <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
              </button>
              {kindOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setKindOpen(false)} aria-hidden />
                  <div className="absolute left-0 z-20 mt-2 w-44 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
                    {(["all", "facility", "practitioner", "affiliation"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setKindFilter(k);
                          setKindOpen(false);
                        }}
                        className={`block w-full rounded-xl px-3 py-2 text-left text-xs capitalize ${
                          kindFilter === k ? "bg-[#f5f0df] font-bold text-ink" : "font-medium text-ink hover:bg-black/[0.03]"
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <SegmentedControl
              label="Status"
              value={statusTab}
              onChange={setStatusTab}
              options={[
                { id: "pending", label: "Pending" },
                { id: "approved", label: "Approved" },
                { id: "rejected", label: "Rejected" },
              ]}
            />

            <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
              {statusTab === "pending"
                ? `${pendingRows.length} pending`
                : `${historyRows.length} ${statusTab}`}
            </span>
          </div>

          {/* Applicants Table */}
          <div className="admin-table-card overflow-x-auto">
            {loading && pendingRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-500">Loading…</div>
            ) : statusTab === "pending" ? (
              pendingRows.length === 0 ? (
                <p className="py-12 text-center text-sm text-ink-500">No pending applicants.</p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Applicant</th>
                      <th>Type</th>
                      <th>Area / Details</th>
                      <th>Reference</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingRows.map((row) => (
                      <tr key={`${row.kind}-${row.id}`}>
                        <td>
                          <div className="flex items-center gap-3">
                            <AvatarBadge name={row.name} />
                            <span className="font-bold text-ink">{row.name}</span>
                          </div>
                        </td>
                        <td className="text-ink-500">{row.typeLabel}</td>
                        <td className="text-ink-500">{row.area}</td>
                        <td className="text-xs text-ink-500">{row.submitted}</td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleVerify(row.kind, row.id, "rejected")}
                              className="admin-btn-secondary h-8 px-3.5 text-xs font-bold"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleVerify(row.kind, row.id, "verified")}
                              className="admin-btn-gold h-8 px-4 text-xs font-extrabold"
                            >
                              Approve
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : historyRows.length === 0 ? (
              <p className="py-12 text-center text-sm text-ink-500">No records found.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Entity</th>
                    <th>Type</th>
                    <th>Notes</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((h) => (
                    <tr key={h.id}>
                      <td className="font-mono text-xs font-bold text-ink">{h.entity_id}</td>
                      <td className="capitalize text-ink-500">{h.entity_type}</td>
                      <td className="text-ink-500">{h.notes}</td>
                      <td>
                        <StatusPill tone={h.new_status === "verified" ? "green" : "red"}>
                          {h.new_status}
                        </StatusPill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {flags && (
            <SectionCard title="Feature gates" noPadding>
              <div className="divide-y divide-[var(--border-faint)]">
                {(Object.keys(flags) as Array<keyof CareFeatureFlags>).map((key) => (
                  <label key={key} className="px-5 py-3.5">
                    <Switch
                      checked={Boolean(flags[key])}
                      onChange={(e) => void handleToggleFlag(key, e.target.checked)}
                    />
                    <span className="text-sm font-semibold capitalize text-ink">
                      {key.replace(/_/g, " ")}
                    </span>
                  </label>
                ))}
              </div>
            </SectionCard>
          )}

          {policies && (
            <SectionCard title="Booking & queue policies">
              <form onSubmit={handleSavePolicies} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(Object.keys(policies) as Array<keyof CareBookingPolicies>).map((key) => (
                    <div key={key} className="space-y-1">
                      <label className="text-xs font-medium capitalize text-ink-500">
                        {key.replace(/_/g, " ")}
                      </label>
                      <input
                        type="number"
                        value={Number(policies[key] ?? 0)}
                        onChange={(e) =>
                          setPolicies({ ...policies, [key]: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm"
                      />
                    </div>
                  ))}
                </div>
                <button type="submit" className="admin-btn-gold h-10 px-5 text-xs font-bold">
                  Save policies
                </button>
              </form>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
