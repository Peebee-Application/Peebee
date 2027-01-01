"use client";
import { useEffect, useState } from "react";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { api, errorMessage } from "../../lib/api";
import { CodeQr } from "../CodeQr";
import { Check, ChevronDown, ChevronRight, Copy, Gift, Hourglass, Mail, MessageCircle, Pencil, Share2, Sparkles, Ticket, Users, X } from "lucide-react";
import Link from "next/link";
import { useHeaderDrawerOptional } from "../../lib/header-drawer";
const inPractice = () => isCustomerUiPractice() || isPracticeMode();

export function InviteFriendsCard({ ownerId }: { ownerId?: string }) {
  const [practice, setPractice] = useState<boolean | null>(null);
  useEffect(() => { queueMicrotask(() => setPractice(inPractice())); }, []);
  if (practice === null) return null;
  return practice ? <PracticeInviteFriendsCard /> : ownerId ? <LiveInviteFriendsCard /> : null;
}

function CodeCard({
  code,
  qr,
  rate,
  onCopy,
  onShare,
  canShare = false,
  onSaveCode,
}: {
  code: string;
  qr?: string;
  rate?: string;
  onCopy?: () => void;
  onShare?: () => void;
  canShare?: boolean;
  onSaveCode?: (next: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(code);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!onSaveCode || saving) return;
    const clean = draft.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length < 4 || clean.length > 12) return;
    setSaving(true);
    try {
      await onSaveCode(clean);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="a-code">
      {qr && (
        <span className="a-code-qr">
          <CodeQr
            value={qr}
            size={112}
            zoomable
            code={code}
            onCopy={onCopy}
            onShare={onShare}
            canShare={canShare}
          />
        </span>
      )}
      <span className="a-code-text">
        <span className="flex items-center justify-between gap-2">
          <span className="a-code-label">Your code</span>
          {onSaveCode && !editing && (
            <button
              type="button"
              onClick={() => { setDraft(code); setEditing(true); }}
              aria-label="Customize invite code"
              className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80 hover:bg-white/20"
            >
              <Pencil size={11} aria-hidden />Edit
            </button>
          )}
        </span>

        {editing ? (
          <span className="flex items-center gap-1.5 py-0.5">
            <input
              value={draft}
              maxLength={12}
              aria-label="Custom invite code"
              placeholder="e.g. CHRIS"
              onChange={(e) => setDraft(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
              className="w-full min-w-0 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 font-mono text-sm font-bold tracking-wider text-[#E6C56B] outline-none focus:border-[#E6C56B]"
            />
            <button
              type="button"
              disabled={saving || draft.length < 4}
              onClick={() => void save()}
              aria-label="Save invite code"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6C56B] text-[#171718] disabled:opacity-50"
            >
              <Check size={15} aria-hidden />
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => { setEditing(false); setDraft(code); }}
              aria-label="Cancel editing invite code"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white/80"
            >
              <X size={15} aria-hidden />
            </button>
          </span>
        ) : onCopy ? (
          <button
            type="button"
            onClick={onCopy}
            title="Tap to copy invite link"
            className="a-code-value text-left transition-opacity hover:opacity-90 active:scale-[0.98]"
          >
            {code}
          </button>
        ) : (
          <span className="a-code-value">{code}</span>
        )}

        {rate && <span className="a-code-rate">{rate}</span>}
      </span>
    </div>
  );
}

function StatRows({ rows }: { rows: [string, number, typeof Users, boolean?][] }) {
  return (
    <div className="d-card a-rows">
      {rows.map(([label, value, Icon, gold]) => (
        <div key={label} className="d-row a-stat">
          <span className="a-chip a-chip-sm"><Icon size={16} strokeWidth={2} aria-hidden /></span>
          <span className="d-row-title a-grow a-ellipsis">{label}</span>
          <span className={`a-amt${gold ? " is-gold" : ""}`}>{value}</span>
        </div>
      ))}
    </div>
  );
}

function PracticeInviteFriendsCard() {
  const [notice, setNotice] = useState("");
  return (
    <section role="region" aria-label="Practice invitations" data-testid="practice-invite-friends" className="a-invite-inline a-sheet-stack">
      <h2 className="a-invite-heading">Invite friends</h2>
      <CodeCard
        code="DEMO"
        qr="https://app.peebee.online/guest/invite?ref=DEMO"
        rate="1 point = UGX 100"
        onCopy={() => setNotice("Simulated Copy link invitation. Nothing was sent or copied.")}
      />
      <div className="a-share">
        {([["WhatsApp", MessageCircle, true], ["Email", Mail, false], ["Copy link", Copy, false]] as const).map(([channel, Icon, gold]) => (
          <button key={channel} type="button" className="a-share-btn d-card" aria-label={`Simulate ${channel}`} onClick={() => setNotice(`Simulated ${channel} invitation. Nothing was sent or copied.`)}>
            <span className={`a-chip${gold ? " is-gold" : ""}`}><Icon size={20} strokeWidth={2} aria-hidden /></span>{channel}
          </button>
        ))}
        <button type="button" className="a-share-btn d-card" aria-label="Simulate Share" onClick={() => setNotice("Simulated Share invitation. Nothing was sent or copied.")}>
          <span className="a-chip"><Share2 size={20} strokeWidth={2} aria-hidden /></span>Share
        </button>
      </div>
      {notice && <p role="status" className="a-notice">{notice}</p>}
      <StatRows rows={[["Friends joined", 3, Users], ["Signup points", 5, Sparkles], ["Under review", 20, Hourglass], ["Released", 40, Gift, true]]} />
      <p className="a-practice-note">Practice only · Example referral rewards. No real invitations or earnings.</p>
    </section>
  );
}

function LiveInviteFriendsCard() {
  const drawer = useHeaderDrawerOptional();
  const [friendOpen, setFriendOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getReferral>> | null>(null);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    if (inPractice()) return;
    let alive = true;
    queueMicrotask(() => { if (alive) setCanShare(!!navigator.share); });
    void api.getReferral().then((r) => { if (alive) setData(r); }).catch(() => { if (alive) setNotice("Invitation service unavailable."); });
    try {
      const item = JSON.parse(sessionStorage.getItem("peebee_invite_pending") ?? "null");
      if (item && typeof item.code === "string" && Number(item.exp) > Date.now()) queueMicrotask(() => { if (alive) setCode(item.code); });
    } catch {}
    return () => { alive = false; };
  }, []);
  const url = data?.code ? "https://app.peebee.online/guest/invite?ref=" + encodeURIComponent(data.code) : "";
  const message = "Join me on Peebee: " + url;
  const ready = !!data && data.enabled && !!url;

  function copyLink() {
    if (inPractice() || !url) return;
    void navigator.clipboard.writeText(url).then(() => setNotice("Link copied.")).catch(() => setNotice("Copy unavailable."));
  }

  function shareLink() {
    if (inPractice() || !url || !navigator.share) return;
    void navigator.share({ title: "Invite to Peebee", text: "Join me on Peebee", url }).catch(() => {});
  }

  async function saveCustomCode(next: string) {
    if (inPractice()) return;
    setNotice("");
    try {
      const res = await api.updateReferralCode(next);
      setData((prev) => (prev ? { ...prev, code: res.code } : prev));
      setNotice("Your invite code was updated.");
    } catch (e) {
      setNotice(errorMessage(e));
      throw e;
    }
  }

  async function apply() {
    if (busy || inPractice()) return;
    setBusy(true);
    try {
      await api.applyReferral(code.trim());
      setCode("");
      sessionStorage.removeItem("peebee_invite_pending");
      setNotice("Invitation recorded.");
    } catch (e) {
      setNotice(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="a-invite-inline a-sheet-stack" aria-label="Invite friends">
      <h2 className="a-invite-heading">Invite friends</h2>
      {!data ? (
        <p>Loading invitations…</p>
      ) : !ready ? (
        <p>Invitations are unavailable.</p>
      ) : (
        <>
          <CodeCard
            code={data.code ?? ""}
            qr={url}
            rate={data.rewardsEnabled && data.pointValueUgx ? `1 point = UGX ${data.pointValueUgx.toLocaleString("en-UG")}` : undefined}
            onCopy={copyLink}
            onShare={shareLink}
            canShare={canShare}
            onSaveCode={saveCustomCode}
          />
          {data.benefits && data.benefits.length > 0 && (
            <div className="d-card rounded-xl border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-ink">
              <p className="font-semibold">Benefits with your invite code</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-500">
                {data.benefits.map((b) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          )}
          <div className="a-share">
            <a className="a-share-btn d-card" href={"https://wa.me/?text=" + encodeURIComponent(message)} onClick={(e) => { if (inPractice()) e.preventDefault(); }} target="_blank" rel="noreferrer"><span className="a-chip is-gold"><MessageCircle size={20} strokeWidth={2} aria-hidden /></span>WhatsApp</a>
            <a className="a-share-btn d-card" href={"mailto:?subject=" + encodeURIComponent("Join me on Peebee") + "&body=" + encodeURIComponent(message)} onClick={(e) => { if (inPractice()) e.preventDefault(); }}><span className="a-chip"><Mail size={20} strokeWidth={2} aria-hidden /></span>Email</a>
            <button type="button" className="a-share-btn d-card" onClick={copyLink}><span className="a-chip"><Copy size={20} strokeWidth={2} aria-hidden /></span>Copy link</button>
            {canShare && <button type="button" className="a-share-btn d-card" onClick={shareLink}><span className="a-chip"><Share2 size={20} strokeWidth={2} aria-hidden /></span>Share</button>}
          </div>
          <StatRows rows={[["Friends joined", data.invited ?? 0, Users], ["Signup points", data.signupPoints ?? 0, Sparkles], ["Under review", data.pendingPoints ?? 0, Hourglass], ["Released", data.earnedPoints ?? 0, Gift, true]]} />
          {!data.rewardsEnabled && <p className="a-practice-note">New rewards are currently off. You can still invite friends and use credit already released.</p>}
        </>
      )}
      <div className="d-card a-rows">
        <button type="button" className="d-row" aria-expanded={friendOpen} onClick={() => setFriendOpen((v) => !v)}>
          <span className="a-chip"><Ticket size={20} strokeWidth={2} aria-hidden /></span>
          <span className="d-row-title a-grow">Have a friend’s code?</span>
          <ChevronDown className="d-chev" size={20} strokeWidth={2} aria-hidden style={friendOpen ? { transform: "rotate(180deg)" } : undefined} />
        </button>
        {friendOpen && (
          <div className="a-friend">
            <label className="block">Friend’s invitation code<input className="d-field" value={code} maxLength={12} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label>
            <button type="button" disabled={busy || code.trim().length < 4} onClick={() => void apply()} className="d-btn d-btn-gold disabled:opacity-50">Use invitation</button>
          </div>
        )}
        {ready && (
          <Link href="/wallet" onClick={() => drawer?.close()} className="d-row">
            <span className="a-chip"><Gift size={20} strokeWidth={2} aria-hidden /></span>
            <span className="d-row-title a-grow">Released credit</span>
            <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
          </Link>
        )}
      </div>
      {notice && <p role="status" className="a-notice">{notice}</p>}
    </section>
  );
}
