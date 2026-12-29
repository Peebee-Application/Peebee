"use client";

import type { WalletLedgerEntry } from "@peebee/shared";
import type { AccountUsername, DiscoverySettings } from "@peebee/shared/account-username";
import {
  MATCHING_MODE_DESCRIPTIONS,
  MATCHING_MODE_LABELS,
  type MatchingMode,
  exitPracticeMode,
  isPracticeJourneyComplete,
  isPracticeMode,
} from "@peebee/shared";
import {
  ArrowDownLeft,
  ArrowUpRight,
  AtSign,
  BadgeDollarSign,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  Contact,
  Eye,
  FlaskConical,
  Gift,
  HandHeart,
  Hourglass,
  KeyRound,
  Landmark,
  Languages,
  LifeBuoy,
  LogOut,
  Map,
  MessageCircle,
  Pencil,
  Plus,
  Receipt,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  SunMoon,
  Ticket,
  Trash2,
  Truck,
  User,
  UserCheck,
  Users,
  Wallet,
  Zap,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { exitCustomerPractice, isCustomerUiPractice, openCustomerPractice } from "../../lib/practice/mode";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { InviteFriendsCard } from "../account/InviteFriendsCard";
import { AccountUsernameSettings } from "@peebee/shared/account-username-settings";
import { AccountProfileDetails } from "@peebee/shared/account-profile-details";
import { useAuth } from "../../lib/auth-context";
import { useChannelsConfig } from "../../lib/channels";
import { useHeaderDrawer } from "../../lib/header-drawer";
import { useTranslate } from "../../lib/i18n";
import { useMapStylePref, type MapStylePref } from "../../lib/mapStyle";
import { loadActivity, type Activity } from "../../lib/notification-activity";
import { pushSupported, subscribeToPush } from "../../lib/push";
import { useThemeMode, type ThemeMode } from "../../lib/theme";
import { walletTabHref } from "../../lib/wallet-tab";
import { describeTxWhen } from "../../lib/wallet-when";
import { PasswordInput } from "../PasswordInput";
import { ProfilePhoto } from "../ProfilePhoto";
import { SavedLocations } from "../SavedLocations";
import { DeleteAccountPanel } from "../DeleteAccountPanel";
import { AccountSheet } from "./AccountSheet";
import { ProfileEditSheet } from "../account/ProfileEditSheet";

function money(amount: number) {
  return `UGX ${Math.abs(amount).toLocaleString("en-UG")}`;
}

function ledgerTitle(row: WalletLedgerEntry) {
  if (row.merchant_name) return row.merchant_name;
  if (row.type === "transfer_out") return `Sent to ${row.counterparty_name ?? "someone"}`;
  if (row.type === "transfer_in") return row.counterparty_name ?? "Received";
  if (row.type === "topup") return "Top-up";
  if (row.type === "order_payment") return "Order";
  if (row.type === "refund") return "Refund";
  return row.note ?? row.type;
}

function whenLabel(iso: string) {
  const w = describeTxWhen(iso);
  if (w.kind === "today") return `Today · ${w.time}`;
  if (w.kind === "yesterday") return "Yesterday";
  if (w.kind === "weekday") return `${w.day} · ${w.time}`;
  return w.label;
}

function DrawerLink({ href, className, children, ...rest }: { href: string; className?: string; children: React.ReactNode } & Record<string, unknown>) {
  const drawer = useHeaderDrawer();
  return (
    <Link href={href} className={className} onClick={() => drawer.close()} {...(rest as object)}>
      {children}
    </Link>
  );
}

function Chip({ Icon, gold = false }: { Icon: LucideIcon; gold?: boolean }) {
  return (
    <span className={`a-chip${gold ? " is-gold" : ""}`}>
      <Icon size={20} strokeWidth={2} aria-hidden />
    </span>
  );
}

function Toggle({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`a-toggle${on ? " is-on" : ""}`}
      onClick={onClick}
    />
  );
}

/* ---------------------------------------------------------------- Profile */

function useUsername() {
  const [account, setAccount] = useState<AccountUsername | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.accountUsername().then((r) => { if (live) setAccount(r); }).catch(() => {});
    return () => { live = false; };
  }, [tick]);
  return { account, username: account?.username ?? null, reload: () => setTick((v) => v + 1) };
}

function StudioTile({ username }: { username: string | null }) {
  const drawer = useHeaderDrawer();
  const { config } = useChannelsConfig();
  const [handle, setHandle] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!config?.enabled) return;
    api.myChannel().then((r) => setHandle(r.channel?.handle ?? null)).catch(() => setHandle(null));
  }, [config?.enabled]);
  if (!config?.enabled) return null;
  const sub = handle ? `@${handle}` : username ? `@${username}` : config.channelsOpen === false ? "Creator Studio" : "Start your channel";
  return (
    <Link href="/studio" className="a-tile d-card" onClick={() => drawer.close()}>
      <Chip Icon={Clapperboard} />
      <span className="a-tile-text">
        <span className="a-tile-title">Studio</span>
        <span className="a-tile-sub">{sub}</span>
      </span>
    </Link>
  );
}

function FindPeopleTile({ show }: { show: boolean }) {
  const drawer = useHeaderDrawer();
  if (!show) return null;
  return (
    <Link href="/people" className="a-tile d-card" onClick={() => drawer.close()}>
      <Chip Icon={Search} />
      <span className="a-tile-text">
        <span className="a-tile-title">Find people</span>
        <span className="a-tile-sub">By username</span>
      </span>
    </Link>
  );
}

/** Same controls as the People page's Privacy panel, kept local so the header drawer
 *  (which Taxibee bundles) does not pull in next/image from the People page. */
function DrawerPrivacy() {
  const practice = isCustomerUiPractice() || isPracticeMode();
  const [settings, set] = useState<DiscoverySettings>();
  const [busy, lock] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    if (practice) return;
    api
      .discoverySettings()
      .then(set)
      .catch(() => report("Discovery settings unavailable."));
  }, [practice]);
  if (practice) return null;
  return (
    <fieldset className="home-card space-y-3 text-sm" disabled={busy}>
      <h2 className="font-semibold">Profile visibility</h2>
      {settings && (
        <>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={settings.discoverable}
              onChange={(e) => save({ discoverable: e.target.checked, showPhoto: false })}
            />
            Let people find me by username
          </label>
          <p>
            Signed-in members can see your name and username, send funds and invite you to groups. Discoverable
            members can also chat and share campaigns. Your email and phone stay private.
          </p>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              disabled={!settings.discoverable}
              checked={settings.showPhoto}
              onChange={(e) => save({ ...settings, showPhoto: e.target.checked })}
            />
            Show my photo in search and on my profile
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );

  async function save(next: DiscoverySettings) {
    lock(true);
    report("");
    try {
      set(await api.discoverySettings(next));
    } catch (e) {
      report(errorMessage(e));
    } finally {
      lock(false);
    }
  }
}

function VisibilityRow() {
  const practice = isCustomerUiPractice() || isPracticeMode();
  const [settings, setSettings] = useState<DiscoverySettings | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (practice) return;
    api.discoverySettings().then(setSettings).catch(() => {});
  }, [practice, open]);
  if (practice) return null;
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={Eye} />
        <span className="d-row-title a-grow">Profile visibility</span>
        {settings && <span className="a-value">{settings.discoverable ? "Visible" : "Hidden"}</span>}
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Profile visibility" onClose={() => setOpen(false)}>
          <div className="a-embed"><DrawerPrivacy /></div>
        </AccountSheet>
      )}
    </>
  );
}

function UsernameRow({ username }: { username: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={AtSign} />
        <span className="d-row-title a-grow">Username</span>
        {username && <span className="a-value">@{username}</span>}
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Username" onClose={() => setOpen(false)}>
          <AccountUsernameSettings api={api} className="d-form a-embed-form" inputClassName="d-field" buttonClassName="d-btn d-btn-gold" />
        </AccountSheet>
      )}
    </>
  );
}

export function ProfileExpanded() {
  const t = useTranslate();
  const { user, logout, updateUser } = useAuth();
  const drawer = useHeaderDrawer();
  const { account, username, reload } = useUsername();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState<null | "name" | "username">(null);
  const initial = (user?.name?.trim()?.[0] ?? "P").toUpperCase();
  return (
    <div className="a-stack">
      <section className="a-identity">
        <span className="a-avatar"><ProfilePhoto size="lg" initials={initial} /></span>
        <span className="a-identity-text">
          <span className="a-identity-name">{user?.name ?? "—"}</span>
          {username
            ? <span className="a-identity-user">@{username}</span>
            : account?.canEdit && user
              ? <button type="button" className="a-identity-set" onClick={() => setEditOpen("username")}><AtSign size={16} strokeWidth={2} aria-hidden />Set username</button>
              : null}
        </span>
        {user && (
          <button type="button" className="a-identity-edit" aria-label="Edit profile" aria-haspopup="dialog" onClick={() => setEditOpen("name")}>
            <Pencil size={20} strokeWidth={2} aria-hidden />
          </button>
        )}
      </section>

      {editOpen && user && (
        <ProfileEditSheet
          account={account}
          focusUsername={editOpen === "username"}
          onClose={() => setEditOpen(null)}
          onSaved={() => reload()}
        />
      )}

      <InviteFriendsCard key={user?.id ?? "guest"} ownerId={user?.id} />

      <div className="a-grid2">
        <FindPeopleTile show={!!user} />
        <StudioTile username={username} />
      </div>

      <div className="d-saved">
        <SavedLocations title="Saved places" />
      </div>

      <div className="d-card a-rows">
        {user && (
          <>
            <button type="button" className="d-row" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((v) => !v)}>
              <Chip Icon={User} />
              <span className="d-row-title a-grow">Account details</span>
              {detailsOpen
                ? <ChevronUp className="d-chev a-chev-gold" size={20} strokeWidth={2} aria-hidden />
                : <ChevronDown className="d-chev" size={20} strokeWidth={2} aria-hidden />}
            </button>
            {detailsOpen && (
              <div className="a-accordion">
                <AccountProfileDetails key={user.id} user={user} api={api} onUpdated={updateUser} recoveryHref="/forgot-password"
                  className="a-details" inputClassName="d-field" buttonClassName="a-pill-btn" />
              </div>
            )}
            <UsernameRow username={username} />
            <VisibilityRow />
          </>
        )}
        {user?.role === "admin" && (
          <DrawerLink href="/admin" className="d-row">
            <Chip Icon={Shield} />
            <span className="d-row-title a-grow">Rider verification (admin)</span>
            <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
          </DrawerLink>
        )}
        <button type="button" className="d-row" onClick={() => { drawer.close(); logout(); }}>
          <Chip Icon={LogOut} />
          <span className="d-row-title a-grow a-danger">{t("log_out")}</span>
        </button>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- Wallet */

const TX_ICON: Record<WalletLedgerEntry["type"], LucideIcon> = {
  topup: ArrowDownLeft,
  order_payment: Receipt,
  refund: ArrowDownLeft,
  adjustment: Wallet,
  transfer_out: ArrowUpRight,
  transfer_in: ArrowDownLeft,
};

export function WalletExpanded() {
  const [wallet, setWallet] = useState<{ balance: number; credit?: number } | null>(null);
  const [tx, setTx] = useState<WalletLedgerEntry[]>([]);
  useEffect(() => {
    let live = true;
    api.getWallet().then((w) => {
      if (!live) return;
      setWallet({ balance: w.balance, credit: w.credit });
      setTx(w.ledger.slice(0, 5));
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const actions: { label: string; Icon: LucideIcon; href: string; gold?: boolean }[] = [
    { label: "Top up", Icon: Plus, href: walletTabHref("topup"), gold: true },
    { label: "Send", Icon: Send, href: walletTabHref("send") },
    { label: "Give", Icon: HandHeart, href: walletTabHref("give") },
    { label: "Accounts", Icon: Landmark, href: walletTabHref("accounts") },
  ];
  return (
    <div className="a-stack">
      <section className="a-balance">
        <div className="a-balance-top">
          <span className="a-balance-kicker">Personal wallet</span>
          <span className="a-balance-safe"><ShieldCheck size={16} strokeWidth={2} aria-hidden />Protected</span>
        </div>
        <p className="a-balance-label">Available balance</p>
        <p className="a-balance-amount">{wallet == null ? "—" : money(wallet.balance)}</p>
        {wallet?.credit != null && (
          <div className="a-balance-credit">
            <span><Gift size={16} strokeWidth={2} aria-hidden />Rewards credit</span>
            <span className="a-balance-credit-amt">{money(wallet.credit)}</span>
          </div>
        )}
      </section>

      <div className="a-actions">
        {actions.map(({ label, Icon, href, gold }) => (
          <DrawerLink key={label} href={href} className="a-action d-card">
            <Chip Icon={Icon} gold={gold} />
            <span>{label}</span>
          </DrawerLink>
        ))}
      </div>

      {tx.length > 0 && (
        <div>
          <div className="a-section-head">
            <span className="a-label">Recent</span>
            <DrawerLink href={walletTabHref("transactions")} className="a-link">See all</DrawerLink>
          </div>
          <div className="d-card a-rows">
            {tx.map((row) => (
              <div key={row.id} className="d-row a-tx">
                <Chip Icon={TX_ICON[row.type] ?? Wallet} />
                <span className="a-grow a-tx-text">
                  <span className="d-row-title a-ellipsis">{ledgerTitle(row)}</span>
                  <span className="a-sub a-ellipsis">{whenLabel(row.created_at)}</span>
                </span>
                <span className={`a-amt${row.amount > 0 ? " is-pos" : ""}`}>
                  {row.amount > 0 ? "+" : "−"}{money(row.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="d-card a-rows">
        <DrawerLink href={walletTabHref("recipients")} className="d-row">
          <Chip Icon={Contact} />
          <span className="d-row-title a-grow">Recipients</span>
          <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
        </DrawerLink>
        <DrawerLink href="/wallet" className="d-row">
          <Chip Icon={Wallet} />
          <span className="d-row-title a-grow">Open full wallet</span>
          <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
        </DrawerLink>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- Notifications */

const ICON = { fee: BadgeDollarSign, message: MessageCircle, order: Truck, wallet: Wallet } as const;

export function NotificationsExpanded() {
  const [items, setItems] = useState<Activity[] | null>(null);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const drawer = useHeaderDrawer();

  function reload() {
    return loadActivity().then(setItems).catch(() => setItems([]));
  }

  useEffect(() => {
    let cancelled = false;
    loadActivity().then((next) => { if (!cancelled) setItems(next); }).catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, []);

  const unreadCount = items?.length ?? 0;
  // Every activity item is something that still needs attention, so All and Unread list the same items.
  const visible = filter === "unread" ? (items ?? []).slice() : items;

  async function markWalletRead() {
    await api.markWalletAlertsRead().catch(() => undefined);
    await reload();
  }

  return (
    <div className="a-stack">
      <div className="a-note-bar">
        <div className="a-seg a-grow" role="group" aria-label="Notification filter">
          <button type="button" aria-pressed={filter === "all"} className={filter === "all" ? "is-on" : ""} onClick={() => setFilter("all")}>
            All{items ? ` · ${items.length}` : ""}
          </button>
          <button type="button" aria-pressed={filter === "unread"} className={filter === "unread" ? "is-on" : ""} onClick={() => setFilter("unread")}>
            Unread{items ? ` · ${unreadCount}` : ""}
          </button>
        </div>
        <button
          type="button"
          className="acct-iconbtn a-mark"
          aria-label="Mark all read"
          disabled={!items || items.length === 0}
          onClick={() => void markWalletRead()}
        >
          <CheckCheck size={20} strokeWidth={2} aria-hidden />
        </button>
      </div>
      {items === null && <div className="d-card a-note-empty" aria-busy="true" aria-label="Loading" />}
      {visible?.length === 0 && (
        <div className="d-card d-row a-note-empty">
          <Chip Icon={BellRing} />
          <span className="a-grow">
            <span className="d-row-title a-ellipsis">You&apos;re all caught up</span>
            <span className="a-sub a-ellipsis">New messages and order updates show up here.</span>
          </span>
        </div>
      )}
      {visible && visible.length > 0 && (
        <div className="d-card a-rows">
          {visible.map((item) => {
            const Icon = ICON[item.kind];
            return (
              <Link key={item.id} href={item.href} onClick={() => drawer.close()} className="d-row a-note">
                <Chip Icon={Icon} gold />
                <span className="a-grow a-tx-text">
                  <span className="d-row-title a-ellipsis">{item.title}</span>
                  <span className="a-sub a-ellipsis">{item.detail}</span>
                </span>
                <span className="a-dot" aria-hidden />
              </Link>
            );
          })}
        </div>
      )}
      <div className="d-card a-rows">
        <DrawerPush label="Push on this device" />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Settings */

const APPEARANCE: { id: ThemeMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

const MAP_STYLE: { id: MapStylePref; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "normal", label: "Normal" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

function ThemeRow() {
  const { mode, setMode } = useThemeMode();
  return (
    <div className="d-row a-theme">
      <Chip Icon={SunMoon} />
      <span className="d-row-title a-grow">Theme</span>
      <div className="a-seg a-seg-3" role="group" aria-label="Theme">
        {APPEARANCE.map((opt) => (
          <button key={opt.id} type="button" aria-pressed={mode === opt.id} className={mode === opt.id ? "is-on" : ""} onClick={() => setMode(opt.id)}>
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function MapStyleRow() {
  const { pref, setPref } = useMapStylePref();
  const [jawg, setJawg] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.getSettings().then((res) => setJawg(res.settings.mapsActiveProvider === "jawg")).catch(() => {});
  }, []);
  if (!jawg) return null;
  const current = MAP_STYLE.find((o) => o.id === pref)?.label ?? "Auto";
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={Map} />
        <span className="d-row-title a-grow">Map style</span>
        <span className="a-value">{current}</span>
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Map style" onClose={() => setOpen(false)}>
          <div className="a-choices">
            {MAP_STYLE.map((opt) => (
              <button key={opt.id} type="button" aria-pressed={pref === opt.id} className={`a-choice d-card${pref === opt.id ? " is-on" : ""}`} onClick={() => { setPref(opt.id); setOpen(false); }}>
                <Chip Icon={Map} gold={pref === opt.id} />
                <span className="a-choice-name">{opt.label}</span>
              </button>
            ))}
          </div>
        </AccountSheet>
      )}
    </>
  );
}

type PushState = "unsupported" | "default" | "granted" | "denied";

function DrawerPush({ label = "Push notifications" }: { label?: string }) {
  const [state, setState] = useState<PushState>("unsupported");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !pushSupported() || typeof Notification === "undefined") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read the device permission once on mount
      setState("unsupported");
      return;
    }
    setState(Notification.permission as PushState);
  }, []);

  async function enable() {
    if (state !== "default" || busy) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "granted") await subscribeToPush();
      setState(typeof Notification === "undefined" ? "unsupported" : (Notification.permission as PushState));
    } finally {
      setBusy(false);
    }
  }

  const on = state === "granted";
  const Icon = on ? BellRing : state === "default" ? Bell : BellOff;
  const note = state === "denied" ? "Blocked in device settings" : state === "unsupported" ? "Not available here" : "";
  return (
    <div className="d-row">
      <Chip Icon={Icon} />
      <span className="a-grow a-tx-text">
        <span className="d-row-title a-ellipsis">{label}</span>
        {note && <span className="a-sub a-ellipsis">{note}</span>}
      </span>
      <Toggle on={on} disabled={busy || state !== "default"} label={label} onClick={() => { if (!on) void enable(); }} />
    </div>
  );
}

const MATCH_ICON: Record<MatchingMode, LucideIcon> = {
  first_to_claim: Zap,
  nearest_window: Map,
  customer_selects: UserCheck,
};

const MATCH_SHORT: Record<MatchingMode, string> = {
  first_to_claim: "First rider to claim gets it",
  nearest_window: "Closest rider is assigned",
  customer_selects: "You pick from applicants",
};

function DrawerMatching() {
  const { user, updateUser } = useAuth();
  const [enabledModes, setEnabledModes] = useState<MatchingMode[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    api.getSettings().then((res) => setEnabledModes(res.settings.enabledModes ?? [])).catch(() => {});
  }, []);
  if (enabledModes.length <= 1) return null;
  const current = user?.defaultMatchingMode ?? enabledModes[0];
  async function choose(mode: MatchingMode) {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateMatchingPreference(mode);
      updateUser({ ...user, defaultMatchingMode: mode });
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={Zap} />
        <span className="d-row-title a-grow">Rider matching</span>
        <span className="a-value">{MATCHING_MODE_LABELS[current]}</span>
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Rider matching" onClose={() => setOpen(false)}>
          <div className="a-choices">
            {enabledModes.map((mode) => {
              const Icon = MATCH_ICON[mode] ?? Zap;
              const on = current === mode;
              return (
                <button key={mode} type="button" disabled={busy} aria-pressed={on} onClick={() => void choose(mode)} className={`a-choice d-card${on ? " is-on" : ""}`}>
                  <Chip Icon={Icon} gold={on} />
                  <span className="a-grow a-tx-text">
                    <span className="a-choice-name a-ellipsis">{MATCHING_MODE_LABELS[mode]}</span>
                    <span className="a-sub">{MATCH_SHORT[mode] ?? MATCHING_MODE_DESCRIPTIONS[mode]}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {error && <p className="d-hint" style={{ color: "#b91c1c" }}>{error}</p>}
        </AccountSheet>
      )}
    </>
  );
}

function DrawerPractice() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    api.getSettings().then(({ settings }) => setAvailable(settings.practiceModeEnabled)).catch(() => setAvailable(false));
  }, []);
  useEffect(() => { // eslint-disable-next-line react-hooks/set-state-in-effect -- practice mode is stored outside React
    setActive(isPracticeMode());
  }, []);
  async function toggle() {
    if (active) {
      if (isCustomerUiPractice()) { exitCustomerPractice("/"); return; }
      const completed = isPracticeJourneyComplete("customer");
      exitPracticeMode("customer");
      if (completed) await api.completePractice("customer").catch(() => undefined);
      window.location.replace("/");
      return;
    }
    if (available) openCustomerPractice();
  }
  return (
    <div className="d-row">
      <Chip Icon={FlaskConical} />
      <span className="a-grow a-tx-text">
        <span className="d-row-title a-ellipsis">Practice mode</span>
        {available === false && !active && <span className="a-sub a-ellipsis">Currently unavailable</span>}
      </span>
      <Toggle on={active} disabled={available == null || (!available && !active)} label="Practice mode" onClick={() => void toggle()} />
    </div>
  );
}

function LanguageRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={Languages} />
        <span className="d-row-title a-grow">Language</span>
        <span className="a-value">English</span>
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Language" onClose={() => setOpen(false)}>
          <div className="a-choices">
            <div className="a-choice d-card is-on" aria-current="true">
              <Chip Icon={Languages} gold />
              <span className="a-choice-name">English</span>
            </div>
          </div>
        </AccountSheet>
      )}
    </>
  );
}

function DrawerPassword() {
  const { user, setSession } = useAuth();
  const drawer = useHeaderDrawer();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!user) return null;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (newPassword !== confirmPassword) {
      setError("New passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      setSession(res.token, res.user);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={KeyRound} />
        <span className="d-row-title a-grow">Password</span>
        <span className="a-value">{user.passwordSet ? "Change" : "Set"}</span>
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title={user.passwordSet ? "Change password" : "Password"} onClose={() => setOpen(false)}>
          {!user.passwordSet ? (
            <div className="d-form">
              <p className="d-hint">
                You signed in with Google, so there&apos;s no password on this account yet. Use{" "}
                <Link href="/forgot-password" className="font-bold" style={{ color: "var(--d-link)" }} onClick={() => drawer.close()}>
                  forgot password
                </Link>
                {" "}to set one.
              </p>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="d-form">
              <label className="d-block">
                <span className="d-field-label">Current password</span>
                <PasswordInput required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="d-field" />
              </label>
              <label className="d-block">
                <span className="d-field-label">New password</span>
                <PasswordInput required minLength={6} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="d-field" />
              </label>
              <label className="d-block">
                <span className="d-field-label">Confirm new password</span>
                <PasswordInput required minLength={6} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="d-field" />
              </label>
              {error && <p className="d-hint" style={{ color: "#b91c1c" }}>{error}</p>}
              {saved && <p className="d-hint" style={{ color: "#1b7a4e" }}>Password changed.</p>}
              <button type="submit" disabled={busy} className="d-btn d-btn-gold">{busy ? "Saving…" : "Update password"}</button>
              <p className="d-foot">Any other device you&apos;re signed in on will be signed out — this one stays signed in.</p>
            </form>
          )}
        </AccountSheet>
      )}
    </>
  );
}

function DeleteAccountRow() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return (
    <>
      <button type="button" className="d-row" onClick={() => setOpen(true)}>
        <Chip Icon={Trash2} />
        <span className="d-row-title a-grow a-danger">Delete account</span>
        <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
      </button>
      {open && (
        <AccountSheet title="Delete account" onClose={() => setOpen(false)}>
          <div className="a-embed a-delete"><DeleteAccountPanel confirmFirst /></div>
        </AccountSheet>
      )}
    </>
  );
}

function PrivacyLegal() {
  const [open, setOpen] = useState(false);
  const links = [
    ["Privacy policy", "https://peebee.online/privacy"],
    ["Terms", "https://peebee.online/terms"],
    ["Delete account help", "https://peebee.online/delete-account"],
  ] as const;
  return (
    <>
      <button type="button" className="d-row" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Chip Icon={Shield} />
        <span className="d-row-title a-grow">Privacy &amp; legal</span>
        {open
          ? <ChevronUp className="d-chev a-chev-gold" size={20} strokeWidth={2} aria-hidden />
          : <ChevronDown className="d-chev" size={20} strokeWidth={2} aria-hidden />}
      </button>
      {open && links.map(([label, href]) => (
        <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="d-row a-subrow">
          <span className="d-row-title a-grow">{label}</span>
          <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
        </a>
      ))}
    </>
  );
}

export function SettingsExpanded() {
  const drawer = useHeaderDrawer();
  return (
    <div className="a-stack">
      <div className="d-card a-rows">
        <DrawerPractice />
        <DrawerPush />
        <ThemeRow />
      </div>
      <div className="d-card a-rows">
        <LanguageRow />
        <MapStyleRow />
        <DrawerMatching />
        <DrawerPassword />
      </div>
      <div className="d-card a-rows">
        <Link href="/help" className="d-row" onClick={() => drawer.close()}>
          <Chip Icon={LifeBuoy} />
          <span className="d-row-title a-grow">Help &amp; support</span>
          <ChevronRight className="d-chev" size={20} strokeWidth={2} aria-hidden />
        </Link>
        <PrivacyLegal />
        <DeleteAccountRow />
      </div>
      <p className="a-credit">
        Weather:{" "}
        <a href="https://api.met.no/" target="_blank" rel="noopener noreferrer">MET Norway</a>
        {" · "}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
      </p>
    </div>
  );
}

export const INVITE_ICONS = { Users, Sparkles, Hourglass, Gift, Ticket };
