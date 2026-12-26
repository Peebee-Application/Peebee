"use client";

import { safeHttpsUrl, type CauseView } from "@peebee/shared";
import {
  ArrowUpDown,
  BadgeCheck,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Clock,
  Copy,
  CreditCard,
  Flag,
  Heart,
  HeartHandshake,
  Link2,
  MessageCircle,
  MessageSquareShare,
  Repeat,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WebDetailStory } from "../../../components/clarion-web/WebDetailFrame";
import { PublicFrame } from "../../../components/channels/PublicFrame";
import { ClarionDesktopFooter, ClarionDesktopHeader } from "../../../components/clarion/ClarionDesktopChrome";
import { ClarionCampaignDesktop, ClarionProjectDesktop } from "../../../components/clarion/ClarionDesktopViews";
import { ClarionCommentsDrawer, useClarionEngagement } from "../../../components/clarion/ClarionEngagement";
import { RelatedDeliveryProjects } from "../../../components/clarion/RelatedDeliveryProjects";
import { ClarionProjectDetail, type ProjectDetailModel } from "../../../components/clarion/ClarionProjectDetail";
import { ClarionUpdatesSheet, useUpdatesSheet } from "../../../components/clarion/ClarionUpdates";
import { ConfirmationFooter } from "../../../components/ConfirmationFooter";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { timeAgo, ugx, useChannelsConfig } from "../../../lib/channels";
import { rememberReturnTo } from "../../../lib/return-to";
import "../../../components/clarion/clarion.css";

type Receipt = { code: string; status: string; amountUgx: number; refundStatus?: string | null; redirectUrl?: string | null };
type PayMethod = "momo" | "wallet" | "card";
type SupporterFilter = "recent" | "top" | "repeat" | "order" | "alpha";

const RECEIPT_KEY = "peebee_donation_receipt";
const REQUEST_KEY = "peebee_donation_request";
const DEFAULT_SUPPORTER_FILTERS: SupporterFilter[] = ["recent", "top", "repeat", "order", "alpha"];
const REPORT_REASONS = [
  "Misleading or false information",
  "Suspected fraud or scam",
  "Duplicate campaign",
  "Inappropriate content",
  "Other",
];

function initialOf(name: string): string {
  const clean = name.trim();
  return clean ? clean.slice(0, 1).toUpperCase() : "A";
}

export function CausePageClient({ slug, initialKind, webPath, useAppPresentation = false }: { slug: string; initialKind?: string; webPath?: string; useAppPresentation?: boolean }) {
  const { user } = useAuth();
  const router = useRouter();
  const isProject = initialKind === "project";
  const publicPath = webPath ?? `/give/${encodeURIComponent(slug)}`;
  const signIn = useCallback(() => {
    rememberReturnTo(publicPath);
    router.push("/login");
  }, [router, publicPath]);

  const { config } = useChannelsConfig();
  const rules = config?.causes;
  const [cause, setCause] = useState<CauseView | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Give sheet state
  const [giveOpen, setGiveOpen] = useState(false);
  const [amount, setAmount] = useState(10_000);
  const [tip, setTip] = useState(0);
  const [name, setName] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [message, setMessage] = useState("");
  const [method, setMethod] = useState<PayMethod>("momo");
  const [msisdn, setMsisdn] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const giveLock = useRef(false);
  const requestKey = useRef<string | null>(null);

  // Receipt polling state
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  // Interactive sections state
  const [trustOpen, setTrustOpen] = useState(false);
  const [storyExpanded, setStoryExpanded] = useState(false);
  const [supportersOpen, setSupportersOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<SupporterFilter>("recent");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [alphaDir, setAlphaDir] = useState<"asc" | "desc">("asc");

  // Sheets: Updates, Comments, Share, Report
  const updatesSheet = useUpdatesSheet();
  const [updatesCount, setUpdatesCount] = useState<number | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]!);
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSent, setReportSent] = useState(false);

  const engagement = useClarionEngagement("cause", cause?.id);

  const load = useCallback(async () => {
    try {
      const next = (await api.publicCause(slug)).cause;
      if (webPath && next.slug !== slug) throw new Error("This campaign is no longer available.");
      setCause(next);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [slug, webPath]);

  useEffect(() => {
    void load();
  }, [load, user?.id]);

  useEffect(() => {
    let active = true;
    api
      .clarionUpdates("cause", slug)
      .then((r) => {
        if (active) setUpdatesCount(r.updates.length);
      })
      .catch(() => {
        if (active) setUpdatesCount(null);
      });
    return () => {
      active = false;
    };
  }, [slug, user?.id]);

  // Keep payment method valid when config/auth loads
  const canWallet = !!user && rules?.allowWalletPayment !== false;
  const canMomo = rules?.allowMobileMoney !== false;
  const canCard = rules?.allowCardPayment !== false;

  useEffect(() => {
    if (method === "momo" && !canMomo) {
      if (canCard) setMethod("card");
      else if (canWallet) setMethod("wallet");
    } else if (method === "wallet" && !canWallet) {
      if (canMomo) setMethod("momo");
      else if (canCard) setMethod("card");
    } else if (method === "card" && !canCard) {
      if (canMomo) setMethod("momo");
      else if (canWallet) setMethod("wallet");
    }
  }, [method, canMomo, canWallet, canCard]);

  // Restore pending donation receipt after reload / card checkout return
  useEffect(() => {
    let active = true;
    requestKey.current = null;
    setReceipt(null);
    try {
      const saved = window.sessionStorage.getItem(`${RECEIPT_KEY}:${slug}:${user?.id ?? "guest"}`);
      if (saved) setReceipt(JSON.parse(saved) as Receipt);
      const key = window.sessionStorage.getItem(`${REQUEST_KEY}:${slug}:${user?.id ?? "guest"}`);
      if (key) {
        requestKey.current = key;
        void api.recoverDonationRequest(slug, key).then(({ donation }) => {
          if (!active || !donation) return;
          setReceipt(donation);
          window.sessionStorage.setItem(`${RECEIPT_KEY}:${slug}:${user?.id ?? "guest"}`, JSON.stringify(donation));
          if (donation.status !== "pending") { requestKey.current = null; window.sessionStorage.removeItem(`${REQUEST_KEY}:${slug}:${user?.id ?? "guest"}`); }
        }).catch(() => { /* Retain request key if receipt lookup is unavailable. */ });
      }
    } catch { /* private mode */ }
    return () => { active = false; };
  }, [slug, user?.id]);

  useEffect(() => {
    if (!receipt || (receipt.status !== "pending" && receipt.status !== "successful")) return;
    let active = true;
    poll.current = setInterval(async () => {
      try {
        const r = await api.donationStatus(receipt.code);
        if (!active) return;
        if (r.status !== receipt.status || r.refundStatus !== receipt.refundStatus) {
          const next = { code: r.code, status: r.status, amountUgx: r.amountUgx, refundStatus: r.refundStatus, redirectUrl: r.status === "pending" ? receipt.redirectUrl : null };
          setReceipt(next);
          if (receipt.status === "pending" && r.status !== "pending") requestKey.current = null;
          try {
            if (receipt.status === "pending" && r.status !== "pending") window.sessionStorage.removeItem(`${REQUEST_KEY}:${slug}:${user?.id ?? "guest"}`);
            window.sessionStorage.setItem(`${RECEIPT_KEY}:${slug}:${user?.id ?? "guest"}`, JSON.stringify(next));
          } catch {
            /* ignore */
          }
          if (r.status === "successful") void load();
        }
      } catch {
        /* keep trying */
      }
    }, receipt.status === "pending" ? 7000 : 30000);
    return () => {
      active = false;
      if (poll.current) clearInterval(poll.current);
    };
  }, [receipt, slug, load, user?.id]);

  const enabledFilters = useMemo<SupporterFilter[]>(() => {
    const raw = rules?.supporterFilters;
    if (!Array.isArray(raw)) return DEFAULT_SUPPORTER_FILTERS;
    const valid = raw.filter((v): v is SupporterFilter =>
      (["recent", "top", "repeat", "order", "alpha"] as const).includes(v as SupporterFilter),
    );
    return valid;
  }, [rules?.supporterFilters]);

  useEffect(() => {
    if (enabledFilters.length > 0 && !enabledFilters.includes(activeFilter)) {
      setActiveFilter(enabledFilters[0]!);
    }
  }, [enabledFilters, activeFilter]);

  const displayedDonors = useMemo(() => {
    const list = [...(cause?.donors ?? [])];
    switch (activeFilter) {
      case "top":
        return list.sort((a, b) => b.amountUgx - a.amountUgx);
      case "repeat":
        return list.filter((d) => d.repeat);
      case "order":
        return list.sort((a, b) => {
          const sa = a.seq ?? 0;
          const sb = b.seq ?? 0;
          return orderDir === "asc" ? sa - sb : sb - sa;
        });
      case "alpha":
        return list.sort((a, b) =>
          alphaDir === "asc" ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name),
        );
      case "recent":
      default:
        return list;
    }
  }, [cause?.donors, activeFilter, orderDir, alphaDir]);

  async function give(e?: React.FormEvent) {
    e?.preventDefault();
    if (!reviewing) {
      setReviewing(true);
      setFormError(null);
      return;
    }
    if (giveLock.current) return;
    if (receipt?.status === "pending") { setFormError("A contribution is already being checked. Wait for its receipt before starting another."); return; }
    giveLock.current = true;
    setBusy(true);
    setFormError(null);
    try {
      // Retain a single key across network failures and refreshes. A new key is created only after a definitive receipt.
      const storageKey = `${REQUEST_KEY}:${slug}:${user?.id ?? "guest"}`;
      requestKey.current ??= window.sessionStorage.getItem(storageKey) ?? window.crypto.randomUUID();
      window.sessionStorage.setItem(storageKey, requestKey.current);
      const r = await api.donateToCause(slug, {
        requestKey: requestKey.current,
        amountUgx: amount,
        tipUgx: tip,
        name: name.trim() || undefined,
        anonymous,
        message: message.trim() || undefined,
        method,
        msisdn: method === "momo" ? msisdn : undefined,
      });
      const next = { code: r.code, status: r.status, amountUgx: r.amountUgx ?? amount, redirectUrl: r.redirectUrl };
      setReceipt(next);
      if (r.status !== "pending") { requestKey.current = null; window.sessionStorage.removeItem(storageKey); }
      try {
        window.sessionStorage.setItem(`${RECEIPT_KEY}:${slug}:${user?.id ?? "guest"}`, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      setGiveOpen(false);
      setReviewing(false);
      const redirect = safeHttpsUrl(r.redirectUrl);
      if (redirect) window.location.href = redirect;
      else if (r.status === "successful") void load();
    } catch (err) {
      setFormError(errorMessage(err));
      throw err;
    } finally {
      giveLock.current = false;
      setBusy(false);
    }
  }

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}${publicPath}` : publicPath;
  const shareText = cause ? `${cause.title} — ${ugx(cause.raisedUgx)} raised of ${ugx(cause.goalUgx)}.` : "";

  async function recordShareSafe() {
    if (!cause) return;
    try {
      await api.recordClarionShare("cause", cause.id);
      void engagement.load();
    } catch {
      /* non-fatal */
    }
  }

  async function handleNativeShare() {
    if (!cause) return;
    const data = { title: cause.title, text: shareText, url: shareUrl };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(data);
        await recordShareSafe();
        setShareOpen(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      await recordShareSafe();
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      /* ignore */
    }
  }

  function handleWhatsAppShare() {
    const href = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`;
    window.open(href, "_blank", "noopener,noreferrer");
    void recordShareSafe();
    setShareOpen(false);
  }

  async function submitReport(e: React.FormEvent) {
    e.preventDefault();
    if (reportBusy) return;
    setReportBusy(true);
    setReportError(null);
    try {
      await api.reportCause(slug, reportReason, reportDetails.trim() || undefined);
      setReportSent(true);
    } catch (err) {
      setReportError(errorMessage(err));
    } finally {
      setReportBusy(false);
    }
  }

  const privateReceiptSummary = receipt ? <div role="status" className="rounded-2xl p-3 text-sm text-ink"><p>Your saved receipt: {receipt.code}</p><p>{ugx(receipt.amountUgx)} · {receipt.status}</p>{receipt.refundStatus && <p>Refund: {receipt.refundStatus === "confirmed" ? "confirmed" : "under review"}</p>}</div> : null;
  if (error && !cause && webPath) return <section className="cw-empty"><h1>Campaign not available</h1><p>{error}</p>{privateReceiptSummary}</section>;
  if (error && !cause) {
    return (
      <PublicFrame returnTo={`/give/${slug}`}>
        <div className="space-y-3 p-8 text-center">
          <h1 className="text-lg font-bold text-ink">Cause not found</h1>
          <p className="text-sm text-ink-500">{error}</p>{privateReceiptSummary}
        </div>
      </PublicFrame>
    );
  }
  if (!cause) {
    return (
      <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">
        Loading…
      </div>
    );
  }

  const accepting = cause.status === "live";
  const presets = [5_000, 10_000, 20_000, 50_000, 100_000].filter(
    (v) => v >= (rules?.minDonationUgx ?? 0) && v <= (rules?.maxDonationUgx ?? Infinity),
  );
  const needsSignIn = !user && rules?.guestDonations === false;
  const totalUpdates = updatesCount ?? cause.updates.length;
  const isLongStory = cause.story.length > 220 || cause.story.split("\n").length > 4;
  const organizerVerified = Boolean(cause.organizerVerified);
  const organizerName = cause.channel?.displayName ?? "Campaign organizer";
  const previewDonors = cause.donors.slice(0, 3);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const statusLabel =
    cause.status === "live"
      ? "Live"
      : cause.status === "ended" || cause.status === "closed"
        ? "Ended"
        : cause.status === "frozen"
          ? "Under review"
          : cause.status;

  const methodLabel = method === "wallet" ? "Peebee wallet" : method === "card" ? "Card" : "Mobile money";

  const projectModel: ProjectDetailModel | null = isProject
    ? (() => {
        const goal = cause.goalUgx;
        const raised = cause.raisedUgx;
        const milestones = cause.milestones;
        const percents = milestones?.percents?.length ? milestones.percents : [25, 50, 75, 100];
        const reachedCount = percents.filter((p) => (goal > 0 ? (raised / goal) * 100 >= p : false)).length;
        const activeIdx = Math.min(percents.length - 1, reachedCount);
        const stages = percents.map((p, idx) => {
          const prevP = idx === 0 ? 0 : percents[idx - 1]!;
          const trancheUgx = Math.max(0, Math.round((goal * (p - prevP)) / 100));
          const status: "done" | "active" | "upcoming" = idx < reachedCount ? "done" : idx === activeIdx ? "active" : "upcoming";
          return {
            n: idx + 1,
            name: `Stage ${idx + 1} (${p}% target)`,
            budgetUgx: trancheUgx,
            status,
            note: status === "done" ? "Funding target reached · release subject to policy" : status === "active" ? "Active funding stage" : "Funding target not reached",
          };
        });
        const aboutParagraphs = cause.story
          .split(/\n{2,}/)
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          id: cause.id,
          entityType: "cause",
          title: cause.title,
          category: "Community Project",
          location: cause.beneficiary ?? "Uganda",
          image: cause.coverUrl,
          stage: statusLabel,
          step: [Math.min(percents.length, reachedCount + 1), percents.length] as const,
          lead: organizerName,
          leadVerified: organizerVerified,
          leadBadge: organizerVerified ? (cause.organizerAccountType === "company" ? "Company identity verified" : "Identity verified") : "Pending KYC",
          contractor: cause.beneficiary ?? null,
          goalUgx: goal,
          raisedUgx: raised,
          releasedUgx: cause.releasedUgx ?? 0,
          contributorCount: cause.donorCount,
          daysLeft: cause.daysLeft,
          aboutParagraphs: aboutParagraphs.length > 0 ? aboutParagraphs : [cause.story],
          stages,
          gallery: cause.coverUrl
            ? [{ id: `${cause.id}-cover`, url: cause.coverUrl, title: cause.title, date: statusLabel, tag: "Cover", caption: cause.story.slice(0, 140) }]
            : [],
          contributors: cause.donors.map((d, i) => ({
            id: `${d.seq ?? i}-${d.createdAt}`,
            seq: d.seq ?? cause.donors.length - i,
            name: d.name,
            amountUgx: d.amountUgx,
            message: d.message,
            timeLabel: `${timeAgo(d.createdAt)} ago`,
            repeat: d.repeat,
          })),
        };
      })()
    : null;

  const useWebPresentation = webPath && !useAppPresentation;
  const Wrap = useWebPresentation ? WebCauseWrap : PublicFrame;
  return (
    <Wrap returnTo={publicPath} wide>
      {useWebPresentation ? (
        <WebDetailStory title={cause.title} label={isProject ? "Community project" : "Campaign"} image={cause.coverUrl ?? "/clarion/school-kits.webp"}
          action={<>
            <span className="cw-kicker">{statusLabel}</span><h2>{isProject ? "Support this project" : "Support this campaign"}</h2>
            <p className="cw-total">{ugx(cause.raisedUgx)}</p><p>of {ugx(cause.goalUgx)} goal · {cause.donorCount} contributions</p>
            {cause.goalUgx > 0 && <progress aria-label="Funding progress" value={Math.max(0, Math.min(100, cause.raisedUgx / cause.goalUgx * 100))} max={100} />}
            {accepting ? <button className="cw-button" type="button" onClick={() => needsSignIn ? signIn() : setGiveOpen(true)}>{needsSignIn ? "Sign in to give" : isProject ? "Fund project" : "Give to this campaign"}</button> : <p>Not accepting contributions.</p>}
            <button className="cw-secondary" type="button" onClick={() => setShareOpen(true)}>Share this page</button>
            {receipt && <p role="status">Contribution {receipt.status}. Receipt: {receipt.code}</p>}
          </>}>
          <section><h2>{isProject ? "About the project" : "The campaign story"}</h2><p className="cw-storycopy">{cause.story}</p></section>
          <RelatedDeliveryProjects kind="campaign" targetId={cause.id} web />
          <section><h2>Organizer and beneficiary</h2><p>{organizerName}{organizerVerified ? " · Verified" : ""}</p>{cause.beneficiary && <p>Beneficiary: {cause.beneficiary}</p>}</section>
          {isProject && projectModel && <section><h2>Funding stages</h2><ol className="cw-stages">{projectModel.stages.map(stage => <li key={stage.n}><strong>{stage.name}</strong><span>{stage.note}</span></li>)}</ol></section>}
          <section><h2>Updates and discussion</h2><div className="cw-actions"><button className="cw-secondary" type="button" onClick={updatesSheet.show}>Updates ({totalUpdates})</button><button className="cw-secondary" type="button" onClick={() => setCommentsOpen(true)}>Comments</button><button className="cw-secondary" type="button" onClick={() => { setReportSent(false); setReportError(null); setReportOpen(true); }}>Report a concern</button></div></section>
        </WebDetailStory>
      ) : <>
      <div className="clr-desktop-stage hidden md:block">
        <ClarionDesktopHeader returnTo={`/give/${slug}${isProject ? "?kind=project" : ""}`} />
        {isProject && projectModel ? (
          <ClarionProjectDesktop
            project={projectModel}
            updatesSource={{ mode: "live", entityType: "cause", id: cause.id }}
            enabledFilters={enabledFilters}
            engagement={engagement}
            fundLabel={accepting ? (needsSignIn ? "Sign in to fund" : "Fund project") : statusLabel}
            fundDisabled={!accepting}
            onBack={() => router.back()}
            onShare={() => setShareOpen(true)}
            onFund={accepting ? () => (needsSignIn ? signIn() : setGiveOpen(true)) : undefined}
            onReport={() => {
              setReportSent(false);
              setReportError(null);
              setReportOpen(true);
            }}
            onSignIn={signIn}
          />
        ) : (
          <ClarionCampaignDesktop
            cause={cause}
            accepting={accepting}
            statusLabel={statusLabel}
            needsSignIn={needsSignIn}
            organizerName={organizerName}
            organizerVerified={organizerVerified}
            enabledFilters={enabledFilters}
            engagement={engagement}
            onBack={() => router.back()}
            onGive={() => setGiveOpen(true)}
            onShare={() => setShareOpen(true)}
            onReport={() => {
              setReportSent(false);
              setReportError(null);
              setReportOpen(true);
            }}
            onSignIn={signIn}
          />
        )}
        <ClarionDesktopFooter />
      </div>

      {isProject && projectModel ? (
        <div className="px-4 pt-3 md:hidden">
          <ClarionProjectDetail
            project={projectModel}
            updatesSource={{ mode: "live", entityType: "cause", id: cause.id }}
            updatesCount={totalUpdates}
            shareInfo={{
              url: webPath ?? `/give/${cause.slug}?kind=project`,
              title: cause.title,
              text: `${cause.title}. ${ugx(cause.raisedUgx)} raised of ${ugx(cause.goalUgx)}.`,
            }}
            enabledFilters={enabledFilters}
            onBack={() => router.back()}
            onShare={() => setShareOpen(true)}
            onFund={accepting ? () => (needsSignIn ? signIn() : setGiveOpen(true)) : undefined}
            onReport={() => {
              setReportSent(false);
              setReportError(null);
              setReportOpen(true);
            }}
            onSignIn={signIn}
            fundLabel={accepting ? (needsSignIn ? "Sign in to fund" : "Fund project") : statusLabel}
            fundDisabled={!accepting}
          />
        </div>
      ) : (
      <div className="md:hidden">
      <article className="cp-page">
        {/* Two-piece top stack */}
        <section className="cp-stack" aria-label={cause.title}>
          {/* Piece 1: Cover with overlay + raised/goal progress */}
          <div className="cp-top">
            <div className="cp-cover">
              {cause.coverUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={cause.coverUrl} alt="" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-gold/50" aria-hidden>
                  <HeartHandshake size={52} />
                </div>
              )}
              <div className="cp-cover-scrim" aria-hidden />
              <div className="cp-cover-overlay">
                <span className="cp-live-pill">
                  <span className={`cp-live-dot ${accepting ? "" : "cp-live-dot--muted"}`} aria-hidden />
                  {statusLabel}
                </span>
                <h1 className="cp-cover-title">{cause.title}</h1>
              </div>
            </div>

            <div className="cp-progress">
              <div className="cp-money-head">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="cp-raised">{ugx(cause.raisedUgx)}</span>
                  <span className="cp-goal">raised of {ugx(cause.goalUgx)}</span>
                </div>
                <span className="cp-pct-tag">{cause.percent}%</span>
              </div>

              <div
                className="cp-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={cause.percent}
                aria-label="Campaign progress"
              >
                <i style={{ width: `${Math.max(cause.raisedUgx > 0 ? 3 : 0, Math.min(100, cause.percent))}%` }} />
              </div>

              <div className="cp-meta-row">
                <div className="cp-meta-left">
                  <span className="inline-flex items-center gap-1.5">
                    <Users size={15} aria-hidden />
                    {cause.donorCount.toLocaleString("en-UG")} contribution{cause.donorCount === 1 ? "" : "s"}
                  </span>
                  {(cause.todayDonorCount ?? 0) > 0 && (
                    <span className="cp-today-pill">
                      <Sparkles aria-hidden />
                      {cause.todayDonorCount} today
                    </span>
                  )}
                </div>
                {accepting && (
                  <span className="cp-meta-days">
                    <Clock size={14} aria-hidden />
                    {cause.daysLeft} day{cause.daysLeft === 1 ? "" : "s"} left
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Piece 2: Attached Verified & Protected extension */}
          <div className="cp-trust">
            <button
              type="button"
              className="cp-trust-trigger"
              aria-expanded={trustOpen}
              onClick={() => setTrustOpen((v) => !v)}
            >
              <span className="cp-trust-head">
                <ShieldCheck aria-hidden />
                Organizer and fund status
              </span>
              <ChevronDown className="cp-trust-chev" data-open={trustOpen ? "true" : undefined} aria-hidden />
            </button>

            <div className="cp-trust-panel" data-open={trustOpen ? "true" : undefined}>
              <div className="cp-trust-inner">
                <div className="cp-trust-rows">
                  <div className="cp-trust-row">
                    <span className="cp-trust-k">Organizer</span>
                    <span className="cp-trust-v">
                      {cause.channel ? (
                        <Link href={`/c/${cause.channel.handle}`} className="cp-trust-v-text underline-offset-2 hover:underline">
                          {organizerName}
                        </Link>
                      ) : (
                        <span className="cp-trust-v-text">{organizerName}</span>
                      )}
                      {organizerVerified ? (
                        <span className="cp-vbadge cp-vbadge--ok">
                          <BadgeCheck size={12} aria-hidden />
                          Identity verified
                        </span>
                      ) : (
                        <span className="cp-vbadge cp-vbadge--pending">Pending</span>
                      )}
                    </span>
                  </div>

                  <div className="cp-trust-row">
                    <span className="cp-trust-k">Beneficiary</span>
                    <span className="cp-trust-v">
                      <span className="cp-trust-v-text">{cause.beneficiary || organizerName}</span>
                    </span>
                  </div>

                  <div className="cp-trust-row">
                    <span className="cp-trust-k">Amount Released</span>
                    <span className="cp-trust-v">{ugx(cause.releasedUgx ?? 0)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3-pill Engagement Bar: Updates | Like | Comments */}
        <div className="cp-eng-bar" role="group" aria-label="Updates, like and comments">
          <button
            type="button"
            className="cp-eng-pill"
            aria-haspopup="dialog"
            onClick={updatesSheet.show}
          >
            <Bell aria-hidden />
            <span>Updates</span>
            {totalUpdates > 0 && <span className="cp-eng-pill__badge">{totalUpdates}</span>}
          </button>

          <button
            type="button"
            className="cp-eng-pill"
            aria-pressed={!!engagement.engagement?.liked}
            aria-label={`Like, ${(engagement.engagement?.likes ?? 0).toLocaleString("en-UG")}`}
            disabled={!engagement.engagement}
            onClick={() => {
              if (engagement.engagement && !engagement.engagement.signedIn) signIn();
              else void engagement.toggleLike();
            }}
          >
            <Heart aria-hidden />
            <span>{(engagement.engagement?.likes ?? 0).toLocaleString("en-UG")}</span>
          </button>

          <button
            type="button"
            className="cp-eng-pill"
            aria-haspopup="dialog"
            aria-label={`Comments, ${(engagement.engagement?.comments ?? 0).toLocaleString("en-UG")}`}
            onClick={() => setCommentsOpen(true)}
          >
            <MessageCircle aria-hidden />
            <span>{(engagement.engagement?.comments ?? 0).toLocaleString("en-UG")}</span>
          </button>
        </div>

        {/* Status notice if non-live */}
        {!accepting && (
          <p className="rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-sm font-semibold text-ink">
            {cause.status === "ended" || cause.status === "closed"
              ? "This cause has ended. Thank you to everyone who gave."
              : cause.status === "frozen"
                ? "Giving is paused while this cause is reviewed."
                : `This cause is ${cause.status}.`}
          </p>
        )}

        {/* Donation receipt banner */}
        {receipt && (
          <div
            role="status"
            className={`space-y-1 rounded-3xl p-5 ${
              receipt.status === "successful"
                ? "bg-green/10"
                : receipt.status === "failed"
                  ? "bg-red-50 dark:bg-red-950/30"
                  : "bg-gold/10"
            }`}
          >
            {receipt.status === "pending" && (
              <>
                <p className="text-sm font-bold text-ink">Confirming your gift</p>
                <p className="text-xs text-ink-500">
                  Approve the payment prompt if you have not already. We will confirm here automatically. Code:{" "}
                  <strong>{receipt.code}</strong>
                </p>
                {safeHttpsUrl(receipt.redirectUrl) && <a className="text-sm font-bold text-gold" href={safeHttpsUrl(receipt.redirectUrl) ?? undefined}>Continue the same payment</a>}
                <p className="text-xs text-ink-500">Do not start another payment while this one is pending.</p>
              </>
            )}
            {receipt.status === "refunded" && <p className="text-sm font-bold text-ink">Refund confirmed. Receipt: {receipt.code}</p>}
            {receipt.refundStatus && receipt.refundStatus !== "confirmed" && <p className="text-sm font-bold text-ink">A refund is under review; money has not yet been confirmed returned.</p>}
            {receipt.status === "successful" && (
              <>
                <p className="flex items-center gap-2 text-sm font-bold text-green">
                  <CheckCircle2 className="h-5 w-5" aria-hidden /> Thank you! {ugx(receipt.amountUgx)} received.
                </p>
                <p className="text-xs text-ink-500">
                  Receipt code: <strong>{receipt.code}</strong>
                </p>
              </>
            )}
            {receipt.status === "failed" && (
              <>
                <p className="text-sm font-bold text-red-700 dark:text-red-400">
                  The payment did not go through. You have not been charged.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setReceipt(null);
                    setGiveOpen(true);
                  }}
                  className="text-sm font-bold text-gold"
                >
                  Try again
                </button>
              </>
            )}
          </div>
        )}

        {/* Expandable About card */}
        <section className="cp-card" aria-label="About">
          <h2 className="cp-card-title">About</h2>
          <div className="cp-story-wrap" data-clamped={isLongStory && !storyExpanded ? "true" : undefined}>
            <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.6] text-ink">{cause.story}</p>
            {isLongStory && !storyExpanded && <div className="cp-story-fade" aria-hidden />}
          </div>
          {isLongStory && (
            <button
              type="button"
              className="cp-story-toggle"
              aria-expanded={storyExpanded}
              onClick={() => setStoryExpanded((v) => !v)}
            >
              {storyExpanded ? "Show less" : "Read more"}
            </button>
          )}
        </section>

        {/* Inline drop-down Supporters card */}
        <section className="cp-sup-card" aria-label="Supporters">
          <button
            type="button"
            className="cp-sup-trigger"
            aria-expanded={supportersOpen}
            onClick={() => setSupportersOpen((v) => !v)}
          >
            <div className="cp-sup-left">
              <strong>Supporters</strong>
              <span>
                {cause.donorCount.toLocaleString("en-UG")} contribution{cause.donorCount === 1 ? "" : "s"} received
              </span>
            </div>
            <div className="cp-sup-right">
              {previewDonors.length > 0 && (
                <span className="clr-avatars clr-avatars--sm" aria-hidden>
                  {previewDonors.map((d, i) => (
                    <span key={i} className="clr-avatar-initial">
                      {initialOf(d.name)}
                    </span>
                  ))}
                </span>
              )}
              <ChevronDown className="cp-trust-chev" data-open={supportersOpen ? "true" : undefined} aria-hidden />
            </div>
          </button>

          <div className="cp-sup-panel" data-open={supportersOpen ? "true" : undefined}>
            <div className="cp-sup-inner">
              <div className="cp-sup-body">
                {enabledFilters.length > 0 && cause.donors.length > 0 && (
                  <div className="cp-sup-filters" role="group" aria-label="Filter and sort supporters">
                    {enabledFilters.includes("recent") && (
                      <button
                        type="button"
                        className="cp-sup-chip"
                        aria-pressed={activeFilter === "recent"}
                        onClick={() => setActiveFilter("recent")}
                      >
                        Recent
                      </button>
                    )}
                    {enabledFilters.includes("top") && (
                      <button
                        type="button"
                        className="cp-sup-chip"
                        aria-pressed={activeFilter === "top"}
                        onClick={() => setActiveFilter("top")}
                      >
                        Top
                      </button>
                    )}
                    {enabledFilters.includes("repeat") && (
                      <button
                        type="button"
                        className="cp-sup-chip"
                        aria-pressed={activeFilter === "repeat"}
                        onClick={() => setActiveFilter("repeat")}
                      >
                        Repeat
                      </button>
                    )}
                    {enabledFilters.includes("order") && (
                      <button
                        type="button"
                        className="cp-sup-chip cp-sup-chip--icon"
                        aria-pressed={activeFilter === "order"}
                        aria-label={orderDir === "asc" ? "Order: first to last" : "Order: last to first"}
                        title={orderDir === "asc" ? "First to last" : "Last to first"}
                        onClick={() => {
                          if (activeFilter === "order") {
                            setOrderDir((d) => (d === "asc" ? "desc" : "asc"));
                          } else {
                            setActiveFilter("order");
                          }
                        }}
                      >
                        <ArrowUpDown size={15} aria-hidden />
                      </button>
                    )}
                    {enabledFilters.includes("alpha") && (
                      <button
                        type="button"
                        className="cp-sup-chip"
                        aria-pressed={activeFilter === "alpha"}
                        onClick={() => {
                          if (activeFilter === "alpha") {
                            setAlphaDir((d) => (d === "asc" ? "desc" : "asc"));
                          } else {
                            setActiveFilter("alpha");
                          }
                        }}
                      >
                        {activeFilter === "alpha" && alphaDir === "desc" ? "Z–A" : "A–Z"}
                      </button>
                    )}
                  </div>
                )}

                {displayedDonors.length > 0 ? (
                  <div className="cp-sup-list">
                    {displayedDonors.map((d, i) => (
                      <div key={`${d.createdAt}-${i}`} className="cp-sup-row">
                        <span className="cp-sup-av" aria-hidden>
                          {initialOf(d.name)}
                        </span>
                        <div className="cp-sup-info">
                          <div className="cp-sup-name">
                            <span>{d.name}</span>
                            {d.repeat && (
                              <span className="cp-sup-tag">
                                <Repeat size={10} aria-hidden />
                                Repeat
                              </span>
                            )}
                            {activeFilter === "order" && d.seq ? (
                              <span className="cp-sup-time">#{d.seq}</span>
                            ) : null}
                          </div>
                          {d.message && <p className="cp-sup-msg">&ldquo;{d.message}&rdquo;</p>}
                          <span className="cp-sup-time">{timeAgo(d.createdAt)} ago</span>
                        </div>
                        <span className="cp-sup-amt">{ugx(d.amountUgx)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-3 text-center text-sm text-ink-500">
                    {activeFilter === "repeat" ? "No repeat supporters yet." : "Be the first to support this cause."}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Footer: Report this cause only */}
        <footer className="cp-footer">
          <button
            type="button"
            className="cp-report-btn"
            onClick={() => {
              setReportSent(false);
              setReportError(null);
              setReportOpen(true);
            }}
          >
            <Flag size={15} aria-hidden />
            Report this cause
          </button>
        </footer>
      </article>

      {/* Floating black bottom dock */}
      <div className="cp-dock-wrap">
        <nav className="cp-dock" aria-label="Campaign actions">
          <button
            type="button"
            className="cp-dock-back"
            aria-label="Go back"
            onClick={() => router.back()}
          >
            <ChevronLeft size={22} aria-hidden />
          </button>

          <button
            type="button"
            className="cp-dock-share"
            onClick={() => setShareOpen(true)}
          >
            <Share2 size={17} aria-hidden />
            <span>Share</span>
          </button>

          {accepting ? (
            needsSignIn ? (
              <button type="button" className="cp-dock-give" onClick={signIn}>
                <HeartHandshake size={19} aria-hidden />
                <span>Sign in to give</span>
              </button>
            ) : (
              <button type="button" className="cp-dock-give" onClick={() => setGiveOpen(true)}>
                <HeartHandshake size={19} aria-hidden />
                <span>Give now</span>
              </button>
            )
          ) : (
            <button type="button" className="cp-dock-give" disabled>
              <HeartHandshake size={19} aria-hidden />
              <span>{statusLabel}</span>
            </button>
          )}
        </nav>
      </div>

      {/* Existing Updates Bottom Pop-up Sheet (untouched component) */}
      <ClarionUpdatesSheet
        open={updatesSheet.open}
        onClose={updatesSheet.hide}
        title={cause.title}
        source={{ mode: "live", entityType: "cause", id: cause.id }}
      />

      {/* Bottom Pop-up Comments Sheet */}
      <ClarionCommentsDrawer
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        title={cause.title}
        kind="campaign"
        state={engagement}
        onAction={accepting ? () => (needsSignIn ? signIn() : setGiveOpen(true)) : undefined}
        onSignIn={signIn}
      />
      </div>
      )}

      </>}
      {!useWebPresentation&&<RelatedDeliveryProjects kind="campaign" targetId={cause.id} web={!!webPath}/>}
      {useWebPresentation && <>
        <ClarionUpdatesSheet open={updatesSheet.open} onClose={updatesSheet.hide} title={cause.title} source={{ mode: "live", entityType: "cause", id: cause.id }} />
        <ClarionCommentsDrawer open={commentsOpen} onClose={() => setCommentsOpen(false)} title={cause.title} kind="campaign" state={engagement} onAction={accepting ? () => (needsSignIn ? signIn() : setGiveOpen(true)) : undefined} onSignIn={signIn} />
      </>}

      {/* Share Bottom Sheet */}
      {shareOpen && (
        <div className="cp-sheet-backdrop" onClick={() => setShareOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share this cause"
            className="cp-sheet space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="cp-sheet-handle" aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold text-ink">Share this cause</h2>
              <button
                type="button"
                aria-label="Close share"
                onClick={() => setShareOpen(false)}
                className="grid h-10 w-10 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
              >
                <X size={18} aria-hidden />
              </button>
            </div>
            <p className="text-sm text-ink-500">
              Every share helps reach more people who care about {cause.title}.
            </p>
            <div className="space-y-2.5">
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="flex min-h-13 w-full items-center gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-left text-sm font-bold text-ink"
                >
                  <Share2 size={18} className="text-gold" aria-hidden />
                  <span>Share via apps</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex min-h-13 w-full items-center gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-left text-sm font-bold text-ink"
              >
                {copiedLink ? (
                  <Check size={18} className="text-green" aria-hidden />
                ) : (
                  <Copy size={18} className="text-gold" aria-hidden />
                )}
                <span>{copiedLink ? "Link copied" : "Copy link"}</span>
              </button>
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="flex min-h-13 w-full items-center gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-left text-sm font-bold text-ink"
              >
                <MessageSquareShare size={18} className="text-gold" aria-hidden />
                <span>Share on WhatsApp</span>
              </button>
            </div>
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3.5 py-2.5 text-xs text-ink-500">
              <Link2 size={14} className="shrink-0" aria-hidden />
              <span className="truncate">{shareUrl}</span>
            </div>
          </div>
        </div>
      )}

      {/* Report Bottom Sheet */}
      {reportOpen && (
        <div className="cp-sheet-backdrop" onClick={() => setReportOpen(false)}>
          <form
            onSubmit={submitReport}
            role="dialog"
            aria-modal="true"
            aria-label="Report this cause"
            className="cp-sheet space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="cp-sheet-handle" aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold text-ink">Report this cause</h2>
              <button
                type="button"
                aria-label="Close report"
                onClick={() => setReportOpen(false)}
                className="grid h-10 w-10 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
              >
                <X size={18} aria-hidden />
              </button>
            </div>

            {reportSent ? (
              <div className="space-y-4 py-2">
                <p className="flex items-center gap-2 text-sm font-bold text-green">
                  <CheckCircle2 size={18} aria-hidden /> Thank you. Our team will review this cause.
                </p>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="min-h-12 w-full rounded-full bg-gold text-sm font-bold text-ink-gold"
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-2" role="radiogroup" aria-label="Reason">
                  {REPORT_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={reportReason === r}
                      onClick={() => setReportReason(r)}
                      className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-semibold ${
                        reportReason === r
                          ? "border-gold bg-gold/10 text-ink"
                          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                      }`}
                    >
                      <span>{r}</span>
                      {reportReason === r && <Check size={16} className="text-gold" aria-hidden />}
                    </button>
                  ))}
                </div>

                <label className="block text-xs font-bold text-ink-500">
                  Additional details (optional)
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="Share anything that helps our review team…"
                    className="mt-1 w-full rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3.5 text-sm text-ink outline-none"
                  />
                </label>

                {reportError && (
                  <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger-ink">
                    {reportError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={reportBusy}
                  className="min-h-12 w-full rounded-full bg-gold text-sm font-bold text-ink-gold disabled:opacity-50"
                >
                  {reportBusy ? "Submitting…" : "Submit report"}
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* Give Bottom Sheet (Mobile Money, Peebee Wallet, Card) */}
      {giveOpen && (
        <div className="cp-sheet-backdrop" onClick={() => setGiveOpen(false)}>
          <form
            onSubmit={give}
            role="dialog"
            aria-modal="true"
            aria-label="Give to this cause"
            className="cp-sheet space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="cp-sheet-handle" aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold text-ink">Give to this cause</h2>
              <button
                type="button"
                aria-label="Close give form"
                onClick={() => setGiveOpen(false)}
                className="grid h-10 w-10 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
              >
                <X size={18} aria-hidden />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {presets.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={amount === v}
                  onClick={() => setAmount(v)}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${
                    amount === v ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                  }`}
                >
                  {ugx(v)}
                </button>
              ))}
            </div>

            <label className="block text-xs font-bold text-ink-500">
              Amount (UGX)
              <span className="field-box mt-1 flex items-center rounded-2xl border border-[var(--border-faint)] px-4">
                <input
                  type="number"
                  inputMode="numeric"
                  required
                  min={rules?.minDonationUgx}
                  max={rules?.maxDonationUgx}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="h-12 w-full text-base text-ink outline-none"
                />
              </span>
            </label>

            {rules?.donorTipEnabled && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-ink-500">Add a tip to help Peebee run this (optional)</p>
                <div className="flex flex-wrap gap-2">
                  {[0, 500, 1000, 2000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={tip === v}
                      onClick={() => setTip(v)}
                      className={`rounded-full px-4 py-2 text-sm font-semibold ${
                        tip === v ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                      }`}
                    >
                      {v === 0 ? "No tip" : ugx(v)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="block text-xs font-bold text-ink-500">
              Your name (optional)
              <span className="field-box mt-1 flex items-center rounded-2xl border border-[var(--border-faint)] px-4">
                <input
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  className="h-12 w-full text-base text-ink outline-none"
                />
              </span>
            </label>

            {rules?.allowAnonymous && (
              <label className="flex items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)}
                  className="h-5 w-5"
                />
                Hide my name from the supporters list
              </label>
            )}

            <label className="block text-xs font-bold text-ink-500">
              A message (optional)
              <span className="field-box mt-1 flex items-center rounded-2xl border border-[var(--border-faint)] px-4">
                <input
                  value={message}
                  maxLength={300}
                  onChange={(e) => setMessage(e.target.value)}
                  className="h-12 w-full text-base text-ink outline-none"
                />
              </span>
            </label>

            <div className="space-y-2">
              <p className="text-xs font-bold text-ink-500">Payment method</p>
              <div role="tablist" aria-label="How to pay" className="grid grid-cols-3 gap-2">
                {canMomo && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={method === "momo"}
                    onClick={() => setMethod("momo")}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-bold ${
                      method === "momo" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    <Smartphone size={15} aria-hidden />
                    <span>Mobile money</span>
                  </button>
                )}
                {canWallet && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={method === "wallet"}
                    onClick={() => setMethod("wallet")}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-bold ${
                      method === "wallet" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    <Wallet size={15} aria-hidden />
                    <span>Wallet</span>
                  </button>
                )}
                {canCard && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={method === "card"}
                    onClick={() => setMethod("card")}
                    className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-3 text-xs font-bold ${
                      method === "card" ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    <CreditCard size={15} aria-hidden />
                    <span>Card</span>
                  </button>
                )}
              </div>
            </div>

            {method === "momo" && canMomo && (
              <label className="block text-xs font-bold text-ink-500">
                MTN or Airtel number
                <span className="field-box mt-1 flex items-center rounded-2xl border border-[var(--border-faint)] px-4">
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    autoComplete="tel"
                    placeholder="07XX XXX XXX"
                    value={msisdn}
                    onChange={(e) => setMsisdn(e.target.value)}
                    className="h-12 w-full text-base text-ink outline-none"
                  />
                </span>
              </label>
            )}

            {method === "card" && canCard && (
              <p className="rounded-2xl bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs text-ink-500">
                Pay securely with Visa or Mastercard. You will be redirected to complete card verification and returned
                here automatically.
              </p>
            )}

            {formError && (
              <p role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger-ink">
                {formError}
              </p>
            )}

            {reviewing ? (
              <div className="space-y-3">
                <p className="text-sm font-semibold text-ink">
                  Review gift · {ugx(amount + tip)}
                  {tip > 0 ? ` (includes ${ugx(tip)} tip)` : ""} · {methodLabel} · {cause.title}
                </p>
                <ConfirmationFooter
                  action={{
                    label: `Slide to give UGX ${(amount + tip).toLocaleString("en-UG")}`,
                    busy,
                    disabled: busy,
                    onClick: give,
                  }}
                  onCancel={() => setReviewing(false)}
                />
                <button
                  type="button"
                  onClick={() => setReviewing(false)}
                  className="w-full text-sm font-semibold text-ink-500"
                >
                  Edit
                </button>
              </div>
            ) : (
              <button type="submit" className="min-h-12 w-full rounded-full bg-gold text-base font-bold text-ink-gold">
                Review gift
              </button>
            )}

            <p className="text-center text-xs text-ink-500">
              Money raised is held safely and released to the organizer after checks.
            </p>
          </form>
        </div>
      )}
    </Wrap>
  );
}

function WebCauseWrap({ children }: { children: React.ReactNode; returnTo: string; wide?: boolean }) { return <>{children}</>; }
