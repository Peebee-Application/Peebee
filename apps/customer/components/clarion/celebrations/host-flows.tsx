"use client";

/* eslint-disable @next/next/no-img-element */
import type { WalletContact } from "@peebee/shared";
import {
  AlertTriangle, BellRing, BookUser, CalendarDays, Check, ChevronRight, Copy, Eye, Gift, Globe, Heart, Link2,
  LockKeyhole, Mail, MapPin, MessageCircle, MessageSquare, Phone, Plus, QrCode, RefreshCw, ScrollText, Search,
  Settings, Share2, ShieldCheck, TicketCheck, Trash2, UserCheck, UserPlus, UsersRound,
} from "lucide-react";
import { useState, type RefObject } from "react";
import { canPickGuestContact, pickGuestContact } from "../../../lib/celebration-contact";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../lib/nav-primary-action";
import { CodeQr } from "../../CodeQr";
import {
  CcAvatar, CcChoices, CcConfirm, CcDateTime, CcRadioMark, CcSegmented, CcSelect, CcSheet, CcTextField, CcToggle,
  cx, scrollToTop,
} from "../circles/controls";
import { Heading, KeyValues, Pill, plural, SectionTitle, Tile, ugx } from "../circles/screens";
import { CelebrationHeroCover } from "./home-detail";
import {
  OCCASION_LIST, occasionMeta, VENUE_VISIBILITY_OPTIONS, type GiftRecordVM, type GuestVM, type OccasionKey,
  type VenueVisibility,
} from "./types";
import "../circles/cc.css";
import "./cb.css";

/* ---------------- 17: Share & Invite Sheet ---------------- */

export function ShareInviteSheet({
  open,
  onClose,
  title,
  link,
  notice,
  onCopy,
  onShare,
  showInlineActions = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  link: string;
  notice?: string;
  onCopy: () => void;
  onShare: () => void;
  showInlineActions?: boolean;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title="Share invitation" sub={title} icon={Share2}>
      <div className="cb-link-box">
        <Link2 size={18} aria-hidden style={{ flex: "none", color: "var(--cc-goldtx)" }} />
        <span>{link}</span>
      </div>

      <div className="cb-share-grid">
        <button type="button" className="cb-share-btn" onClick={onShare}>
          <span className="cc-ico sm green" aria-hidden><MessageSquare size={18} /></span>
          WhatsApp
        </button>
        <button type="button" className="cb-share-btn" onClick={onShare}>
          <span className="cc-ico sm" aria-hidden><Mail size={18} /></span>
          SMS
        </button>
        <button type="button" className="cb-share-btn" onClick={onCopy}>
          <span className="cc-ico sm grey" aria-hidden><Copy size={18} /></span>
          Copy
        </button>
        <button type="button" className="cb-share-btn" onClick={onShare}>
          <span className="cc-ico sm grey" aria-hidden><Share2 size={18} /></span>
          More
        </button>
      </div>

      <div className="cc-card cc-row">
        <div style={{ width: 64, height: 64, padding: 6, background: "#fff", borderRadius: 12, flex: "none" }}>
          <CodeQr value={link} />
        </div>
        <div className="cc-sp">
          <div className="cc-t">Scan invite QR</div>
          <div className="cc-s">Guests verify their phone or email before seeing private details.</div>
        </div>
      </div>

      {notice && <div className="cc-ok" role="status">{notice}</div>}

      {showInlineActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={onCopy}>Copy link</button>
          <button type="button" className="cc-btn gold" onClick={onShare}>Share</button>
        </div>
      )}
    </CcSheet>
  );
}

/* ---------------- 18: Manage Celebration Hub ---------------- */

export type HostSub =
  | "hub"
  | "guests"
  | "checkin"
  | "roster"
  | "gifts"
  | "guestbook"
  | "updates"
  | "settings"
  | "draft_created";

export function ManageCelebrationHub({
  title,
  occasion,
  status,
  schedule,
  venue,
  story,
  cover,
  guests,
  giftsTotalUgx,
  giftsCount,
  giftsAreRecent = false,
  wishesCount,
  updatesCount,
  commentsCount,
  isOwner,
  contentReady = true,
  giftsVisible = true,
  onNavigate,
  onInvite,
  onComments,
  onStaff,
  onPublish,
  busy,
  showInlinePublish = false,
}: {
  title: string;
  occasion: OccasionKey;
  status: string;
  schedule: string;
  venue: string | null;
  story?: string;
  cover?: string | null;
  guests: GuestVM[];
  giftsTotalUgx: number;
  giftsCount: number;
  giftsAreRecent?: boolean;
  wishesCount: number;
  updatesCount: number;
  commentsCount?: number;
  isOwner: boolean;
  contentReady?: boolean;
  giftsVisible?: boolean;
  onNavigate: (sub: HostSub) => void;
  onInvite?: () => void;
  onComments?: () => void;
  onStaff?: () => void;
  onPublish?: () => void;
  busy?: boolean;
  showInlinePublish?: boolean;
}) {
  const going = guests.filter((g) => g.status === "yes").length;
  const admitted = guests.filter((g) => g.checkedIn).length;
  const pending = guests.filter((g) => g.status === "invited").length;
  const rsvpPct = guests.length > 0 ? Math.round((going / guests.length) * 100) : 0;

  const tools: Array<{
    id: string;
    label: string;
    value: string;
    icon: typeof UsersRound;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      id: "guests",
      label: "Guests",
      value: plural(guests.length, "guest"),
      icon: UsersRound,
      badge: pending > 0 ? pending : undefined,
      onClick: () => onNavigate("guests"),
    },
  ];

  if (isOwner && status !== "cancelled" && onInvite) {
    tools.push({ id: "invite", label: "Invite guests", value: "Private links", icon: UserPlus, onClick: onInvite });
  }
  if (status === "published") {
    tools.push({ id: "checkin", label: "Check-in", value: `${admitted} admitted`, icon: QrCode, onClick: () => onNavigate("checkin") });
  }
  if (isOwner && giftsVisible) {
    tools.push({
      id: "gifts",
      label: giftsAreRecent ? "Recent gifts" : "Recorded gifts",
      value: giftsCount ? ugx(giftsTotalUgx) : giftsAreRecent ? "Total unavailable" : "Optional",
      icon: Gift,
      onClick: () => onNavigate("gifts"),
    });
  }
  if (isOwner && contentReady) {
    tools.push({
      id: "guestbook",
      label: "Guestbook",
      value: plural(wishesCount, "wish", "wishes"),
      icon: Heart,
      onClick: () => onNavigate("guestbook"),
    });
    tools.push({
      id: "updates",
      label: "Updates",
      value: plural(updatesCount, "update"),
      icon: ScrollText,
      onClick: () => onNavigate("updates"),
    });
    if (onComments) {
      tools.push({
        id: "comments",
        label: "Comments",
        value: commentsCount !== undefined ? plural(commentsCount, "comment") : "View",
        icon: MessageCircle,
        onClick: onComments,
      });
    }
  }
  if (isOwner && status !== "cancelled" && onStaff) {
    tools.push({ id: "staff", label: "Check-in staff", value: "Manage desk", icon: UserCheck, onClick: onStaff });
  }
  if (isOwner) {
    tools.push({ id: "settings", label: "Settings", value: "Privacy & rules", icon: Settings, onClick: () => onNavigate("settings") });
  }

  return (
    <div className="cc cc-root">
      <div className="celebration-detail-head">
        <CelebrationHeroCover
          title={title}
          sub={schedule}
          occasion={occasion}
          cover={cover}
          status={status}
          headingLevel={1}
        />
      </div>

      {/* 3-column stats + RSVP bar */}
      <div className="cc-card cc-col g12">
        <div className="cc-tiles c3">
          <Tile label="Guests" value={guests.length} onClick={() => onNavigate("guests")} />
          <Tile label="Going" value={going} onClick={() => onNavigate("guests")} />
          <Tile label="Admitted" value={admitted} onClick={() => onNavigate(status === "published" ? "roster" : "guests")} />
        </div>
        <div>
          <div className="cc-row" style={{ marginBottom: 6 }}>
            <span className="cc-s cc-sp">RSVP progress</span>
            <span className="cc-t" style={{ fontSize: 14 }}>{rsvpPct}%</span>
          </div>
          <div className="cc-bar"><i style={{ width: `${rsvpPct}%` }} /></div>
        </div>
        {venue && (
          <div className="cc-row">
            <MapPin size={16} aria-hidden style={{ color: "var(--cc-goldtx)" }} />
            <span className="cc-s">{venue}</span>
          </div>
        )}
        {story && <p className="cc-s" style={{ color: "var(--cc-ink)", lineHeight: 1.4 }}>{story}</p>}
      </div>

      {status === "draft" && isOwner && showInlinePublish && onPublish && (
        <button type="button" className="cc-btn gold" disabled={busy} onClick={onPublish}>
          Publish privately
        </button>
      )}

      {/* Equal-width management tiles, odd last tile spans full width, overhanging badges */}
      <div className="cc-tiles">
        {tools.map((t, idx) => {
          const Icon = t.icon;
          const isOddLast = tools.length % 2 === 1 && idx === tools.length - 1;
          return (
            <div key={t.id} className={cx("cb-tile-wrap", isOddLast && "full")}>
              <button type="button" className="cc-tile tap" onClick={t.onClick}>
                <span className="cc-ico sm" style={{ marginBottom: 6 }} aria-hidden>
                  <Icon size={18} />
                </span>
                <small>{t.label}</small>
                <b>{t.value}</b>
              </button>
              {t.badge ? <span className="cc-badge" aria-label={`${t.badge} pending`}>{t.badge}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- 19: Guest List Screen ---------------- */

type GuestFilter = "all" | "yes" | "invited" | "no";

export function GuestListScreen({
  guests,
  isOwner,
  canAdmit,
  canManage,
  busy,
  onAdmit,
  onReissue,
  onRevoke,
  onInvite,
  showInlineInvite = false,
}: {
  guests: GuestVM[];
  isOwner: boolean;
  canAdmit: boolean;
  canManage: boolean;
  busy?: boolean;
  onAdmit?: (g: GuestVM) => void;
  onReissue?: (g: GuestVM) => void;
  onRevoke?: (g: GuestVM) => void;
  onInvite?: () => void;
  showInlineInvite?: boolean;
}) {
  const [filter, setFilter] = useState<GuestFilter>("all");
  const pendingCount = guests.filter((g) => g.status === "invited").length;
  const visible = guests.filter((g) => {
    if (filter === "all") return true;
    if (filter === "no") return g.status === "no" || g.status === "revoked";
    return g.status === filter;
  });

  return (
    <div className="cc cc-root">
      <Heading title="Guests" count={guests.length} sub={plural(guests.length, "guest")} />

      <CcSegmented
        label="Filter guests"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: "All" },
          { value: "yes", label: "Going" },
          { value: "invited", label: "Pending", count: pendingCount || undefined },
          { value: "no", label: "No" },
        ]}
      />

      {visible.length === 0 ? (
        <div className="cc-card cc-empty">
          <span className="cc-ico" aria-hidden><UsersRound size={28} /></span>
          <div className="cc-t">{guests.length ? "No guests in this tab" : "No guests invited yet"}</div>
          <p className="cc-s">Create private invite links for the people you want to welcome.</p>
          {isOwner && showInlineInvite && onInvite && (
            <button type="button" className="cc-btn gold" onClick={onInvite}>
              Invite guests
            </button>
          )}
        </div>
      ) : (
        <ul className="cc-list cc-card">
          {visible.map((g) => (
            <li key={g.id} style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
              <div className="cc-row">
                <CcAvatar name={g.name} size={42} />
                <div className="cc-sp">
                  <div className="cc-t">{g.name}</div>
                  <div className="cc-s">
                    {g.checkedIn ? "Admitted" : g.status === "yes" ? "RSVP yes" : g.status === "no" ? "RSVP no" : g.status === "revoked" ? "Revoked" : "Invite ready"}
                    {g.plusOnes ? ` · +${g.plusOnes}` : ""}
                  </div>
                </div>
                <Pill tone={g.checkedIn ? "green" : g.status === "yes" ? "green" : g.status === "revoked" || g.status === "no" ? "red" : "gold"}>
                  {g.checkedIn ? "Admitted" : g.status === "yes" ? "Going" : g.status === "no" ? "No" : g.status === "revoked" ? "Revoked" : "Pending"}
                </Pill>
              </div>
              {((canAdmit && g.status === "yes" && !g.checkedIn && onAdmit) || (canManage && !g.checkedIn && (onReissue || onRevoke))) && (
                <div className="cc-pair">
                  {canAdmit && g.status === "yes" && !g.checkedIn && onAdmit && (
                    <button type="button" className="cc-btn sm gold" disabled={busy} onClick={() => onAdmit(g)}>
                      Admit at desk
                    </button>
                  )}
                  {canManage && !g.checkedIn && onReissue && (
                    <button type="button" className="cc-btn sm" disabled={busy} onClick={() => onReissue(g)}>
                      Reissue link
                    </button>
                  )}
                  {canManage && !g.checkedIn && g.status !== "revoked" && onRevoke && (
                    <button type="button" className="cc-btn sm" disabled={busy} onClick={() => onRevoke(g)}>
                      Revoke
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- 20: Invite Guests Sheet ---------------- */

export type InviteGuestPayload = {
  name: string;
  savedContactId?: string;
  phone?: string;
  email?: string;
};

export function InviteGuestsSheet({
  open,
  onClose,
  contacts,
  contactsLoading = false,
  contactsError = false,
  onRetryContacts,
  busy = false,
  error,
  onCreateInvite,
  showInlineSubmit = false,
}: {
  open: boolean;
  onClose: () => void;
  contacts: WalletContact[];
  contactsLoading?: boolean;
  contactsError?: boolean;
  onRetryContacts?: () => void;
  busy?: boolean;
  error?: string;
  onCreateInvite: (payload: InviteGuestPayload) => void | Promise<void>;
  showInlineSubmit?: boolean;
}) {
  const [supported] = useState(canPickGuestContact);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<WalletContact | null>(null);
  const [name, setName] = useState("");
  const [addressType, setAddressType] = useState<"phone" | "email">("phone");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [localError, setLocalError] = useState("");

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      setQuery("");
      setSelected(null);
      setName("");
      setPhone("");
      setEmail("");
      setAddressType("phone");
      setNotice("");
      setLocalError("");
    }
  }

  const normalized = query.trim().toLowerCase();
  const filtered = contacts.filter(
    (p) => !normalized || [p.name, p.nickname ?? "", p.maskedPhone].some((v) => v.toLowerCase().includes(normalized)),
  );

  async function pickFromPhone() {
    if (!supported) {
      setSelected(null);
      setNotice("Phone book access is not supported here. Enter the guest's details.");
      return;
    }
    setNotice("");
    setPicking(true);
    try {
      const person = await pickGuestContact();
      if (!person) {
        setNotice("No contact selected. You can enter the details manually.");
        return;
      }
      setSelected(null);
      setName(person.name);
      setPhone(person.phone);
      setEmail(person.email);
      setAddressType(!person.phone && person.email ? "email" : "phone");
      setNotice(
        !person.phone && !person.email
          ? "This contact has no phone or email. Enter it manually."
          : "Contact selected. Review the details before creating a link.",
      );
    } catch {
      setNotice("Could not open the phone book. You can enter the details manually.");
    } finally {
      setPicking(false);
    }
  }

  function submit() {
    const cleanName = name.trim();
    if (!cleanName) {
      setLocalError("Enter the guest's name.");
      return;
    }
    if (selected) {
      setLocalError("");
      void onCreateInvite({ name: cleanName, savedContactId: selected.recipientId });
      return;
    }
    if (addressType === "email") {
      const cleanEmail = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setLocalError("Enter a valid email address.");
        return;
      }
      setLocalError("");
      void onCreateInvite({ name: cleanName, email: cleanEmail });
      return;
    }
    const cleanPhone = phone.trim();
    if (cleanPhone.length < 6) {
      setLocalError("Enter the guest's phone number.");
      return;
    }
    setLocalError("");
    void onCreateInvite({ name: cleanName, phone: cleanPhone });
  }

  return (
    <CcSheet open={open} onClose={onClose} title="Invite guests" sub="Creating a link does not send it automatically" icon={UserPlus}>
      <div className="cb-search-row">
        <Search size={18} aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search contacts"
          aria-label="Search contacts"
        />
      </div>

      <button type="button" className="cc-card cc-row cc-tap" disabled={busy || picking} onClick={() => void pickFromPhone()}>
        <span className="cc-ico sm" aria-hidden><BookUser size={20} /></span>
        <span className="cc-sp">
          <span className="cc-t">{picking ? "Opening phone book…" : "Choose from phone contacts"}</span>
          <span className="cc-s">{supported ? "Import name and number" : "Enter a contact manually"}</span>
        </span>
        <ChevronRight size={18} aria-hidden />
      </button>

      {contactsLoading ? (
        <p className="cc-s" role="status">Loading contacts…</p>
      ) : contactsError ? (
        <div className="cc-row">
          <span className="cc-s cc-sp" role="alert">Could not load saved contacts.</span>
          {onRetryContacts && (
            <button type="button" className="cc-btn sm" style={{ width: "auto" }} onClick={onRetryContacts}>Retry</button>
          )}
        </div>
      ) : filtered.length > 0 ? (
        <ul className="cc-list cc-card" aria-label="Saved contacts">
          {filtered.slice(0, 6).map((person) => {
            const on = selected?.recipientId === person.recipientId;
            return (
              <li key={person.recipientId}>
                <button
                  type="button"
                  className="cc-option"
                  aria-pressed={on}
                  disabled={busy || picking}
                  onClick={() => {
                    setSelected(person);
                    setName(person.nickname || person.name);
                    setPhone("");
                    setEmail("");
                    setNotice("Saved contact selected. Review the guest name before creating a link.");
                  }}
                >
                  <CcAvatar name={person.nickname || person.name} size={40} />
                  <span className="cc-sp">
                    <span className="cc-t">{person.nickname || person.name}</span>
                    <span className="cc-s">{person.maskedPhone}</span>
                  </span>
                  <CcRadioMark on={on} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : query.trim() ? (
        <p className="cc-s">No matching contacts.</p>
      ) : null}

      <CcTextField label="Guest name" value={name} onChange={setName} placeholder="Sarah Nankya" maxLength={80} required disabled={busy} />

      {selected ? (
        <div className="cc-card cc-row">
          <div className="cc-sp">
            <div className="cc-t">Saved contact</div>
            <div className="cc-s">{selected.maskedPhone || "Email on file"}</div>
          </div>
          <button
            type="button"
            className="cc-btn sm"
            style={{ width: "auto" }}
            disabled={busy}
            onClick={() => { setSelected(null); setNotice(""); }}
          >
            Enter different
          </button>
        </div>
      ) : (
        <>
          <CcChoices
            label="Invite using"
            columns={2}
            value={addressType}
            onChange={setAddressType}
            disabled={busy}
            options={[
              { value: "phone", label: "Phone", icon: Phone },
              { value: "email", label: "Email", icon: Mail },
            ]}
          />
          {addressType === "phone" ? (
            <CcTextField label="Invited phone" type="tel" inputMode="tel" value={phone} onChange={setPhone} placeholder="+256 7XX XXX XXX" maxLength={30} disabled={busy} />
          ) : (
            <CcTextField label="Invited email" value={email} onChange={setEmail} placeholder="guest@example.com" maxLength={254} disabled={busy} />
          )}
        </>
      )}

      {notice && <p className="cc-note" role="status">{notice}</p>}
      {(localError || error) && <div className="cc-err" role="alert">{localError || error}</div>}

      {showInlineSubmit && (
        <button type="button" className="cc-btn gold" disabled={busy || !name.trim()} onClick={submit}>
          Create invite link
        </button>
      )}
    </CcSheet>
  );
}

/* ---------------- 21: Invite Ready Sheet ---------------- */

export function InviteReadySheet({
  open,
  onClose,
  guestName,
  link,
  notice,
  onCopy,
  onShare,
  showInlineActions = false,
}: {
  open: boolean;
  onClose: () => void;
  guestName?: string;
  link: string;
  notice?: string;
  onCopy: () => void;
  onShare: () => void;
  showInlineActions?: boolean;
}) {
  return (
    <CcSheet open={open} onClose={onClose} title="Invite link ready" sub="It has not been sent yet" icon={Check}>
      {guestName && (
        <div className="cc-row">
          <CcAvatar name={guestName} size={44} />
          <div className="cc-sp">
            <div className="cc-t">{guestName}</div>
            <div className="cc-s">Private single-guest invitation</div>
          </div>
          <Pill tone="gold">Ready</Pill>
        </div>
      )}

      <div className="cb-link-box">
        <Link2 size={18} aria-hidden style={{ flex: "none", color: "var(--cc-goldtx)" }} />
        <span>{link}</span>
      </div>

      <p className="cc-note">
        <LockKeyhole size={15} aria-hidden />
        Share this link directly. Only this guest can unlock it.
      </p>

      {notice && <div className="cc-ok" role="status">{notice}</div>}

      {showInlineActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={onCopy}>Copy link</button>
          <button type="button" className="cc-btn gold" onClick={onShare}>Share</button>
        </div>
      )}
    </CcSheet>
  );
}

/* ---------------- 22: Check-in Scan Pass Screen ---------------- */

export function CheckInScanScreen({
  videoRef,
  scanError,
  passText,
  onPassText,
  admittedCount,
  expectedCount,
  lastResult,
  busy,
  onCheckPass,
  onOpenRoster,
  showInlineActions = false,
}: {
  videoRef?: RefObject<HTMLVideoElement | null>;
  scanError?: string;
  passText: string;
  onPassText: (v: string) => void;
  admittedCount: number;
  expectedCount: number;
  lastResult?: string;
  busy?: boolean;
  onCheckPass: () => void;
  onOpenRoster: () => void;
  showInlineActions?: boolean;
}) {
  const remaining = Math.max(0, expectedCount - admittedCount);
  return (
    <div className="cc cc-root">
      <Heading title="Check-in" sub="Scan a guest pass QR or enter pass text" />

      <div className="cb-scan-box">
        {videoRef && <video ref={videoRef} playsInline muted aria-label="Guest pass camera" />}
        <div className="cb-scan-reticle" aria-hidden>
          <span className="cb-scan-line" />
        </div>
      </div>

      {scanError && <div className="cc-err" role="alert">{scanError}</div>}
      {lastResult && <div className="cc-ok" role="status">{lastResult}</div>}

      <div className="cc-tiles c3">
        <Tile label="Admitted" value={admittedCount} />
        <Tile label="Expected" value={expectedCount} />
        <Tile label="Remaining" value={remaining} />
      </div>

      <CcTextField
        label="Pass code (manual fallback)"
        value={passText}
        onChange={onPassText}
        placeholder="Paste or type guest pass code"
        disabled={busy}
      />

      {showInlineActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={onOpenRoster}>Roster</button>
          <button type="button" className="cc-btn gold" disabled={busy || !passText.trim()} onClick={onCheckPass}>
            Check pass
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- 23: Check-in Roster Screen ---------------- */

export function CheckInRosterScreen({
  guests,
  busy,
  onAdmit,
  onOpenScan,
  showInlineScan = false,
}: {
  guests: GuestVM[];
  busy?: boolean;
  onAdmit: (g: GuestVM) => void;
  onOpenScan: () => void;
  showInlineScan?: boolean;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = guests.filter((g) => g.status !== "revoked" && (!q || g.name.toLowerCase().includes(q)));

  return (
    <div className="cc cc-root">
      <Heading title="Roster" count={visible.length} sub="Confirm name and admit at the desk" />

      <div className="cb-search-row">
        <Search size={18} aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search guest name" aria-label="Search guest name" />
      </div>

      <ul className="cc-list cc-card">
        {visible.map((g) => (
          <li key={g.id}>
            <CcAvatar name={g.name} size={42} />
            <div className="cc-sp">
              <div className="cc-t">{g.name}</div>
              <div className="cc-s">{g.status === "yes" ? "Confirmed RSVP" : "Invited"}</div>
            </div>
            {g.checkedIn ? (
              <Pill tone="green">Admitted</Pill>
            ) : g.status === "yes" ? (
              <button
                type="button"
                className="cc-btn sm gold"
                style={{ width: "auto", padding: "0 16px" }}
                disabled={busy}
                onClick={() => onAdmit(g)}
              >
                Admit
              </button>
            ) : (
              <Pill tone="gold">Pending</Pill>
            )}
          </li>
        ))}
        {visible.length === 0 && (
          <li style={{ justifyContent: "center" }}>
            <span className="cc-s">No matching guests.</span>
          </li>
        )}
      </ul>

      {showInlineScan && (
        <button type="button" className="cc-btn gold" onClick={onOpenScan}>
          <QrCode size={18} aria-hidden /> Scan pass
        </button>
      )}
    </div>
  );
}

/* ---------------- 24: Check-in Staff Sheet ---------------- */

export function CheckInStaffSheet({
  open,
  onClose,
  contacts,
  staff,
  selectedId,
  onSelect,
  busy,
  error,
  onGrant,
  onRemove,
  showInlineGrant = false,
}: {
  open: boolean;
  onClose: () => void;
  contacts: Array<{ recipientId: string; name: string }>;
  staff: Array<{ id: string; name: string }>;
  selectedId: string;
  onSelect: (id: string) => void;
  busy?: boolean;
  error?: string;
  onGrant: () => void;
  onRemove: (id: string) => void;
  showInlineGrant?: boolean;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = contacts.filter((c) => !q || c.name.toLowerCase().includes(q));

  return (
    <CcSheet open={open} onClose={onClose} title="Check-in staff" sub="Staff can admit guests only — no gift or host access" icon={UserCheck}>
      <div className="cb-search-row">
        <Search size={18} aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search saved contacts" aria-label="Search saved contacts" />
      </div>

      {filtered.length > 0 ? (
        <ul className="cc-list cc-card" role="radiogroup" aria-label="Saved Peebee contacts">
          {filtered.map((person) => {
            const on = selectedId === person.recipientId;
            return (
              <li key={person.recipientId}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className="cc-option"
                  disabled={busy}
                  onClick={() => onSelect(person.recipientId)}
                >
                  <CcAvatar name={person.name} size={40} />
                  <span className="cc-sp">
                    <span className="cc-t">{person.name}</span>
                    <span className="cc-s">Saved Peebee contact</span>
                  </span>
                  <CcRadioMark on={on} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="cc-s">No saved contacts found. Add contacts in Peebee Wallet first.</p>
      )}

      {staff.length > 0 && (
        <section className="cc-sec" aria-label="Current check-in staff">
          <SectionTitle title="Assigned staff" muted />
          <ul className="cc-list cc-card">
            {staff.map((person) => (
              <li key={person.id}>
                <CcAvatar name={person.name} size={38} />
                <div className="cc-sp">
                  <div className="cc-t">{person.name}</div>
                  <div className="cc-s">Desk check-in</div>
                </div>
                <button
                  type="button"
                  className="cc-btn sm"
                  style={{ width: "auto", padding: "0 12px" }}
                  disabled={busy}
                  onClick={() => onRemove(person.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <div className="cc-err" role="alert">{error}</div>}

      {showInlineGrant && (
        <button type="button" className="cc-btn gold" disabled={busy || !selectedId} onClick={onGrant}>
          Grant check-in access
        </button>
      )}
    </CcSheet>
  );
}

/* ---------------- 25: Gifts Received Screen ---------------- */

export function GiftsReceivedScreen({
  gifts,
  giftSummary,
  giftsEnabled,
  onToggleGifts,
  busy,
}: {
  gifts: GiftRecordVM[];
  giftSummary?: { count: number; totalUgx: number } | null;
  giftsEnabled: boolean;
  onToggleGifts?: (enabled: boolean) => void;
  busy?: boolean;
}) {
  const recentTotal = gifts.reduce((sum, g) => sum + g.amountUgx, 0);
  const total = giftSummary?.totalUgx ?? recentTotal;
  const count = giftSummary?.count ?? gifts.length;
  const recentOnly = giftSummary === null;

  return (
    <div className="cc cc-root">
      <Heading title="Gifts" count={count} sub="Gift records for this celebration" />

      <div className="cc-char">
        <p className="cc-k">{recentOnly ? "Recent recorded gifts" : "Total recorded gifts"}</p>
        <div className="cc-big">{ugx(total)}</div>
        <p className="cc-sm" style={{ marginTop: 6 }}>
          {plural(count, "optional gift")} · RSVP and entry never require payment.
          {recentOnly ? " Full-history total unavailable." : count > gifts.length ? ` Showing the latest ${gifts.length} of ${count} records.` : ""}
          {" This is not your current wallet balance."}
        </p>
      </div>

      {onToggleGifts && (
        <ul className="cc-list cc-card">
          <li>
            <CcToggle
              icon={Gift}
              label="Accept optional gifts"
              sub="Guests see your Peebee wallet name before confirming"
              checked={giftsEnabled}
              onChange={onToggleGifts}
              disabled={busy}
            />
          </li>
        </ul>
      )}

      {gifts.length === 0 ? (
        <div className="cc-card cc-empty">
          <span className="cc-ico" aria-hidden><Gift size={28} /></span>
          <div className="cc-t">{recentOnly ? "No recent gift records" : "No gifts recorded yet"}</div>
          <p className="cc-s">Optional gifts from invited guests will appear here.</p>
        </div>
      ) : (
        <ul className="cc-list cc-card">
          {gifts.map((g) => (
            <li key={g.id}>
              <CcAvatar name={g.name} size={42} />
              <div className="cc-sp">
                <div className="cc-t">{g.name}</div>
                <div className="cc-s">{g.note ? `${g.note} · ${g.date}` : g.date}</div>
              </div>
              <div className="cc-amt">{ugx(g.amountUgx)}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- 26–29: Create Celebration Wizard ---------------- */

export type NewCelebrationInput = {
  occasion: OccasionKey;
  title: string;
  story: string;
  visibility: "private" | "public";
  cover: string;
  startsAt: Date;
  venue: string;
  acceptGifts: boolean;
  birthdayReminders: boolean;
};

function WizardSteps({ step }: { step: number }) {
  return (
    <div className="cc-steps" aria-hidden>
      {[1, 2, 3, 4].map((k) => (
        <i key={k} className={cx(k <= step && "on")} />
      ))}
    </div>
  );
}

export function CreateCelebrationWizard({
  allowAllOccasions = true,
  allowStory = true,
  allowVisibilityChoice = false,
  busy = false,
  error,
  onCancel,
  onSubmit,
  useNavActions = true,
}: {
  allowAllOccasions?: boolean;
  allowStory?: boolean;
  allowVisibilityChoice?: boolean;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onSubmit: (input: NewCelebrationInput) => void | Promise<void>;
  useNavActions?: boolean;
}) {
  const [step, setStep] = useState(1);
  const [occasion, setOccasion] = useState<OccasionKey>("birthday");
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [cover, setCover] = useState(OCCASION_LIST[0].cover);
  const [startsAt, setStartsAt] = useState<Date>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    d.setHours(15, 0, 0, 0);
    return d;
  });
  const [venue, setVenue] = useState("");
  const [acceptGifts, setAcceptGifts] = useState(true);
  const [birthdayReminders, setBirthdayReminders] = useState(true);

  const occasionChoices = OCCASION_LIST.filter(
    (o) => allowAllOccasions || o.key === "birthday" || o.key === "wedding",
  );
  const canNext =
    step === 1
      ? true
      : step === 2
        ? title.trim().length >= 2
        : step === 3
          ? venue.trim().length >= 2
          : true;

  const goBack = () => {
    if (step > 1) {
      setStep(step - 1);
      scrollToTop();
    } else {
      onCancel();
    }
  };

  const goNext = () => {
    if (!canNext) return;
    if (step < 4) {
      setStep(step + 1);
      scrollToTop();
    } else {
      void onSubmit({
        occasion,
        title: title.trim(),
        story: story.trim(),
        visibility,
        cover,
        startsAt,
        venue: venue.trim(),
        acceptGifts,
        birthdayReminders,
      });
    }
  };

  useRegisterNavBack(useNavActions, goBack, 4);
  useRegisterNavPrimaryAction(
    useNavActions
      ? {
          tone: "gold",
          label: step < 4 ? "Next" : "Create draft",
          icon: step < 4 ? undefined : Plus,
          disabled: !canNext || busy,
          busy,
          onClick: goNext,
        }
      : null,
    4,
  );

  const stepTitles = ["New celebration", "Details", "When & where", "Review"];

  return (
    <div className="cc cc-root">
      <div className="cc-row">
        <div className="cc-sp">
          <h1 className="cc-h1">{stepTitles[step - 1]}</h1>
        </div>
        <Pill tone="gold">Step {step} of 4</Pill>
      </div>
      <WizardSteps step={step} />

      {step === 1 && (
        <CcChoices
          label="Choose an occasion"
          columns={2}
          tall
          value={occasion}
          onChange={(next) => {
            setOccasion(next);
            setCover(occasionMeta(next).cover);
          }}
          options={occasionChoices.map((o) => ({ value: o.key, label: o.label, icon: o.icon }))}
        />
      )}

      {step === 2 && (
        <>
          <div className="cc-fieldwrap">
            <span className="cc-label">Cover artwork</span>
            <div className="cc-bleed" role="radiogroup" aria-label="Cover artwork">
              {OCCASION_LIST.slice(0, 6).map((item) => {
                const on = cover === item.cover;
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setCover(item.cover)}
                    style={{
                      flex: "none",
                      padding: 0,
                      border: 0,
                      borderRadius: 18,
                      outline: on ? "3px solid var(--cc-gold)" : "none",
                      outlineOffset: 2,
                      margin: 3,
                    }}
                  >
                    <img
                      src={item.cover}
                      alt={item.label}
                      style={{ display: "block", width: 112, height: 80, borderRadius: 18, objectFit: "cover" }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <CcTextField
            label="Title"
            value={title}
            onChange={setTitle}
            placeholder="Amina's garden birthday"
            maxLength={120}
            required
          />

          {allowStory && (
            <CcTextField
              label="Invitation story (optional)"
              value={story}
              onChange={setStory}
              placeholder="Bring a story about the year we met, not a present."
              maxLength={2000}
              multiline
            />
          )}

          {allowVisibilityChoice && (
            <CcChoices
              label="Privacy"
              columns={2}
              value={visibility}
              onChange={setVisibility}
              options={[
                { value: "private", label: "Invite-only", icon: LockKeyhole },
                { value: "public", label: "Public", icon: Globe },
              ]}
            />
          )}
        </>
      )}

      {step === 3 && (
        <>
          <CcDateTime value={startsAt} onChange={setStartsAt} min={new Date()} />
          <p className="cc-note">
            <CalendarDays size={15} aria-hidden />
            All event times are in East Africa Time (EAT).
          </p>
          <CcTextField
            label="Exact venue"
            value={venue}
            onChange={setVenue}
            placeholder="Kitoro Garden, Entebbe"
            maxLength={240}
            required
          />
        </>
      )}

      {step === 4 && (
        <>
          <CelebrationHeroCover
            title={title.trim() || "New celebration"}
            sub={startsAt.toLocaleString("en-UG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
            occasion={occasion}
            cover={cover}
            visibility={visibility}
            height={160}
          />

          <KeyValues
            rows={[
              ["Occasion", occasionMeta(occasion).label],
              ["When", startsAt.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short", year: "numeric" })],
              ["Venue", venue.trim()],
              ["Status", "Draft (publish next)"],
            ]}
          />

          <ul className="cc-list cc-card">
            <li>
              <CcToggle
                icon={Gift}
                label="Accept optional gifts"
                sub="Paid to your Peebee wallet · UGX 0 fee"
                checked={acceptGifts}
                onChange={setAcceptGifts}
              />
            </li>
            {occasion === "birthday" && (
              <li>
                <CcToggle
                  icon={BellRing}
                  label="Birthday reminders"
                  sub="Invited guests can opt in privately"
                  checked={birthdayReminders}
                  onChange={setBirthdayReminders}
                />
              </li>
            )}
          </ul>
        </>
      )}

      {error && <div className="cc-err" role="alert">{error}</div>}

      {!useNavActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={goBack} disabled={busy}>
            {step > 1 ? "Back" : "Cancel"}
          </button>
          <button type="button" className="cc-btn gold" onClick={goNext} disabled={!canNext || busy}>
            {step < 4 ? "Next" : "Create draft"}
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- 30: Draft Created Screen ---------------- */

export function DraftCreatedScreen({
  title,
  occasion,
  schedule,
  cover,
  busy,
  onInvite,
  onPublish,
  showInlineActions = false,
}: {
  title: string;
  occasion: OccasionKey;
  schedule: string;
  cover?: string | null;
  busy?: boolean;
  onInvite: () => void;
  onPublish: () => void;
  showInlineActions?: boolean;
}) {
  return (
    <div className="cc cc-root" role="status">
      <div className="cc-center" style={{ paddingTop: 12 }}>
        <div className="cc-medal" aria-hidden>
          <Check size={46} strokeWidth={2.5} />
        </div>
        <h1 className="cc-h1" style={{ justifyContent: "center", marginTop: 18 }}>Draft created</h1>
        <p className="cc-sub">Add guests now or publish privately whenever you&apos;re ready.</p>
      </div>

      <CelebrationHeroCover title={title} sub={schedule} occasion={occasion} cover={cover} status="draft" height={154} />

      <div className="cc-card cc-row">
        <span className="cc-ico sm" aria-hidden><ShieldCheck size={20} /></span>
        <div className="cc-sp">
          <div className="cc-t">Private by default</div>
          <div className="cc-s">Nothing is visible or sent until you publish and share invite links.</div>
        </div>
      </div>

      {showInlineActions && (
        <div className="cc-pair">
          <button type="button" className="cc-btn" disabled={busy} onClick={onInvite}>
            Invite guests
          </button>
          <button type="button" className="cc-btn gold" disabled={busy} onClick={onPublish}>
            Publish privately
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- 31–33: Settings, Venue Dropdown & Cancel Confirm ---------------- */

export function CelebrationSettingsScreen({
  giftsEnabled,
  giftsAvailable,
  onToggleGifts,
  birthdayRemindersEnabled,
  birthdayRemindersAvailable,
  onToggleBirthdayReminders,
  notifyRsvp,
  onToggleNotifyRsvp,
  venueVisibility,
  onVenueVisibility,
  previewTitle,
  canCancel,
  onOpenStaff,
  onCancelCelebration,
  busy,
  notice,
  error,
}: {
  giftsEnabled: boolean;
  giftsAvailable: boolean;
  onToggleGifts: (enabled: boolean) => void;
  birthdayRemindersEnabled: boolean;
  birthdayRemindersAvailable: boolean;
  onToggleBirthdayReminders: (enabled: boolean) => void;
  notifyRsvp: boolean;
  onToggleNotifyRsvp: (enabled: boolean) => void;
  venueVisibility: VenueVisibility;
  onVenueVisibility: (v: VenueVisibility) => void;
  previewTitle?: string;
  canCancel: boolean;
  onOpenStaff?: () => void;
  onCancelCelebration: () => void | Promise<void>;
  busy?: boolean;
  notice?: string;
  error?: string;
}) {
  const [confirmCancel, setConfirmCancel] = useState(false);

  return (
    <div className="cc cc-root">
      <Heading title="Settings" sub="Manage privacy, gifts, and guest rules" />

      <ul className="cc-list cc-card">
        {giftsAvailable && (
          <li>
            <CcToggle
              icon={Gift}
              label="Optional gifts"
              sub="Paid into your Peebee wallet · UGX 0 fee"
              checked={giftsEnabled}
              onChange={onToggleGifts}
              disabled={busy}
            />
          </li>
        )}
        {birthdayRemindersAvailable && (
          <li>
            <CcToggle
              icon={BellRing}
              label="Birthday reminders"
              sub="Allow invited guests to opt in privately"
              checked={birthdayRemindersEnabled}
              onChange={onToggleBirthdayReminders}
              disabled={busy}
            />
          </li>
        )}
        <li>
          <CcToggle
            icon={MessageCircle}
            label="RSVP alerts"
            sub="Notify me when guests respond"
            checked={notifyRsvp}
            onChange={onToggleNotifyRsvp}
            disabled={busy}
          />
        </li>
      </ul>

      {/* 32: Venue visibility dropdown + bottom sheet */}
      <CcSelect
        label="Show venue"
        sheetTitle="Show venue"
        icon={MapPin}
        value={venueVisibility}
        onChange={onVenueVisibility}
        disabled={busy}
        options={VENUE_VISIBILITY_OPTIONS}
      />

      <ul className="cc-list cc-card">
        {onOpenStaff && (
          <li>
            <button type="button" className="cc-row-btn" onClick={onOpenStaff} disabled={busy}>
              <span className="cc-ico sm grey" aria-hidden><UserCheck size={20} /></span>
              <span className="cc-sp">
                <span className="cc-t">Check-in staff</span>
                <span className="cc-s">Assign saved contacts to scan passes</span>
              </span>
              <ChevronRight size={20} aria-hidden />
            </button>
          </li>
        )}
        <li>
          <div className="cc-row" style={{ width: "100%" }}>
            <span className="cc-ico sm grey" aria-hidden><Eye size={20} /></span>
            <div className="cc-sp">
              <div className="cc-t">Guest-view preview</div>
              <div className="cc-s">{previewTitle ?? "Private invitation"} · Venue hidden before verification</div>
            </div>
          </div>
        </li>
        {canCancel && (
          <li>
            <button type="button" className="cc-row-btn" onClick={() => setConfirmCancel(true)} disabled={busy}>
              <span className="cc-ico sm red" aria-hidden><Trash2 size={20} /></span>
              <span className="cc-sp">
                <span className="cc-t" style={{ color: "var(--cc-red)" }}>Cancel celebration</span>
                <span className="cc-s">Stops all invite links and passes</span>
              </span>
              <ChevronRight size={20} aria-hidden />
            </button>
          </li>
        )}
      </ul>

      {notice && <div className="cc-ok" role="status">{notice}</div>}
      {error && <div className="cc-err" role="alert">{error}</div>}

      {/* 33: Cancel confirm (the ONLY centered modal, red danger tone) */}
      <CcConfirm
        open={confirmCancel}
        tone="danger"
        icon={AlertTriangle}
        title="Cancel this celebration?"
        body="All existing invitation links and passes will stop working. Records remain available to you."
        cancelLabel="Keep"
        confirmLabel="Cancel celebration"
        busy={busy}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={async () => {
          await onCancelCelebration();
          setConfirmCancel(false);
        }}
      />
    </div>
  );
}
