"use client";

/* eslint-disable @next/next/no-img-element */
import {
  CalendarDays, Check, ChevronRight, Gift, Heart, KeyRound, LockKeyhole, Mail, MapPin,
  MessageCircle, Phone, Plus, QrCode, RefreshCw, ScrollText, Share2, Sparkles, TicketCheck, UsersRound, X,
} from "lucide-react";
import { useRef, type ReactNode } from "react";
import { CodeQr } from "../../CodeQr";
import { CcAvatar, CcChips, CcChoices, CcSheet, CcStepper, CcTextField, cx } from "../circles/controls";
import { AvatarRow, Pill, plural, SectionTitle, Tile, ugx } from "../circles/screens";
import {
  OCCASION_LIST, occasionMeta, type CelebrationCardVM, type OccasionKey, type UpdateVM, type WishVM,
} from "./types";
import "../circles/cc.css";
import "./cb.css";

/* ---------------- Cover Card (reused on home & detail) ---------------- */

export function CelebrationHeroCover({
  title,
  sub,
  occasion,
  cover,
  visibility,
  status,
  height,
  headingLevel = 3,
  onClick,
  children,
}: {
  title: string;
  sub?: string;
  occasion: OccasionKey;
  cover?: string | null;
  visibility?: "public" | "private";
  status?: string;
  height?: number;
  headingLevel?: 1 | 3;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const meta = occasionMeta(occasion);
  const Icon = meta.icon;
  const content = (
    <>
      {cover ? (
        <img src={cover} alt="" />
      ) : (
        <Icon size={110} strokeWidth={1.3} className="cb-cover-bg-ico" aria-hidden />
      )}
      <div className="tl">
        <Pill tone="glass">
          <Icon size={14} aria-hidden />
          {meta.label}
        </Pill>
        {visibility === "private" ? (
          <Pill tone="glass">
            <LockKeyhole size={12} aria-hidden />
            Invite-only
          </Pill>
        ) : status ? (
          <Pill tone={status === "published" ? "green" : status === "cancelled" ? "red" : "glass"}>
            {status === "published" ? "Live" : status === "draft" ? "Draft" : status}
          </Pill>
        ) : null}
      </div>
      <div className="bl">
        {headingLevel === 1 ? <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", lineHeight: 1.12, color: "#fff" }}>{title}</h1> : <h3>{title}</h3>}
        {sub && <p>{sub}</p>}
        {children}
      </div>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        className="cb-cover-art cc-cover celebration-cover"
        data-occasion={occasion}
        style={height ? { height } : undefined}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }
  return (
    <div
      className="cb-cover-art cc-cover celebration-cover"
      data-occasion={occasion}
      style={height ? { height } : undefined}
    >
      {content}
    </div>
  );
}

/* ---------------- 01: Celebrations Home ---------------- */

export function CelebrationsHomeScreen({
  featured,
  items,
  pendingInvite,
  onOpen,
  onOpenInvite,
  occasionFilter,
  onOccasionFilter,
  showFilterChips = false,
  remindersSlot,
  emptySlot,
  loading = false,
}: {
  featured?: CelebrationCardVM | null;
  items: CelebrationCardVM[];
  pendingInvite?: { title: string; host: string; schedule: string; count?: number } | null;
  onOpen: (id: string) => void;
  onOpenInvite?: () => void;
  occasionFilter?: "all" | OccasionKey;
  onOccasionFilter?: (next: "all" | OccasionKey) => void;
  showFilterChips?: boolean;
  remindersSlot?: ReactNode;
  emptySlot?: ReactNode;
  loading?: boolean;
}) {
  if (loading) return <CelebrationLoadingState />;

  return (
    <div className="cc cc-root">
      {showFilterChips && onOccasionFilter && (
        <CcChips
          label="Filter by occasion"
          value={occasionFilter ?? "all"}
          onChange={onOccasionFilter}
          options={[
            { value: "all" as const, label: "All" },
            ...OCCASION_LIST.map((o) => ({ value: o.key, label: o.label, icon: o.icon })),
          ]}
        />
      )}

      {featured && (
        <div className="cc-char">
          <div className="cc-row" style={{ marginBottom: 14 }}>
            <div className="cc-sp">
              <p className="cc-k">{occasionMeta(featured.occasion).label}{featured.status ? ` · ${featured.status}` : ""}</p>
              <h2 style={{ margin: "4px 0 0", fontSize: 22, fontWeight: 800, lineHeight: 1.15, color: "#fff" }}>
                {featured.title}
              </h2>
              <p className="cc-sm" style={{ marginTop: 4 }}>{featured.schedule}</p>
            </div>
            <button
              type="button"
              className="cc-ico"
              aria-label={`Open ${featured.title}`}
              onClick={() => onOpen(featured.id)}
            >
              <ChevronRight size={22} aria-hidden />
            </button>
          </div>
          <div className="cc-tiles c3">
            <Tile label="Guests" value={featured.guestsCount ?? 0} onClick={() => onOpen(featured.id)} />
            <Tile label="Going" value={featured.goingCount ?? 0} onClick={() => onOpen(featured.id)} />
            <Tile
              label={featured.giftsTotalUgx !== undefined ? "Gifts" : "Admitted"}
              value={featured.giftsTotalUgx !== undefined ? ugx(featured.giftsTotalUgx) : (featured.admittedCount ?? 0)}
              onClick={() => onOpen(featured.id)}
            />
          </div>
        </div>
      )}

      {pendingInvite && onOpenInvite && (
        <div style={{ position: "relative" }}>
          <button type="button" className="cb-invite-card" onClick={onOpenInvite}>
            <span className="cc-ico sm" aria-hidden>
              <Mail size={20} />
            </span>
            <div className="cc-sp">
              <div className="cc-t">Invitation received</div>
              <div className="cc-s">{pendingInvite.title} · {pendingInvite.schedule}</div>
            </div>
            <ChevronRight size={20} aria-hidden />
          </button>
          {pendingInvite.count ? <span className="cc-badge" aria-label={`${pendingInvite.count} new`}>{pendingInvite.count}</span> : null}
        </div>
      )}

      {remindersSlot}

      {items.length === 0 ? (
        emptySlot ?? <CelebrationEmptyState />
      ) : (
        <section className="cc-sec" aria-label="Your celebrations">
          <SectionTitle title={featured ? "All celebrations" : "Your celebrations"} />
          <div className="cc-col g12">
            {items.map((item) => (
              <div key={item.id} className="celebration-event-card" style={{ border: 0, padding: 0, background: "transparent" }}>
                <CelebrationHeroCover
                  title={item.title}
                  sub={item.host ? `${item.host} · ${item.schedule}` : item.schedule}
                  occasion={item.occasion}
                  cover={item.cover}
                  visibility={item.visibility}
                  status={item.status}
                  height={176}
                  onClick={() => onOpen(item.id)}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------- 02: Invitation Received Sheet ---------------- */

export function InvitationReceivedSheet({
  open,
  onClose,
  title,
  host,
  occasion,
  schedule,
  cover,
  guestCount,
  message,
  onAccept,
  onDecline,
  showInlineActions = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  host: string;
  occasion: OccasionKey;
  schedule: string;
  cover?: string | null;
  guestCount?: number;
  message?: string;
  onAccept: () => void;
  onDecline: () => void;
  showInlineActions?: boolean;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title="You're invited" sub={`From ${host}`} icon={Mail}>
      <div className="cc-row">
        <CcAvatar src={cover} name={host} size={52} />
        <div className="cc-sp">
          <div className="cc-t">{title}</div>
          <div className="cc-s">{occasionMeta(occasion).label} · {schedule}</div>
        </div>
      </div>
      {message && <p className="cc-s" style={{ color: "var(--cc-ink)" }}>{message}</p>}
      <div className="cc-tiles c3">
        <Tile label="Occasion" value={occasionMeta(occasion).label} />
        <Tile label="Access" value="Private" />
        <Tile label="Guests" value={guestCount ?? "Private"} />
      </div>
      {showInlineActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={onDecline}>Decline</button>
          <button type="button" className="cc-btn gold" onClick={onAccept}>Open invite</button>
        </div>
      )}
    </CcSheet>
  );
}

/* ---------------- 03: Verify Private Invite ---------------- */

export function VerifyInviteScreen({
  title,
  cover,
  occasion = "birthday",
  addressType,
  onAddressType,
  phone,
  onPhone,
  email,
  onEmail,
  busy,
  error,
  onSubmit,
  showInlineSubmit = false,
}: {
  title?: string;
  cover?: string | null;
  occasion?: OccasionKey;
  addressType: "phone" | "email";
  onAddressType: (next: "phone" | "email") => void;
  phone: string;
  onPhone: (v: string) => void;
  email: string;
  onEmail: (v: string) => void;
  busy?: boolean;
  error?: string;
  onSubmit: () => void;
  showInlineSubmit?: boolean;
}) {
  return (
    <form
      className="cc cc-root"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {cover ? (
        <CelebrationHeroCover title={title ?? "Private invitation"} occasion={occasion} cover={cover} visibility="private" height={170} />
      ) : (
        <div className="cc-char" style={{ textAlign: "center", padding: "24px 20px" }}>
          <span className="cc-ico" style={{ margin: "0 auto 12px" }} aria-hidden>
            <LockKeyhole size={24} />
          </span>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: "#fff" }}>Private invitation</h1>
          <p className="cc-sm" style={{ marginTop: 6 }}>
            Verify your invited phone number or email to open the details.
          </p>
        </div>
      )}

      {cover && (
        <div>
          <h1 className="cc-h1">Private invitation</h1>
          <p className="cc-sub">Verify your invited phone number or email to see venue and pass.</p>
        </div>
      )}

      <CcChoices
        label="Verification method"
        columns={2}
        value={addressType}
        onChange={onAddressType}
        disabled={busy}
        options={[
          { value: "phone", label: "Phone", icon: Phone },
          { value: "email", label: "Email", icon: Mail },
        ]}
      />

      {addressType === "phone" ? (
        <CcTextField
          label="Invited phone number"
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={onPhone}
          placeholder="+256 7XX XXX XXX"
          required
          disabled={busy}
        />
      ) : (
        <CcTextField
          label="Invited email address"
          value={email}
          onChange={onEmail}
          placeholder="you@example.com"
          maxLength={254}
          required
          disabled={busy}
        />
      )}

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineSubmit && (
        <button type="submit" className="cc-btn gold" disabled={busy}>
          Send verification code
        </button>
      )}
    </form>
  );
}

/* ---------------- 04: Enter 6-Digit Code ---------------- */

export function EnterCodeScreen({
  code,
  onChange,
  hint,
  busy,
  error,
  onSubmit,
  onQuickFill,
  quickFillLabel,
  onTestInvalid,
  showInlineSubmit = false,
  inputId = "cb-otp-0",
}: {
  code: string;
  onChange: (value: string) => void;
  hint?: string;
  busy?: boolean;
  error?: string;
  onSubmit: () => void;
  onQuickFill?: () => void;
  quickFillLabel?: string;
  onTestInvalid?: () => void;
  showInlineSubmit?: boolean;
  inputId?: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: 6 }, (_, i) => code[i] ?? "");

  function setAt(index: number, raw: string) {
    const clean = raw.replace(/\s+/g, "").toUpperCase();
    if (clean.length > 1) {
      const next = clean.slice(0, 6);
      onChange(next);
      refs.current[Math.min(next.length, 5)]?.focus();
      return;
    }
    const arr = [...chars];
    arr[index] = clean;
    onChange(arr.join("").trimEnd());
    if (clean && index < 5) refs.current[index + 1]?.focus();
  }

  return (
    <form
      className="cc cc-root"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="cc-center" style={{ paddingTop: 12 }}>
        <span className="cc-ico" style={{ margin: "0 auto 14px", width: 64, height: 64, borderRadius: 22 }} aria-hidden>
          <KeyRound size={28} />
        </span>
        <h1 className="cc-h1" style={{ justifyContent: "center" }}>Enter code</h1>
        <p className="cc-sub">{hint ?? "Enter the 6-digit verification code sent to you."}</p>
      </div>

      <div className="cb-otp" role="group" aria-label="Six digit code">
        {chars.map((ch, idx) => (
          <input
            key={idx}
            id={idx === 0 ? inputId : undefined}
            ref={(el) => { refs.current[idx] = el; }}
            className={cx("cb-otp-box", !!ch && "on")}
            value={ch}
            inputMode="text"
            autoComplete={idx === 0 ? "one-time-code" : "off"}
            aria-label={`Code digit ${idx + 1}`}
            maxLength={6}
            disabled={busy}
            onChange={(e) => setAt(idx, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !chars[idx] && idx > 0) {
                refs.current[idx - 1]?.focus();
              }
            }}
          />
        ))}
      </div>

      {(onQuickFill || onTestInvalid) && (
        <div className="cc-pair">
          {onTestInvalid && (
            <button type="button" className="cc-btn sm" onClick={onTestInvalid} disabled={busy}>
              Test invalid
            </button>
          )}
          {onQuickFill && (
            <button type="button" className="cc-btn sm gold" onClick={onQuickFill} disabled={busy}>
              {quickFillLabel ?? "Use sample code"}
            </button>
          )}
        </div>
      )}

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineSubmit && (
        <button type="submit" className="cc-btn gold" disabled={busy || code.trim().length < 6}>
          Verify and open invitation
        </button>
      )}
    </form>
  );
}

/* ---------------- 05 & 06: Celebration Detail (Guest) ---------------- */

export function CelebrationGuestDetail({
  title,
  host,
  occasion,
  cover,
  visibility,
  story,
  schedule,
  venue,
  dressCode,
  rsvpStatus,
  admitted,
  guestFaces,
  guestCount,
  liked,
  likesCount,
  commentsCount,
  latestUpdate,
  wishes,
  giftsEnabled,
  giftsSentUgx,
  hasPass,
  onToggleLike,
  onOpenComments,
  onShare,
  onOpenGuestbook,
  onOpenUpdates,
  onOpenGift,
  onOpenPass,
  onOpenRsvp,
  extraSlot,
}: {
  title: string;
  host?: string;
  occasion: OccasionKey;
  cover?: string | null;
  visibility?: "public" | "private";
  story?: string;
  schedule: string;
  venue: string | null;
  dressCode?: string;
  rsvpStatus: "invited" | "yes" | "no";
  admitted?: boolean;
  guestFaces: Array<{ name: string; face?: string | null }>;
  guestCount: number;
  liked: boolean;
  likesCount: number;
  commentsCount: number;
  latestUpdate?: UpdateVM | null;
  wishes: WishVM[];
  giftsEnabled: boolean;
  giftsSentUgx?: number;
  hasPass: boolean;
  onToggleLike: () => void;
  onOpenComments: () => void;
  onShare: () => void;
  onOpenGuestbook: () => void;
  onOpenUpdates: () => void;
  onOpenGift?: () => void;
  onOpenPass?: () => void;
  onOpenRsvp: () => void;
  extraSlot?: ReactNode;
}) {
  const tiles: Array<{ id: string; icon: typeof Heart; label: string; value: string; onClick: () => void; badge?: number }> = [
    { id: "guestbook", icon: Heart, label: "Guestbook", value: plural(wishes.length, "wish", "wishes"), onClick: onOpenGuestbook },
    { id: "updates", icon: ScrollText, label: "Updates", value: latestUpdate ? "Latest note" : "None yet", onClick: onOpenUpdates },
  ];
  if (giftsEnabled && onOpenGift) {
    tiles.push({
      id: "gift",
      icon: Gift,
      label: "Optional gift",
      value: giftsSentUgx ? ugx(giftsSentUgx) : "UGX 0 fee",
      onClick: onOpenGift,
    });
  }
  if (hasPass && onOpenPass) {
    tiles.push({
      id: "pass",
      icon: QrCode,
      label: "Guest pass",
      value: admitted ? "Admitted" : "Show QR",
      onClick: onOpenPass,
    });
  } else {
    tiles.push({
      id: "rsvp",
      icon: TicketCheck,
      label: "Your RSVP",
      value: rsvpStatus === "yes" ? "Going" : rsvpStatus === "no" ? "Not going" : "Respond",
      onClick: onOpenRsvp,
    });
  }

  return (
    <div className="cc cc-root">
      <div className="celebration-detail-head">
        <CelebrationHeroCover
          title={title}
          sub={host ? `Hosted by ${host}` : undefined}
          occasion={occasion}
          cover={cover}
          visibility={visibility}
          headingLevel={1}
        />
      </div>

      {/* Key details card */}
      <div className="cc-card cc-col g12">
        <div className="cc-row">
          <span className="cc-ico sm" aria-hidden><CalendarDays size={20} /></span>
          <div className="cc-sp">
            <div className="cc-t">{schedule}</div>
            <div className="cc-s">East Africa Time (EAT)</div>
          </div>
          <Pill tone={admitted ? "green" : rsvpStatus === "yes" ? "green" : rsvpStatus === "no" ? "red" : "gold"}>
            {admitted ? "Admitted" : rsvpStatus === "yes" ? "Going" : rsvpStatus === "no" ? "Declined" : "Pending"}
          </Pill>
        </div>

        <div className="cc-row">
          <span className="cc-ico sm grey" aria-hidden><MapPin size={20} /></span>
          <div className="cc-sp">
            <div className="cc-t">{venue ?? "Venue shown after RSVP yes"}</div>
            {dressCode && <div className="cc-s">Dress code: {dressCode}</div>}
          </div>
        </div>

        {story && <p className="cc-s" style={{ color: "var(--cc-ink)", lineHeight: 1.45 }}>{story}</p>}

        {guestCount > 0 && (
          <div className="cc-row" style={{ paddingTop: 4 }}>
            <AvatarRow people={guestFaces.slice(0, 4)} more={guestCount > 4 ? guestCount - 4 : undefined} />
            <span className="cc-s">{plural(guestCount, "guest")} invited</span>
          </div>
        )}
      </div>

      {/* 3-button engagement bar (screen 06) */}
      <div className="cc-act3" role="group" aria-label="Celebration reactions and sharing">
        <button type="button" className={cx(liked && "on")} aria-pressed={liked} onClick={onToggleLike}>
          <Heart size={18} aria-hidden />
          {likesCount}
        </button>
        <button type="button" aria-haspopup="dialog" onClick={onOpenComments}>
          <MessageCircle size={18} aria-hidden />
          {commentsCount}
        </button>
        <button type="button" onClick={onShare}>
          <Share2 size={18} aria-hidden />
          Share
        </button>
      </div>

      {/* Latest update preview */}
      {latestUpdate && (
        <button type="button" className="cc-upd cc-tap" onClick={onOpenUpdates}>
          {latestUpdate.image ? (
            <img src={latestUpdate.image} alt="" />
          ) : (
            <span className="cc-ico sm" aria-hidden><ScrollText size={20} /></span>
          )}
          <div className="cc-sp">
            <div className="cc-t">Latest update</div>
            <div className="cc-s" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
              {latestUpdate.text}
            </div>
          </div>
          <ChevronRight size={18} aria-hidden />
        </button>
      )}

      {/* Action tiles (equal width, odd last tile spans full width) */}
      <div className="cc-tiles">
        {tiles.map((t, idx) => {
          const Icon = t.icon;
          const isOddLast = tiles.length % 2 === 1 && idx === tiles.length - 1;
          return (
            <div key={t.id} className={cx("cb-tile-wrap", isOddLast && "full")}>
              <button type="button" className="cc-tile tap" onClick={t.onClick}>
                <div className="cc-row" style={{ gap: 8, marginBottom: 4 }}>
                  <span className="cc-ico sm" aria-hidden><Icon size={18} /></span>
                </div>
                <small>{t.label}</small>
                <b>{t.value}</b>
              </button>
              {t.badge ? <span className="cc-badge">{t.badge}</span> : null}
            </div>
          );
        })}
      </div>

      {extraSlot}

      {/* Wishes preview */}
      <section className="cc-sec" aria-label="Guestbook preview">
        <SectionTitle title="Guestbook" action="See all" onAction={onOpenGuestbook} />
        {wishes.length === 0 ? (
          <div className="cc-card cc-center">
            <p className="cc-s">No wishes yet. Be the first to leave one.</p>
          </div>
        ) : (
          <ul className="cc-list cc-card">
            {wishes.slice(0, 2).map((w) => (
              <li key={w.id}>
                <CcAvatar name={w.name} size={40} />
                <div className="cc-sp">
                  <div className="cc-t">{w.name}</div>
                  <div className="cc-s">{w.text}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ---------------- 07: RSVP Sheet ---------------- */

export function RsvpSheet({
  open,
  onClose,
  title,
  schedule,
  cover,
  answer,
  onAnswer,
  plusOnes,
  onPlusOnes,
  showPlusOnes = true,
  requireBirthdayWish = false,
  hasWish = true,
  onWriteWish,
  busy,
  error,
  onSave,
  showInlineSave = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  schedule: string;
  cover?: string | null;
  answer: "yes" | "no" | "";
  onAnswer: (v: "yes" | "no") => void;
  plusOnes?: number;
  onPlusOnes?: (n: number) => void;
  showPlusOnes?: boolean;
  requireBirthdayWish?: boolean;
  hasWish?: boolean;
  onWriteWish?: () => void;
  busy?: boolean;
  error?: string;
  onSave: () => void;
  showInlineSave?: boolean;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title="Are you coming?" sub="RSVP and entry are free">
      <div className="cc-row">
        <CcAvatar src={cover} name={title} size={44} />
        <div className="cc-sp">
          <div className="cc-t">{title}</div>
          <div className="cc-s">{schedule}</div>
        </div>
      </div>

      <CcChoices
        label="Your response"
        columns={2}
        tall
        value={answer}
        onChange={onAnswer}
        disabled={busy}
        options={[
          { value: "yes", label: "I'm coming", icon: Check, disabled: requireBirthdayWish && !hasWish },
          { value: "no", label: "Can't make it", icon: X },
        ]}
      />

      {requireBirthdayWish && !hasWish && (
        <div className="cc-card cc-row">
          <div className="cc-sp">
            <div className="cc-t">Write a birthday wish first</div>
            <div className="cc-s">A short wish unlocks your yes RSVP.</div>
          </div>
          {onWriteWish && (
            <button type="button" className="cc-btn sm gold" style={{ width: "auto" }} onClick={onWriteWish}>
              Write wish
            </button>
          )}
        </div>
      )}

      {showPlusOnes && answer === "yes" && onPlusOnes && (
        <div className="cc-fieldwrap">
          <span className="cc-label">Extra guests</span>
          <CcStepper
            label="Extra guests"
            value={plusOnes ?? 0}
            onChange={onPlusOnes}
            min={0}
            max={5}
            unit="plus you"
            disabled={busy}
          />
        </div>
      )}

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineSave && (
        <button
          type="button"
          className="cc-btn gold"
          disabled={busy || !answer || (answer === "yes" && requireBirthdayWish && !hasWish)}
          onClick={onSave}
        >
          Save RSVP
        </button>
      )}
    </CcSheet>
  );
}

/* ---------------- 08: Guest Pass (QR) ---------------- */

export function GuestPassScreen({
  title,
  guestName,
  schedule,
  venue,
  passCode,
  passSeconds,
  admitted,
  busy,
  onRefresh,
  onSimulateCheckIn,
}: {
  title: string;
  guestName: string;
  schedule: string;
  venue: string | null;
  passCode: string;
  passSeconds?: number;
  admitted?: boolean;
  busy?: boolean;
  onRefresh?: () => void;
  onSimulateCheckIn?: () => void;
}) {
  return (
    <div className="cc cc-root">
      <div className="cc-char cb-qr-card">
        <Pill tone={admitted ? "green" : "gold"}>
          {admitted ? "Admitted" : "Valid entry pass"}
        </Pill>
        <div className="cb-qr-frame">
          <CodeQr value={passCode} />
        </div>
        <div className="cc-center">
          <div style={{ fontSize: 20, fontWeight: 800, color: "#fff" }}>{guestName}</div>
          <p className="cc-sm" style={{ marginTop: 4 }}>{title}</p>
        </div>
      </div>

      <div className="cc-card cc-col g12">
        <div className="cc-row">
          <span className="cc-ico sm" aria-hidden><CalendarDays size={20} /></span>
          <div className="cc-sp">
            <div className="cc-t">{schedule}</div>
            <div className="cc-s">Show this QR code at check-in</div>
          </div>
        </div>
        {venue && (
          <div className="cc-row">
            <span className="cc-ico sm grey" aria-hidden><MapPin size={20} /></span>
            <div className="cc-sp">
              <div className="cc-t">{venue}</div>
            </div>
          </div>
        )}
        {passSeconds && (
          <p className="cc-note">
            <RefreshCw size={15} aria-hidden />
            Passes stay valid for {passSeconds} seconds. Refresh before arriving.
          </p>
        )}
      </div>

      {(onRefresh || onSimulateCheckIn) && (
        <div className="cc-pair">
          {onRefresh && (
            <button type="button" className="cc-btn" disabled={busy} onClick={onRefresh}>
              <RefreshCw size={16} aria-hidden /> Refresh pass
            </button>
          )}
          {onSimulateCheckIn && (
            <button type="button" className="cc-btn gold" disabled={busy || admitted} onClick={onSimulateCheckIn}>
              <TicketCheck size={16} aria-hidden /> {admitted ? "Checked in" : "Simulate check-in"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- 36: Empty State & 37: Loading State ---------------- */

export function CelebrationEmptyState({
  title = "No celebrations yet",
  sub = "Create a private celebration to invite loved ones, collect wishes, and manage check-in.",
  onCreate,
  onTryPractice,
}: {
  title?: string;
  sub?: string;
  onCreate?: () => void;
  onTryPractice?: () => void;
}) {
  return (
    <div className="cc-card cc-empty">
      <span className="cc-ico" aria-hidden><Sparkles size={32} /></span>
      <div className="cc-t" style={{ fontSize: 20 }}>{title}</div>
      <p className="cc-s" style={{ maxWidth: 280 }}>{sub}</p>
      {(onCreate || onTryPractice) && (
        <div className="cc-tiles" style={{ width: "100%", marginTop: 8 }}>
          {onCreate && (
            <button type="button" className={cx("cc-tile tap", !onTryPractice && "full")} onClick={onCreate}>
              <span className="cc-ico sm" style={{ marginBottom: 4 }} aria-hidden><Plus size={18} /></span>
              <small>Host</small>
              <b>Create celebration</b>
            </button>
          )}
          {onTryPractice && (
            <button type="button" className={cx("cc-tile tap", !onCreate && "full")} onClick={onTryPractice}>
              <span className="cc-ico sm grey" style={{ marginBottom: 4 }} aria-hidden><UsersRound size={18} /></span>
              <small>Explore</small>
              <b>Try Practice</b>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function CelebrationLoadingState() {
  return (
    <div className="cc cc-root" role="status" aria-label="Loading celebrations">
      <div className="cc-skel" style={{ height: 184, borderRadius: 28 }} />
      <div className="cc-skel" style={{ height: 76, borderRadius: 22 }} />
      <div className="cc-skel" style={{ height: 160, borderRadius: 28 }} />
    </div>
  );
}
