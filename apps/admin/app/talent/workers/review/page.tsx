"use client";

import type { HireAdminReview, HireDocument, HireDocumentKind } from "@peebee/shared";
import { ArrowLeft, BadgeCheck, FileText, Home, IdCard, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Switch } from "../../../../components/ui/Switch";
import { Badge, ErrorNote, inputCls, useTalentPermissions, when } from "../../../../components/talent/ui";
import { api, errorMessage } from "../../../../lib/api";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");
const full = (p: string | null | undefined) => (!p ? null : /^https?:/.test(p) ? p : `${API_BASE}${p}`);

const META: Record<HireDocumentKind, { title: string; icon: typeof FileText }> = {
  lc1_letter: { title: "LC1 letter", icon: FileText },
  national_id: { title: "National ID", icon: IdCard },
  referee: { title: "Referee", icon: Users },
  residence: { title: "Proof of residence", icon: Home },
};
const RESIDENCE: Record<string, string> = { utility_bill: "Bill in their name", rental: "Rental agreement or rent receipt", host_letter: "Letter from landlord, parent or guardian" };
const TONE: Record<HireDocument["status"], string> = {
  approved: "bg-green/15 text-green", pending: "bg-gold/20 text-ink", rejected: "bg-red-500/15 text-red-600 dark:text-red-300", missing: "bg-ink/5 text-ink-500",
};
const STATUS_LABEL: Record<HireDocument["status"], string> = { approved: "Approved", pending: "Pending review", rejected: "Rejected", missing: "Missing" };

/**
 * Hire worker review: approve or reject each private document, then approve the worker.
 * Approval needs every document approved. Only a Super Admin sees the override, and the API enforces it too.
 * Nothing here is ever shown to customers; they only see a Verified badge.
 */
function Review() {
  const id = useSearchParams().get("id") ?? "";
  const { canManage } = useTalentPermissions();
  const [data, setData] = useState<HireAdminReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    api.hireAdminReview(id).then(setData).catch((err) => setError(errorMessage(err)));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function act(doc: HireDocument, action: "approve" | "reject") {
    if (!doc.id) return;
    setBusy(`${doc.kind}:${action}`);
    setError(null);
    try {
      await api.hireAdminDocument(id, doc.id, action, action === "reject" ? reason.trim() : undefined);
      setRejecting(null);
      setReason("");
      load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  }

  async function approveWorker() {
    setBusy("worker");
    setError(null);
    try {
      await api.hireAdminApprove(id, override ? { override: true, reason: overrideReason.trim() } : {});
      setDone(override ? "Approved by override. Logged with your reason." : "Worker approved.");
      load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  }

  if (!id) return <p className="text-sm text-ink-500">Choose a worker from the list.</p>;
  if (!data) return error ? <ErrorNote message={error} /> : <p className="text-sm text-ink-500">Loading…</p>;
  const w = data.worker;
  const canApprove = canManage && w.status !== "approved" && (data.readyToApprove || (data.canOverride && override && overrideReason.trim().length >= 5));

  return (
    <div className="space-y-4">
      <Link href="/talent/workers?status=pending" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-ink-500"><ArrowLeft className="h-4 w-4" aria-hidden />Workers</Link>
      <div className="grid gap-5 lg:grid-cols-[minmax(280px,340px)_1fr] lg:items-start">
        <section className="home-card space-y-3 !p-5">
          <div className="flex items-center gap-3">
            {data.photoUrl ? <img src={full(data.photoUrl) ?? ""} alt="" className="h-16 w-16 rounded-full object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold/15 text-2xl font-bold text-ink">{w.name.slice(0, 1)}</span>}
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-ink">{w.name}</p>
              <p className="truncate text-xs text-ink-500">{w.phone}{w.area ? ` · ${w.area}` : ""}</p>
              <div className="mt-1"><Badge>{w.status}</Badge></div>
            </div>
          </div>
          {data.roles.length ? <p className="text-sm font-semibold text-ink">{data.roles.map((r) => r.name).join(" · ")}</p> : null}
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[["Jobs", data.experience.length], ["Schools", data.education.length], ["Photos", data.portfolio.length]].map(([k, v]) => (
              <div key={k as string} className="rounded-2xl bg-[rgb(var(--surface-muted))] p-2"><dt className="text-[11px] font-semibold text-ink-500">{k}</dt><dd className="text-lg font-bold text-ink">{v}</dd></div>
            ))}
          </dl>
          {data.experience.slice(0, 3).map((e) => <p key={e.id} className="text-xs text-ink-500"><span className="font-semibold text-ink">{e.title}</span>{e.organization ? ` · ${e.organization}` : ""}</p>)}
          <p className="text-xs text-ink-500">{w.submittedAt ? `Sent for review ${when(w.submittedAt)}` : "Not sent for review yet"}</p>
          {w.override ? <p className="rounded-2xl bg-gold/10 p-3 text-xs text-ink"><b>Override</b> · {w.override.reason}</p> : null}
        </section>

        <div className="space-y-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-ink-500"><ShieldAlert className="h-4 w-4" aria-hidden />Internal only. Customers never see these, only a Verified badge.</p>
          {data.documents.map((d) => {
            const M = META[d.kind];
            const Icon = M.icon;
            return (
              <section key={d.kind} className="home-card space-y-3 !p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15 text-ink"><Icon className="h-5 w-5" aria-hidden /></span>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-ink">{M.title}</h3>
                      <p className="truncate text-xs text-ink-500">
                        {d.kind === "national_id" && d.nin ? `NIN ${d.nin}` : null}
                        {d.kind === "referee" && d.refereeName ? `${d.refereeName} · ${d.refereePhone} · ${d.refereeRelationship}` : null}
                        {d.kind === "residence" && d.residenceType ? `${RESIDENCE[d.residenceType] ?? d.residenceType}${d.issuedOn ? ` · dated ${d.issuedOn}` : ""}` : null}
                        {d.reusedFrom ? ` · reused from ${d.reusedFrom}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${TONE[d.status]}`}>{STATUS_LABEL[d.status]}</span>
                </div>
                {d.fileUrl || d.backUrl ? (
                  <div className="flex flex-wrap gap-2">
                    {[d.fileUrl, d.backUrl].filter(Boolean).map((u, i) => (
                      <a key={i} href={full(u) ?? "#"} target="_blank" rel="noreferrer" className="block h-28 w-44 overflow-hidden rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]" aria-label={`Open ${M.title} ${i ? "back" : "front"}`}>
                        <img src={full(u) ?? ""} alt="" className="h-full w-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                      </a>
                    ))}
                  </div>
                ) : null}
                {d.status === "rejected" && d.rejectReason ? <p className="text-xs text-ink-500">Reason: {d.rejectReason}</p> : null}
                {canManage && d.status !== "missing" ? (
                  rejecting === d.kind ? (
                    <div className="space-y-2">
                      <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What should they fix? The worker sees this." className={inputCls} />
                      <div className="flex gap-2">
                        <button type="button" disabled={reason.trim().length < 3 || !!busy} onClick={() => act(d, "reject")} className="min-h-9 rounded-full border border-red-500/40 px-4 text-xs font-bold text-red-600 disabled:opacity-40 dark:text-red-300">Reject</button>
                        <button type="button" onClick={() => setRejecting(null)} className="min-h-9 rounded-full px-3 text-xs font-bold text-ink-500">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button type="button" disabled={d.status === "approved" || !!busy} onClick={() => act(d, "approve")} className="min-h-9 rounded-full bg-gold px-4 text-xs font-bold text-ink-gold disabled:opacity-40">Approve</button>
                      <button type="button" disabled={!!busy} onClick={() => { setReason(""); setRejecting(d.kind); }} className="min-h-9 rounded-full border border-[var(--border-faint)] px-4 text-xs font-bold text-ink disabled:opacity-40">Reject</button>
                    </div>
                  )
                ) : null}
              </section>
            );
          })}

          {data.canOverride && !data.readyToApprove && w.status !== "approved" ? (
            <section className="home-card space-y-3 !p-4 ring-1 ring-gold/40">
              <label className="flex items-start justify-between gap-4">
                <span>
                  <span className="block text-[15px] font-bold text-ink">Override and approve</span>
                  <span className="block text-xs text-ink-500">Super Admin only. Lists the worker without all documents approved. They will not get a Verified badge. Your reason is logged.</span>
                </span>
                <Switch checked={override} onChange={(e) => setOverride(e.target.checked)} aria-label="Override and approve" />
              </label>
              {override ? <textarea rows={2} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Reason (at least 5 characters)" className={inputCls} /> : null}
            </section>
          ) : null}

          <ErrorNote message={error} />
          {done ? <p className="flex items-center gap-2 text-sm font-semibold text-green"><BadgeCheck className="h-4 w-4" aria-hidden />{done}</p> : null}
          {canManage && w.status !== "approved" ? (
            <div className="flex items-center gap-3">
              <button type="button" disabled={!canApprove || !!busy} onClick={approveWorker} className="min-h-11 rounded-full bg-gold px-6 text-sm font-bold text-ink-gold disabled:opacity-40">{busy === "worker" ? "Approving…" : "Approve worker"}</button>
              {!data.readyToApprove ? <span className="text-xs text-ink-500">Waiting on: {data.missing.map((k) => META[k].title).join(", ")}</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function TalentWorkerReviewPage() {
  return <Suspense><Review /></Suspense>;
}
