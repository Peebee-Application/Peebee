"use client";

import { Check, Copy, Globe, Link2, Lock, X } from "lucide-react";
import { useState } from "react";
import type { CourseVisibility, LearnStudioCourseDetail, MonetizationType } from "../ai/providers.js";
import { friendlyErrorMessage } from "../api-client.js";
import type { learnStudioMethods } from "../learn-studio-client.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

export function SharedPublishModal({
  api,
  course,
  platformFeePct,
  shareBasePath = "/learn/play",
  onClose,
  onSaved,
}: {
  api: LearnStudioApi;
  course: LearnStudioCourseDetail;
  platformFeePct: number;
  shareBasePath?: string;
  onClose: () => void;
  onSaved: (updated: LearnStudioCourseDetail) => void;
}) {
  const isExplorer = (course.originMode ?? "explorer") === "explorer";
  const [visibility, setVisibility] = useState<CourseVisibility>(course.visibility);
  const [monetizationType, setMonetizationType] = useState<MonetizationType>(isExplorer ? "free" : course.monetizationType);
  const [priceAmount, setPriceAmount] = useState<number>(isExplorer ? 0 : (course.priceAmount || 15000));
  const [certPriceAmount, setCertPriceAmount] = useState<number>(isExplorer ? 0 : (course.certificatePriceAmount || 10000));
  const [saving, setSaving] = useState(false);
  const [reviewSubmitted,setReviewSubmitted]=useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePrice =
    monetizationType === "paid"
      ? priceAmount
      : monetizationType === "certificate_paid"
        ? certPriceAmount
        : 0;
  const platformFee = Math.floor((activePrice * platformFeePct) / 100);
  const creatorNet = Math.max(0, activePrice - platformFee);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}${shareBasePath}/${encodeURIComponent(course.id)}`
      : `https://learn.peebee.online/c/${encodeURIComponent(course.slug)}`;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      if(!isExplorer&&visibility!=="private"&&course.reviewStatus!=="approved"){
        if(course.reviewStatus==="pending_review"){setError("This edition is already awaiting review. Publish after approval.");return;}
        await api.learnStudioSubmitReview(course.id);
        setReviewSubmitted(true);
        const current=await api.learnStudioCourseDetail(course.id);onSaved(current.course);
        return;
      }
      const terms={
        monetizationType: isExplorer ? "free" as const : monetizationType,
        priceAmount: !isExplorer && monetizationType === "paid" ? Math.max(0, Math.round(priceAmount)) : 0,
        certificatePriceAmount: !isExplorer && monetizationType === "certificate_paid" ? Math.max(0, Math.round(certPriceAmount)) : 0,
      };
      const res=!isExplorer&&visibility!=="private"
        ?await api.learnStudioPublishReviewed(course.id,{...terms,visibility})
        :await api.learnStudioUpdateCourse(course.id,{visibility,status:visibility==="private"?"ready":"published",...terms});
      onSaved(res.course);
      onClose();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="Publish and Monetize">
      <div className="max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-xl text-ink">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-black text-ink">Publish &amp; Share</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Who can access &amp; study this course?</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Course visibility">
            {[
              { id: "private" as const, label: "Private", icon: Lock },
              { id: "unlisted" as const, label: isExplorer ? "Peebee Friends" : "Shared Link", icon: Link2 },
              { id: "public" as const, label: isExplorer ? "Free Online" : "Marketplace", icon: Globe },
            ].map((opt) => {
              const Icon = opt.icon;
              const selected = visibility === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setVisibility(opt.id)}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-xs font-bold transition ${
                    selected ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {isExplorer ? (
          <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3.5 text-xs text-ink-500">
            <p className="font-bold text-ink">Free Peebee Explorer Course</p>
            <p className="mt-1">
              Customer explorations are always free to share and study—opening a shared link never requires checkout. To build and sell a professional course on this topic, activate Learn Provider access and start a separate Professional Provider draft.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Pricing model</p>
            <div className="flex gap-2 overflow-x-auto rounded-2xl bg-[rgb(var(--surface-muted))] p-1" role="tablist" aria-label="Pricing model">
              {[
                { id: "free" as const, label: "Free" },
                { id: "paid" as const, label: "One-Time Purchase" },
                { id: "certificate_paid" as const, label: "Pay-Per-Certificate" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={monetizationType === opt.id}
                  onClick={() => setMonetizationType(opt.id)}
                  className={`min-h-10 flex-1 whitespace-nowrap rounded-xl px-3 text-xs font-bold ${
                    monetizationType === opt.id ? "bg-gold text-ink-gold" : "text-ink-500"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {monetizationType !== "free" && (
          <div className="space-y-3">
            <label className="block space-y-1 text-sm font-semibold text-ink">
              <span>{monetizationType === "paid" ? "Course Price (UGX)" : "Certificate Fee (UGX)"}</span>
              <input
                type="number"
                min={1000}
                step={500}
                value={monetizationType === "paid" ? priceAmount : certPriceAmount}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  if (monetizationType === "paid") setPriceAmount(val);
                  else setCertPriceAmount(val);
                }}
                className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-3 text-base text-ink outline-none focus:border-gold"
              />
            </label>
            <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-500">Buyer pays</span>
                <span className="font-bold text-ink">UGX {activePrice.toLocaleString("en-UG")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500">Platform fee ({platformFeePct}%)</span>
                <span className="text-ink-500">- UGX {platformFee.toLocaleString("en-UG")}</span>
              </div>
              <div className="mt-1 flex justify-between border-t border-[var(--border-faint)] pt-1">
                <span className="font-bold text-green">Your creator earnings ({100 - platformFeePct}%)</span>
                <span className="font-black text-green">UGX {creatorNet.toLocaleString("en-UG")}</span>
              </div>
            </div>
          </div>
        )}

        {visibility !== "private" && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-ink-500">Shareable Course Link</p>
            <div className="flex items-center gap-2 rounded-xl bg-[rgb(var(--surface-muted))] p-2.5 text-xs">
              <span className="min-w-0 flex-1 truncate font-mono text-ink">{shareUrl}</span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareUrl).catch(() => undefined);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gold px-2.5 py-1.5 font-bold text-ink-gold"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>
        )}

        {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}

        <div className="flex gap-2 pt-2">
          <button type="button" onClick={onClose} className="min-h-12 flex-1 rounded-2xl border border-[var(--border-faint)] font-bold text-ink">
            Cancel
          </button>
          <button type="button" disabled={saving||reviewSubmitted} onClick={() => void handleSave()} className="min-h-12 flex-1 rounded-2xl bg-gold font-bold text-ink-gold disabled:opacity-50">
            {reviewSubmitted?"Submitted for review":saving ? "Saving…" : !isExplorer&&visibility!=="private"&&course.reviewStatus!=="approved"?"Submit for review" : visibility === "private" ? "Save as Private" : "Publish Course"}
          </button>
        </div>
      </div>
    </div>
  );
}
