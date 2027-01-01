"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../../lib/practice/mode";
import { rememberReturnTo } from "../../../lib/return-to";
import { api } from "../../../lib/api";

export default function InvitePage() {
  const [code, setCode] = useState("");
  const [benefits, setBenefits] = useState<string[]>([]);
  const [valid, setValid] = useState<boolean | null>(null);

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

  return (
    <main className="mx-auto max-w-xl space-y-4 p-5">
      <h1 className="page-title">You’re invited to Peebee</h1>
      {code ? (
        <>
          <p>Your invitation code: <strong className="font-mono tracking-wider">{code}</strong></p>
          {valid === false && (
            <p role="status" className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger">
              We couldn’t verify this invitation code right now. You can still create an account.
            </p>
          )}
          {benefits.length > 0 && (
            <div className="rounded-2xl border border-gold/40 bg-gold/10 p-4 space-y-1.5">
              <p className="text-sm font-bold text-ink">Benefits with this invite</p>
              <ul className="list-disc pl-5 text-sm text-ink space-y-1">
                {benefits.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          )}
          <p className="text-sm text-ink-500">Create your Peebee account and your invite code will be filled in automatically. Invitations do not require a purchase.</p>
          <Link href={`/login?mode=signup&ref=${encodeURIComponent(code)}`} onClick={() => rememberReturnTo("/account")} className="block rounded-full bg-gold px-4 py-3 text-center font-bold text-ink">Create account with invite</Link>
          <Link href="/login" onClick={() => rememberReturnTo("/account")} className="block rounded-full border border-[var(--border-faint)] px-4 py-3 text-center">I already have an account</Link>
        </>
      ) : (
        <p>This invitation link is incomplete.</p>
      )}
    </main>
  );
}