"use client";

/* eslint-disable @next/next/no-img-element */
import {
  BellRing, Check, CreditCard, Eye, EyeOff, Gift, Heart, MessageCircle, ScrollText, SendHorizontal, ShieldCheck,
  Smartphone, Wallet, X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  CcAvatar, CcChoices, CcNumberField, CcSheet, CcSlider, CcTextField, CcToggle, cx,
} from "../circles/controls";
import { Heading, KeyValues, Pill, plural, shortUgx, ugx } from "../circles/screens";
import { DEFAULT_GIFT_IDEAS, type CommentVM, type GiftIdeaVM, type UpdateVM, type WishVM } from "./types";
import "../circles/cc.css";
import "./cb.css";

/* ---------------- 09: Gift Amount Sheet ---------------- */

export function GiftAmountSheet({
  open,
  onClose,
  recipientName,
  celebrationTitle,
  amount,
  onAmount,
  note,
  onNote,
  ideas = DEFAULT_GIFT_IDEAS,
  signedOut = false,
  error,
  onContinue,
  showInlineContinue = false,
}: {
  open: boolean;
  onClose: () => void;
  recipientName: string;
  celebrationTitle: string;
  amount: number;
  onAmount: (next: number) => void;
  note?: string;
  onNote?: (next: string) => void;
  ideas?: GiftIdeaVM[];
  signedOut?: boolean;
  error?: string;
  onContinue: () => void;
  showInlineContinue?: boolean;
}) {
  const sliderMin = 5_000;
  const sliderMax = 100_000;
  const sliderVal = Math.min(sliderMax, Math.max(sliderMin, amount || sliderMin));

  return (
    <CcSheet open={open} onClose={onClose} title="Send a gift" sub="Optional · Paid to host's Peebee wallet" icon={Gift}>
      <div className="cc-row">
        <CcAvatar name={recipientName} size={44} />
        <div className="cc-sp">
          <div className="cc-t">{recipientName}</div>
          <div className="cc-s">{celebrationTitle}</div>
        </div>
        <Pill tone="green">UGX 0 fee</Pill>
      </div>

      {signedOut ? (
        <div className="cc-card cc-col g12">
          <p className="cc-s" style={{ color: "var(--cc-ink)" }}>
            Sign in to Peebee in your browser to send an optional gift, then return to this invitation.
          </p>
          <a href="/login" target="_blank" rel="noreferrer" className="cc-btn gold" style={{ textDecoration: "none" }}>
            Sign in to Peebee
          </a>
        </div>
      ) : (
        <>
          <div>
            <div className="cb-amount-big">{ugx(amount)}</div>
            <p className="cc-s cc-center" style={{ marginTop: 4 }}>
              100% goes to {recipientName}&apos;s Peebee wallet
            </p>
          </div>

          <CcSlider
            label="Gift amount"
            value={sliderVal}
            min={sliderMin}
            max={sliderMax}
            step={5_000}
            format={shortUgx}
            onChange={onAmount}
          />

          <div className="cc-fieldwrap">
            <span className="cc-label">Gift ideas</span>
            <div className="cc-bleed" role="group" aria-label="Gift idea amounts">
              {ideas.map((idea) => {
                const on = amount === idea.amount;
                return (
                  <button
                    key={idea.label}
                    type="button"
                    className={cx("cc-chip", on && "on")}
                    aria-pressed={on}
                    onClick={() => onAmount(idea.amount)}
                  >
                    {idea.label} · {shortUgx(idea.amount)}
                  </button>
                );
              })}
            </div>
          </div>

          <CcNumberField
            label="Custom amount"
            prefix="UGX"
            value={amount ? String(amount) : ""}
            min={1_000}
            max={50_000_000}
            step={5_000}
            onChange={(raw) => {
              const parsed = Math.round(Number(raw) || 0);
              onAmount(parsed);
            }}
          />

          {onNote && (
            <CcTextField
              label="Short note (optional)"
              value={note ?? ""}
              onChange={onNote}
              placeholder="Happy birthday!"
              maxLength={140}
            />
          )}

          {error && <div className="cc-err" role="alert">{error}</div>}

          {showInlineContinue && (
            <button type="button" className="cc-btn gold" disabled={amount < 1_000} onClick={onContinue}>
              Continue to checkout
            </button>
          )}
        </>
      )}
    </CcSheet>
  );
}

/* ---------------- 10: Gift Checkout Screen ---------------- */

export type GiftPayMethod = "wallet" | "mobile_money" | "card";

export function GiftCheckoutScreen({
  recipientName,
  celebrationTitle,
  amount,
  method,
  onMethod,
  walletBalance,
  cardAvailable = false,
  note,
  busy,
  error,
  attempted = false,
  onRefreshBalance,
  onChangeAmount,
  onPay,
  showInlinePay = false,
}: {
  recipientName: string;
  celebrationTitle: string;
  amount: number;
  method: GiftPayMethod;
  onMethod: (next: GiftPayMethod) => void;
  walletBalance: number | null;
  cardAvailable?: boolean;
  note?: string;
  busy?: boolean;
  error?: string;
  attempted?: boolean;
  onRefreshBalance?: () => void;
  onChangeAmount?: () => void;
  onPay?: () => void;
  showInlinePay?: boolean;
}) {
  const insufficient = walletBalance !== null && walletBalance < amount;
  const methodOptions = [
    {
      value: "wallet" as const,
      label: "Wallet",
      sub: walletBalance !== null ? ugx(walletBalance) : "Peebee Wallet",
      icon: Wallet,
    },
    { value: "mobile_money" as const, label: "MoMo", sub: "MTN / Airtel", icon: Smartphone },
    ...(cardAvailable ? [{ value: "card" as const, label: "Card", sub: "Visa / Mastercard", icon: CreditCard }] : []),
  ];

  return (
    <div className="cc cc-root">
      <Heading title="Checkout" sub="Slide to confirm your optional gift" />

      {!attempted && (
        <CcChoices
          label="Pay with"
          columns={methodOptions.length === 3 ? 3 : 2}
          tall
          value={method}
          onChange={onMethod}
          disabled={busy}
          options={methodOptions}
        />
      )}

      <div className="cc-card cc-col g12">
        <div className="cc-row">
          <CcAvatar name={recipientName} size={44} />
          <div className="cc-sp">
            <div className="cc-t">{recipientName}</div>
            <div className="cc-s">{celebrationTitle}</div>
          </div>
        </div>
        <KeyValues
          plain
          rows={[
            ["Gift", ugx(amount)],
            ["Fee", "UGX 0"],
            ...(note ? [["Note", note] as [string, string]] : []),
            ["Total", ugx(amount), true],
          ]}
        />
      </div>

      {!attempted && insufficient && (
        <div className="cc-card cc-col g12">
          <div className="cc-t">Wallet balance is short by {ugx(amount - walletBalance)}</div>
          <p className="cc-s">Top up the difference in Wallet, then return here and refresh.</p>
          <div className="cc-pair">
            {onRefreshBalance && (
              <button type="button" className="cc-btn sm" onClick={onRefreshBalance} disabled={busy}>
                Refresh balance
              </button>
            )}
            <a
              className="cc-btn sm gold"
              style={{ textDecoration: "none" }}
              href={"/wallet?" + new URLSearchParams({
                tab: "topup",
                amount: String(amount - walletBalance),
                method: method === "card" ? "card" : "mobile_money",
                gift: "1",
              })}
              target="_blank"
              rel="noreferrer"
            >
              Top up wallet
            </a>
          </div>
        </div>
      )}

      <p className="cc-note">
        <ShieldCheck size={16} aria-hidden />
        Paid directly to {recipientName}&apos;s Peebee wallet with UGX 0 fee.
      </p>

      {error && <div className="cc-err" role="alert">{error}</div>}

      <div className="cc-pair">
        {!attempted && onChangeAmount && (
          <button type="button" className="cc-btn" onClick={onChangeAmount} disabled={busy}>
            Change amount
          </button>
        )}
        {showInlinePay && onPay && (
          <button
            type="button"
            className="cc-btn gold"
            disabled={busy || (!attempted && insufficient)}
            onClick={onPay}
          >
            Confirm gift
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- 11: Gift Sent Screen ---------------- */

export function GiftSentScreen({
  amount,
  recipientName,
  celebrationTitle,
  methodLabel,
  reference,
  onSendAnother,
  onDone,
  showInlineDone = false,
}: {
  amount: number;
  recipientName: string;
  celebrationTitle: string;
  methodLabel: string;
  reference: string;
  onSendAnother?: () => void;
  onDone: () => void;
  showInlineDone?: boolean;
}) {
  return (
    <div className="cc cc-root" role="status">
      <div className="cc-center" style={{ paddingTop: 12 }}>
        <div className="cc-medal" aria-hidden>
          <Gift size={44} />
        </div>
        <h1 className="cc-h1" style={{ justifyContent: "center", marginTop: 18 }}>Gift sent</h1>
        <div className="cb-amount-big" style={{ color: "var(--cc-goldtx)", marginTop: 6 }}>{ugx(amount)}</div>
        <p className="cc-sub">Added to {recipientName}&apos;s Peebee wallet</p>
      </div>

      <KeyValues
        rows={[
          ["To", recipientName],
          ["Celebration", celebrationTitle],
          ["Paid with", methodLabel],
          ["Fee", "UGX 0"],
          ["Reference", reference],
        ]}
      />

      {(onSendAnother || showInlineDone) && (
        <div className="cc-pair">
          {onSendAnother && (
            <button type="button" className="cc-btn" onClick={onSendAnother}>
              Send another
            </button>
          )}
          {showInlineDone && (
            <button type="button" className="cc-btn gold" onClick={onDone}>
              <Check size={18} aria-hidden /> Done
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- 12: Guestbook / Wishes Screen ---------------- */

export function GuestbookScreen({
  wishes,
  canModerate = false,
  busy = false,
  onModerate,
  onWriteWish,
  showInlineWrite = false,
}: {
  wishes: WishVM[];
  canModerate?: boolean;
  busy?: boolean;
  onModerate?: (id: string, hidden: boolean) => void;
  onWriteWish?: () => void;
  showInlineWrite?: boolean;
}) {
  return (
    <div className="cc cc-root">
      <Heading title="Guestbook" count={wishes.length} sub={plural(wishes.length, "wish", "wishes")} />

      {wishes.length === 0 ? (
        <div className="cc-card cc-empty">
          <span className="cc-ico" aria-hidden><Heart size={28} /></span>
          <div className="cc-t">No wishes yet</div>
          <p className="cc-s">Leave a warm note for the celebrant.</p>
          {showInlineWrite && onWriteWish && (
            <button type="button" className="cc-btn gold" onClick={onWriteWish}>
              Write a wish
            </button>
          )}
        </div>
      ) : (
        <ul className="cc-list cc-card">
          {wishes.map((w) => (
            <li key={w.id} style={{ alignItems: "flex-start" }}>
              <CcAvatar name={w.name} size={42} />
              <div className="cc-sp">
                <div className="cc-row" style={{ gap: 8 }}>
                  <span className="cc-t">{w.name}</span>
                  {w.time && <span className="cc-s">{w.time}</span>}
                  {w.hidden && <Pill tone="red">Hidden</Pill>}
                </div>
                <p className="cc-s" style={{ color: "var(--cc-ink)", marginTop: 4, lineHeight: 1.45 }}>
                  {w.text}
                </p>
              </div>
              {canModerate && onModerate && (
                <button
                  type="button"
                  className="cc-iconbtn"
                  aria-label={w.hidden ? "Restore wish" : "Hide wish"}
                  disabled={busy}
                  onClick={() => onModerate(w.id, !w.hidden)}
                >
                  {w.hidden ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {showInlineWrite && wishes.length > 0 && onWriteWish && (
        <button type="button" className="cc-btn gold" onClick={onWriteWish}>
          Write a wish
        </button>
      )}
    </div>
  );
}

/* ---------------- 13: Write a Wish Sheet ---------------- */

const WISH_PROMPTS = ["Happy birthday!", "Wishing you joy & health!", "So excited to celebrate with you!"];

export function WriteWishSheet({
  open,
  onClose,
  title = "Write a wish",
  sub,
  value,
  onChange,
  busy,
  error,
  onSubmit,
  showInlineSubmit = false,
  inputId = "cb-wish-input",
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  sub?: string;
  value: string;
  onChange: (next: string) => void;
  busy?: boolean;
  error?: string;
  onSubmit: () => void;
  showInlineSubmit?: boolean;
  inputId?: string;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title={title} sub={sub} icon={Heart}>
      <div className="cc-bleed" role="group" aria-label="Quick wish ideas">
        {WISH_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="cc-chip"
            onClick={() => onChange(value ? `${value.trim()} ${prompt}` : prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="cc-fieldwrap">
        <label className="cc-label" htmlFor={inputId}>Your message</label>
        <textarea
          id={inputId}
          className="cc-field cc-textarea"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Write a warm note for the guestbook…"
          maxLength={1000}
          disabled={busy}
        />
      </div>

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineSubmit && (
        <button type="button" className="cc-btn gold" disabled={busy || !value.trim()} onClick={onSubmit}>
          Save wish
        </button>
      )}
    </CcSheet>
  );
}

/* ---------------- 14: Comments Side Drawer ---------------- */

export function CommentsSideDrawer({
  open,
  onClose,
  title,
  likesCount,
  comments,
  canPost = true,
  canModerate = false,
  busy = false,
  error,
  onPost,
  onModerate,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  likesCount: number;
  comments: CommentVM[];
  canPost?: boolean;
  canModerate?: boolean;
  busy?: boolean;
  error?: string;
  onPost?: (text: string) => void | Promise<void>;
  onModerate?: (id: string, hidden: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || !onPost || busy) return;
    await onPost(clean);
    setDraft("");
  };

  return createPortal(
    <div className="cc-root">
      <div className="cb-side-scrim" onClick={onClose} aria-hidden />
      <aside className="cb-side-drawer" role="dialog" aria-modal="true" aria-label={`Comments for ${title}`}>
        <div className="cb-side-head">
          <div className="cc-sp">
            <div className="cc-row" style={{ gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>Comments</h2>
              <span className="cc-count">{comments.length}</span>
            </div>
            <div className="cc-s">{title}</div>
          </div>
          <button type="button" className="cc-x" aria-label="Close comments" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        </div>

        <div className="cb-side-scroll">
          <div className="cc-tiles">
            <div className="cc-tile" style={{ alignItems: "center", textAlign: "center" }}>
              <small>Likes</small>
              <b>{likesCount}</b>
            </div>
            <div className="cc-tile" style={{ alignItems: "center", textAlign: "center" }}>
              <small>Comments</small>
              <b>{comments.length}</b>
            </div>
          </div>

          {error && <div className="cc-err" role="alert">{error}</div>}

          {comments.length === 0 ? (
            <div className="cc-card cc-empty">
              <span className="cc-ico sm grey" aria-hidden><MessageCircle size={20} /></span>
              <div className="cc-t">No comments yet</div>
              <p className="cc-s">Ask the host a question or join the conversation.</p>
            </div>
          ) : (
            <ul className="cc-list cc-card">
              {comments.map((c) => (
                <li key={c.id} style={{ alignItems: "flex-start" }}>
                  <CcAvatar name={c.name} size={38} />
                  <div className="cc-sp">
                    <div className="cc-row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <span className="cc-t" style={{ fontSize: 15 }}>{c.name}</span>
                      {c.isHost && <Pill tone="gold">Host</Pill>}
                      {c.hidden && <Pill tone="red">Hidden</Pill>}
                    </div>
                    <p className="cc-s" style={{ color: "var(--cc-ink)", marginTop: 4, lineHeight: 1.4 }}>
                      {c.hidden && !canModerate ? "(Hidden by organizer)" : c.text}
                    </p>
                  </div>
                  {canModerate && onModerate && (
                    <button
                      type="button"
                      className="cc-iconbtn"
                      aria-label={c.hidden ? "Restore comment" : "Hide comment"}
                      disabled={busy}
                      onClick={() => onModerate(c.id, !c.hidden)}
                    >
                      {c.hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {canPost && onPost && (
          <div className="cb-side-dock">
            <form className="cb-composer" onSubmit={submit}>
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a comment…"
                aria-label="Write a comment"
                maxLength={1000}
                disabled={busy}
              />
              <button type="submit" aria-label="Post comment" disabled={busy || !draft.trim()}>
                <SendHorizontal size={18} aria-hidden />
              </button>
            </form>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

/* ---------------- 15: Updates List Screen ---------------- */

export function UpdatesScreen({
  updates,
  canPost = false,
  canModerate = false,
  busy = false,
  onOpenPost,
  onModerate,
  showInlinePost = false,
}: {
  updates: UpdateVM[];
  canPost?: boolean;
  canModerate?: boolean;
  busy?: boolean;
  onOpenPost?: () => void;
  onModerate?: (id: string, hidden: boolean) => void;
  showInlinePost?: boolean;
}) {
  return (
    <div className="cc cc-root">
      <Heading title="Updates" count={updates.length} sub="Notes and schedule changes from the host" />

      {updates.length === 0 ? (
        <div className="cc-card cc-empty">
          <span className="cc-ico" aria-hidden><ScrollText size={28} /></span>
          <div className="cc-t">No updates yet</div>
          <p className="cc-s">Timing or venue notes will appear here.</p>
          {canPost && showInlinePost && onOpenPost && (
            <button type="button" className="cc-btn gold" onClick={onOpenPost}>
              Post update
            </button>
          )}
        </div>
      ) : (
        <div className="cc-col g12">
          {updates.map((u) => (
            <article key={u.id} className="cc-card cc-col g8">
              <div className="cc-row">
                <CcAvatar name={u.author ?? "Host"} size={38} />
                <div className="cc-sp">
                  <div className="cc-t">{u.author ?? "Host"}</div>
                  {u.time && <div className="cc-s">{u.time}</div>}
                </div>
                {u.hidden && <Pill tone="red">Hidden</Pill>}
                {canModerate && onModerate && (
                  <button
                    type="button"
                    className="cc-iconbtn"
                    aria-label={u.hidden ? "Restore update" : "Hide update"}
                    disabled={busy}
                    onClick={() => onModerate(u.id, !u.hidden)}
                  >
                    {u.hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                  </button>
                )}
              </div>
              {u.image && (
                <img
                  src={u.image}
                  alt=""
                  style={{ width: "100%", height: 150, objectFit: "cover", borderRadius: 16 }}
                />
              )}
              <p className="cc-s" style={{ color: "var(--cc-ink)", lineHeight: 1.45 }}>{u.text}</p>
            </article>
          ))}
        </div>
      )}

      {canPost && showInlinePost && updates.length > 0 && onOpenPost && (
        <button type="button" className="cc-btn gold" onClick={onOpenPost}>
          Post update
        </button>
      )}
    </div>
  );
}

/* ---------------- 16: Post Update Sheet ---------------- */

export function PostUpdateSheet({
  open,
  onClose,
  value,
  onChange,
  notifyGuests,
  onNotifyGuests,
  busy,
  error,
  onSubmit,
  showInlineSubmit = false,
}: {
  open: boolean;
  onClose: () => void;
  value: string;
  onChange: (next: string) => void;
  notifyGuests: boolean;
  onNotifyGuests: (next: boolean) => void;
  busy?: boolean;
  error?: string;
  onSubmit: () => void;
  showInlineSubmit?: boolean;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title="Post update" sub="Visible to invited guests" icon={ScrollText}>
      <CcTextField
        label="New update"
        value={value}
        onChange={onChange}
        placeholder="Share a timing, dress code, or venue note…"
        maxLength={2000}
        multiline
        disabled={busy}
      />

      <ul className="cc-list cc-card">
        <li>
          <CcToggle
            icon={BellRing}
            label="Notify guests"
            sub="Alert guests who already RSVP'd"
            checked={notifyGuests}
            onChange={onNotifyGuests}
            disabled={busy}
          />
        </li>
      </ul>

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineSubmit && (
        <button type="button" className="cc-btn gold" disabled={busy || !value.trim()} onClick={onSubmit}>
          Post update
        </button>
      )}
    </CcSheet>
  );
}
