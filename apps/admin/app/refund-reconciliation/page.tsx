"use client";

import { hasPermission } from "@peebee/shared";
import { Select } from "@peebee/shared/select";
import {
  AlertTriangle,
  Clock,
  Download,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  KpiCard,
  SegmentedControl,
  SlideOverDrawer,
  StatusPill,
  ToolbarSearch,
  type PillTone,
} from "../../components/ui/AdminKit";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";
import { useAuth } from "../../lib/auth-context";
import { formatUgx } from "../../lib/order-display";

type Purchase = {
  id: string;
  store_id: string;
  store_name: string;
  price_paid_ugx: number;
  refunded_at: string;
  classification: string;
};
type Evidence = {
  purchase: Purchase;
  classification: string;
  fingerprint: string;
  transactions: Record<string, unknown>[];
  legacyCreditCandidates: Record<string, unknown>[];
  candidatesTruncated: boolean;
  reviews: {
    id: string;
    actor_name: string;
    summary: string;
    action: string;
    created_at: string;
  }[];
};
type Page = { items: Purchase[]; nextCursor: string | null };

function classTone(classification: string): PillTone {
  if (classification.includes("evidence_present") || classification.includes("reconciled")) {
    return "green";
  }
  if (classification.includes("missing") || classification.includes("failed")) return "red";
  return "amber";
}

export default function RefundReconciliationPage() {
  const { user } = useAuth();
  const allowed = hasPermission(user?.adminRole ?? null, "merchant_finance.manage");
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "waiting" | "failed" | "done">("all");
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [decision, setDecision] = useState("investigate");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (after?: string) => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (after) params.set("after", after);
      const result = await adminRequest<Page>(`/admin/refund-reconciliation?${params}`);
      setPage((prev) => ({
        items: after ? [...prev.items, ...result.items] : result.items,
        nextCursor: result.nextCursor,
      }));
    } catch (cause) {
      setError(requestErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  async function openEvidence(id: string) {
    setBusy(true);
    setError("");
    setNotice("");
    setNote("");
    setReference("");
    setDecision("investigate");
    try {
      setEvidence(
        await adminRequest<Evidence>(`/admin/refund-reconciliation/${encodeURIComponent(id)}`)
      );
    } catch (cause) {
      setError(requestErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function review(e: React.FormEvent) {
    e.preventDefault();
    if (!evidence) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await adminRequest(
        `/admin/refund-reconciliation/${encodeURIComponent(evidence.purchase.id)}/reviews`,
        {
          method: "POST",
          body: { fingerprint: evidence.fingerprint, decision, note, reference },
        }
      );
      setNotice("Review recorded in the activity log.");
      setEvidence(
        await adminRequest<Evidence>(
          `/admin/refund-reconciliation/${encodeURIComponent(evidence.purchase.id)}`
        )
      );
    } catch (cause) {
      setError(requestErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function exportEvidence() {
    if (!evidence) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `refund-${evidence.purchase.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const stats = useMemo(() => {
    const waiting = page.items.filter(
      (i) => !i.classification.includes("evidence_present") && !i.classification.includes("missing")
    ).length;
    const failed = page.items.filter((i) => i.classification.includes("missing")).length;
    const totalAmount = page.items.reduce((s, i) => s + Number(i.price_paid_ugx || 0), 0);
    return { total: page.items.length, waiting, failed, totalAmount };
  }, [page.items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return page.items.filter((item) => {
      if (statusFilter === "done" && !item.classification.includes("evidence_present")) return false;
      if (statusFilter === "failed" && !item.classification.includes("missing")) return false;
      if (
        statusFilter === "waiting" &&
        (item.classification.includes("evidence_present") || item.classification.includes("missing"))
      ) {
        return false;
      }
      if (
        q &&
        !`${item.id} ${item.store_name} ${item.classification}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [page.items, search, statusFilter]);

  if (!allowed) {
    return (
      <div className="px-6 py-8">
        <h1 className="admin-title">Refund reconciliation</h1>
        <p className="mt-2 text-sm text-ink-500">Merchant finance permission is required.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader
        eyebrow="Finance & Pricing"
        title="Refund reconciliation"
        actions={
          <button
            type="button"
            disabled={busy}
            onClick={() => void load()}
            className="admin-btn-gold h-10 px-4 text-xs font-extrabold disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Refresh refunds
          </button>
        }
      />

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
          {notice}
        </p>
      )}

      {/* 4 KPI Cards matching refunds.png */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard icon={RotateCcw} label="Refunds loaded" value={stats.total} />
        <KpiCard
          icon={Clock}
          label="Waiting"
          value={stats.waiting}
          sub={stats.waiting > 0 ? "Needs review" : "All clear"}
          subTone={stats.waiting > 0 ? "gold" : "muted"}
        />
        <KpiCard
          icon={AlertTriangle}
          iconTone="red"
          label="Missing evidence"
          value={stats.failed}
        />
        <KpiCard icon={Wallet} label="Refunded" value={formatUgx(stats.totalAmount)} />
      </div>

      {/* Toolbar */}
      <div className="admin-toolbar">
        <ToolbarSearch
          value={search}
          onChange={setSearch}
          placeholder="Search order or store"
        />
        <SegmentedControl
          label="Refund status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { id: "all", label: "All" },
            { id: "waiting", label: "Waiting" },
            { id: "failed", label: "Failed" },
            { id: "done", label: "Done" },
          ]}
        />
        <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
          {filtered.length} refunds
        </span>
      </div>

      {/* Table */}
      <div className="admin-table-card overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-500">
            {busy ? "Loading financial evidence…" : "No recorded refunds match this filter."}
          </p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Store</th>
                <th>Status</th>
                <th>Refunded at</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => void openEvidence(item.id)}
                  className={`cursor-pointer ${
                    evidence?.purchase.id === item.id ? "is-selected" : ""
                  }`}
                >
                  <td className="font-mono text-xs font-bold text-ink">
                    {item.id.slice(0, 10).toUpperCase()}
                  </td>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <AvatarBadge name={item.store_name || "Store"} />
                      <span className="font-semibold text-ink">{item.store_name}</span>
                    </div>
                  </td>
                  <td>
                    <StatusPill tone={classTone(item.classification)}>
                      {item.classification.replaceAll("_", " ")}
                    </StatusPill>
                  </td>
                  <td className="text-xs text-ink-500">{item.refunded_at}</td>
                  <td className="text-right font-bold text-ink tabular-nums">
                    {formatUgx(Number(item.price_paid_ugx))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {page.nextCursor && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={busy}
            onClick={() => void load(page.nextCursor!)}
            className="admin-btn-secondary h-10 px-5 text-xs font-bold"
          >
            Load more refunds
          </button>
        </div>
      )}

      {/* Slide-Over Evidence Drawer */}
      <SlideOverDrawer
        open={Boolean(evidence)}
        onClose={() => setEvidence(null)}
        eyebrow="Refund evidence"
        title={evidence ? evidence.purchase.store_name : ""}
      >
        {evidence && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <StatusPill tone={classTone(evidence.classification)}>
                {evidence.classification.replaceAll("_", " ")}
              </StatusPill>
              <button
                type="button"
                onClick={exportEvidence}
                className="admin-btn-secondary h-8 px-3 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                JSON
              </button>
            </div>

            <details open className="rounded-xl border border-[var(--border-faint)] p-3">
              <summary className="cursor-pointer text-xs font-bold text-ink">
                Purchase &amp; ledger postings
              </summary>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all text-[11px] text-ink-500">
                {JSON.stringify(
                  { purchase: evidence.purchase, transactions: evidence.transactions },
                  null,
                  2
                )}
              </pre>
            </details>

            <form onSubmit={review} className="space-y-3 border-t border-[var(--border-faint)] pt-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-500">Review decision</label>
                <Select
                  sizing="stretch"
                  value={decision}
                  onValueChange={setDecision}
                  className="w-full rounded-xl p-2.5 text-sm"
                >
                  <option value="investigate">Needs investigation</option>
                  <option value="correction_required">Correction required</option>
                  <option value="externally_reconciled">Reconciled with external evidence</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-500">Reference</label>
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  maxLength={300}
                  required={decision === "externally_reconciled"}
                  className="w-full px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-ink-500">Evidence &amp; reasoning</label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={3}
                  className="w-full px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="admin-btn-gold h-10 w-full text-xs font-extrabold"
              >
                Record review
              </button>
            </form>

            {evidence.reviews.length > 0 && (
              <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                <p className="text-xs font-bold text-ink">Review history</p>
                {evidence.reviews.map((r) => (
                  <p key={r.id} className="text-xs text-ink-500">
                    <b className="text-ink">{r.actor_name}</b> · {r.summary}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
