"use client";

import "./wallet.css";
import type { CardInput, CustomerWallet, CustomerWalletSummary, PaymentNextAction, PaymentOptions, WalletContact, WalletLedgerEntry, WalletMoneyRequest, WalletShares, WalletSpending } from "@peebee/shared";
import { ApiError } from "@peebee/shared";
import { ArrowDown, ArrowDownToLine, ArrowLeftRight, BookUser, Briefcase, Check, ChevronDown, ChevronRight, ChevronsUpDown, Eye, EyeOff, Gift, HandHeart, Plus, Search, Send, Snowflake, Trash2, UserRoundPlus, Wallet, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { walletDeckIndex } from "../../lib/home-wallet";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { contactInputError, contactPicker, firstContact, type PickedContact } from "../../lib/wallet-contact";
import { parseWalletTab, getWalletTab, setWalletTab, subscribeWalletTab, walletTabHref, type WalletTab } from "../../lib/wallet-tab";
import { describeTxWhen } from "../../lib/wallet-when";
import { CardFields, CardHostedNote, CardPaymentSteps, cardFromForm, emptyCard, type CardForm } from "../CardPayment";
import { api, errorMessage } from "../../lib/api";
import { serverStaleSnapshot, staleSnapshot, subscribeStale } from "../../lib/stale-cache";
import { useTranslate, type TranslationKey } from "../../lib/i18n";
import { useNetworkStatus } from "../../lib/use-network-status";
import { backspace, commitExpr, emptyExpr, evalWhole, exprAmount, pressDigit, pressOp, type Expr, type Op } from "../../lib/wallet-calc";
import { CreditSection } from "./CreditSection";
import { WalletMovementHistory } from "./WalletMovementHistory";
import { useAuth } from "../../lib/auth-context";
import { clearWalletAttempt, isMovementPending, walletAttemptKey, walletMovementStatus } from "../../lib/wallet-movement";
import { Select } from "@peebee/shared/select";

type Tab = WalletTab;
type Sheet = null | "more" | "send" | "request" | "topup" | "cashout" | "move" | "rewards" | "tx" | "settings" | "contact" | "recipient" | "new" | "from" | "payreq";
type Person = { handle?: string; recipientId: string; name: string; maskedPhone: string };
type Result = null | { kind: "processing" | "success" | "failed"; title: string; detail?: string; amount?: number; account?: string };

const ERR: Record<string, TranslationKey> = {
  recipient_not_found: "wallet_err_not_found",
  insufficient_balance: "wallet_err_short",
  insufficient_wallet_balance: "wallet_err_short",
  account_frozen: "wallet_err_frozen",
  self_transfer: "wallet_err_self",
  recipient_cap_exceeded: "wallet_err_cap",
  shared_not_sendable: "wallet_err_shared",
};

function explain(err: unknown, t: (key: TranslationKey, params?: Record<string, string | number>) => string) {
  if (err instanceof ApiError && err.code && ERR[err.code]) return t(ERR[err.code]);
  return errorMessage(err);
}

function whole(n: number) {
  return Math.round(n).toLocaleString("en-UG");
}
function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "?";
}
function accountLabel(name: string, isPrimary: boolean, t: (key: TranslationKey, params?: Record<string, string | number>) => string) {
  if (isPrimary && /^(main wallet|primary|main|main account)$/i.test(name.trim())) return t("wallet_main_account");
  if (/account$/i.test(name.trim())) return name.trim();
  return t("wallet_named_account", { name: name.trim() });
}
function tone(i: number) {
  return (["w-gold", "w-slate", "w-cream"] as const)[i % 3]!;
}
function routeFromTone(i: number) {
  return (["w-route-from-gold", "w-route-from-slate", "w-route-from-cream"] as const)[i % 3]!;
}
function newKey() {
  return globalThis.crypto?.randomUUID?.() ?? `k-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function WalletCardWatermark() {
  return (
    <svg className="w-wm" viewBox="0 0 1260 1260" aria-hidden="true" fill="none">
      <path stroke="currentColor" strokeWidth="88" strokeLinecap="round" strokeLinejoin="round" d="M458,92 C900,60 1160,350 1160,655 C1160,955 900,1168 600,1168 C300,1168 105,950 105,700 C105,430 320,218 580,218 C760,218 910,320 975,470" />
      <path stroke="currentColor" strokeWidth="80" strokeLinecap="round" strokeLinejoin="round" d="M570,352 C690,345 790,410 842,492" />
      <path fill="currentColor" d="M305,680 C305,540 410,435 550,435 C690,435 790,540 790,670 C790,780 720,850 600,885 C500,915 435,990 435,1060 C435,1100 465,1118 500,1124 L420,1160 L342,1050 C320,980 305,850 305,680 Z" />
      <circle cx="549" cy="671" r="131" fill="currentColor" opacity="0.45" />
    </svg>
  );
}

function WalletAccountCardBody({
  account,
  balanceHidden,
  t,
  onToggleFreeze,
  onToggleReveal,
  onOpenSettings,
}: {
  account: CustomerWalletSummary;
  balanceHidden: boolean;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  onToggleFreeze: (account: CustomerWalletSummary) => void;
  onToggleReveal: (id: string) => void;
  onOpenSettings: (account: CustomerWalletSummary) => void;
}) {
  return (
    <>
      <WalletCardWatermark />
      <div className="relative z-[2] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenSettings(account);
          }}
          className="min-w-0 truncate text-left text-base font-extrabold"
        >
          {accountLabel(account.name, account.isPrimary, t)}
        </button>
        <span className="w-badge shrink-0">{account.frozen ? t("wallet_frozen") : t("wallet_active")}</span>
      </div>
      <div className="absolute bottom-4 left-5 z-[2] flex gap-2">
        <button
          type="button"
          aria-label={account.frozen ? t("wallet_unfreeze") : t("wallet_freeze")}
          className="w-round"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFreeze(account);
          }}
        >
          <Snowflake size={15} />
        </button>
        <button
          type="button"
          aria-label={balanceHidden ? t("wallet_show_balance") : t("wallet_hide_balance")}
          className="w-round"
          onClick={(e) => {
            e.stopPropagation();
            onToggleReveal(account.id);
          }}
        >
          {balanceHidden ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
      </div>
      <div className="absolute bottom-4 right-5 z-[2] text-right leading-none">
        <span className="block text-[11px] font-extrabold uppercase tracking-wider opacity-65">UGX</span>
        <p className="mt-1 text-[26px] font-extrabold tabular-nums tracking-tight">
          {balanceHidden ? "••••••" : whole(account.balance)}
        </p>
      </div>
    </>
  );
}

const DECK_SETTLE = { duration: 320, easing: "cubic-bezier(.22,1,.36,1)" };
const DECK_SHUFFLE = { duration: 760, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" as const };

function restingPose(depth: number) {
  const layer = Math.min(depth, 2);
  return `translate3d(0px,${-12 * layer}px,${-20 * layer}px) rotateX(0deg) rotateY(0deg) rotateZ(0deg) scale(${1 - layer * 0.04})`;
}
function draggingPose(x: number) {
  return `translate3d(${x}px,${-Math.abs(x) * 0.12}px,${Math.abs(x) * 0.4}px) rotateX(${Math.abs(x) * 0.05}deg) rotateY(${x * 0.12}deg) rotateZ(${x * 0.035}deg) scale(1)`;
}

type DeckFlight = { accounts: CustomerWalletSummary[]; from: number; to: number; direction: 1 | -1; start: string };

function WalletDeck({
  accounts,
  revealed,
  t,
  onToggleFreeze,
  onToggleReveal,
  onOpenSettings,
}: {
  accounts: CustomerWalletSummary[];
  revealed: Record<string, boolean>;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  onToggleFreeze: (account: CustomerWalletSummary) => void;
  onToggleReveal: (id: string) => void;
  onOpenSettings: (account: CustomerWalletSummary) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [flight, setFlight] = useState<DeckFlight | null>(null);
  const cards = flight?.accounts ?? accounts;
  const foundIdx = cards.findIndex((c) => c.id === selected);
  const index = flight?.from ?? (foundIdx >= 0 ? foundIdx : 0);
  const active = cards[index];
  const nodes = useRef(new Map<string, HTMLElement>());
  const busy = useRef(false);
  const frame = useRef<number | null>(null);
  const settle = useRef<Animation | null>(null);
  const pointer = useRef<{ id: number; x: number; y: number; dx: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);

  useLayoutEffect(() => {
    if (!flight) return;
    const animations: Animation[] = [];
    let live = true;
    const count = flight.accounts.length;
    const side = flight.direction >= 0 ? -1 : 1;
    for (let position = 0; position < count; position++) {
      const card = flight.accounts[position]!;
      const node = nodes.current.get(card.id);
      if (!node) continue;
      const before = walletDeckIndex(position, -flight.from, count);
      const after = walletDeckIndex(position, -flight.to, count);
      if (before > 2 && after > 2) continue;
      const target = restingPose(after);
      if (before === 0) {
        animations.push(
          node.animate(
            [
              { transform: flight.start, zIndex: count + 1, offset: 0 },
              { transform: `translate3d(${side * 22}px,-48px,90px) rotateX(22deg) rotateY(${side * -12}deg) rotateZ(${side * 3}deg) scale(.98)`, zIndex: count + 1, offset: 0.34 },
              { transform: `translate3d(${side * 26}px,-58px,70px) rotateX(24deg) rotateY(${side * -10}deg) rotateZ(${side * 2}deg) scale(.96)`, zIndex: count + 1, offset: 0.48 },
              { zIndex: count + 1, offset: 0.499 },
              { zIndex: count - after, offset: 0.5 },
              { transform: `translate3d(${side * 16}px,-48px,-70px) rotateX(18deg) rotateY(${side * -6}deg) rotateZ(0deg) scale(.94)`, zIndex: count - after, offset: 0.64 },
              { transform: target, zIndex: count - after, offset: 1 },
            ],
            DECK_SHUFFLE,
          ),
        );
      } else {
        animations.push(
          node.animate(
            [
              { transform: restingPose(before), zIndex: count - before, offset: 0 },
              { transform: restingPose(before), zIndex: count - before, offset: 0.22 },
              { zIndex: count - before, offset: 0.499 },
              { zIndex: count - after, offset: 0.5 },
              { transform: target, zIndex: count - after, offset: 1 },
            ],
            DECK_SHUFFLE,
          ),
        );
      }
    }
    const complete = () => {
      if (!live) return;
      setSelected(flight.accounts[flight.to]?.id ?? null);
      setFlight(null);
      busy.current = false;
    };
    void Promise.all(animations.map((a) => a.finished)).then(complete).catch(() => {
      busy.current = false;
    });
    return () => {
      live = false;
      animations.forEach((a) => a.cancel());
    };
  }, [flight]);

  useLayoutEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    settle.current?.cancel();
  }, []);

  function switchCard(swipeDir: 1 | -1) {
    if (cards.length < 2 || busy.current) return;
    // Swiped top card always moves to the very back of the stack
    const target = walletDeckIndex(index, 1, cards.length);
    const node = nodes.current.get(active?.id ?? "");
    const start = node
      ? settle.current?.playState === "running"
        ? getComputedStyle(node).transform
        : node.style.transform || restingPose(0)
      : restingPose(0);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (node) node.style.transform = restingPose(0);
      setSelected(cards[target]!.id);
      return;
    }
    busy.current = true;
    settle.current?.cancel();
    setFlight({ accounts: cards, from: index, to: target, direction: swipeDir, start });
  }

  function returnToStack() {
    const node = nodes.current.get(active?.id ?? "");
    if (!node) return;
    const from = node.style.transform || restingPose(0);
    node.style.transform = restingPose(0);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      settle.current = node.animate([{ transform: from }, { transform: restingPose(0) }], DECK_SETTLE);
    }
  }

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId || busy.current) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        pointer.current = null;
        returnToStack();
        return;
      }
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return;
      start.horizontal = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    start.dx = dx;
    suppressClick.current = true;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const node = nodes.current.get(active?.id ?? "");
      if (node && pointer.current?.horizontal) {
        const x = Math.max(-64, Math.min(64, pointer.current.dx * 0.4));
        node.style.transform = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? `translateX(${x}px)` : draggingPose(x);
      }
    });
  }

  function endPointer(cancelled: boolean) {
    const start = pointer.current;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
    pointer.current = null;
    if (!start?.horizontal) {
      if (start) returnToStack();
      return;
    }
    if (!cancelled && Math.abs(start.dx) >= 40) switchCard(start.dx < 0 ? 1 : -1);
    else returnToStack();
  }

  if (!active) return null;
  return (
    <div className="w-deck-wrap">
      <div
        className={`w-deck ${flight ? "is-shuffling" : ""}`}
        data-count={cards.length}
        tabIndex={cards.length > 1 ? 0 : undefined}
        role="group"
        aria-roledescription="carousel"
        aria-label={t("wallet_accounts")}
        onKeyDownCapture={() => {
          suppressClick.current = false;
        }}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
            event.preventDefault();
            switchCard(event.key === "ArrowRight" ? 1 : -1);
          }
        }}
        onPointerDown={(event) => {
          suppressClick.current = false;
          if (!event.isPrimary || event.button !== 0 || cards.length < 2 || busy.current) return;
          if ((event.target as Element | null)?.closest("button")) return;
          const node = nodes.current.get(active.id);
          if (node && settle.current) {
            const current = getComputedStyle(node).transform;
            settle.current.cancel();
            settle.current = null;
            node.style.transform = current;
          }
          pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, horizontal: false };
        }}
        onPointerMove={movePointer}
        onPointerUp={() => endPointer(false)}
        onPointerCancel={() => endPointer(true)}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClick.current = false;
          }
        }}
      >
        {cards.map((card, position) => {
          const depth = walletDeckIndex(position, -index, cards.length);
          const destination = flight ? walletDeckIndex(position, -flight.to, cards.length) : depth;
          const front = depth === 0;
          return (
            <article
              key={card.id}
              ref={(node) => {
                if (node) nodes.current.set(card.id, node);
                else nodes.current.delete(card.id);
              }}
              className={`w-deck-layer w-acard ${tone(position)} ${card.frozen ? "w-frozen" : ""}`}
              data-depth={Math.min(depth, 2)}
              data-visible={depth < 3 || (!!flight && destination < 3)}
              aria-hidden={!front}
              inert={!front || !!flight}
              style={{ transform: restingPose(depth), zIndex: cards.length - depth }}
              onClick={() => {
                if (front && !flight) onOpenSettings(card);
              }}
            >
              <WalletAccountCardBody
                account={card}
                balanceHidden={!revealed[card.id]}
                t={t}
                onToggleFreeze={onToggleFreeze}
                onToggleReveal={onToggleReveal}
                onOpenSettings={onOpenSettings}
              />
            </article>
          );
        })}
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {accountLabel(active.name, active.isPrimary, t)}, {index + 1} / {cards.length}
        {active.frozen ? `, ${t("wallet_frozen")}` : ""}
      </span>
      {cards.length > 1 && (
        <button type="button" className="w-deck-switch" onClick={() => switchCard(1)} disabled={!!flight}>
          Swipe to switch
        </button>
      )}
    </div>
  );
}

function MerchantFace({ name, logo }: { name: string; logo: string | null }) {
  const [url, setUrl] = useState<string | null>(logo && !logo.startsWith("/v1/") ? logo : null);
  useEffect(() => {
    const match = logo?.match(/^\/v1\/restaurants\/([^/]+)\/logo/);
    if (!match) return;
    let dead = false;
    let object: string | undefined;
    api.restaurantLogoBlob(decodeURIComponent(match[1]!)).then((blob) => {
      if (dead) return;
      object = URL.createObjectURL(blob);
      setUrl(object);
    }).catch(() => undefined);
    return () => { dead = true; if (object) URL.revokeObjectURL(object); };
  }, [logo]);
  if (url) return <span aria-hidden className="block h-9 w-9 shrink-0 rounded-full bg-cover bg-center" style={{ backgroundImage: `url("${url}")` }} />;
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold/20 text-xs font-extrabold text-ink">{initials(name)}</span>;
}

type ProviderWalletOption = {
  providerType: "rider" | "merchant" | "car" | "work" | "relay" | "education" | "service" | "talent" | "taxipress";
  providerId: string;
  label: string;
  balance: number;
};

function ProviderWorkWalletPanel({
  wallets,
  personalWalletActive,
  onTransferred,
}: {
  wallets: ProviderWalletOption[];
  personalWalletActive: boolean;
  onTransferred: () => void;
}) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ key: string; text: string; error: boolean } | null>(null);
  if (!wallets.length) return null;

  async function transfer(wallet: ProviderWalletOption) {
    const key = `${wallet.providerType}:${wallet.providerId}`;
    const amount = Math.round(Number(amounts[key]));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setMessage({ key, text: "Enter a whole UGX amount greater than zero.", error: true });
      return;
    }
    setBusyKey(key);
    setMessage(null);
    try {
      await api.transferProviderWallet({ providerType: wallet.providerType, providerId: wallet.providerId, amount }, newKey());
      setAmounts((current) => ({ ...current, [key]: "" }));
      setMessage({ key, text: "Funds moved to your personal wallet.", error: false });
      onTransferred();
    } catch (error) {
      setMessage({ key, text: errorMessage(error), error: true });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="wallet-root w-provider-wallets mx-4 mt-5 w-[calc(100%-2rem)]">
      <h2 className="w-section-title !mx-0 !mb-1">Provider work wallets</h2>
      <p className="mb-3 text-xs leading-5 text-ink-500">Work earnings stay separate. Move funds here only when you choose to use your personal wallet.</p>
      <div className="space-y-3">
        {wallets.map((wallet) => {
          const key = `${wallet.providerType}:${wallet.providerId}`;
          return (
            <article key={key} className="w-card w-lift space-y-3 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
                    <Briefcase size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold leading-tight">{wallet.label}</p>
                    <p className="mt-0.5 text-xs text-ink-500">Work balance</p>
                  </div>
                </div>
                <p className={`shrink-0 text-[15px] font-extrabold tabular-nums ${wallet.balance > 0 ? "text-green" : ""}`}>
                  UGX {whole(wallet.balance)}
                </p>
              </div>
              {personalWalletActive ? (
                <>
                  <input
                    aria-label={`Amount to transfer from ${wallet.label}`}
                    className="w-input w-provider-wallet-amount"
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    placeholder="Amount in UGX"
                    disabled={wallet.balance <= 0}
                    value={amounts[key] ?? ""}
                    onChange={(event) => setAmounts((current) => ({ ...current, [key]: event.target.value }))}
                  />
                  <button
                    type="button"
                    disabled={busyKey === key || wallet.balance <= 0}
                    onClick={() => void transfer(wallet)}
                    className="w-pill w-pill-send w-full"
                  >
                    {busyKey === key ? "Moving funds…" : "Move to personal wallet"}
                  </button>
                </>
              ) : (
                <p className="text-xs leading-5 text-ink-500">Activate your personal wallet above before moving work funds.</p>
              )}
              {message?.key === key && (
                <p role={message.error ? "alert" : "status"} className={`text-xs font-semibold leading-5 ${message.error ? "text-danger" : "text-green"}`}>
                  {message.text}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function SheetFrame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="w-scrim flex items-end" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-sheet w-sheet-in max-h-[92dvh] w-full overflow-y-auto px-5 pb-8 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink-500/30" />
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))]">
            <X size={17} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function WalletScreen() {
  const t = useTranslate();
  const router = useRouter();
  const search = useSearchParams();
  const online = useNetworkStatus();
  const ownerId = useAuth().user?.id;
  const savedCopy = useSyncExternalStore(subscribeStale, staleSnapshot, serverStaleSnapshot);
  const tab = useSyncExternalStore(subscribeWalletTab, getWalletTab, () => "central" as Tab);
  const [wallet, setWallet] = useState<CustomerWallet | null>(null);
  const [wallets, setWallets] = useState<CustomerWalletSummary[]>([]);
  const [providerWallets, setProviderWallets] = useState<ProviderWalletOption[]>([]);
  const [features, setFeatures] = useState<CustomerWalletsResponseFeatures | null>(null);
  const [maxWallets, setMaxWallets] = useState(5);
  const [suggested, setSuggested] = useState<string[]>(["Home", "Office", "Travel"]);
  const [total, setTotal] = useState(0);
  const [shares, setShares] = useState<WalletShares | null>(null);
  const [contacts, setContacts] = useState<WalletContact[]>([]);
  const [requests, setRequests] = useState<WalletMoneyRequest[]>([]);
  const [incoming, setIncoming] = useState(0);
  const [spending, setSpending] = useState<WalletSpending | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activationBusy, setActivationBusy] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [result, setResult] = useState<Result>(null);
  // All card balances are hidden by default until explicitly revealed via the eye button
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [settingsFor, setSettingsFor] = useState<string>("primary");
  const [profileError, setProfileError] = useState("");
  const [person, setPerson] = useState<Person | null>(null);
  const [fromId, setFromId] = useState("primary");
  const [expr, setExpr] = useState<Expr>(emptyExpr());
  const [note, setNote] = useState("");
  const [review, setReview] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState("");
  const [payOptions, setPayOptions] = useState<PaymentOptions | null>(null);
  const [topAmount, setTopAmount] = useState("");
  const [msisdn, setMsisdn] = useState("");
  const [topMethod, setTopMethod] = useState<"mobile_money" | "card">("mobile_money");
  const [cardForm, setCardForm] = useState<CardForm>(emptyCard);
  const [cardStep, setCardStep] = useState<{ topupId: string; card: CardInput; action: PaymentNextAction } | null>(null);
  const [pendingTopup, setPendingTopup] = useState<string | null>(null);
  const [topError, setTopError] = useState<string | null>(null);
  const [movementNotice, setMovementNotice] = useState<string | null>(null);
  const [topups, setTopups] = useState<Awaited<ReturnType<typeof api.getCustomerTopups>>["topups"]>([]);
  const movementCheck = useRef(false);
  const [busy, setBusy] = useState(false);
  const [filter] = useState<"all" | "saved" | "recent" | "shared" | "mine">("all");
  const [query, setQuery] = useState("");
  const [txQuery, setTxQuery] = useState("");
  const [txKind, setTxKind] = useState<"all" | "out" | "in">("all");
  const [contactQ, setContactQ] = useState("");
  const [nickname, setNickname] = useState("");
  const [pickedContact, setPickedContact] = useState<PickedContact | null>(null);
  const [manualContact, setManualContact] = useState(false);
  const [looked, setLooked] = useState<Person | null>(null);
  const [moveFrom, setMoveFrom] = useState("primary");
  const [moveTo, setMoveTo] = useState("");
  const [moveAmount, setMoveAmount] = useState("");
  const moveKeyRef = useRef<string | null>(null);
  const [newName, setNewName] = useState("");
  const [rename, setRename] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnfreeze, setConfirmUnfreeze] = useState(false);
  const [shareTo, setShareTo] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [cashAmount, setCashAmount] = useState("");
  const [cashPhone, setCashPhone] = useState("");
  const [cashInfo, setCashInfo] = useState<Awaited<ReturnType<typeof api.getCustomerWithdrawals>> | null>(null);
  const [payRequest, setPayRequest] = useState<WalletMoneyRequest | null>(null);
  const [requestAmount, setRequestAmount] = useState("");
  const [intoId, setIntoId] = useState("primary");
  const openedAccount = useRef<string | null>(null);

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const inflight = useRef<Promise<void> | null>(null);
  const hasData = useRef(false);
  const failures = useRef(0);
  const lastFailure = useRef(0);

  // Stable identity (no deps): effects depending on `load` must not re-run on every render.
  // One request set at a time, backoff after failures, and the last good data stays on screen.
  const load = useCallback(async (force = false) => {
    if (inflight.current) return inflight.current;
    if (!force && failures.current > 0 && Date.now() - lastFailure.current < Math.min(30_000, 1_000 * 2 ** failures.current)) return;
    const run = (async () => {
      setLoadError(null);
      try {
        const [w, providerSources] = await Promise.all([
          api.getWallet(),
          api.getProviderWallets().catch(() => null),
        ]);
        setWallet(w);
        hasData.current = true;
        setProviderWallets(providerSources?.wallets ?? []);
        if (w.personalWalletActive === false) {
          setWallets([]);
          setFeatures(null);
          setTotal(0);
          setShares(null);
          setContacts([]);
          setRequests([]);
          setIncoming(0);
          setSpending(null);
          failures.current = 0;
          return;
        }
        const [list, sh, ct, rq, sp] = await Promise.all([
          api.getWallets(),
          api.getWalletShares().catch(() => ({ granted: [], received: [] })),
          api.getWalletContacts().catch(() => ({ contacts: [], available: false })),
          api.getWalletRequests().catch(() => ({ requests: [], incomingOpen: 0, available: false })),
          api.getWalletSpending("month").catch(() => null),
        ]);
        setWallets(list.wallets);
        setFeatures(list.features ?? null);
        setMaxWallets(list.maxWallets);
        setSuggested(list.suggestedNames);
        setTotal(list.total ?? list.wallets.reduce((s, a) => s + a.balance, 0));
        setShares(sh);
        setContacts(ct.contacts);
        setRequests(rq.requests);
        setIncoming(rq.incomingOpen);
        setSpending(sp);
        failures.current = 0;
      } catch (err) {
        failures.current += 1;
        lastFailure.current = Date.now();
        // A failed refresh keeps showing the last good wallet instead of swapping it for an error screen.
        if (!hasData.current) setLoadError(explain(err, tRef.current));
      } finally {
        setLoading(false);
      }
    })();
    inflight.current = run;
    try { await run; } finally { inflight.current = null; }
  }, []);

  async function activatePersonalWallet() {
    setActivationBusy(true);
    setActivationError(null);
    try {
      await api.activatePersonalWallet();
      setLoading(true);
      await load(true);
    } catch (err) {
      setActivationError(explain(err, t));
    } finally {
      setActivationBusy(false);
    }
  }

  const loadMovements = useCallback(async () => {
    await Promise.allSettled([
      api.getCustomerTopups().then((r) => setTopups(r.topups)),
      api.getCustomerWithdrawals().then(setCashInfo),
    ]);
  }, []);

  useEffect(() => {
    void load();
    api.getPaymentOptions().then(setPayOptions).catch(() => undefined);
    void loadMovements();
  }, [load, loadMovements, ownerId]);
  useEffect(() => {
    const space = search.get("space");
    const item = search.get("item");
    if (space && /^(sb|staybk)_[a-f0-9]{20}$/.test(space) && item && /^[a-zA-Z0-9_]+$/.test(item) && search.get("tab") === "topup") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- prefill top-up sheet from spaces handoff
      setTopAmount((search.get("amount") ?? "").replace(/\D/g, ""));
      setTopMethod(search.get("method") === "card" ? "card" : "mobile_money");
      setSheet("topup");
    }
    const requestedGift=search.get("gift")==="1" && search.get("tab")==="topup";
    const giftTopup=search.get("amount")??"";
    if(requestedGift && /^\d{1,12}$/.test(giftTopup) && Number(giftTopup)>0) {
      // Prefill only, using the normal Wallet checkout; no automatic debit or redirect.
      setTopAmount(giftTopup);
      setTopMethod(search.get("method")==="card"?"card":"mobile_money");
      setSheet("topup");
    }
    const id = search.get("topup_return");
    if (!id) return;
    setPendingTopup(id);
    setSheet("topup");
    router.replace("/wallet");
  }, [search, router]);
  const checkTopup = useCallback(async (id: string, interactive = false) => {
    if (movementCheck.current || !online) return;
    movementCheck.current = true;
    try {
      const { topup } = await api.refreshTopup(id);
      if (interactive || topup.status !== "pending") setMovementNotice(walletMovementStatus("topup", topup.status));
      if (topup.status === "pending") return;
      setPendingTopup((active) => active === id ? null : active);
      clearWalletAttempt("topup", ownerId);
      const key = "spaceTopup:" + id;
      let dest: string | null = null;
      try { dest = sessionStorage.getItem(key); sessionStorage.removeItem(key); } catch { /* outcome still visible */ }
      if (topup.status === "successful" && dest && /^\/orders\/(sb|staybk)_[a-f0-9]{20}\/pay\?item=[a-zA-Z0-9_]+$/.test(dest)) {
        router.replace(dest);
        return;
      }
      await Promise.all([load(true), loadMovements()]);
    } catch {
      if (interactive) setMovementNotice("Status is unavailable. Check again before starting another top-up.");
    } finally { movementCheck.current = false; }
  }, [load, loadMovements, online, ownerId, router]);

  const checkCashout = useCallback(async (id: string) => {
    if (movementCheck.current || !online) return;
    movementCheck.current = true;
    try {
      const { withdrawal } = await api.refreshCustomerWithdrawal(id);
      setMovementNotice(walletMovementStatus("cashout", withdrawal.status));
      if (!isMovementPending(withdrawal.status)) clearWalletAttempt("cashout", ownerId);
      await Promise.all([load(true), loadMovements()]);
    } catch {
      setMovementNotice("Status is unavailable. Check again before requesting another withdrawal.");
    } finally { movementCheck.current = false; }
  }, [load, loadMovements, online, ownerId]);

  useEffect(() => {
    if (!pendingTopup || !online) return;
    const initial = setTimeout(() => { void checkTopup(pendingTopup); }, 0);
    const timer = setInterval(() => { void checkTopup(pendingTopup); }, 3000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [pendingTopup, online, checkTopup]);

  const deckAccounts: CustomerWalletSummary[] = useMemo(() => {
    if (wallets.length > 0) return wallets;
    if (!wallet) return [];
    return [{ id: "primary", name: "Main account", balance: wallet.balance, isPrimary: true, frozen: !!wallet.frozen }];
  }, [wallets, wallet]);

  const main = deckAccounts.find((w) => w.isPrimary) ?? deckAccounts[0];
  const from = deckAccounts.find((w) => w.id === fromId) ?? main;
  const fromToneIdx = Math.max(0, deckAccounts.findIndex((w) => w.id === from?.id));
  const amount = exprAmount(expr);
  const chip = expr.op && expr.right ? evalWhole(expr) : null;
  const available = from?.balance ?? 0;
  const frozenFrom = !!from?.frozen;
  const over = amount != null && amount > available;

  function openTab(next: Tab) {
    setWalletTab(next);
    router.replace(walletTabHref(next), { scroll: false });
  }
  useEffect(() => {
    setWalletTab(parseWalletTab(search.get("tab")));
  }, [search]);
  const openProfileTransfer = useEffectEvent((recipient: Person) => openSend(recipient));
  useEffect(() => {
    const handle = search.get("to");
    if (!handle || loading) return;
    let active = true;
    api.accountProfileByUsername(handle).then(({profile}) => {
      if (profile.id !== search.get("peer")) throw new Error("This profile has changed.");
      if (active) openProfileTransfer({handle:profile.username, recipientId: profile.id, name: "@"+profile.username, maskedPhone: ""});
    }).catch(cause => { if (active) setProfileError(errorMessage(cause)); });
    return () => { active = false; };
  }, [search, loading]);
  useEffect(() => {
    // Home's account links open the existing detail/move sheets, never a new payment flow.
    const accountId = search.get("account");
    const action = search.get("action");
    const handoff = accountId ? `${accountId}:${action ?? "details"}` : null;
    if (!handoff) { openedAccount.current = null; return; }
    if (openedAccount.current === handoff || loading) return;
    const account = wallets.find((item) => item.id === accountId);
    if (!account) return;
    openedAccount.current = handoff;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize the existing sheet with an external account URL
    setSettingsFor(account.id);
    setRename(account.name);
    setFormError(null);
    if (action === "move" && !account.isPrimary && !account.frozen) {
      setMoveFrom(wallets.find((item) => item.isPrimary)?.id ?? "primary");
      setMoveTo(account.id);
      setMoveAmount("");
      setSheet("move");
    } else setSheet("settings");
  }, [search, wallets, loading]);

  function toggleReveal(id: string) {
    setRevealed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function openAccountSettings(account: CustomerWalletSummary) {
    setSettingsFor(account.id);
    setRename(account.name);
    setConfirmDelete(false);
    setConfirmUnfreeze(false);
    setFormError(null);
    setSheet("settings");
  }

  function handleCardFreezeToggle(account: CustomerWalletSummary) {
    setSettingsFor(account.id);
    if (account.frozen) {
      setConfirmUnfreeze(true);
      setRename(account.name);
      setFormError(null);
      setSheet("settings");
    } else {
      void freeze(account.id, true);
    }
  }

  function cycleFromAccount() {
    const activePool = deckAccounts.filter((w) => !w.frozen);
    const pool = activePool.length > 0 ? activePool : deckAccounts;
    if (pool.length < 2) {
      if (deckAccounts.length > 1 || (shares?.received ?? []).some((s) => s.status === "active")) {
        setSheet("from");
      }
      return;
    }
    const curIdx = pool.findIndex((w) => w.id === (from?.id ?? fromId));
    const next = pool[(curIdx + 1) % pool.length];
    if (next) setFromId(next.id);
  }

  function openSend(p: Person, source = fromId) {
    setPerson(p);
    setFromId(source);
    setExpr(emptyExpr());
    setNote("");
    setReview(false);
    setSendError(null);
    setIdemKey(newKey());
    setPayRequest(null);
    setSheet(null);
    openTab("send");
  }

  const recent: Person[] = useMemo(() => {
    const rows: Person[] = [];
    for (const entry of wallet?.ledger ?? []) {
      if (entry.type === "transfer_out" && entry.counterparty_id && entry.counterparty_name && !rows.some((r) => r.recipientId === entry.counterparty_id)) {
        rows.push({ recipientId: entry.counterparty_id, name: entry.counterparty_name, maskedPhone: entry.masked_phone ?? "" });
      }
    }
    return rows;
  }, [wallet]);

  const allPeople = useMemo(() => {
    const saved = contacts.map((c) => ({ ...c, kind: "saved" as const, label: c.nickname || c.name }));
    const rec = recent.map((c) => ({ ...c, id: c.recipientId, kind: "recent" as const, label: c.name, nickname: null }));
    const sharedPeople = [
      ...(shares?.granted ?? []).filter((g) => g.status === "active" || g.status === "pending").map((g) => ({ recipientId: g.grantee_id, name: g.grantee_name, maskedPhone: g.masked_phone ?? "", id: g.id, kind: "shared" as const, label: g.grantee_name, nickname: null })),
      ...(shares?.received ?? []).filter((g) => g.status === "active").map((g) => ({ recipientId: g.owner_id, name: g.owner_name, maskedPhone: g.masked_phone ?? "", id: g.id, kind: "shared" as const, label: g.owner_name, nickname: null })),
    ];
    const all = [...saved, ...rec, ...sharedPeople];
    return all.filter((p, i) => all.findIndex((o) => o.recipientId === p.recipientId) === i);
  }, [contacts, recent, shares]);

  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allPeople.filter((p) => {
      if (filter === "saved" && p.kind !== "saved") return false;
      if (filter === "recent" && p.kind !== "recent") return false;
      if (filter === "shared" && p.kind !== "shared") return false;
      if (filter === "mine") return false;
      return !q || p.label.toLowerCase().includes(q) || p.maskedPhone.includes(q);
    });
  }, [allPeople, filter, query]);

  async function submitSend() {
    if (!person || amount == null || busy || frozenFrom || over || savedCopy.personal) return;
    setBusy(true);
    setResult({ kind: "processing", title: t("wallet_processing"), amount });
    setSheet(null);
    const key = idemKey || newKey();
    try {
      if (person.handle && !payRequest) {
        const current = await api.accountProfileByUsername(person.handle);
        if (current.profile.id !== person.recipientId) throw new Error("This profile has changed.");
      }
      const body = { recipientId: person.recipientId, amount, note: note.trim() || undefined, fromWalletId: fromId, idempotencyKey: key };
      const res = payRequest ? await api.payWalletRequest(payRequest.id, { fromWalletId: fromId, idempotencyKey: key }) : await api.transferWallet(body);
      setResult({ kind: "success", title: t("wallet_sent_to", { name: res.recipientName ?? person.name }), amount, account: accountLabel(from?.name ?? "", !!from?.isPrimary, t), detail: res.balance != null ? whole(res.balance) : undefined });
      await load(true);
    } catch (err) {
      setResult({ kind: "failed", title: t("wallet_failed"), detail: explain(err, t) });
    } finally {
      setBusy(false);
    }
  }

  async function freeze(id: string, on: boolean) {
    setFormError(null);
    if (!on && !confirmUnfreeze) { setConfirmUnfreeze(true); return; }
    try {
      await api.setWalletFrozen(id, on, on ? undefined : true);
      setConfirmUnfreeze(false);
      await load(true);
    } catch (err) { setFormError(explain(err, t)); }
  }

  const ledger = (wallet?.ledger ?? []).filter((e) => {
    if (txKind === "out" && e.amount >= 0) return false;
    if (txKind === "in" && e.amount < 0) return false;
    const q = txQuery.trim().toLowerCase();
    if (!q) return true;
    return `${e.counterparty_name ?? ""} ${e.merchant_name ?? ""} ${e.note ?? ""} ${e.type}`.toLowerCase().includes(q);
  });

  const sending = (tab === "send" || sheet === "send") && !result;
  const sendReady = !!person && amount != null && !frozenFrom && !over;
  useRegisterNavPrimaryAction(
    result?.kind === "success"
      ? { label: t("wallet_done"), onClick: () => { setResult(null); setReview(false); openTab("central"); } }
      : sending && review && amount != null
        ? { label: t("wallet_swipe_send", { amount: whole(amount) }), confirmation: true, busy, disabled: busy || savedCopy.personal, detail: `UGX ${whole(amount)}`, onClick: submitSend }
        : sending && !review
          ? { label: t("wallet_continue"), detail: amount ? `UGX ${whole(amount)}` : undefined, disabled: !sendReady || savedCopy.personal, onClick: () => { setIdemKey(newKey()); setReview(true); } }
          : null,
  );
  useRegisterNavBack(!!result || (sending && review), () => {
    if (result) {
      const failed = result.kind === "failed";
      setResult(null);
      if (failed) setReview(true);
      else openTab("central");
      return;
    }
    setReview(false);
  }, 2);

  if (loading) return <div className="wallet-root w-canvas p-6 text-sm opacity-70" aria-busy="true">{t("wallet_loading")}</div>;
  if (loadError || !wallet) {
    return (
      <div className="wallet-root w-canvas space-y-4 px-6 py-16 text-center">
        <p className="text-lg font-extrabold">{t("wallet_load_error")}</p>
        {loadError && <p className="text-sm text-ink-500">{loadError}</p>}
        <button type="button" onClick={() => { setLoading(true); void load(true); }} className="w-pill w-pill-send mx-auto px-6">{t("wallet_retry")}</button>
      </div>
    );
  }

  if (wallet.personalWalletActive === false) {
    return (
      <div className="wallet-root w-canvas space-y-4 px-5 py-6">
        <header className="mx-auto max-w-xl">
          <h1 className="page-title">{t("wallet_personal_activate_title")}</h1>
        </header>
        <section className="w-card w-lift mx-auto max-w-xl space-y-4 p-5">
          <p className="text-sm leading-6 text-ink-500">{t("wallet_personal_activate_note")}</p>
          {activationError && <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger-ink">{activationError}</p>}
          <button type="button" disabled={activationBusy} onClick={() => void activatePersonalWallet()} className="w-pill w-pill-send min-h-12 w-full disabled:opacity-50">
            {activationBusy ? t("wallet_personal_activating") : t("wallet_personal_activate_button")}
          </button>
        </section>
        <ProviderWorkWalletPanel wallets={providerWallets} personalWalletActive={false} onTransferred={() => undefined} />
      </div>
    );
  }

  const selected = deckAccounts.find((w) => w.id === settingsFor) ?? main;
  const cardAvailable = !!payOptions?.card.available;
  const cardDirect = cardAvailable && !!payOptions?.card.direct;

  return (
    <div className="wallet-root w-canvas relative pb-4">
      {profileError && <p role="alert" className="p-4">{profileError}</p>}
      {tab === "central" && (
        <div className="w-pop pt-3">
          {/* Compact Total Balance Bar + Stacked 3D Account Deck */}
          <div className="px-4">
            <div className="flex items-center justify-between px-1">
              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-500">{t("wallet_total_balance")}</span>
                <span className="text-lg font-extrabold tabular-nums">UGX {whole(total)}</span>
              </div>
              <button
                type="button"
                onClick={() => openTab("accounts")}
                className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1.5 text-[11px] font-bold text-ink transition hover:opacity-80"
              >
                {t("wallet_accounts")}
                <ChevronRight size={13} />
              </button>
            </div>
            <WalletDeck
              accounts={deckAccounts}
              revealed={revealed}
              t={t}
              onToggleFreeze={handleCardFreezeToggle}
              onToggleReveal={toggleReveal}
              onOpenSettings={openAccountSettings}
            />
          </div>

          {/* 2x2 Quick Action Tiles */}
          <div className="w-tilegrid mx-4 mt-4">
            <button type="button" className="w-tile" onClick={() => { setReview(false); setSendError(null); openTab("send"); }}>
              <span className="w-tile-icon"><Send size={18} /></span>
              <span className="w-tile-label">{t("send")}</span>
            </button>
            <button type="button" className="w-tile" onClick={() => { setTopError(null); openTab("topup"); }}>
              <span className="w-tile-icon"><Plus size={19} /></span>
              <span className="w-tile-label">{t("wallet_top_up")}</span>
            </button>
            {features?.requests !== false && (
              <button type="button" className="w-tile" onClick={() => { setRequestAmount(""); setFormError(null); setSheet("request"); }}>
                <span className="w-tile-icon"><ArrowDownToLine size={18} /></span>
                <span className="w-tile-label">{t("wallet_request")}</span>
              </button>
            )}
            <button type="button" className="w-tile" onClick={() => router.push("/give")}>
              <span className="w-tile-icon"><HandHeart size={18} /></span>
              <span className="w-tile-label">{t("wallet_give_tab")}</span>
            </button>
          </div>

          {/* Provider Work Wallets */}
          <ProviderWorkWalletPanel
            wallets={providerWallets}
            personalWalletActive
            onTransferred={() => { void load(true); }}
          />

          {/* Rewards Strip */}
          <button
            type="button"
            className="w-card w-lift mx-4 mt-4 flex w-[calc(100%-2rem)] items-center gap-3 px-4 py-3.5 text-left"
            onClick={() => setSheet("rewards")}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/20 text-gold">
              <Gift size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-bold">
              {t("wallet_rewards")}{" "}
              <span className="font-medium text-ink-500">
                · UGX {whole(wallet.credit ?? 0)}{incoming ? ` · ${incoming}` : ""}
              </span>
            </span>
            <ChevronRight size={18} className="text-ink-500" />
          </button>

          {/* Recent Activity Preview */}
          <div className="mx-4 mt-5 flex items-center justify-between">
            <h2 className="w-section-title !m-0">{t("wallet_transactions")}</h2>
            <button type="button" onClick={() => openTab("transactions")} className="text-xs font-bold text-gold">
              {t("wallet_all")}
            </button>
          </div>
          <section className="w-card w-lift mx-4 mt-2.5 w-[calc(100%-2rem)] px-4 py-1">
            <TxList rows={ledger.slice(0, 4)} t={t} />
          </section>
        </div>
      )}

      {tab === "accounts" && (
        <div className="w-pop">
          <section className="w-mast">
            <div className="w-hero-row">
              <h1 className="page-title">{t("wallet_accounts")}</h1>
              {wallets.length < maxWallets && (
                <button type="button" className="w-new" onClick={() => { setNewName(""); setFormError(null); setSheet("new"); }}>
                  <Plus size={15} />
                  {t("wallet_new_account")}
                </button>
              )}
            </div>
          </section>
          <div className="space-y-3 px-4 pt-1">
            {deckAccounts.map((w, i) => (
              <article
                key={w.id}
                className={`w-acard cursor-pointer ${tone(i)} ${w.frozen ? "w-frozen" : ""}`}
                onClick={() => openAccountSettings(w)}
              >
                <WalletAccountCardBody
                  account={w}
                  balanceHidden={!revealed[w.id]}
                  t={t}
                  onToggleFreeze={handleCardFreezeToggle}
                  onToggleReveal={toggleReveal}
                  onOpenSettings={openAccountSettings}
                />
              </article>
            ))}
            <SharedBlock
              shares={shares}
              t={t}
              onAccept={async (id, action) => {
                if (action === "accept") await api.acceptWalletShare(id);
                else if (action === "decline") await api.declineWalletShare(id);
                else await api.revokeWalletShare(id);
                await load(true);
              }}
            />
          </div>
        </div>
      )}

      {tab === "recipients" && (
        <div className="w-pop">
          <section className="w-mast">
            <div className="w-hero-row">
              <h1 className="page-title">{t("wallet_recipients")}</h1>
              <button
                type="button"
                className="w-new"
                onClick={() => { setContactQ(""); setNickname(""); setLooked(null); setPickedContact(null); setManualContact(true); setFormError(null); setSheet("contact"); }}
              >
                <Plus size={15} />
                {t("wallet_add_contact")}
              </button>
            </div>
          </section>
          <div className="mx-4 mb-3">
            <label className="field-box flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3.5">
              <Search size={16} className="shrink-0 text-ink-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("wallet_search_contacts")}
                aria-label={t("wallet_search_contacts")}
                className="h-11 w-full outline-none"
              />
            </label>
          </div>
          <section className="w-card w-lift mx-4 w-[calc(100%-2rem)] px-3 py-1">
            {filter === "mine" ? deckAccounts.map((w) => (
              <button
                key={w.id}
                type="button"
                className="flex min-h-14 w-full items-center gap-3 border-b border-[var(--border-faint)] px-1 text-left last:border-0"
                onClick={() => { setMoveFrom(w.id); setMoveTo(deckAccounts.find((o) => o.id !== w.id)?.id ?? ""); setSheet("move"); }}
              >
                <span className="font-bold">{accountLabel(w.name, w.isPrimary, t)}</span>
                <span className="ml-auto text-sm font-extrabold tabular-nums">UGX {whole(w.balance)}</span>
              </button>
            )) : people.map((p) => (
              <button
                key={`${p.kind}-${p.recipientId}`}
                type="button"
                className="flex min-h-14 w-full items-center gap-3 border-b border-[var(--border-faint)] px-1 text-left last:border-0"
                onClick={() => openSend(p)}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold">
                  {initials(p.label)}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{p.label}</b>
                  <span className="block truncate text-xs text-ink-500">{p.maskedPhone}</span>
                </span>
                <ChevronRight size={18} className="ml-auto shrink-0 text-ink-500" />
              </button>
            ))}
            {people.length === 0 && filter !== "mine" && <p className="px-1 py-6 text-sm text-ink-500">{t("wallet_no_contacts")}</p>}
          </section>
          <button
            type="button"
            className="w-cta mx-4 mt-4 w-[calc(100%-2rem)]"
            onClick={() => { setContactQ(""); setNickname(""); setLooked(null); setPickedContact(null); setManualContact(true); setFormError(null); setSheet("contact"); }}
          >
            <UserRoundPlus size={18} />
            {t("wallet_add_contact")}
          </button>
        </div>
      )}

      {tab === "transactions" && (
        <div className="w-pop">
          <section className="w-mast">
            <h1 className="page-title">{t("wallet_transactions")}</h1>
          </section>
          <div className="mx-4 mb-2">
            <div className="filter-bar" role="tablist">
              {(["all", "in", "out"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={txKind === k}
                  data-active={txKind === k}
                  onClick={() => setTxKind(k)}
                >
                  {t(k === "all" ? "wallet_all" : k === "in" ? "wallet_in" : "wallet_out")}
                </button>
              ))}
            </div>
          </div>
          <GroupedTxList rows={ledger} t={t} />
        </div>
      )}

      {sheet === "more" && (
        <SheetFrame title={t("wallet_more")} onClose={() => setSheet(null)}>
          {features?.requests !== false && (
            <RowButton label={t("wallet_request")} hint={incoming ? String(incoming) : undefined} onClick={() => { setRequestAmount(""); setFormError(null); setSheet("request"); }} />
          )}
          {cashInfo?.enabled && <RowButton label={t("wallet_cash_out")} onClick={() => { setFormError(null); setSheet("cashout"); }} />}
          <RowButton label={t("wallet_move")} onClick={() => { setMoveFrom(fromId); setMoveTo(deckAccounts.find((w) => w.id !== fromId)?.id ?? ""); setSheet("move"); }} />
        </SheetFrame>
      )}

      {(sheet === "send" || tab === "send") && (
        <div className="w-pop">
          <section className="w-mast">
            <h1 className="page-title">{person && review ? t("wallet_review_title") : t("send")}</h1>
          </section>
          <SendSteps stage={person && review ? "review" : "pay"} />
          <div className="px-4">
            {!(person && review && amount != null) && (
              <div className="space-y-3">
                {/* Connected From -> To Transfer Route Card */}
                <div className="w-route-card">
                  {/* FROM ACCOUNT (takes active account card colour tone; tap to cycle/switch) */}
                  <button
                    type="button"
                    onClick={cycleFromAccount}
                    className={`w-route-row w-route-from ${routeFromTone(fromToneIdx)}`}
                  >
                    <span
                      className="relative z-[2] flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                      style={{ background: "var(--from-icon-bg)", color: "var(--from-icon-fg)" }}
                    >
                      <Wallet size={17} />
                    </span>
                    <span className="relative z-[2] min-w-0 flex-1">
                      <span
                        className="block text-[10px] font-extrabold uppercase tracking-wider"
                        style={{ color: "var(--from-kicker)" }}
                      >
                        {t("wallet_from_account")}{deckAccounts.length > 1 ? " · Tap to switch" : ""}
                      </span>
                      <span className="block truncate text-sm font-extrabold">
                        {accountLabel(from?.name ?? "", !!from?.isPrimary, t)}
                      </span>
                    </span>
                    <span className="relative z-[2] flex shrink-0 items-center gap-1.5">
                      <span
                        className="rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular-nums"
                        style={{ background: "var(--from-pill-bg)" }}
                      >
                        UGX {whole(available)}
                      </span>
                      {deckAccounts.length > 1 && (
                        <ChevronsUpDown size={15} style={{ color: "var(--from-kicker)" }} />
                      )}
                    </span>
                  </button>

                  {/* Seam + Floating Gold Connector Arrow */}
                  <div className="w-route-seam" aria-hidden="true">
                    <span className="w-route-arrow">
                      <ArrowDown size={13} strokeWidth={2.8} />
                    </span>
                  </div>

                  {/* TO RECIPIENT (opens Recipient & Phone Address Book Sheet) */}
                  <button
                    type="button"
                    onClick={() => { setFormError(null); setSheet("recipient"); }}
                    className="w-route-row w-route-to"
                  >
                    {person ? (
                      <span className="relative z-[2] flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold shadow-sm">
                        {initials(person.name)}
                      </span>
                    ) : (
                      <span className="relative z-[2] flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/20 text-ink">
                        <UserRoundPlus size={17} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider text-ink-500">
                        {t("wallet_to")} · Tap to pick contact
                      </span>
                      <span className="block truncate text-sm font-bold">
                        {person ? person.name : t("wallet_choose_contacts")}
                      </span>
                      <span className="block truncate text-[11px] text-ink-500">
                        {person ? (person.maskedPhone || t("wallet_registered")) : t("wallet_choose_phone")}
                      </span>
                    </span>
                    <ChevronDown size={16} className="shrink-0 text-ink-500" />
                  </button>
                </div>

                {frozenFrom && (
                  <p className="rounded-2xl bg-ink-500/10 px-3 py-2 text-sm font-semibold">
                    {t("wallet_frozen_banner", { name: accountLabel(from?.name ?? "", !!from?.isPrimary, t) })}
                  </p>
                )}

                {/* Amount Box + Live Calculator Evaluation Chip */}
                <div className="w-amount-box">
                  <div className="flex items-baseline gap-2">
                    <span className="w-cur">UGX</span>
                    <span className={`w-amt ${expr.left ? "" : "is-empty"}`}>
                      {expr.op
                        ? `${whole(Number(expr.left || 0))} ${expr.op === "-" ? "−" : expr.op} ${expr.right ? whole(Number(expr.right)) : ""}`
                        : expr.left
                          ? whole(Number(expr.left))
                          : "0"}
                    </span>
                  </div>
                  {chip != null && (
                    <button type="button" className="w-chip" onClick={() => setExpr(commitExpr(expr))}>
                      = UGX {whole(chip)}
                    </button>
                  )}
                </div>

                {/* Quick Amount Chips */}
                <div className="flex flex-wrap items-center gap-2">
                  {[10_000, 25_000, 50_000, 100_000].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`w-amtchip ${!expr.op && Number(expr.left || 0) === n ? "on" : ""}`}
                      onClick={() => setExpr({ left: String(n), op: null, right: "" })}
                    >
                      {whole(n)}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="text-xs font-semibold text-ink-500 hover:text-ink"
                  onClick={() => setExpr({ left: String(Math.max(0, Math.floor(available))), op: null, right: "" })}
                >
                  {t("wallet_available", { amount: whole(available) })} · {t("wallet_use_max")}
                </button>

                {over && (
                  <div className="rounded-2xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger-ink">
                    {t("wallet_over")}{" "}
                    <button type="button" className="underline" onClick={() => setExpr({ left: String(Math.floor(available)), op: null, right: "" })}>
                      {t("wallet_use_max")}
                    </button>{" "}
                    <button type="button" className="underline" onClick={() => { setSheet(null); openTab("topup"); }}>
                      {t("wallet_top_up")}
                    </button>
                  </div>
                )}
                {sendError && <p className="text-sm text-danger-ink" role="alert">{sendError}</p>}

                {/* Single-solid-colour Note Input */}
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={140}
                  placeholder={t("wallet_note")}
                  aria-label={t("wallet_note")}
                  className="w-input"
                />

                {/* Calculator Operator Row (+ - * /) */}
                <div className="grid grid-cols-4 gap-2">
                  {(["+", "−", "×", "÷"] as const).map((op) => {
                    const next = (op === "−" ? "-" : op) as Op;
                    return (
                      <button key={op} type="button" className={`w-op ${expr.op === next ? "on" : ""}`} onClick={() => setExpr(pressOp(expr, next))}>
                        {op}
                      </button>
                    );
                  })}
                </div>

                {/* Calculator Numeric Keypad */}
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`w-key ${pressed === k ? "is-pressed" : ""}`}
                      onPointerDown={() => setPressed(k)}
                      onPointerUp={() => setPressed(null)}
                      onClick={() => setExpr(k === "⌫" ? backspace(expr) : pressDigit(expr, k))}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {person && review && amount != null && (
              <div className="w-card w-lift px-5 py-6 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold text-lg font-extrabold text-ink-gold">
                  {initials(person.name)}
                </span>
                <p className="mt-3 flex items-baseline justify-center gap-2">
                  <span className="w-cur">UGX</span>
                  <span className="w-amt" style={{ fontSize: 36 }}>{whole(amount)}</span>
                </p>
                <p className="mt-1 text-sm text-ink-500">to {person.name}</p>
                <div className="mt-5 space-y-1 text-left">
                  <ReviewRow
                    label={t("wallet_from_account")}
                    value={accountLabel(from?.name ?? "", !!from?.isPrimary, t)}
                    onEdit={() => { setReview(false); setSheet("from"); }}
                    edit={t("wallet_edit")}
                  />
                  <ReviewRow label={t("wallet_fee")} value="UGX 0" />
                  <ReviewRow label={t("wallet_balance_after")} value={`UGX ${whole(Math.max(0, available - amount))}`} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {sheet === "recipient" && (
        <RecipientSheet
          t={t}
          people={allPeople}
          onSelect={(p) => {
            setPerson(p);
            if (!idemKey) setIdemKey(newKey());
            setPayRequest(null);
            setSheet(null);
          }}
          onAddContact={() => {
            setContactQ("");
            setNickname("");
            setLooked(null);
            setPickedContact(null);
            setManualContact(true);
            setFormError(null);
            setSheet("contact");
          }}
          onClose={() => setSheet(null)}
        />
      )}

      {sheet === "from" && (
        <SheetFrame title={t("wallet_choose_account")} onClose={() => setSheet(null)}>
          {deckAccounts.map((w) => {
            const disabled = !!w.frozen;
            return (
              <button
                key={w.id}
                type="button"
                disabled={disabled}
                className="flex min-h-14 w-full items-center justify-between border-b border-[var(--border-faint)] text-left disabled:opacity-40"
                onClick={() => { setFromId(w.id); setSheet(null); }}
              >
                <span className="font-bold">{accountLabel(w.name, w.isPrimary, t)}{w.frozen ? ` · ${t("wallet_frozen")}` : ""}</span>
                <span className="font-extrabold tabular-nums">UGX {whole(w.balance)}</span>
              </button>
            );
          })}
          {(shares?.received ?? []).filter((s) => s.status === "active").map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={!features?.sendFromShared || !s.wallet_id}
              className="flex min-h-14 w-full items-center justify-between text-left disabled:opacity-40"
              onClick={() => { if (s.wallet_id) setFromId(s.wallet_id); setSheet(null); }}
            >
              <span className="font-bold">{s.wallet_name} · {s.owner_name}</span>
              <span className="text-sm text-ink-500">{t("wallet_shared_balance_hidden")}</span>
            </button>
          ))}
        </SheetFrame>
      )}

      {sheet === "request" && (
        <SheetFrame title={t("wallet_request")} onClose={() => setSheet(null)}>
          <RequestForm
            t={t}
            wallets={deckAccounts}
            intoId={intoId}
            setIntoId={setIntoId}
            amount={requestAmount}
            setAmount={setRequestAmount}
            error={formError}
            busy={busy}
            requests={requests}
            onCreate={async (payer) => {
              setBusy(true); setFormError(null);
              try {
                await api.createWalletRequest({ recipientId: payer.recipientId, payer: payer.recipientId ? undefined : contactQ, amount: Number(requestAmount), intoWalletId: intoId, note: note || undefined });
                setSheet(null); await load(true);
              } catch (err) { setFormError(explain(err, t)); } finally { setBusy(false); }
            }}
            onPay={(r) => {
              setPayRequest(r);
              setPerson({ recipientId: r.recipientId, name: r.personName, maskedPhone: r.maskedPhone });
              setExpr({ left: String(r.amount), op: null, right: "" });
              setReview(true);
              setIdemKey(newKey());
              setSheet(null);
              openTab("send");
            }}
            onAct={async (id, act) => {
              if (act === "decline") await api.declineWalletRequest(id);
              else if (act === "later") await api.laterWalletRequest(id);
              else await api.cancelWalletRequest(id);
              await load(true);
            }}
          />
        </SheetFrame>
      )}

      {(sheet === "topup" || tab === "topup") && (
        <SheetFrame title={t("wallet_top_up")} onClose={() => { setSheet(null); if (tab === "topup") openTab("central"); }}>
          <p className="mb-3 text-xs text-ink-500">{t("wallet_topup_main")}</p>
          {topError && <p className="mb-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger-ink" role="alert">{topError}</p>}
          {movementNotice && <p className="mb-3 text-sm text-ink-500" role="status">{movementNotice}</p>}
          <WalletMovementHistory topups={topups} topupCheck={(id) => void checkTopup(id, true)} busy={!online || busy} />
          {pendingTopup || (topups.some((row) => row.status === "pending") && !cardStep) ? (
            <div className="space-y-2">
              <p className="text-sm text-ink-500">{t("wallet_confirming_topup")}</p>
              {pendingTopup && <button type="button" className="w-cta w-full" disabled={!online} onClick={() => void checkTopup(pendingTopup, true)}>Check status</button>}
            </div>
          ) : cardStep ? (
            <CardPaymentSteps
              paymentId={cardStep.topupId}
              card={cardStep.card}
              initial={cardStep.action}
              onCancel={() => { setPendingTopup(cardStep.topupId); setCardStep(null); setCardForm(emptyCard); void loadMovements(); }}
              onPending={() => { setPendingTopup(cardStep.topupId); setCardStep(null); setTopAmount(""); }}
            />
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const parsed = Number(topAmount);
                if (!Number.isSafeInteger(parsed) || parsed <= 0) { setTopError("Enter a top-up amount."); return; }
                setBusy(true); setTopError(null); setMovementNotice(null);
                try {
                  const useCard = topMethod === "card" && cardAvailable;
                  const input = cardFromForm(cardForm);
                  const attemptKey = walletAttemptKey("topup", ownerId);
                  const res = await api.topUpWallet(useCard ? { amount: parsed, method: "card", attemptKey, ...(cardDirect && input ? { card: input } : {}) } : { amount: parsed, msisdn: msisdn || undefined, attemptKey });
                  if (res.status !== "pending") {
                    clearWalletAttempt("topup", ownerId);
                    setMovementNotice(walletMovementStatus("topup", res.status));
                    await Promise.all([load(true), loadMovements()]);
                    return;
                  }
                  const space = search.get("space");
                  const item = search.get("item");
                  if (space && /^(sb|staybk)_[a-f0-9]{20}$/.test(space) && item && /^[a-zA-Z0-9_]+$/.test(item)) {
                    sessionStorage.setItem("spaceTopup:" + res.topupId, "/orders/" + space + "/pay?item=" + item);
                  }
                  if (res.redirectUrl) { window.location.href = res.redirectUrl; return; }
                  if (useCard && cardDirect && input && res.nextAction) { setCardStep({ topupId: res.topupId, card: input, action: res.nextAction }); return; }
                  setPendingTopup(res.topupId); setTopAmount(""); setCardForm(emptyCard);
                  if (res.recoveryPending || res.replay) setMovementNotice("We’re checking the original top-up. Don’t start another payment.");
                  await loadMovements();
                } catch (err) { setTopError(explain(err, t)); } finally { setBusy(false); }
              }}
            >
              {!online && <p className="rounded-xl bg-gold/10 px-3 py-2 text-xs font-semibold text-ink-500">{t("wallet_offline_topup")}</p>}
              {cardAvailable && (
                <div className="grid grid-cols-2 gap-1 rounded-full bg-[rgb(var(--surface-muted))] p-1">
                  <button
                    type="button"
                    className={`h-10 rounded-full text-xs font-extrabold transition ${topMethod === "mobile_money" ? "bg-ink text-cream" : "text-ink-500"}`}
                    onClick={() => setTopMethod("mobile_money")}
                  >
                    Mobile money
                  </button>
                  <button
                    type="button"
                    className={`h-10 rounded-full text-xs font-extrabold transition ${topMethod === "card" ? "bg-ink text-cream" : "text-ink-500"}`}
                    onClick={() => setTopMethod("card")}
                  >
                    Card
                  </button>
                </div>
              )}
              <input
                inputMode="numeric"
                aria-label={t("wallet_top_up")}
                value={topAmount}
                onChange={(e) => setTopAmount(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="Amount in UGX"
                className="w-input"
              />
              <div className="flex flex-wrap gap-2">
                {[10_000, 25_000, 50_000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTopAmount(String(preset))}
                    className="h-8 rounded-full bg-gold/15 px-3 text-xs font-bold text-ink"
                  >
                    {whole(preset)}
                  </button>
                ))}
              </div>
              {topMethod === "card" && cardDirect && <CardFields value={cardForm} onChange={setCardForm} />}
              {topMethod === "card" && cardAvailable && !cardDirect && <CardHostedNote />}
              {topMethod === "mobile_money" && (
                <input
                  aria-label="Mobile money number"
                  value={msisdn}
                  onChange={(e) => setMsisdn(e.target.value)}
                  placeholder="Mobile money number (07…)"
                  className="w-input"
                />
              )}
              <button className="w-cta w-full" disabled={busy}>{busy ? t("wallet_starting") : t("wallet_top_up")}</button>
            </form>
          )}
        </SheetFrame>
      )}

      {sheet === "cashout" && cashInfo && (
        <SheetFrame title={t("wallet_cash_out")} onClose={() => setSheet(null)}>
          {wallet.frozen && <p className="mb-2 rounded-xl bg-ink-500/10 px-3 py-2 text-sm font-semibold">{t("wallet_frozen_banner", { name: t("wallet_main_account") })}</p>}
          <p className="mb-3 text-sm text-ink-500">Available to withdraw: UGX {whole(cashInfo.allowed)}{cashInfo.locked ? ` · Locked cash: UGX ${whole(cashInfo.locked)}` : ""}. Bonus credit cannot be withdrawn.</p>
          {movementNotice && <p className="mb-3 text-sm text-ink-500" role="status">{movementNotice}</p>}
          <WalletMovementHistory withdrawals={cashInfo.withdrawals} cashoutCheck={(id) => void checkCashout(id)} busy={!online || busy} />
          {Number(cashAmount) > 0 && <p className="mb-2 text-xs text-ink-500">Peebee fee: UGX 0 · Expected payout: UGX {whole(Number(cashAmount))}</p>}
          <input inputMode="numeric" aria-label={t("wallet_cash_out")} value={cashAmount} onChange={(e) => setCashAmount(e.target.value.replace(/[^\d]/g, ""))} placeholder="Amount in UGX" className="w-input mb-2.5" />
          <input aria-label="Mobile money number" value={cashPhone} onChange={(e) => setCashPhone(e.target.value)} className="w-input mb-3" placeholder="07…" />
          {formError && <p className="mb-2 text-sm text-danger-ink" role="alert">{formError}</p>}
          <button
            type="button"
            className="w-cta w-full"
            disabled={busy || !online || !!wallet.frozen || !Number(cashAmount) || cashPhone.trim().length < 6 || cashInfo.withdrawals.some((row) => isMovementPending(row.status))}
            onClick={async () => {
              setBusy(true); setFormError(null); setMovementNotice(null);
              try {
                const res = await api.withdrawCustomerWallet({ amount: Number(cashAmount), msisdn: cashPhone.trim(), attemptKey: walletAttemptKey("cashout", ownerId) });
                setMovementNotice(walletMovementStatus("cashout", res.status));
                if (!isMovementPending(res.status)) clearWalletAttempt("cashout", ownerId);
                setCashAmount(""); setCashPhone("");
                await Promise.all([load(true), loadMovements()]);
              }
              catch (err) { setFormError(explain(err, t)); }
              finally { setBusy(false); }
            }}
          >
            {t("wallet_cash_out")}
          </button>
        </SheetFrame>
      )}

      {sheet === "move" && (
        <SheetFrame title={t("wallet_move")} onClose={() => { moveKeyRef.current = null; setSheet(null); }}>
          <label className="mb-2.5 block text-xs font-bold text-ink-500">
            {t("wallet_from")}
            <Select sizing="stretch" className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] px-3" value={moveFrom} onValueChange={(v) => { moveKeyRef.current = null; setMoveFrom(v); }}>
              {deckAccounts.map((w) => <option key={w.id} value={w.id} disabled={!!w.frozen}>{accountLabel(w.name, w.isPrimary, t)}</option>)}
            </Select>
          </label>
          <label className="mb-2.5 block text-xs font-bold text-ink-500">
            {t("wallet_to")}
            <Select sizing="stretch" className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] px-3" value={moveTo} onValueChange={(v) => { moveKeyRef.current = null; setMoveTo(v); }}>
              {deckAccounts.filter((w) => w.id !== moveFrom).map((w) => <option key={w.id} value={w.id}>{accountLabel(w.name, w.isPrimary, t)}</option>)}
            </Select>
          </label>
          <input inputMode="numeric" aria-label={t("wallet_move")} value={moveAmount} onChange={(e) => { moveKeyRef.current = null; setMoveAmount(e.target.value.replace(/[^\d]/g, "")); }} placeholder="Amount in UGX" className="w-input mb-3" />
          {formError && <p className="mb-2 text-sm text-danger-ink" role="alert">{formError}</p>}
          <button
            type="button"
            className="w-cta w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true); setFormError(null);
              const key = (moveKeyRef.current ??= newKey());
              try {
                await api.transferBetweenWallets({ fromWalletId: moveFrom, toWalletId: moveTo, amount: Number(moveAmount), idempotencyKey: key });
                moveKeyRef.current = null;
                setSheet(null);
                await load(true);
              }
              catch (err) { setFormError(explain(err, t)); }
              finally { setBusy(false); }
            }}
          >
            {t("wallet_move")}
          </button>
        </SheetFrame>
      )}

      {sheet === "rewards" && <SheetFrame title={t("wallet_rewards")} onClose={() => setSheet(null)}><CreditSection hideCashout /></SheetFrame>}

      {sheet === "tx" && (
        <SheetFrame title={t("wallet_transactions")} onClose={() => setSheet(null)}>
          <div className="filter-bar mb-3" role="tablist">
            {(["all", "out", "in"] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={txKind === k} data-active={txKind === k} onClick={() => setTxKind(k)}>
                {k === "all" ? t("wallet_all") : k === "out" ? t("wallet_out") : t("wallet_in")}
              </button>
            ))}
          </div>
          <label className="field-box mb-3 flex items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3">
            <Search size={16} className="text-ink-500" />
            <input value={txQuery} onChange={(e) => setTxQuery(e.target.value)} aria-label={t("wallet_search")} placeholder={t("wallet_search")} className="h-11 w-full outline-none" />
          </label>
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="flex items-center justify-center"><p className="font-bold text-ink-500">{t("wallet_week")}</p></div>
            <div className="rounded-xl bg-danger/10 py-2"><p className="text-ink-500">{t("wallet_out")}</p><p className="font-extrabold text-danger">{whole(spending?.totalOut ?? 0)}</p></div>
            <div className="rounded-xl bg-green/10 py-2"><p className="text-ink-500">{t("wallet_in")}</p><p className="font-extrabold text-green">{whole(spending?.totalIn ?? 0)}</p></div>
          </div>
          {movementNotice && <p className="mb-3 text-sm text-ink-500" role="status">{movementNotice}</p>}
          <WalletMovementHistory topups={topups} withdrawals={cashInfo?.withdrawals} topupCheck={(id) => void checkTopup(id, true)} cashoutCheck={(id) => void checkCashout(id)} busy={!online || busy} />
          <TxList rows={ledger} t={t} />
        </SheetFrame>
      )}

      {sheet === "settings" && selected && (
        <SheetFrame title={t("wallet_account_settings")} onClose={() => setSheet(null)}>
          <input
            value={rename}
            onChange={(e) => setRename(e.target.value)}
            aria-label={t("wallet_account_settings")}
            maxLength={40}
            className="w-input mb-2.5"
          />
          <button type="button" className="mb-4 text-sm font-bold text-gold" onClick={async () => { await api.renameWallet(selected.id, rename.trim()); await load(true); }}>
            {t("wallet_save")}
          </button>
          {selected.isPrimary && <p className="mb-3 text-xs text-ink-500">UGX {whole(wallet.balance)} / {whole(wallet.cap)}</p>}
          <p className="mb-2 text-sm font-bold">{selected.frozen ? t("wallet_frozen") : t("wallet_active")}</p>
          {confirmUnfreeze && <p className="mb-2 text-sm text-ink-500">{t("wallet_unfreeze_confirm")}</p>}
          <button
            type="button"
            className="mb-4 w-full rounded-full bg-[rgb(var(--surface-muted))] py-3 text-sm font-bold"
            onClick={() => void freeze(selected.id, !selected.frozen)}
          >
            {selected.frozen ? t("wallet_unfreeze") : t("wallet_freeze")}
          </button>
          <input
            value={shareTo}
            onChange={(e) => setShareTo(e.target.value)}
            placeholder={t("wallet_contact_phone")}
            aria-label={t("wallet_share_yours")}
            className="w-input mb-2"
          />
          <button
            type="button"
            className="mb-4 text-sm font-bold text-gold"
            onClick={async () => {
              setFormError(null);
              try { await api.shareWallet({ recipient: shareTo.trim(), walletId: selected.id }); setShareTo(""); await load(true); }
              catch (err) { setFormError(explain(err, t)); }
            }}
          >
            {t("wallet_send_invite")}
          </button>
          {(shares?.granted ?? []).filter((g) => (g.wallet_id ?? "primary") === (selected.isPrimary ? null : selected.id) || (selected.isPrimary && !g.wallet_id)).map((g) => (
            <div key={g.id} className="flex items-center justify-between py-2 text-sm">
              <span>{g.grantee_name} · {g.masked_phone} · {g.status}</span>
              {g.status !== "revoked" && g.status !== "declined" && (
                <button type="button" className="font-bold text-danger" onClick={async () => { await api.revokeWalletShare(g.id); await load(true); }}>
                  {t("wallet_revoke")}
                </button>
              )}
            </div>
          ))}
          {!selected.isPrimary && selected.balance === 0 && (confirmDelete ? (
            <div className="mt-3 rounded-2xl bg-danger/10 p-3 text-sm text-danger-ink">
              <p>{t("wallet_delete_confirm")}</p>
              <button
                type="button"
                className="mt-2 font-extrabold"
                onClick={async () => {
                  try { await api.deleteWallet(selected.id); setSheet(null); await load(true); }
                  catch (err) { setFormError(explain(err, t)); }
                }}
              >
                {t("wallet_delete")}
              </button>
            </div>
          ) : (
            <button type="button" className="mt-3 flex items-center gap-2 text-sm font-bold text-danger" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} />
              {t("wallet_delete_account")}
            </button>
          ))}
          {formError && <p className="mt-2 text-sm text-danger-ink" role="alert">{formError}</p>}
          {deckAccounts.length > 1 && (
            <button
              type="button"
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] py-3 text-sm font-bold"
              onClick={() => { setMoveFrom(selected.id); setMoveTo(deckAccounts.find((w) => w.id !== selected.id)?.id ?? ""); setSheet("move"); }}
            >
              <ArrowLeftRight size={16} />
              {t("wallet_move")}
            </button>
          )}
        </SheetFrame>
      )}

      {sheet === "contact" && (
        <ContactSheet
          t={t}
          busy={busy}
          contactQ={contactQ}
          setContactQ={setContactQ}
          nickname={nickname}
          setNickname={setNickname}
          looked={looked}
          setLooked={setLooked}
          picked={pickedContact}
          setPicked={setPickedContact}
          setManual={setManualContact}
          error={formError}
          setError={setFormError}
          setBusy={setBusy}
          onSaved={async (savedPerson) => {
            if (tab === "send" && savedPerson) {
              setPerson(savedPerson);
              if (!idemKey) setIdemKey(newKey());
            }
            setSheet(null);
            await load(true);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {manualContact && false}

      {sheet === "new" && (
        <SheetFrame title={t("wallet_new_account")} onClose={() => setSheet(null)}>
          <div className="mb-3 flex flex-wrap gap-2">
            {suggested.map((name) => (
              <button key={name} type="button" className="rounded-full bg-[rgb(var(--surface-muted))] px-3.5 py-1.5 text-xs font-bold" onClick={() => setNewName(name)}>
                {name}
              </button>
            ))}
          </div>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={t("wallet_new_account")} placeholder={t("wallet_new_account")} maxLength={40} className="w-input mb-3" />
          {formError && <p className="mb-2 text-sm text-danger-ink">{formError}</p>}
          <button
            type="button"
            className="w-cta w-full"
            disabled={busy || !newName.trim()}
            onClick={async () => {
              setBusy(true); setFormError(null);
              try { await api.createWallet(newName.trim()); setSheet(null); await load(true); }
              catch (err) { setFormError(explain(err, t)); }
              finally { setBusy(false); }
            }}
          >
            {t("wallet_create_wallet")}
          </button>
        </SheetFrame>
      )}

      {result && (
        <div className={`wallet-result ${result.kind === "failed" ? "bg-cream text-ink" : "bg-green text-white"}`} onClick={() => result.kind !== "processing" && setResult(null)}>
          {result.kind === "processing" && <p className="text-xl font-extrabold">{result.title}</p>}
          {result.kind === "success" && (
            <>
              <span className="mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-white text-green"><Check size={48} /></span>
              <p className="text-lg font-bold opacity-80">UGX</p>
              <p className="text-5xl font-extrabold tabular-nums">{whole(result.amount ?? 0)}</p>
              <p className="mt-2 text-lg font-bold">{result.title}</p>
              {result.detail && <p className="mt-1 text-sm opacity-80">{t("wallet_new_balance", { amount: result.detail, account: result.account ?? "" })}</p>}
              <button type="button" className="mt-8 h-12 w-full max-w-xs rounded-full bg-white font-extrabold text-green" onClick={() => { setResult(null); openTab("central"); }}>{t("wallet_done")}</button>
              <button type="button" className="mt-3 h-12 w-full max-w-xs rounded-full border border-white/40 font-bold" onClick={() => { setResult(null); openTab("transactions"); }}>{t("wallet_view_tx")}</button>
              <p className="mt-6 text-sm opacity-80">{t("wallet_tap_to_close")}</p>
            </>
          )}
          {result.kind === "failed" && (
            <>
              <p className="text-2xl font-extrabold text-danger">{result.title}</p>
              <p className="mt-2 max-w-xs text-sm text-ink-500">{result.detail}</p>
              <button type="button" className="mt-6 h-12 w-full max-w-xs rounded-full bg-gold font-extrabold text-ink-gold" onClick={() => { setResult(null); setSheet(null); setReview(true); openTab("send"); }}>{t("wallet_try_again")}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type CustomerWalletsResponseFeatures = NonNullable<Awaited<ReturnType<typeof api.getWallets>>["features"]>;

function txWhenLabel(iso: string | undefined, t: (key: TranslationKey, params?: Record<string, string | number>) => string) {
  const when = describeTxWhen(iso ?? "");
  if (when.kind === "today") return t("wallet_today", { time: when.time });
  if (when.kind === "yesterday") return t("wallet_yesterday");
  if (when.kind === "weekday") return t("wallet_tx_weekday", { day: when.day, time: when.time });
  return when.label;
}

function RecipientSheet({
  t,
  people,
  onSelect,
  onAddContact,
  onClose,
}: {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  people: { recipientId: string; name: string; label: string; maskedPhone: string; kind: string }[];
  onSelect: (person: Person) => void;
  onAddContact: () => void;
  onClose: () => void;
}) {
  const picker = contactPicker();
  const [searchText, setSearchText] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupErr, setLookupErr] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return people;
    return people.filter((p) => p.label.toLowerCase().includes(q) || p.maskedPhone.toLowerCase().includes(q));
  }, [people, searchText]);

  const canDirectLookup = searchText.trim().length >= 3 && !contactInputError(searchText.trim());

  async function pickFromAddressBook() {
    if (!picker) {
      onAddContact();
      return;
    }
    setLookupErr(null);
    try {
      const [raw] = (await picker.select(["name", "tel", "email"], { multiple: false })) ?? [];
      const picked = firstContact(raw);
      if (!picked) return;
      const ident = (picked.phone || picked.email).trim();
      if (!ident) return;
      setLookupBusy(true);
      const found = await api.lookupRecipient(ident);
      onSelect({
        recipientId: found.recipientId,
        name: picked.name || found.name,
        maskedPhone: found.maskedPhone,
      });
    } catch (err) {
      if (err instanceof ApiError) setLookupErr(explain(err, t));
    } finally {
      setLookupBusy(false);
    }
  }

  async function lookupTyped() {
    const ident = searchText.trim();
    if (!ident || lookupBusy) return;
    setLookupBusy(true);
    setLookupErr(null);
    try {
      const found = await api.lookupRecipient(ident);
      onSelect(found);
    } catch (err) {
      setLookupErr(explain(err, t));
    } finally {
      setLookupBusy(false);
    }
  }

  return (
    <SheetFrame title={t("wallet_recipients")} onClose={onClose}>
      <div className="space-y-3.5">
        <input
          type="search"
          value={searchText}
          onChange={(e) => { setSearchText(e.target.value); setLookupErr(null); }}
          placeholder={t("wallet_search_contacts")}
          aria-label={t("wallet_search_contacts")}
          className="w-input"
        />

        {canDirectLookup && (
          <button
            type="button"
            disabled={lookupBusy}
            onClick={() => void lookupTyped()}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-3 text-left text-sm font-bold"
          >
            <span className="truncate">{lookupBusy ? t("wallet_checking") : `${t("wallet_lookup")} "${searchText.trim()}"`}</span>
            <ChevronRight size={16} className="shrink-0 text-ink-500" />
          </button>
        )}

        {/* Phone Address Book Banner */}
        <button
          type="button"
          disabled={lookupBusy}
          onClick={() => void pickFromAddressBook()}
          className="flex w-full items-center gap-3 rounded-2xl border border-gold/45 bg-gold/10 px-3.5 py-3 text-left transition hover:bg-gold/15"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold text-ink-gold">
            <BookUser size={18} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-extrabold">{t("wallet_choose_phone")}</span>
            <span className="block text-xs text-ink-500">
              {picker ? t("wallet_choose_contacts") : t("wallet_add_contact")}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-ink-500" />
        </button>

        {lookupErr && <p className="text-xs font-semibold text-danger" role="alert">{lookupErr}</p>}

        {/* Saved & Recent Peebee Contacts */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-ink-500">{t("wallet_saved")}</p>
            <button type="button" onClick={onAddContact} className="text-xs font-bold text-gold">
              + {t("wallet_add_contact")}
            </button>
          </div>
          {filtered.length > 0 ? (
            <div className="divide-y divide-[var(--border-faint)] rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
              {filtered.map((p) => (
                <button
                  key={`${p.kind}-${p.recipientId}`}
                  type="button"
                  onClick={() => onSelect({ recipientId: p.recipientId, name: p.label, maskedPhone: p.maskedPhone })}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-[rgb(var(--surface-muted)/0.5)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold">
                    {initials(p.label)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{p.label}</span>
                    <span className="block truncate text-xs text-ink-500">{p.maskedPhone}</span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-ink-500" />
                </button>
              ))}
            </div>
          ) : (
            <p className="px-1 py-4 text-sm text-ink-500">{t("wallet_no_contacts")}</p>
          )}
        </div>
      </div>
    </SheetFrame>
  );
}

function ContactSheet({
  t,
  busy,
  contactQ,
  setContactQ,
  nickname,
  setNickname,
  looked,
  setLooked,
  picked,
  setPicked,
  setManual,
  error,
  setError,
  setBusy,
  onSaved,
  onClose,
}: {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  busy: boolean;
  contactQ: string;
  setContactQ: (value: string) => void;
  nickname: string;
  setNickname: (value: string) => void;
  looked: Person | null;
  setLooked: (person: Person | null) => void;
  picked: PickedContact | null;
  setPicked: (contact: PickedContact | null) => void;
  setManual: (value: boolean) => void;
  error: string | null;
  setError: (value: string | null) => void;
  setBusy: (value: boolean) => void;
  onSaved: (saved?: Person) => Promise<void>;
  onClose: () => void;
}) {
  const picker = contactPicker();
  const [name, setName] = useState(picked?.name || nickname);
  const [phone, setPhone] = useState(picked?.phone || (contactQ && !contactQ.includes("@") ? contactQ : ""));
  const [email, setEmail] = useState(picked?.email || (contactQ.includes("@") ? contactQ : ""));
  const [focus, setFocus] = useState<"name" | "phone" | "email" | null>(null);

  function identifier() {
    return phone.trim() || email.trim();
  }

  async function fromPhone() {
    try {
      const [contact] = (await picker?.select(["name", "tel", "email"], { multiple: false })) ?? [];
      const next = firstContact(contact);
      if (!next) return;
      setPicked(next);
      setName(next.name);
      setPhone(next.phone);
      setEmail(next.email);
      setContactQ(next.phone || next.email);
      if (next.name) setNickname(next.name);
      setLooked(null);
      setError(null);
      setManual(true);
      if (next.phone || next.email) void lookup(next.phone || next.email);
    } catch {
      // The person closed the picker.
    }
  }

  async function lookup(raw: string) {
    const problem = contactInputError(raw);
    if (problem) return;
    try {
      const found = await api.lookupRecipient(raw.trim());
      setLooked(found);
      if (found.name && !name.trim()) {
        setName(found.name);
        setNickname(found.name);
      }
    } catch {
      setLooked(null);
    }
  }

  async function submit() {
    const ident = identifier();
    const problem = contactInputError(ident);
    if (problem) {
      setError(t(problem === "long" ? "wallet_contact_long" : problem === "format" ? "wallet_contact_format" : "wallet_contact_short"));
      return;
    }
    setBusy(true);
    setError(null);
    if (name.trim()) setNickname(name.trim());
    setContactQ(ident);
    try {
      const found = looked ?? (await api.lookupRecipient(ident));
      setLooked(found);
      const displayLabel = (name.trim() || nickname.trim()) || found.name;
      await api.saveWalletContact({ recipientId: found.recipientId, recipient: ident, nickname: (name.trim() || nickname.trim()) || undefined });
      await onSaved({ recipientId: found.recipientId, name: displayLabel, maskedPhone: found.maskedPhone });
    } catch (err) {
      if (err instanceof ApiError && err.code === "network_error") setError(t("wallet_contact_retry"));
      else setError(explain(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetFrame title={t("wallet_add_contact")} onClose={onClose}>
      {picker && (
        <button
          type="button"
          className="mb-3 flex min-h-12 w-full items-center gap-3 rounded-2xl border border-gold/45 bg-gold/10 px-3 py-2.5 text-left text-sm font-bold"
          onClick={() => void fromPhone()}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold text-ink-gold">
            <BookUser size={17} aria-hidden />
          </span>
          {t("wallet_choose_phone")}
        </button>
      )}
      <div className={`w-infield mb-2 ${focus === "name" ? "is-focus" : ""}`}>
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); setNickname(e.target.value); }}
          onFocus={() => setFocus("name")}
          onBlur={() => setFocus(null)}
          placeholder={t("wallet_contact_name")}
          aria-label={t("wallet_contact_name")}
        />
      </div>
      {looked && <p className="mb-2.5 px-1 text-xs font-extrabold text-green">{t("wallet_registered")}</p>}
      <div className={`w-infield ${focus === "phone" ? "is-focus" : ""} ${error ? "is-error" : ""}`}>
        <input
          value={phone}
          onChange={(e) => { setPhone(e.target.value); setLooked(null); setError(null); }}
          onFocus={() => setFocus("phone")}
          onBlur={() => { setFocus(null); if (phone.trim()) void lookup(phone.trim()); }}
          placeholder={t("wallet_contact_phone")}
          aria-label={t("wallet_contact_phone")}
          inputMode="tel"
        />
      </div>
      {error && <p className="w-field-error" role="alert">{error}</p>}
      <div className={`w-infield mt-3 mb-4 ${focus === "email" ? "is-focus" : ""}`}>
        <input
          value={email}
          onChange={(e) => { setEmail(e.target.value); if (!phone.trim()) setLooked(null); }}
          onFocus={() => setFocus("email")}
          onBlur={() => { setFocus(null); if (!phone.trim() && email.trim()) void lookup(email.trim()); }}
          placeholder={t("wallet_contact_email")}
          aria-label={t("wallet_contact_email")}
          inputMode="email"
        />
      </div>
      <button type="button" className="w-cta mt-2 w-full" disabled={busy || !identifier()} onClick={() => void submit()}>
        {busy ? "…" : t("wallet_save_contact")}
      </button>
    </SheetFrame>
  );
}

function SendSteps({ stage }: { stage: "pay" | "review" | "done" }) {
  const items: { key: "pay" | "review" | "verify" | "done"; label: string }[] = [
    { key: "pay", label: "Pay" },
    { key: "review", label: "Review" },
    { key: "verify", label: "Verify" },
    { key: "done", label: "Done" },
  ];
  const order = { pay: 0, review: 1, verify: 2, done: 3 } as const;
  const here = order[stage];
  return (
    <ol className="w-steps" aria-label="Send progress">
      {items.map((item, i) => (
        <li key={item.key} className={`w-step ${i === here ? "on" : i < here ? "done" : ""}`}>
          <span className="w-step-dot" />
          {item.label}
          {i < items.length - 1 && <span className="w-step-line" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

function GroupedTxList({ rows, t }: { rows: WalletLedgerEntry[]; t: (key: TranslationKey, params?: Record<string, string | number>) => string }) {
  if (rows.length === 0) return <p className="px-5 py-8 text-sm text-ink-500">{t("wallet_no_activity_yet")}</p>;
  const groups: { key: string; label: string; items: WalletLedgerEntry[] }[] = [];
  for (const e of rows) {
    const when = describeTxWhen(e.created_at ?? "");
    const label = when.kind === "today" ? t("wallet_day_today") : when.kind === "yesterday" ? t("wallet_yesterday") : when.kind === "weekday" ? when.day : when.label;
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(e);
    else groups.push({ key: `${label}-${e.id}`, label, items: [e] });
  }
  return (
    <div className="space-y-1">
      {groups.map((g) => (
        <section key={g.key}>
          <h2 className="w-day">{g.label}</h2>
          <div className="w-card w-lift mx-4 w-[calc(100%-2rem)] px-4 py-0.5">
            <TxList rows={g.items} t={t} />
          </div>
        </section>
      ))}
    </div>
  );
}

function TxList({ rows, t }: { rows: WalletLedgerEntry[]; t: (key: TranslationKey, params?: Record<string, string | number>) => string }) {
  if (rows.length === 0) return <p className="py-6 text-sm text-ink-500">{t("wallet_no_activity_yet")}</p>;
  return (
    <ul>
      {rows.map((e) => {
        const title = e.merchant_name || (e.type === "transfer_out" ? t("wallet_sent_to", { name: e.counterparty_name ?? "" }) : e.type === "transfer_in" ? e.counterparty_name ?? t("wallet_in") : e.type === "topup" ? t("wallet_topups") : e.type === "order_payment" ? t("wallet_orders") : e.type);
        return (
          <li key={e.id} className="flex min-h-[58px] items-center gap-3 border-b border-[var(--border-faint)] last:border-0">
            <MerchantFace name={String(title)} logo={e.merchant_logo ?? null} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-sm">{title}</b>
              <span className="text-xs text-ink-500">{txWhenLabel(e.created_at, t)}</span>
            </span>
            <span className={`shrink-0 text-sm font-extrabold tabular-nums ${e.amount > 0 ? "text-green" : "text-danger"}`}>
              {e.amount > 0 ? "+" : "−"}UGX {whole(Math.abs(e.amount))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function RowButton({ label, hint, onClick }: { label: string; hint?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center justify-between border-b border-[var(--border-faint)] text-left text-base font-bold last:border-0">
      <span>{label}</span>
      {hint && <span className="rounded-full bg-gold px-2 py-0.5 text-xs text-ink-gold">{hint}</span>}
    </button>
  );
}
function ReviewRow({ label, value, onEdit, edit }: { label: string; value: string; onEdit?: () => void; edit?: string }) {
  return (
    <div className="flex items-center justify-between border-b border-[var(--border-faint)] py-2.5 text-sm last:border-0">
      <span className="text-ink-500">{label}</span>
      <span className="font-bold">
        {value}{" "}
        {onEdit && <button type="button" className="ml-2 font-extrabold text-gold" onClick={onEdit}>{edit}</button>}
      </span>
    </div>
  );
}

function SharedBlock({ shares, t, onAccept }: { shares: WalletShares | null; t: (key: TranslationKey, params?: Record<string, string | number>) => string; onAccept: (id: string, action: "accept" | "decline" | "revoke") => Promise<void> }) {
  const received = shares?.received ?? [];
  if (received.length === 0) return null;
  return (
    <section className="pt-2">
      <h2 className="mb-2 text-sm font-extrabold text-ink-500">{t("wallet_shared_with_me")}</h2>
      {received.map((s) => (
        <div key={s.id} className="w-card mb-2 px-4 py-3">
          <p className="font-bold">{s.owner_name}</p>
          <p className="text-xs text-ink-500">
            {s.wallet_name} · {s.masked_phone}
            {s.status === "active" && s.owner_balance != null ? ` · UGX ${whole(s.owner_balance)}` : ` · ${t("wallet_invites")}`}
          </p>
          {s.status === "pending" && (
            <div className="mt-2 flex gap-2">
              <button type="button" className="rounded-full bg-ink px-4 py-2 text-sm font-bold text-cream" onClick={() => void onAccept(s.id, "accept")}>{t("wallet_accept")}</button>
              <button type="button" className="rounded-full bg-[rgb(var(--surface-muted))] px-4 py-2 text-sm font-bold" onClick={() => void onAccept(s.id, "decline")}>{t("decline")}</button>
            </div>
          )}
          {s.status === "active" && <button type="button" className="mt-2 text-sm font-bold text-danger" onClick={() => void onAccept(s.id, "revoke")}>{t("wallet_stop")}</button>}
        </div>
      ))}
    </section>
  );
}

function RequestForm({
  t,
  wallets,
  intoId,
  setIntoId,
  amount,
  setAmount,
  error,
  busy,
  requests,
  onCreate,
  onPay,
  onAct,
}: {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  wallets: CustomerWalletSummary[];
  intoId: string;
  setIntoId: (id: string) => void;
  amount: string;
  setAmount: (v: string) => void;
  error: string | null;
  busy: boolean;
  requests: WalletMoneyRequest[];
  onCreate: (payer: Person) => Promise<void>;
  onPay: (r: WalletMoneyRequest) => void;
  onAct: (id: string, act: "decline" | "later" | "cancel") => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [who, setWho] = useState<Person | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setWho(null); }}
        aria-label={t("wallet_contact_phone")}
        placeholder={t("wallet_contact_phone")}
        className="w-input"
      />
      <button
        type="button"
        className="text-sm font-bold text-gold"
        onClick={async () => {
          setLocalError(null);
          try { setWho(await api.lookupRecipient(q.trim())); }
          catch (err) { setLocalError(explain(err, t)); }
        }}
      >
        {t("wallet_lookup")}
      </button>
      {who && <p className="text-sm font-bold text-green">{who.name} · {who.maskedPhone}</p>}
      <input
        inputMode="numeric"
        aria-label={t("wallet_request")}
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
        className="w-input"
        placeholder="Amount in UGX"
      />
      <label className="block text-xs font-bold text-ink-500">
        {t("wallet_into_account")}
        <Select sizing="stretch" className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] px-3" value={intoId} onValueChange={(v) => setIntoId(v)}>
          {wallets.map((w) => <option key={w.id} value={w.id}>{accountLabel(w.name, w.isPrimary, t)}</option>)}
        </Select>
      </label>
      {(error || localError) && <p className="text-sm text-danger-ink" role="alert">{error || localError}</p>}
      <button type="button" disabled={busy || !who || !Number(amount)} className="w-cta w-full" onClick={() => who && void onCreate(who)}>
        {t("wallet_request")}
      </button>
      <h3 className="pt-2 text-sm font-extrabold">{t("wallet_transactions")}</h3>
      {requests.length === 0 && <p className="text-sm text-ink-500">{t("wallet_no_requests")}</p>}
      {requests.map((r) => (
        <div key={r.id} className="rounded-2xl bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-sm">
          <p className="font-bold">{r.personName} · UGX {whole(r.amount)} · {r.status}</p>
          <p className="text-xs text-ink-500">{r.maskedPhone}{r.note ? ` · ${r.note}` : ""}</p>
          {r.direction === "incoming" && (r.status === "open" || r.status === "later") && (
            <div className="mt-2 flex gap-2">
              <button type="button" className="rounded-full bg-ink px-3 py-1.5 text-xs font-bold text-cream" onClick={() => onPay(r)}>{t("wallet_request_pay")}</button>
              <button type="button" className="rounded-full bg-[rgb(var(--surface-card))] px-3 py-1.5 text-xs font-bold" onClick={() => void onAct(r.id, "decline")}>{t("decline")}</button>
              <button type="button" className="rounded-full bg-[rgb(var(--surface-card))] px-3 py-1.5 text-xs font-bold" onClick={() => void onAct(r.id, "later")}>{t("wallet_later")}</button>
            </div>
          )}
          {r.direction === "outgoing" && (r.status === "open" || r.status === "later") && (
            <button type="button" className="mt-2 text-xs font-bold text-danger" onClick={() => void onAct(r.id, "cancel")}>{t("wallet_cancel_request")}</button>
          )}
        </div>
      ))}
    </div>
  );
}
