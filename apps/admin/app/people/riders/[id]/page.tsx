"use client";

import { hasPermission, type AdminRider } from "@peebee/shared";
import {
  ArrowLeft,
  Ban,
  Bike,
  CheckCircle2,
  ExternalLink,
  FileCheck,
  MapPin,
  MessageSquare,
  Shield,
  Star,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AvatarBadge,
  KpiCard,
  SectionCard,
  StatusPill,
} from "../../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-xs first:pt-0 last:pb-0">
      <span className="text-ink-500">{label}</span>
      <span className="max-w-[65%] truncate text-right font-bold text-ink">
        {value || "Not supplied"}
      </span>
    </div>
  );
}

export default function RiderDetailPage() {
  const params = useParams<{ id: string }>();
  const userId = params.id;
  const { user } = useAuth();
  const canVerify = hasPermission(user?.adminRole ?? null, "riders.verify");
  const canManage = hasPermission(user?.adminRole ?? null, "riders.manage");
  const [rider, setRider] = useState<AdminRider | null>(null);
  const [docUrl, setDocUrl] = useState<string | null>(null);
  const [docType, setDocType] = useState("");
  const [busy, setBusy] = useState(false);
  const [defaultRangeKm, setDefaultRangeKm] = useState<number | null>(null);
  const [rangeInput, setRangeInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.adminListRiders();
    const found = res.riders.find((r) => r.user_id === userId) ?? null;
    setRider(found);
    return found;
  }, [userId]);

  useEffect(() => {
    load()
      .then((found) =>
        setRangeInput(found?.visibility_range_km != null ? String(found.visibility_range_km) : "")
      )
      .catch((err) => setError(errorMessage(err)));
    api
      .getSettings()
      .then(({ settings }) => setDefaultRangeKm(settings.riderVisibilityRangeKm ?? null))
      .catch(() => {});
  }, [load]);

  useEffect(() => {
    if (!rider?.national_id_key) return;
    let url: string | null = null;
    let disposed = false;
    api
      .adminRiderIdDocumentBlob(userId)
      .then((blob) => {
        if (disposed) return;
        setDocType(blob.type);
        url = URL.createObjectURL(blob);
        setDocUrl(url);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [rider?.national_id_key, userId]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!rider) {
    return (
      <div className="px-4 py-6 lg:px-8">
        {error ? (
          <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
        ) : (
          <div className="admin-skeleton h-40 rounded-[20px]" />
        )}
      </div>
    );
  }

  const suspended = rider.status === "suspended";
  const rangeKm = rider.visibility_range_km ?? defaultRangeKm;
  const rangeLabel = rangeKm == null ? "—" : rangeKm === 0 ? "No limit" : `${rangeKm} km`;

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <Link
        href="/people?tab=riders"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        Users
      </Link>

      {/* Profile Header Card */}
      <header className="admin-card flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div className="flex min-w-0 items-center gap-4">
          <AvatarBadge name={rider.name} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold text-ink">{rider.name}</h1>
              <StatusPill tone={suspended ? "red" : "green"}>
                {suspended ? "Suspended" : "Active"}
              </StatusPill>
              <StatusPill tone={rider.verified ? "gold" : "amber"}>
                {rider.verified ? "Verified" : "Pending"}
              </StatusPill>
            </div>
            <p className="mt-1 truncate text-xs text-ink-500">
              {rider.vehicle_info ? `${rider.vehicle_info} · ` : ""}
              {rider.phone}
              {rider.area ? ` · ${rider.area}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/support-chat" className="admin-btn-secondary h-10 px-4 text-xs font-bold">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            Message
          </Link>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => api.adminSetUserStatus(userId, suspended ? "active" : "suspended"))
              }
              className={`h-10 px-4 text-xs font-bold disabled:opacity-50 ${
                suspended ? "admin-btn-gold" : "admin-btn-dark"
              }`}
            >
              {suspended ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  Reactivate
                </>
              ) : (
                <>
                  <Ban className="h-3.5 w-3.5" aria-hidden />
                  Suspend
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard compact icon={Bike} label="Area" value={rider.area || "—"} />
        <KpiCard compact icon={MapPin} label="Order range" value={rangeLabel} />
        <KpiCard
          compact
          icon={Shield}
          label="Verification"
          value={rider.verified ? "Verified" : "Pending"}
        />
        <KpiCard compact icon={Star} label="Stage" value={rider.stage_name || "Unassigned"} />
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* 2-Column Split */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <SectionCard icon={Bike} title="Contact & Stage">
            <div className="divide-y divide-[var(--border-faint)]">
              <InfoRow label="Phone" value={rider.phone} />
              <InfoRow label="Alt. phone" value={rider.alt_phone} />
              <InfoRow label="Email" value={rider.email} />
              <InfoRow label="Mobile money" value={rider.momo_msisdn} />
              <InfoRow label="Vehicle" value={rider.vehicle_info} />
              <InfoRow label="Stage" value={rider.stage_name} />
              <InfoRow label="Stage chairman" value={rider.stage_chairman_name} />
              <InfoRow label="Chairman contact" value={rider.stage_chairman_contact} />
              <InfoRow label="Emergency contact" value={rider.emergency_contact_name} />
              <InfoRow label="Emergency phone" value={rider.emergency_contact_phone} />
            </div>
          </SectionCard>

          {canManage && (
            <SectionCard icon={MapPin} title="Order visibility range">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[200px] flex-1 space-y-1">
                  <label className="text-xs font-medium text-ink-500">Range in km (0 = no limit)</label>
                  <input
                    inputMode="decimal"
                    value={rangeInput}
                    onChange={(e) => setRangeInput(e.target.value.replace(/[^\d.]/g, ""))}
                    placeholder={
                      defaultRangeKm != null
                        ? `Default: ${defaultRangeKm === 0 ? "no limit" : `${defaultRangeKm} km`}`
                        : "km"
                    }
                    className="w-full px-3.5 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      api.adminSetRiderVisibilityRange(
                        userId,
                        rangeInput.trim() === "" ? null : Number(rangeInput)
                      )
                    )
                  }
                  className="admin-btn-gold h-10 px-5 text-xs font-bold"
                >
                  Save range
                </button>
              </div>
            </SectionCard>
          )}
        </div>

        <div className="space-y-5 lg:col-span-5">
          <SectionCard icon={FileCheck} title="Documents" count={rider.national_id_key ? 1 : 0}>
            <div className="space-y-4">
              <ul className="divide-y divide-[var(--border-faint)] text-xs">
                <li className="flex items-center justify-between py-2.5 first:pt-0">
                  <span className="font-semibold text-ink">National ID</span>
                  <StatusPill tone={rider.national_id_key ? (rider.verified ? "green" : "amber") : "muted"}>
                    {rider.national_id_key ? (rider.verified ? "Approved" : "Uploaded") : "Missing"}
                  </StatusPill>
                </li>
                <li className="flex items-center justify-between py-2.5">
                  <span className="font-semibold text-ink">Stage referee</span>
                  <StatusPill tone={rider.stage_chairman_name ? "green" : "muted"}>
                    {rider.stage_chairman_name ? "Provided" : "Missing"}
                  </StatusPill>
                </li>
                <li className="flex items-center justify-between py-2.5 last:pb-0">
                  <span className="font-semibold text-ink">Emergency contact</span>
                  <StatusPill tone={rider.emergency_contact_phone ? "green" : "muted"}>
                    {rider.emergency_contact_phone ? "Provided" : "Missing"}
                  </StatusPill>
                </li>
              </ul>

              {docUrl && (
                <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                  {docType.startsWith("image/") && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={docUrl}
                      alt="Submitted national ID"
                      className="max-h-64 w-full rounded-xl border border-[var(--border-faint)] object-contain"
                    />
                  )}
                  <a
                    href={docUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#9a7a16] hover:underline"
                  >
                    Open full document
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>
                </div>
              )}

              {canVerify && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => api.adminVerifyRider(userId, !rider.verified))}
                  className={`h-10 w-full text-xs font-bold disabled:opacity-50 ${
                    rider.verified ? "admin-btn-secondary" : "admin-btn-gold"
                  }`}
                >
                  {rider.verified ? "Revoke approval" : "Approve rider"}
                </button>
              )}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
