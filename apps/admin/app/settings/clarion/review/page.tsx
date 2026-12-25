"use client";

import { hasPermission } from "@peebee/shared";
import { AlertCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { CARD, Pill, ugx, when } from "../../../../components/channels/ui";
import { SettingsPageShell } from "../../../../components/SettingsPageShell";
import { api } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

import { Act, Empty, ReviewLoadError, useReviewRows } from "../../../../components/channels/ReviewControls";

type Tab = "causes" | "reports" | "group-refunds";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "causes", label: "Causes" },
  { id: "reports", label: "Reports" },
  { id: "group-refunds", label: "Group refunds" },
];

function CauseReports({ canModerate }: { canModerate: boolean }) {
  const read = useCallback(async () => (await api.adminCauseReports()).reports, []);
  const { rows, failed, reload: load } = useReviewRows(read);
  if (failed) return <ReviewLoadError message="Fundraiser reports couldn’t load." retry={load} />;
  if (rows === null) return <Empty text="Loading fundraiser reports…" />;
  if (rows.length === 0) return <Empty text="No open fundraiser reports." />;
  return <div className="space-y-3">{rows.map((r) => (
    <div key={r.id} className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
      <p className="break-words text-sm font-bold text-ink">{r.cause.title} · {r.cause.status}</p>
      <p className="mt-1 break-words text-xs text-ink-500">{r.reason} · {when(r.createdAt)} · {r.cause.slug}</p>
      {r.details && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">{r.details}</p>}
      {canModerate && <div className="mt-2 flex flex-wrap gap-2">
        <Act label="Mark reviewed" tone="gold" onRun={() => api.adminResolveCauseReport(r.id, "reviewed")} done={load} />
        <Act label="Dismiss" onRun={() => api.adminResolveCauseReport(r.id, "dismissed")} done={load} />
      </div>}
    </div>
  ))}</div>;
}

function GroupReports({canModerate}:{canModerate:boolean}){
  const read=useCallback(async()=>(await api.adminGroupReports()).reports,[]);
  const {rows,failed,reload}=useReviewRows(read);
  if(failed)return <ReviewLoadError message="Group reports couldn’t load." retry={reload}/>;
  if(rows===null)return <Empty text="Loading escalated Group reports…"/>;
  if(!rows.length)return <Empty text="No escalated Group reports."/>;
  return <div className="space-y-3">{rows.map(r=><div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4" key={r.id}>
    <p className="text-sm font-bold text-ink">{r.group_name} · {r.kind}</p><p className="text-xs text-ink-500">{r.reason} · {when(r.created_at)}</p>
    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink">{r.snapshot}</p>
    {canModerate&&<div className="mt-2 flex gap-2"><Act label="Dismiss" onRun={()=>api.adminResolveGroupReport(r.id,"dismiss")} done={reload}/><Act label="Hide reported content" tone="red" onRun={()=>api.adminResolveGroupReport(r.id,"hide")} done={reload}/></div>}
  </div>)}</div>;
}

function ReportsTab({ canModerate }: { canModerate: boolean }) {
  return <div className="space-y-5">
    <section aria-label="Fundraiser reports">
      <h2 className="mb-2 text-sm font-bold text-ink">Fundraiser reports</h2>
      <p className="mb-2 text-xs text-ink-500">Reviewing a report does not change the fundraiser. Any separate action belongs in Causes.</p>
      <CauseReports canModerate={canModerate} />
    </section>
    <section aria-label="Escalated Group reports">
      <h2 className="mb-2 text-sm font-bold text-ink">Group reports</h2>
      <p className="mb-2 text-xs text-ink-500">Only content specifically reported to Peebee appears here. Private group rooms are not exposed.</p>
      <GroupReports canModerate={canModerate}/>
    </section>
  </div>;
}

function CausesTab({ canReview }: { canReview: boolean }) {
  const [status, setStatus] = useState("submitted");
  const read = useCallback(async () => (await api.adminChannelCauses(status)).causes, [status]);
  const { rows, failed, reload: load } = useReviewRows(read);
  const [refundReview, setRefundReview] = useState<Record<string, Awaited<ReturnType<typeof api.adminCauseRefunds>>["refunds"]>>({});
  return (
    <div className="space-y-3">
      <div className="filter-bar flex flex-wrap gap-2">
        {["submitted", "live", "frozen", "ended", "rejected"].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)} className={`rounded-full px-4 py-2 text-xs font-bold capitalize ${status === s ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"}`}>{s === "submitted" ? "Waiting for approval" : s}</button>
        ))}
      </div>
      {failed && <ReviewLoadError message="Causes couldn’t load." retry={load} />}
      {rows?.length === 0 && <Empty text="No causes here." />}
      {rows?.map((c) => (
        <div key={c.id} className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">{c.title}</p>
              <p className="text-xs text-ink-500">{c.ownerName} · @{c.channelHandle} · goal {ugx(c.goalUgx)} · {c.daysLeft ? `${c.daysLeft} days left` : "ends " + when(c.endsAt)}{c.beneficiary ? ` · for ${c.beneficiary}` : ""}</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink">{c.story}</p>
              <p className="mt-1 text-xs text-ink-500">Raised {ugx(c.raisedUgx)} from {c.donorCount} contributions{c.releasedUgx ? ` · released ${ugx(c.releasedUgx)}` : ""}</p>
            </div>
            <Pill>{c.status}</Pill>
          </div>
          {c.refundUnderReview && <p className="mt-2 text-sm text-ink">Refund review: {c.refundPendingCount ?? 0} unresolved. Only confirmed refunds count as returned.</p>}
          {canReview && (
            <div className="mt-2 flex flex-wrap gap-2">
              {c.status === "submitted" && <Act label="Approve" tone="gold" onRun={() => api.adminReviewCause(c.id, "approve")} done={load} />}
              {c.status === "submitted" && <Act label="Reject" tone="red" needsReason="What should the creator fix? They are shown this." onRun={(r) => api.adminReviewCause(c.id, "reject", r)} done={load} />}
              {["live", "ended", "closed"].includes(c.status) && <Act label="Freeze" tone="red" needsReason="Why is this cause being frozen? Giving and releases stop." onRun={(r) => api.adminFreezeCause(c.id, true, r)} done={load} />}
              {c.status === "frozen" && !c.refundUnderReview && <Act label="Unfreeze" tone="gold" onRun={() => api.adminFreezeCause(c.id, false)} done={load} />}
              {["live", "frozen", "ended", "closed"].includes(c.status) && <Act label={c.refundUnderReview ? "Reconcile refunds" : "Start refund review"} tone="red" needsReason="Why are all donors being refunded?" onRun={(r) => api.adminRefundCause(c.id, r ?? "")} done={load} />}
              {c.refundUnderReview && <Act label="View refund evidence" onRun={async () => { const result = await api.adminCauseRefunds(c.id); setRefundReview(prev => ({ ...prev, [c.id]: result.refunds })); }} done={load} />}
            </div>
          )}
          {refundReview[c.id]?.map(r => <p key={r.donation_id} className="mt-1 break-all text-xs text-ink-500">{r.method} · {ugx(r.amount_ugx + r.tip_ugx)} · {r.state} · {r.donation_id} · {r.provider_ref ?? "No provider reference"}</p>)}
        </div>
      ))}
    </div>
  );
}

function GroupRefunds(){
 const load=useCallback(async()=>(await api.adminGroupRefunds()).refunds,[]);
 const {rows,failed,reload}=useReviewRows(load);
 if(failed)return <ReviewLoadError message="Group refunds are disabled or could not load." retry={reload}/>;
 if(rows===null)return <Empty text="Loading group refunds…"/>;
 if(!rows.length)return <Empty text="No Group refund requests."/>;
 return <div className="space-y-3">{rows.map(r=><article className={CARD} key={r.membership_id}><p className="font-bold">{ugx(r.price_ugx)} · {r.status}</p><p>{r.reason}</p><p className="text-xs">Receipt {r.membership_id} · debit {r.beneficiary_id} · credit {r.payer_id}</p>{r.status==="consented"&&<Act label="Approve full refund" tone="red" needsReason="Document the refund decision and verified owner consent" onRun={reason=>api.adminApproveGroupRefund(r.membership_id,reason??"")} done={reload}/>}</article>)}</div>;
}
function Review() {
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const params = useSearchParams();
  const initial = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "causes") as Tab;
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <SettingsPageShell title="Clarion review" description="Review causes, fundraiser and group reports, and group membership refunds." loading={false}>
      <div role="tablist" aria-label="Review queues" className="filter-bar flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full px-4 py-2 text-sm font-bold ${tab === t.id ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"}`}>{t.label}</button>
        ))}
      </div>
      {tab !== "group-refunds" && !hasPermission(role, "channels.view") && (
        <div className="flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-700"><AlertCircle className="h-5 w-5" /><p>Your role cannot view Clarion.</p></div>
      )}
      <section className={CARD}>
        {tab === "reports" && hasPermission(role,"channels.view") && <ReportsTab canModerate={hasPermission(role, "channels.moderate")} />}
        {tab === "causes" && hasPermission(role,"channels.view") && <CausesTab canReview={hasPermission(role, "channels.causes")} />}
        {tab === "group-refunds" && (hasPermission(role,"payments.manage")?<GroupRefunds/>:<Empty text="Finance permission required."/>)}
      </section>
    </SettingsPageShell>
  );
}

export default function ClarionReviewPage() {
  return (
    <Suspense fallback={null}>
      <Review />
    </Suspense>
  );
}
