"use client";

import { isPracticeMode, type CustomerWallet, type CustomerWalletSummary, type WalletShares } from "@peebee/shared";
import { Eye, EyeOff, Plus, Snowflake } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { homeWalletAccounts, type HomeWalletAccount } from "../../lib/home-wallet";
import { loadHomeWallet, type WalletSection } from "../../lib/home-wallet-loading";
import { useTranslate } from "../../lib/i18n";
import { homeFont } from "./home-font";
import { WalletStack } from "./WalletStack";
import "./home-wallet.css";

export function WalletCard({ personalized = false }: { personalized?: boolean }) {
  const { user, ready } = useAuth();
  if (!ready || !user) return null;
  return <WalletDeck key={`${user.id}:${isPracticeMode() ? "practice" : "live"}`} personalized={personalized} />;
}

function WalletDeck({ personalized }: { personalized: boolean }) {
  const [wallet, setWallet] = useState<CustomerWallet | null>(null);
  const [accounts, setAccounts] = useState<CustomerWalletSummary[]>([]);
  const [shares, setShares] = useState<WalletShares | null>(null);
  const [errors, setErrors] = useState<WalletSection[]>([]);
  const [pending, setPending] = useState<WalletSection[]>([]);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [reload, setReload] = useState(0);


  useEffect(() => {
    let live = true, request = 0;
    const hideBalances = () => setRevealed({});
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const current = ++request;
      setErrors([]);
      setPending(["balance", "accounts", "shares"]);
      const active = () => live && current === request;
      await loadHomeWallet(api, {
        wallet: value => { if (active()) setWallet(value); },
        accounts: value => { if (active()) setAccounts(value); },
        shares: value => { if (active()) setShares(value); },
        failed: section => { if (active()) setErrors(value => [...value, section]); },
        settled: section => { if (active()) setPending(value => value.filter(item => item !== section)); },
      });
    };
    const refresh = () => { if (document.hidden) hideBalances(); void load(); };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("peebee:data-updated", refresh);
    window.addEventListener("storage", hideBalances);
    return () => { live = false; document.removeEventListener("visibilitychange", refresh); window.removeEventListener("peebee:data-updated", refresh); window.removeEventListener("storage", hideBalances); };
  }, [reload]);

  const cards = wallet ? homeWalletAccounts(wallet, accounts, shares) : [];

  return <section className={`home-wallet ${personalized ? "home-wallet--personalized" : "home-wallet--legacy"} ${homeFont.className}`} aria-label="My Wallet">
    <h2 className="home-wallet__heading">My Wallet</h2>
    {!cards.length ? <div className="home-wallet__empty" role="status">{errors.includes("balance") ? <><p>Your wallet couldn’t load.</p><button type="button" onClick={() => setReload(value => value + 1)}>Try again</button></> : <p>Loading your wallet…</p>}</div> : <>
      <WalletStack accounts={cards} renderCard={account => <WalletFace active={account} hidden={!revealed[account.id]} toggle={() => setRevealed(prev => ({ ...prev, [account.id]: !prev[account.id] }))} />} />
      {pending.some(section => section !== "balance") && <p className="home-wallet__notice" role="status">Loading other accounts…</p>}
      {errors.length > 0 && <p className="home-wallet__notice" role="status">{errors.includes("balance") ? "Your balance couldn’t refresh. Showing the last loaded balance." : "Some accounts couldn’t refresh."} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button></p>}
    </>}
  </section>;
}

function WalletWatermark() {
  return (
    <svg className="home-wallet__mark" viewBox="0 0 1260 1260" aria-hidden="true" fill="none">
      <path stroke="currentColor" strokeWidth="88" strokeLinecap="round" strokeLinejoin="round" d="M458,92 C900,60 1160,350 1160,655 C1160,955 900,1168 600,1168 C300,1168 105,950 105,700 C105,430 320,218 580,218 C760,218 910,320 975,470" />
      <path stroke="currentColor" strokeWidth="80" strokeLinecap="round" strokeLinejoin="round" d="M570,352 C690,345 790,410 842,492" />
      <path fill="currentColor" d="M305,680 C305,540 410,435 550,435 C690,435 790,540 790,670 C790,780 720,850 600,885 C500,915 435,990 435,1060 C435,1100 465,1118 500,1124 L420,1160 L342,1050 C320,980 305,850 305,680 Z" />
      <circle cx="549" cy="671" r="131" fill="currentColor" opacity="0.45" />
    </svg>
  );
}

function WalletFace({ active, hidden, toggle }: { active: HomeWalletAccount; hidden: boolean; toggle: () => void }) {
  const t = useTranslate();
  const masked = hidden || active.balance === null;
  return <>
    <WalletWatermark />
    <header className="home-wallet__card-head">
      <Link href={active.detailsHref} draggable={false} aria-label={`${t("wallet_details")} ${active.name}`}>{active.name}</Link>
      <span className="home-wallet__badge">
        {active.frozen ? t("wallet_frozen") : active.shared ? "Shared" : t("wallet_active")}
      </span>
    </header>
    <div className="home-wallet__bottom">
      <div className="home-wallet__tools">
        {active.fundHref && <Link href={active.fundHref} draggable={false} aria-label={`${t("wallet_top_up")} ${active.name}`}>
          <Plus size={18} aria-hidden />
        </Link>}
        {active.frozen && <Link href={active.detailsHref} aria-label={t("wallet_frozen")}><Snowflake size={16} aria-hidden /></Link>}
        {active.balance !== null && <button type="button" onClick={toggle} aria-label={hidden ? t("wallet_show_balance") : t("wallet_hide_balance")}>
          {hidden ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
        </button>}
      </div>
      <Link className="home-wallet__balance" href={active.detailsHref} draggable={false}>
        <span>UGX</span>
        <strong>{masked ? "••••••" : active.balance?.toLocaleString("en-UG")}</strong>
      </Link>
    </div>
    {active.shared && <small className="home-wallet__owner">{active.owner}</small>}
  </>;
}
