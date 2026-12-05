"use client";

import type { FeeInvoice, LearnEnrollment } from "@peebee/shared";
import { LearnThumb } from "@peebee/shared/learn-thumb";
import { Award, BookOpen, Radio } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { homeFont } from "../../../components/home/home-font";
import { api, errorMessage } from "../../../lib/api";

const ugx = (n: number) => (n > 0 ? `UGX ${n.toLocaleString("en-UG")}` : "Free");
const STATUS_LABEL: Record<FeeInvoice["status"], string> = { unpaid: "Unpaid", partial: "Part paid", paid: "Paid", cancelled: "Cancelled" };

function InvoiceRow({ invoice, onPaid }: { invoice: FeeInvoice; onPaid: () => void }) {
  const [amount, setAmount] = useState(String(invoice.balanceUgx));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsFunds, setNeedsFunds] = useState(false);

  const paidPercent = invoice.amountUgx > 0 ? Math.min(100, Math.round((invoice.paidUgx / invoice.amountUgx) * 100)) : 100;

  async function pay() {
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1) return setError("Enter the amount as a whole number of shillings.");
    setBusy(true);
    setError(null);
    setNeedsFunds(false);
    try {
      await api.learnPayInvoice(invoice.id, value);
      onPaid();
    } catch (err) {
      setError(errorMessage(err));
      setNeedsFunds(/wallet/i.test(errorMessage(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="ln-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <strong className="block truncate text-base font-bold text-ink">{invoice.title}</strong>
          <small className="block truncate text-xs text-ink-500">
            {invoice.schoolName}
            {invoice.dueDate ? ` · due ${invoice.dueDate}` : ""}
          </small>
        </div>
        <span className={invoice.status === "paid" ? "ln-pill-green" : "ln-pill-soft"}>{STATUS_LABEL[invoice.status]}</span>
      </div>
      <p className="text-sm text-ink-500">
        {ugx(invoice.paidUgx)} paid of {ugx(invoice.amountUgx)}
      </p>
      <div className="ln-progress" role="progressbar" aria-valuenow={paidPercent} aria-valuemin={0} aria-valuemax={100} aria-label={`${invoice.title} paid progress`}>
        <span style={{ width: `${paidPercent}%` }} />
      </div>
      {invoice.status !== "paid" && invoice.status !== "cancelled" && (
        <div className="space-y-3 pt-1">
          <div className="field-box ln-field !min-h-[50px]">
            <input
              id={`pay-${invoice.id}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={invoice.balanceUgx}
              value={amount}
              aria-label="Amount to pay now in UGX"
              onChange={(e) => setAmount(e.target.value)}
            />
            <span className="shrink-0 text-xs font-bold text-ink-500">UGX</span>
          </div>
          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}{" "}
              {needsFunds && (
                <Link href="/wallet" className="font-semibold underline">
                  Open your wallet
                </Link>
              )}
            </p>
          )}
          <button type="button" onClick={pay} disabled={busy} className="ph-primary !min-h-[50px] !text-base disabled:opacity-50">
            {busy ? "Paying…" : "Pay from wallet"}
          </button>
        </div>
      )}
    </li>
  );
}

export default function MyLearningPage() {
  const [enrollments, setEnrollments] = useState<LearnEnrollment[] | null>(null);
  const [invoices, setInvoices] = useState<FeeInvoice[] | null>(null);
  const [subscriptions, setSubscriptions] = useState<{ id: string; title: string; schoolId: string; schoolName: string; expiresAt: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [e, i, s] = await Promise.all([
        api.learnEnrollments(),
        api.learnInvoices(),
        api.learnSubscriptions().catch(() => ({ subscriptions: [] })),
      ]);
      setEnrollments(e.enrollments);
      setInvoices(i.invoices);
      setSubscriptions(s.subscriptions);
      setError(null);
    } catch (err) {
      setEnrollments([]);
      setInvoices([]);
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">My learning</h1>
      </header>

      <div className="ln-grid-2">
        <Link href="/learn/live" className="ln-tile">
          <span className="ph-icon-chip" aria-hidden>
            <Radio size={21} />
          </span>
          <span className="ln-tile-copy">
            <strong>Live class</strong>
            <small>Join with code</small>
          </span>
        </Link>
        <Link href="/learn/certificates" className="ln-tile">
          <span className="ph-icon-chip" aria-hidden>
            <Award size={21} />
          </span>
          <span className="ln-tile-copy">
            <strong>Certificates</strong>
            <small>Awards &amp; badges</small>
          </span>
        </Link>
      </div>

      {subscriptions.length > 0 && (
        <section aria-labelledby="passes-h" className="ln-section">
          <h2 id="passes-h" className="ln-section-title">
            Active school passes
          </h2>
          <ul className="ph-list-rows">
            {subscriptions.map((sub) => (
              <li key={sub.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0">
                  <strong className="block truncate text-sm font-bold text-ink">{sub.title}</strong>
                  <small className="block truncate text-xs text-ink-500">
                    {sub.schoolName} · valid until{" "}
                    {new Date(sub.expiresAt.replace(" ", "T") + (sub.expiresAt.includes("Z") ? "" : "Z")).toLocaleDateString("en-UG", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </small>
                </div>
                <span className="ln-pill-green">Active</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      <section aria-labelledby="courses-h" className="ln-section">
        <h2 id="courses-h" className="ln-section-title">
          My courses
        </h2>
        {enrollments === null ? (
          <div className="ph-skeleton h-28" />
        ) : enrollments.length === 0 ? (
          <div className="ph-empty">
            <span className="ph-icon-chip" aria-hidden>
              <BookOpen size={22} />
            </span>
            <p className="text-sm text-ink-500">You haven&apos;t joined a course yet.</p>
            <Link href="/learn" className="ph-primary !min-h-[48px] !text-base">
              Browse courses
            </Link>
          </div>
        ) : (
          <ul className="ph-list-rows">
            {enrollments.map((e) => (
              <li key={e.id}>
                <Link href={`/learn/course/${e.courseId}`} className="!flex-col !items-stretch !gap-3 !px-4 !py-4">
                  <div className="flex items-center gap-3">
                    <LearnThumb src={api.learnArtUrl("course", e.courseId)} className="w-16 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-base font-bold text-ink">{e.title}</strong>
                      <small className="block truncate text-xs text-ink-500">
                        {e.schoolName} · {e.completedLessons}/{e.lessonCount} lessons
                      </small>
                    </div>
                    <span className="ln-pill-soft">{e.progressPercent}%</span>
                  </div>
                  <div className="ln-progress" role="progressbar" aria-valuenow={e.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label={`${e.title} progress`}>
                    <span style={{ width: `${e.progressPercent}%` }} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fees-h" className="ln-section">
        <h2 id="fees-h" className="ln-section-title">
          School fees
        </h2>
        {invoices === null ? (
          <div className="ph-skeleton h-28" />
        ) : invoices.length === 0 ? (
          <div className="ln-card text-sm text-ink-500">
            No fees to pay. When a school sends you an invoice, it appears here and you pay it from your Peebee wallet.
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {invoices.map((inv) => (
              <InvoiceRow key={inv.id} invoice={inv} onPaid={() => void load()} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
