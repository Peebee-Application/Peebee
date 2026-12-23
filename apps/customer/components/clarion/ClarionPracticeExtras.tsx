"use client";

import { ClarionLink as Link } from "../../lib/clarion-web-surface";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  KeyRound,
  LockKeyhole,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { exitCustomerPractice } from "../../lib/practice/mode";
import type { DemoListing } from "./clarion-practice-data";

export function PracticeSessionBar({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs">
      <span className="font-semibold text-ink">Practice Mode · Simulated data only (no real money or messages)</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="clr-btn" onClick={onReset}>
          <RotateCcw size={13} aria-hidden /> Reset Practice
        </button>
        <button type="button" className="clr-btn" onClick={() => exitCustomerPractice()}>
          Exit Practice
        </button>
      </div>
    </div>
  );
}

export function PrivateCampaignGate({
  listing,
  onUnlock,
}: {
  listing: DemoListing;
  onUnlock: () => void;
}) {
  const expected = listing.inviteCode ?? "CARE26";
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  function submit(value: string) {
    const clean = value.trim().toUpperCase();
    if (!clean) {
      setError("Enter the private campaign invite code to continue.");
      return;
    }
    if (clean !== expected) {
      setError(`Invite code "${clean}" was rejected. Use sample code ${expected} to unlock this Practice campaign.`);
      return;
    }
    setError("");
    onUnlock();
  }

  return (
    <section className="cp-card space-y-3" aria-label="Private fundraising campaign verification">
      <div className="flex items-center gap-2">
        <LockKeyhole size={18} aria-hidden />
        <h2 className="cp-card-title">Private fundraising campaign (Invite-only · Practice)</h2>
      </div>
      <p className="text-sm text-ink-500">
        Private family and community campaigns stay hidden from public search and live totals. Verify your simulated invite
        code to view the full story, progress, updates, and Practice pledge checkout.
      </p>
      <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
        <p className="font-semibold text-ink">Simulated invite from {listing.organizer}</p>
        <p className="text-xs text-ink-500">Sample code for Practice: <strong>{expected}</strong></p>
      </div>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
      >
        <label htmlFor="private-campaign-code" className="block text-sm font-semibold text-ink">
          Private campaign invite code
        </label>
        <input
          id="private-campaign-code"
          className="clr-field w-full"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={`Enter ${expected}`}
          maxLength={24}
        />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="clr-btn clr-btn--gold">
            <KeyRound size={15} aria-hidden /> Verify &amp; open campaign
          </button>
          <button
            type="button"
            className="clr-btn"
            onClick={() => {
              setCode(expected);
              submit(expected);
            }}
          >
            Use sample code ({expected})
          </button>
          <button
            type="button"
            className="clr-btn"
            onClick={() => {
              setCode("DENIED");
              submit("DENIED");
            }}
          >
            Test invalid code
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
    </section>
  );
}

export function ProjectResourcesCard({
  listing,
  reserved,
  onToggleReserve,
}: {
  listing: DemoListing;
  reserved: Record<string, boolean>;
  onToggleReserve: (resourceId: string) => void;
}) {
  if (!listing.resources?.length && !listing.linkedCelebrationHref) return null;
  return (
    <div className="space-y-3">
      {listing.linkedCelebrationHref && (
        <section className="cp-card space-y-2" aria-label="Paired Celebration">
          <h3 className="cp-card-title">Paired Wedding Celebration</h3>
          <p className="text-sm text-ink-500">
            See how guests RSVP, sign the guestbook, and claim passes on the companion Wedding Celebration page.
          </p>
          <Link href={listing.linkedCelebrationHref} className="clr-btn clr-btn--gold inline-flex items-center gap-2">
            {listing.linkedCelebrationLabel ?? "Open Wedding Celebration"} <ArrowRight size={15} aria-hidden />
          </Link>
        </section>
      )}
      {listing.resources && listing.resources.length > 0 && (
        <section className="cp-card space-y-3" aria-label="Project resources and volunteer needs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="cp-card-title flex items-center gap-2">
              <PackageCheck size={18} aria-hidden />Resources &amp; committee tasks (Practice)
            </h3>
            <span className="clr-mini-chip">Simulated</span>
          </div>
          <ul className="space-y-2">
            {listing.resources.map((res) => {
              const isMine = !!reserved[res.id];
              const count = res.committed + (isMine ? 1 : 0);
              return (
                <li key={res.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
                  <div>
                    <strong className="text-ink">{res.title}</strong>
                    <p className="text-xs text-ink-500">
                      {count} of {res.needed} {res.unit} committed{isMine ? " · You reserved 1 (Practice)" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={isMine ? "clr-btn" : "clr-btn clr-btn--gold"}
                    onClick={() => onToggleReserve(res.id)}
                  >
                    {isMine ? "Cancel reservation" : "Reserve 1 in Practice"}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export type PetitionPracticeExtra = {
  eligibleConfirmed?: boolean;
  receiptCode?: string;
  signerNote?: string;
  withdrawn?: boolean;
  submittedToAuthority?: boolean;
};

export function PetitionPracticePanel({
  listing,
  signed,
  extra,
  onUpdate,
  onWithdraw,
}: {
  listing: DemoListing;
  signed: boolean;
  extra: PetitionPracticeExtra;
  onUpdate: (next: PetitionPracticeExtra) => void;
  onWithdraw: () => void;
}) {
  const [noteDraft, setNoteDraft] = useState(extra.signerNote ?? "");
  const receiptCode = extra.receiptCode ?? `PRC-PET-${listing.id.slice(0, 4).toUpperCase()}-2026`;

  return (
    <section className="cp-card space-y-3" aria-label="Petition authority, eligibility and receipt">
      <div className="flex items-center justify-between gap-2">
        <h3 className="cp-card-title flex items-center gap-2">
          <Building2 size={18} aria-hidden />Authority &amp; signing workflow (Practice)
        </h3>
        <span className="clr-mini-chip">Simulated · No real submission</span>
      </div>
      {listing.authority && (
        <p className="text-sm text-ink">
          <strong>Receiving authority:</strong> {listing.authority}
        </p>
      )}
      {listing.requestedAction && (
        <p className="text-sm text-ink-500">
          <strong>Requested action:</strong> {listing.requestedAction}
        </p>
      )}
      {listing.eligibility && (
        <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm space-y-2">
          <p><strong>Eligibility:</strong> {listing.eligibility}</p>
          <label className="flex items-center gap-2 text-xs font-semibold text-ink">
            <input
              type="checkbox"
              id="practice-petition-eligibility"
              disabled={signed}
              checked={!!extra.eligibleConfirmed}
              onChange={(e) => onUpdate({ ...extra, eligibleConfirmed: e.target.checked })}
            />
            I confirm I meet the Practice eligibility criteria (simulated check)
          </label>
        </div>
      )}

      {signed && !extra.withdrawn && (
        <div className="rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-3 space-y-2 text-sm">
          <div className="flex items-center gap-2 font-bold text-ink">
            <FileCheck2 size={16} aria-hidden />Private confirmation receipt (Practice)
          </div>
          <p className="text-xs text-ink-500">
            Receipt code: <strong>{receiptCode}</strong> · Kept private to your session. No real signature was recorded.
          </p>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onUpdate({ ...extra, signerNote: noteDraft.trim() });
            }}
          >
            <label htmlFor={`pet-note-${listing.id}`} className="sr-only">Correct or update your optional signer note</label>
            <input
              id={`pet-note-${listing.id}`}
              className="clr-field min-w-0 flex-1"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Optional address/ward correction note (Practice)"
              maxLength={120}
            />
            <button type="submit" className="clr-btn">Save correction</button>
          </form>
          {extra.signerNote && (
            <p role="status" className="text-xs font-semibold text-ink">
              Saved Practice correction: “{extra.signerNote}”
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              className="clr-btn"
              onClick={() => {
                onUpdate({ ...extra, eligibleConfirmed: false, withdrawn: true, submittedToAuthority: false });
                onWithdraw();
              }}
            >
              <Undo2 size={14} aria-hidden /> Withdraw Practice signature
            </button>
            <button
              type="button"
              className="clr-btn clr-btn--gold"
              disabled={!!extra.submittedToAuthority}
              onClick={() => onUpdate({ ...extra, submittedToAuthority: true })}
            >
              <ShieldCheck size={14} aria-hidden />
              {extra.submittedToAuthority ? "Simulated acknowledgment received" : "Simulate authority submission"}
            </button>
          </div>
          {extra.submittedToAuthority && (
            <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 size={14} className="mr-1 inline" aria-hidden />
              Simulated acknowledgment logged for {listing.authority ?? "Municipal Authority"} (Reference: ACK-2026-PRC). No real authority was contacted.
            </p>
          )}
        </div>
      )}

      {extra.withdrawn && !signed && (
        <p role="status" className="text-xs font-semibold text-ink-500">
          Your Practice signature was withdrawn. You can sign again anytime to retry.
        </p>
      )}
    </section>
  );
}

export type ApprovalGroupStatus = "none" | "pending" | "approved" | "rejected";

export function ApprovalGroupCard({
  status,
  joined,
  fee,
  onRequest,
  onSimulateApprove,
  onSimulateReject,
  onPayDues,
}: {
  status: ApprovalGroupStatus;
  joined: boolean;
  fee?: number;
  onRequest: () => void;
  onSimulateApprove: () => void;
  onSimulateReject: () => void;
  onPayDues?: () => void;
}) {
  if (joined) return null;
  return (
    <section className="cp-card space-y-3" aria-label="Approval-based membership walkthrough">
      <div className="flex items-center justify-between gap-2">
        <h3 className="cp-card-title flex items-center gap-2">
          <LockKeyhole size={18} aria-hidden />Approval-based membership (Practice)
        </h3>
        <span className="clr-mini-chip">Simulated review</span>
      </div>
      {status === "none" && (
        <>
          <p className="text-sm text-ink-500">
            This group requires organizer approval before activating membership{fee ? ` and optional UGX ${fee.toLocaleString("en-UG")}/month dues` : ""}.
          </p>
          <button type="button" className="clr-btn clr-btn--gold" onClick={onRequest}>
            Request to join (Practice)
          </button>
        </>
      )}
      {status === "pending" && (
        <div className="space-y-2">
          <p role="status" className="text-sm font-semibold text-ink">
            Join request pending organizer review (Practice).
          </p>
          <p className="text-xs text-ink-500">Test either organizer decision below:</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="clr-btn clr-btn--gold" onClick={onSimulateApprove}>
              Simulate organizer approval
            </button>
            <button type="button" className="clr-btn" onClick={onSimulateReject}>
              Simulate rejection (test retry)
            </button>
          </div>
        </div>
      )}
      {status === "rejected" && (
        <div className="space-y-2">
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
            Simulated request declined: organizer asked for a brief craft introduction.
          </p>
          <button type="button" className="clr-btn clr-btn--gold" onClick={onRequest}>
            Re-apply in Practice
          </button>
        </div>
      )}
      {status === "approved" && (
        <div className="space-y-2">
          <p role="status" className="text-sm font-semibold text-ink">
            Organizer approved your Practice request! Complete simulated membership checkout to enter the group room.
          </p>
          {onPayDues && (
            <button type="button" className="clr-btn clr-btn--gold" onClick={onPayDues}>
              Activate membership ({fee ? `UGX ${fee.toLocaleString("en-UG")} / month` : "Free"})
            </button>
          )}
        </div>
      )}
    </section>
  );
}
