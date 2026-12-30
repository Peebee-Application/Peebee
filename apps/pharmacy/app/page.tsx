"use client";
import { ListRows, ListRow, Badge } from "@peebee/shared/provider-ui";
import { providerHosted } from "@peebee/shared/provider-path";

import { ArrowRight, ChevronRight, FileText, LifeBuoy, Pill, ShieldCheck, TrendingUp, UserCheck } from "lucide-react";
import Link from "next/link";
import type { PharmacyPrescription } from "@peebee/shared";
import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth-context";
import { api } from "../lib/api";

const timeAgo = (iso: string) => {
  const then = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`).getTime();
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
};

export default function PharmacyDashboardPage() {
  const { pharmacy, pharmacist } = useAuth();
  if (!pharmacy || !pharmacist) return null;
  return <PharmacyDashboard key={`${pharmacy.id}:${pharmacist.id}`} pharmacy={pharmacy} pharmacist={pharmacist} />;
}

function PharmacyDashboard({ pharmacy, pharmacist }: {
  pharmacy: NonNullable<ReturnType<typeof useAuth>["pharmacy"]>;
  pharmacist: NonNullable<ReturnType<typeof useAuth>["pharmacist"]>;
}) {
  const [prescriptions, setPrescriptions] = useState<PharmacyPrescription[]>([]);
  const [rxState, setRxState] = useState<"loading" | "loaded" | "error">("loading");
  const pharmacyId = pharmacy?.id;

  useEffect(() => {
    if (!pharmacyId) return;
    let current = true;
    api
      .getPharmacistPrescriptions("pending_review")
      .then((res) => {
        if (!current) return;
        setPrescriptions(res.prescriptions.filter((rx) => rx.pharmacyId === pharmacyId));
        setRxState("loaded");
      })
      .catch(() => {
        if (!current) return;
        setPrescriptions([]);
        setRxState("error");
      });
    return () => { current = false; };
  }, [pharmacyId, pharmacist?.id]);

  const availableRx = prescriptions.filter((rx) => rx.pharmacyId === pharmacyId);
  const [showAllRx, setShowAllRx] = useState(false);
  const shownRx = showAllRx ? availableRx : availableRx.slice(0, 3);

  return (
    <div className={providerHosted ? "pz-col pz-dash" : "space-y-4"}>
      <div className={providerHosted ? "pz-col" : "contents"}>
      {providerHosted ? <>
        <header>
          <p className="pv-kicker">Pharmacy</p>
          <h1 className="pv-title">{pharmacy?.name || "Dispensing console"}</h1>
          <p className="pv-muted">{pharmacist?.role === "owner" ? "Owner" : "Manager"} · {pharmacy?.ndaLicenseNumber}</p>
        </header>
        <div className="pv-kpis" aria-label="Pharmacy summary">
          <div className="pv-kpi pv-kpi--hero">
            <span className="pv-well"><FileText size={20} aria-hidden /></span>
            <span className="pv-kpi-label">To review</span>
            <strong className="pv-kpi-value">{rxState === "loaded" ? availableRx.length : "–"}</strong>
            <span className="pv-kpi-sub">Incoming prescriptions</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--green"><ShieldCheck size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Licence</span>
            <strong className="pv-kpi-value" style={{ fontSize: "18px" }}>{pharmacy?.ndaLicenseNumber || "—"}</strong>
            <span className="pv-kpi-sub pv-kpi-sub--up">Active registration</span>
          </div>
        </div>
        <ListRows>
          <ListRow href="/prescriptions" icon={<FileText />} title="Prescriptions" subtitle="Review incoming requests" trailing={<Badge tone="gold">{rxState === "loaded" ? availableRx.length : "—"}</Badge>} />
          <ListRow href="/inventory" icon={<Pill />} title="Medicines" subtitle="Live inventory not connected" />
          <ListRow href="/wallet" icon={<TrendingUp />} title="Wallet" subtitle="Payouts unavailable" />
          <ListRow href="/license" icon={<ShieldCheck />} title="Pharmacy licence" subtitle="View licence details" />
        </ListRows>
      </> : <>
      <section className="home-card !p-4 flex items-center gap-3 !bg-black-700 text-white dark:!bg-black">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gold text-ink-gold">
          <UserCheck className="h-7 w-7" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-black text-white">{pharmacist?.name}</h1>
          <p className="truncate text-base text-white/70">{pharmacy?.name}</p>
          <p className="truncate text-sm text-white/60">{pharmacist?.role === "owner" ? "Owner" : "Manager"} · {pharmacy?.ndaLicenseNumber}</p>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Link href="/prescriptions" className="home-card !p-4 active:scale-[0.98]">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold/15 text-gold"><FileText className="h-6 w-6" aria-hidden /></span>
          <p className="mt-3 text-3xl font-black text-ink">{rxState === "loaded" ? availableRx.length : "—"}</p>
          <p className="text-lg font-bold text-ink-500">To review</p>
        </Link>
        <Link href="/inventory" className="home-card !p-4 active:scale-[0.98]">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold/15 text-gold"><Pill className="h-6 w-6" aria-hidden /></span>
          <p className="mt-3 text-3xl font-black text-ink">—</p>
          <p className="text-lg font-bold text-ink-500">Medicines</p>
        </Link>
        <Link href="/wallet" className="home-card !p-4 active:scale-[0.98]">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-green-600/15 text-green-600"><TrendingUp className="h-6 w-6" aria-hidden /></span>
          <p className="mt-3 text-xl font-black text-ink">Unavailable</p>
          <p className="text-lg font-bold text-ink-500">Wallet</p>
        </Link>
        <Link href="/license" className="home-card !p-4 active:scale-[0.98]">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-500"><ShieldCheck className="h-6 w-6" aria-hidden /></span>
          <p className="mt-3 text-3xl font-black text-ink">Details</p>
          <p className="text-lg font-bold text-ink-500">Pharmacy licence</p>
        </Link>
      </section>

      </>}
      </div>
      <div className={providerHosted ? "pz-col" : "contents"}>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-black text-ink">Prescriptions</h2>
          <Link href="/prescriptions" className="flex min-h-12 items-center text-lg font-black text-gold">See all</Link>
        </div>
        {rxState === "error" && <p role="status" className="home-card !p-5 text-base text-ink-500">Couldn’t load prescriptions. Open the inbox to retry.</p>}
        {rxState === "loaded" && availableRx.length === 0 && (
          <p className="home-card !p-5 text-center text-lg text-ink-500">None waiting</p>
        )}
        {shownRx.map((rx) => (
          <article key={rx.id} className="space-y-3 home-card !p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black/5 text-gold"><FileText className="h-6 w-6" aria-hidden /></div>
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-xl font-black text-ink">{rx.customerName}</h3>
                <p className="truncate text-base text-ink-500">{[rx.patientAge != null ? `${rx.patientAge} yrs` : null, rx.patientGender, timeAgo(rx.createdAt)].filter(Boolean).join(" · ")}</p>
              </div>
            </div>
            <Link href={`/prescriptions?id=${encodeURIComponent(rx.id)}`} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-gold text-lg font-black text-ink-gold active:scale-95">
              Review <ArrowRight className="h-5 w-5" aria-hidden />
            </Link>
          </article>
        ))}
        {availableRx.length > 3 && !showAllRx && (
          <button type="button" onClick={() => setShowAllRx(true)} className="flex min-h-14 w-full items-center justify-center text-lg font-bold text-gold">Show all {availableRx.length}</button>
        )}
      </section>

      <Link href="/help" className="flex min-h-16 items-center gap-3 home-card !p-4 text-xl font-bold text-ink">
        <LifeBuoy className="h-7 w-7 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Help &amp; support</span>
        <ChevronRight className="h-5 w-5 text-ink-500" aria-hidden />
      </Link>
      </div>
    </div>
  );
}
