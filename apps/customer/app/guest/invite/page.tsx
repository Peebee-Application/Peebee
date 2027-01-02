"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, CheckCircle2, ChevronLeft, Copy, Gift, LogIn, Ticket, UserPlus } from "lucide-react";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../../lib/practice/mode";
import { rememberReturnTo } from "../../../lib/return-to";
import { api } from "../../../lib/api";

type ParsedBenefit = {
  title: string;
  subtitle?: string;
  value?: string;
  badge?: string;
};

function parseBenefit(raw: string): ParsedBenefit {
  const clean = raw.trim();
  const pointsMatch = clean.match(/^(\d+\s+bonus\s+points?)\s*\((?:worth\s+)?([^)]+)\)\s*(?:after\s+(?:your\s+)?)?(.*)$/i);
  if (pointsMatch) {
    const numMatch = pointsMatch[1].match(/^(\d+)/);
    const tail = pointsMatch[3]?.trim();
    return {
      title: pointsMatch[1],
      value: pointsMatch[2].trim(),
      subtitle: tail ? tail.charAt(0).toUpperCase() + tail.slice(1) : "First eligible order",
      badge: numMatch ? `+${numMatch[1]}` : undefined,
    };
  }
  const ugxMatch = clean.match(/^(.*?)\s*\((UGX\s?[\d,]+)\)\s*(.*)$/i);
  if (ugxMatch) {
    return {
      title: ugxMatch[1].trim(),
      value: ugxMatch[2].trim(),
      subtitle: ugxMatch[3]?.trim() || undefined,
    };
  }
  return { title: clean };
}

export default function InvitePage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [benefits, setBenefits] = useState<string[]>([]);
  const [valid, setValid] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isCustomerUiPractice() || isPracticeMode()) return;
    const v = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() ?? "";
    if (!/^[A-Z0-9]{4,12}$/.test(v)) return;
    try {
      sessionStorage.setItem("peebee_invite_pending", JSON.stringify({ code: v, exp: Date.now() + 7 * 86400000 }));
    } catch {}
    queueMicrotask(() => setCode(v));
    let alive = true;
    void api.previewReferral(v)
      .then((res) => {
        if (!alive) return;
        setValid(res.valid);
        setBenefits(res.benefits ?? []);
      })
      .catch(() => { if (alive) setValid(null); });
    return () => { alive = false; };
  }, []);

  const parsedBenefits = useMemo(() => benefits.map(parseBenefit), [benefits]);
  const badgeText = useMemo(() => parsedBenefits.find((b) => b.badge)?.badge ?? null, [parsedBenefits]);

  function copyCode() {
    if (!code) return;
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  }

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  }

  return (
    <div className="invite-sheet-bg flex flex-1 flex-col">
      {code ? (
        <>
          <div className="flex flex-1 flex-col px-4 pt-6 pb-4">
            <h1 className="text-center text-[25px] font-extrabold leading-[1.15] tracking-[-0.03em] text-ink">
              You’re invited to Peebee
            </h1>

            {/* Split Gift + Invite Code Card */}
            <section
              aria-label="Invitation gift and code"
              className="invite-gift-card mt-5 grid grid-cols-[120px_minmax(0,1fr)] overflow-hidden sm:grid-cols-[138px_minmax(0,1fr)]"
            >
              <div className="relative min-h-[154px] overflow-hidden bg-[#1D1910]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/invite-gift.jpg"
                  alt="Golden Peebee gift box"
                  className="h-full w-full object-cover object-center"
                />
                {badgeText && (
                  <span
                    aria-label={`${badgeText} bonus points`}
                    className="absolute bottom-3 right-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-[#E6C56B] text-[11px] font-extrabold tracking-tight text-[#141414] shadow-md ring-2 ring-[#1D1910]"
                  >
                    {badgeText}
                  </span>
                )}
              </div>

              <div className="flex min-w-0 flex-col justify-center gap-2.5 p-4">
                <span className="invite-pill-bg inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold">
                  <Gift size={12} strokeWidth={2.3} aria-hidden />
                  Invite gift
                </span>

                <p className="text-[12.5px] font-medium text-ink-500">Your invitation code</p>

                <div className="invite-code-box flex items-center justify-between gap-2 rounded-2xl px-3 py-2">
                  <button
                    type="button"
                    onClick={copyCode}
                    title="Tap to copy invitation code"
                    className="min-w-0 flex-1 truncate text-left font-mono text-[17px] font-extrabold tracking-[0.06em] text-ink transition-opacity hover:opacity-80"
                  >
                    {code}
                  </button>
                  <button
                    type="button"
                    onClick={copyCode}
                    aria-label={copied ? "Invitation code copied" : "Copy invitation code"}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D9B03C] text-[#141414] shadow-sm transition-transform hover:brightness-105 active:scale-95"
                  >
                    {copied ? <Check size={16} strokeWidth={2.6} aria-hidden /> : <Copy size={16} strokeWidth={2.2} aria-hidden />}
                  </button>
                </div>

                {copied && (
                  <p role="status" className="invite-accent-text text-[11px] font-semibold leading-none">
                    Code copied!
                  </p>
                )}

                {valid === false && (
                  <p role="status" className="text-[11px] leading-snug text-danger">
                    Couldn’t verify right now. You can still sign up.
                  </p>
                )}
              </div>
            </section>

            {/* Benefits list */}
            {parsedBenefits.length > 0 && (
              <div className="mt-3.5 space-y-2.5">
                {parsedBenefits.map((benefit, index) => (
                  <div
                    key={`${benefit.title}-${index}`}
                    className="invite-benefit-card flex items-center gap-3 px-3.5 py-3"
                  >
                    <span className="invite-pill-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                      <Gift size={18} strokeWidth={2.2} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-extrabold leading-tight text-ink">
                        {benefit.title}
                      </p>
                      {benefit.subtitle && (
                        <p className="mt-0.5 text-[12px] leading-snug text-ink-500">
                          {benefit.subtitle}
                        </p>
                      )}
                    </div>
                    {benefit.value && (
                      <span className="invite-accent-text shrink-0 whitespace-nowrap text-[13.5px] font-extrabold">
                        {benefit.value}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Reassurance banner */}
            <div className="invite-info-banner mt-3.5 flex items-center gap-2.5 px-3.5 py-3">
              <CheckCircle2 size={17} strokeWidth={2.1} className="invite-accent-text shrink-0" aria-hidden />
              <p className="text-[12.5px] leading-snug text-ink-500">
                Code fills in automatically. No purchase needed.
              </p>
            </div>

            {/* Secondary action */}
            <Link
              href="/login"
              onClick={() => rememberReturnTo("/account")}
              className="mt-3.5 flex h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-[14px] font-bold text-ink shadow-[0_1px_4px_rgba(0,0,0,0.02)] transition-colors hover:bg-[rgb(var(--surface-muted))] active:scale-[0.99]"
            >
              <LogIn size={16} strokeWidth={2.2} aria-hidden />
              I already have an account
            </Link>
          </div>

          {/* Floating bottom dock matching BottomNav size, look, and style */}
          <div className="sticky bottom-0 mt-auto px-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] pt-2">
            <div className="customer-nav-shell flex w-full items-stretch">
              <div className="customer-nav-anchor">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Go back"
                  className="customer-nav-anchor-button"
                >
                  <ChevronLeft aria-hidden />
                  <span>Back</span>
                </button>
              </div>
              <Link
                href={`/login?mode=signup&ref=${encodeURIComponent(code)}`}
                onClick={() => rememberReturnTo("/account")}
                aria-label="Create account with invite"
                className="customer-nav-action"
              >
                <span className="customer-nav-action-main">
                  <UserPlus aria-hidden />
                  <span className="customer-nav-action-label">
                    <strong>Create account</strong>
                    <span className="customer-nav-action-meta">With invite · {code}</span>
                  </span>
                </span>
                <span className="customer-nav-action-arrow" aria-hidden>
                  <ArrowRight />
                </span>
              </Link>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-1 flex-col items-center justify-center px-5 py-12 text-center">
            <div className="invite-gift-card flex w-full flex-col items-center p-8">
              <span className="invite-pill-bg flex h-12 w-12 items-center justify-center rounded-2xl">
                <Ticket size={24} strokeWidth={2} aria-hidden />
              </span>
              <h1 className="mt-4 text-xl font-extrabold tracking-[-0.02em] text-ink">
                Invite link incomplete
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-500">
                Ask your friend to share their Peebee invite link again, or sign in to continue.
              </p>
            </div>
          </div>

          <div className="sticky bottom-0 mt-auto px-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] pt-2">
            <div className="customer-nav-shell flex w-full items-stretch">
              <div className="customer-nav-anchor">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="Go back"
                  className="customer-nav-anchor-button"
                >
                  <ChevronLeft aria-hidden />
                  <span>Back</span>
                </button>
              </div>
              <Link
                href="/login"
                onClick={() => rememberReturnTo("/account")}
                className="customer-nav-action"
              >
                <span className="customer-nav-action-main">
                  <UserPlus aria-hidden />
                  <span className="customer-nav-action-label">
                    <strong>Open Peebee</strong>
                  </span>
                </span>
                <span className="customer-nav-action-arrow" aria-hidden>
                  <ArrowRight />
                </span>
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
