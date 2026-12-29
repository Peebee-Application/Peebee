"use client";

import { hasPermission, type PlatformEnvironment } from "@peebee/shared";
import { Activity, GitBranch, Power } from "lucide-react";
import { useEffect, useState } from "react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import {
  SectionCard,
  SegmentedControl,
  StatusPill,
} from "../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

const MODE_COMPARISON = [
  { area: "Payments", live: "Real money", sandbox: "Simulated" },
  { area: "SMS & email", live: "Sent", sandbox: "Logged only" },
  { area: "Riders", live: "Real riders", sandbox: "Test riders" },
  { area: "Orders", live: "Kept", sandbox: "Separate dataset" },
];

export default function PlatformStateSettingsPage() {
  const { user } = useAuth();
  const canManagePayments = hasPermission(user?.adminRole ?? null, "payments.manage");
  const [platformEnvironment, setPlatformEnvironment] = useState<PlatformEnvironment>("live");
  const [servicesOn, setServicesOn] = useState<number>(0);
  const [servicesTotal, setServicesTotal] = useState<number>(0);
  const [confirming, setConfirming] = useState<PlatformEnvironment | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then(({ settings }) => {
        setPlatformEnvironment(settings.platformEnvironment);
        const vals = Object.values(settings.services ?? {});
        setServicesTotal(vals.length);
        setServicesOn(vals.filter(Boolean).length);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  async function confirmSwitch(target: PlatformEnvironment) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.adminSetPlatformEnvironment(target);
      setPlatformEnvironment(res.platformEnvironment);
      setConfirming(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!loading && !canManagePayments) {
    return (
      <SettingsPageShell eyebrow="System & Infrastructure" title="Platform state" loading={false}>
        <p className="text-sm text-ink-500">You don&apos;t have permission to manage this.</p>
      </SettingsPageShell>
    );
  }

  const isSandbox = platformEnvironment === "sandbox";

  return (
    <SettingsPageShell eyebrow="System & Infrastructure" title="Platform state" loading={loading}>
      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* Top Row: Platform is Live/Sandbox (8 cols) + Services on X / Y (4 cols) matching live-sandbox.png */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="admin-card flex flex-wrap items-center justify-between gap-4 px-6 py-6 lg:col-span-8">
          <div className="flex items-center gap-4">
            <span
              className={`pb-icon-chip h-12 w-12 !rounded-2xl ${
                isSandbox ? "" : "pb-icon-chip--green"
              }`}
            >
              <Activity className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <div>
              <p className="text-xs font-medium text-ink-500">Platform is</p>
              <p className="text-2xl font-extrabold tracking-tight text-ink">
                {isSandbox ? "Sandbox" : "Live"}
              </p>
            </div>
          </div>

          <SegmentedControl
            label="Platform mode"
            value={platformEnvironment}
            onChange={(next) => {
              if (next !== platformEnvironment) setConfirming(next);
            }}
            options={[
              { id: "live", label: "Live" },
              { id: "sandbox", label: "Sandbox" },
            ]}
          />
        </div>

        <div className="admin-card flex flex-col justify-between p-6 lg:col-span-4">
          <span className="pb-icon-chip h-9 w-9">
            <Power className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
          </span>
          <div className="mt-4">
            <p className="text-xs font-medium text-ink-500">Services on</p>
            <p className="mt-0.5 text-2xl font-extrabold text-ink tabular-nums">
              {servicesOn} / {servicesTotal || 7}
            </p>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Card when switching */}
      {confirming && (
        <div className="admin-card flex flex-wrap items-center justify-between gap-4 border-2 border-gold bg-[#fbf6e6] px-6 py-4 dark:bg-gold/10">
          <div>
            <p className="text-sm font-extrabold text-ink">
              Switch the whole platform to {confirming === "sandbox" ? "Sandbox" : "Live"}?
            </p>
            <p className="mt-0.5 text-xs text-ink-500">
              Every customer and rider immediately switches to{" "}
              {confirming === "sandbox" ? "simulated demo" : "real live"} data. Nothing is deleted.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(null)}
              className="admin-btn-secondary h-9 px-4 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => confirmSwitch(confirming)}
              className="admin-btn-gold h-9 px-4 text-xs font-extrabold"
            >
              {busy ? "Switching…" : `Yes, switch to ${confirming}`}
            </button>
          </div>
        </div>
      )}

      {/* What each mode does Table matching live-sandbox.png */}
      <SectionCard icon={GitBranch} title="What each mode does" noPadding>
        <div className="overflow-x-auto">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Area</th>
                <th>Live</th>
                <th>Sandbox</th>
              </tr>
            </thead>
            <tbody>
              {MODE_COMPARISON.map((row) => (
                <tr key={row.area}>
                  <td className="font-semibold text-ink">{row.area}</td>
                  <td>
                    <StatusPill tone="green">{row.live}</StatusPill>
                  </td>
                  <td>
                    <StatusPill tone="amber">{row.sandbox}</StatusPill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </SettingsPageShell>
  );
}
