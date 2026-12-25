"use client";

/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { useClarionSingleView } from "../clarion/clarion-single-view";
import { useRegisterClarionHeader } from "../clarion/clarion-header-context";
import {
  Bell,
  Plus,
  ScrollText,
  MapPin,
  MessageCircle,
  Share2,
  Megaphone,
  Info,
  PenLine,
  FileText,
  CheckCircle2,
  Flag,
  Target,
  Lightbulb,
  GraduationCap,
  Droplets,
  Trees,
  Bus,
  Stethoscope,
  Store,
  LayoutGrid,
  Link2,
  Users,
  Landmark,
  LockKeyhole,
  ChevronRight,
  Check,
  Copy,
  Undo2,
  UserRound,
  Phone,
  Eye,
  Home,
  ShieldCheck,
  Truck,
  FileCheck2,
  RefreshCw,
  RotateCcw,
  Download,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import {
  PetitionCodeInput,
  PetitionDock,
  PetitionIconTile,
  PetitionProgress,
  PetitionRing,
  PetitionSheet,
  PetitionStatus,
  PetitionSteps,
  PetitionTabs,
  PetitionTile,
  goals,
} from "./PetitionUi";
import { CcChoices, CcConfirm, CcSelect, CcTextField, CcToggle } from "../clarion/circles/controls";
import type { DemoListing } from "../clarion/clarion-practice-data";
import type { PetitionPracticeExtra } from "../clarion/ClarionPracticeExtras";
import { ClarionActionRow, ClarionCommentsDrawer, useClarionEngagement } from "../clarion/ClarionEngagement";
import "./clarion-petitions.css";

const fixture = (d: DemoListing, extraCount = 0) => ({
  title: d.title,
  category: d.tag,
  coverUrl: d.image,
  affectedAreaLabel: d.area,
  statusLabel:
    d.target && d.supporters + extraCount >= d.target ? "Target reached" : "Collecting signatures",
  counts: { eligible: Math.max(0, d.supporters + extraCount) },
  targetSignatures: d.target ?? null,
});
const ICONS = [Lightbulb, GraduationCap, Droplets, Trees, Bus, Stethoscope, Store];
const row = (
  Icon: LucideIcon,
  title: string,
  sub: string | null,
  onClick?: () => void,
  danger = false,
) => (
  <button
    type="button"
    className={"cc-row-btn" + (danger ? " cp-pet-danger-row" : "")}
    disabled={!onClick}
    onClick={onClick}
  >
    <span className={"cc-ico sm " + (danger ? "red" : "grey")} aria-hidden>
      <Icon size={20} />
    </span>
    <span className="cc-sp">
      <span className="cc-t">{title}</span>
      {sub && <span className="cc-s">{sub}</span>}
    </span>
    {onClick && <ChevronRight size={20} aria-hidden className="cp-pet-chev" />}
  </button>
);

/** Practice (demo data) uses the same Petitions screens as live. */
export function PracticePetitionsBrowse({
  listings,
  signed,
  created,
  onOpen,
  onCreate,
  query,
}: {
  listings: DemoListing[];
  signed: (id: string) => boolean;
  created: (id: string) => boolean;
  onOpen: (d: DemoListing) => void;
  onCreate: () => void;
  query: string;
}) {
  const [view, setView] = useState<"browse" | "signed" | "mine" | "notices">("browse");
  const search = "";
  const [filterOpen, setFilterOpen] = useState(false);
  const [topic, setTopic] = useState("all");
  const [area, setArea] = useState("all");
  const [status, setStatus] = useState("all");
  const [showAll, setShowAll] = useState(false);
  useClarionSingleView(view === "notices");
  const topics = Array.from(new Set(listings.map((p) => p.tag)));
  const areas = Array.from(new Set(listings.map((p) => p.area)));
  const filtered = listings.filter(
    (p) =>
      (topic === "all" || p.tag === topic) &&
      (area === "all" || p.area === area) &&
      (status === "all" || status === "open") &&
      [query, search].every(
        (q) =>
          !q.trim() ||
          [p.title, p.tag, p.area, p.summary].some((v) =>
            v.toLowerCase().includes(q.trim().toLowerCase()),
          ),
      ),
  );
  const trending = [...filtered].sort((a, b) => b.supporters - a.supporters);
  const empty = (title: string, sub?: string) => (
    <div className="cp-pet-empty">
      <span>
        <ScrollText size={32} />
      </span>
      <strong>{title}</strong>
      {sub && <p>{sub}</p>}
    </div>
  );
  const tiles = (ds: DemoListing[], compact = false) =>
    ds.map((d) => <PetitionTile key={d.id} petition={fixture(d)} compact={compact} onOpen={() => onOpen(d)} />);
  const filterCount = (topic !== "all" ? 1 : 0) + (area !== "all" ? 1 : 0) + (status !== "all" ? 1 : 0);
  const mine = filtered.filter((p) => created(p.id));
  const mySigned = filtered.filter((p) => signed(p.id));
  useRegisterClarionHeader(
    view !== "notices"
      ? {
          tabs: [
            { value: "browse", label: "Near me" },
            { value: "signed", label: mySigned.length ? `Signed (${mySigned.length})` : "Signed" },
            { value: "mine", label: mine.length ? `Mine (${mine.length})` : "Mine" },
          ].map((t) => ({ id: t.value, label: t.label })),
          activeTab: view,
          onSelectTab: (id) => setView(id as "browse" | "signed" | "mine" | "notices"),
          onOpenFilter: () => setFilterOpen(true),
          filterCount,
          filterAriaLabel: "Filter petitions",
          createAction: { label: "Start a petition", onClick: onCreate },
          notifications: { count: 0, label: "Notices", onClick: () => setView("notices") },
        }
      : null,
  );
  return (
    <section className="cp-pet-wrap cp-pet-home cc" aria-label="Clarion Petitions" data-petitions-ui-practice="browse">
      {view === "notices" && (
        <div className="cp-pet-toolbar">
          <h2>Notices</h2>
        </div>
      )}
      {view === "notices" ? (
        <>
          <div className="cp-pet-empty">
            <span>
              <Bell size={30} />
            </span>
            <strong>No notices yet</strong>
          </div>
          <PetitionDock back={() => setView("browse")} icon={Plus} action={onCreate} label="Start a petition" />
        </>
      ) : (
        <>
          {view === "browse" ? (
            filtered.length ? (
              <>
                <div className="cp-pet-section-head">
                  <h3>Trending</h3>
                  <button type="button" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? "Show less" : "See all"}
                  </button>
                </div>
                <div className={showAll ? "cp-pet-list" : "cp-pet-carousel"}>
                  {tiles(showAll ? trending : trending.slice(0, 5))}
                </div>
                <h3>{area === "all" ? "Near you" : area}</h3>
                {tiles(filtered, true)}
              </>
            ) : (
              empty("No petitions yet", "Try another topic or area.")
            )
          ) : view === "signed" ? (
            mySigned.length ? tiles(mySigned, true) : empty("Nothing signed yet")
          ) : mine.length ? (
            <>
              <h3>Started by me</h3>
              {tiles(mine, true)}
            </>
          ) : (
            empty("No petitions yet", "Start one for your area.")
          )}
        </>
      )}
      {filterOpen && (
        <PetitionSheet title="Filter" close={() => setFilterOpen(false)}>
          <CcChoices
            label="Topic"
            value={topic}
            columns={2}
            onChange={setTopic}
            options={[
              { value: "all", label: "All topics", icon: LayoutGrid },
              ...topics.map((c, i) => ({ value: c, label: c, icon: ICONS[i % ICONS.length] })),
            ]}
          />
          <CcSelect
            label="Area"
            sheetTitle="Area"
            icon={MapPin}
            value={area}
            onChange={setArea}
            options={[{ value: "all", label: "All areas", icon: MapPin }, ...areas.map((a) => ({ value: a, label: a, icon: MapPin }))]}
          />
          <PetitionTabs
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "open", label: "Open" },
              { value: "delivered", label: "Delivered" },
              { value: "all", label: "All" },
            ]}
          />
          <PetitionDock
            action={() => setFilterOpen(false)}
            label={"Show " + filtered.length + " " + (filtered.length === 1 ? "petition" : "petitions")}
          />
        </PetitionSheet>
      )}
    </section>
  );
}

export function PracticePetitionDetail({
  listing,
  signed,
  extra,
  onUpdate,
  onWithdraw,
  onSign,
  onBack,
  feedback,
}: {
  listing: DemoListing;
  signed: boolean;
  extra: PetitionPracticeExtra;
  onUpdate: (e: PetitionPracticeExtra) => void;
  onWithdraw: () => void;
  onSign: () => void;
  onBack: () => void;
  feedback: string;
}) {
  const [tab, setTab] = useState<"overview" | "updates" | "timeline" | "receipt" | "sign" | "manage">("overview");
  const [manageTab, setManageTab] = useState<"overview" | "signers" | "handover">("overview");
  const [sheet, setSheet] = useState<
    "share" | "details" | "goals" | "update" | "amend" | "pdf" | "handover" | "correct" | null
  >(null);
  const [step, setStep] = useState(1);
  const [signerName, setSignerName] = useState("Synthetic Resident");
  const [signerRelation, setSignerRelation] = useState<"resident" | "commuter" | "business_operator">("resident");
  const [assent, setAssent] = useState(false);
  const [disclose, setDisclose] = useState(false);
  const [copied, setCopied] = useState(false);
  const [withdraw, setWithdraw] = useState(false);

  // Full Practice organizer lifecycle simulation state (strictly local synthetic data)
  const [version, setVersion] = useState(1);
  const [simPending, setSimPending] = useState(1);
  const [simApprovedBonus, setSimApprovedBonus] = useState(0);
  const [simWithdrawn, setSimWithdrawn] = useState(0);
  const [simReconsentNeeded, setSimReconsentNeeded] = useState(0);
  const [simUpdates, setSimUpdates] = useState<{ title: string; body: string; status: string }[]>(() =>
    listing.update ? [{ title: "Community update", body: listing.update, status: "Approved (Practice)" }] : [],
  );
  const [newUpdateTitle, setNewUpdateTitle] = useState("");
  const [newUpdateBody, setNewUpdateBody] = useState("");
  const [amendReason, setAmendReason] = useState("");
  const [exportStatus, setExportStatus] = useState<"none" | "pending_approval" | "approved" | "revoked">("none");
  const [handoverStage, setHandoverStage] = useState<"collecting" | "ready" | "submitted" | "acknowledged" | "resolved">(
    "collecting",
  );
  const [handoverRef, setHandoverRef] = useState("");
  const [outcomeNote, setOutcomeNote] = useState("");
  const [simMsg, setSimMsg] = useState<string | null>(null);

  const engagement = useClarionEngagement("petition", listing.id);
  const [comments, setComments] = useState(false);
  const p = fixture(listing, simApprovedBonus);
  const target = p.targetSignatures;
  const pct = target ? Math.min(100, Math.round((100 * p.counts.eligible) / target)) : 0;
  const receiptCode = extra.receiptCode ?? "PRC-PET-" + listing.id.slice(0, 4).toUpperCase() + "-2026";
  const begin = () => {
    setSheet(null);
    setStep(1);
    setAssent(false);
    setDisclose(false);
    setTab("sign");
  };
  const toOverview = () => setTab("overview");
  const share = async () => {
    try {
      await navigator.clipboard.writeText(
        new URL("/clarion/petitions?practice=ui&open=" + encodeURIComponent(listing.id), window.location.origin).href,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const resetSimulation = () => {
    setVersion(1);
    setSimPending(1);
    setSimApprovedBonus(0);
    setSimWithdrawn(0);
    setSimReconsentNeeded(0);
    setExportStatus("none");
    setHandoverStage("collecting");
    setHandoverRef("");
    setOutcomeNote("");
    setSimMsg("Practice simulation reset to initial state.");
  };

  const receiptCard = (
    <section className="cc-card cp-pet-receipt-card" aria-label="Your private receipt">
      <div className="cp-pet-pills">
        <span className="cp-pet-pill cp-pet-pill--ok">
          {simReconsentNeeded > 0 ? "Re-consent needed" : "Counted"}
        </span>
        <span className="cp-pet-pill">v{version}</span>
      </div>
      <strong>{listing.title}</strong>
      <div className="cp-pet-ref">
        <small>Receipt code:</small>
        <span className="cp-pet-code">{receiptCode}</span>
        <button
          type="button"
          className="cc-x"
          aria-label="Copy receipt code"
          onClick={() => void navigator.clipboard?.writeText(receiptCode).catch(() => {})}
        >
          <Copy size={18} aria-hidden />
        </button>
      </div>
    </section>
  );
  const eligible = !listing.eligibility || !!extra.eligibleConfirmed;

  return (
    <article
      className="cp-pet-wrap cp-pet-detail cc"
      data-clarion-practice-detail="petition"
      data-petitions-ui-practice="detail"
      aria-label={listing.title}
    >
      {tab === "sign" ? (
        signed ? (
          <>
            <div className="cp-pet-success">
              <span className="cp-pet-success-mark">
                <Check size={40} strokeWidth={3} aria-hidden />
              </span>
              <h2>Signed!</h2>
              {target && (
                <p>
                  You are signer {p.counts.eligible.toLocaleString("en-UG")} of {target.toLocaleString("en-UG")}
                </p>
              )}
            </div>
            {receiptCard}
            <PetitionProgress petition={p} />
            <PetitionDock icon={Check} action={toOverview} label="Done" />
          </>
        ) : (
          <div className="cp-pet-wizard">
            <PetitionSteps kind="Sign petition" step={step} total={4} />
            <h2 className="cp-pet-step-title">
              {["Your name & phone", "Enter the code", "Where you live", "Confirm"][step - 1]}
            </h2>
            {step === 1 && (
              <>
                <CcTextField label="Full legal name (synthetic Practice name)" value={signerName} onChange={setSignerName} />
                <div className="cc-card cp-pet-rows">
                  {row(Phone, "+256 700 910 000", "Synthetic Practice phone (no real SMS sent)")}
                </div>
              </>
            )}
            {step === 2 && <PetitionCodeInput value="123456" onChange={() => {}} />}
            {step === 3 && (
              <>
                <CcChoices
                  label="Your connection to this area"
                  value={signerRelation}
                  columns={2}
                  onChange={(v) => setSignerRelation(v as "resident" | "commuter" | "business_operator")}
                  options={[
                    { value: "resident", label: "Resident", icon: Home },
                    { value: "commuter", label: "Commuter", icon: Bus },
                    { value: "business_operator", label: "Business operator", icon: Store },
                  ]}
                />
                <div className="cc-card cp-pet-rows">{row(Home, listing.area, "Self-declared Ugandan address (Practice)")}</div>
                {listing.eligibility && (
                  <div className="cc-card">
                    <CcToggle
                      label={"I live in " + listing.area}
                      sub={listing.eligibility}
                      checked={!!extra.eligibleConfirmed}
                      onChange={(on) => onUpdate({ ...extra, eligibleConfirmed: on })}
                    />
                  </div>
                )}
              </>
            )}
            {step === 4 && (
              <>
                <div className="cc-card cp-pet-confirm-head">
                  <strong>{listing.title}</strong>
                  <small>
                    Version {version} · Receiver: {listing.authority ?? "Practice authority"}
                  </small>
                  <small>Digital assent simulation only — never sent to a real authority.</small>
                </div>
                <div className="cc-card cp-pet-rows">
                  <CcToggle icon={PenLine} label="I support this petition" sub="Explicit digital assent" checked={assent} onChange={setAssent} />
                  <CcToggle
                    icon={Eye}
                    label="Share my name and area with the receiver"
                    sub="Explicit disclosure consent"
                    checked={disclose}
                    onChange={setDisclose}
                  />
                  {row(Info, "What is shared", null, () => setSheet("details"))}
                </div>
              </>
            )}
            <PetitionDock
              back={() => (step > 1 ? setStep(step - 1) : toOverview())}
              icon={step === 1 ? Phone : step === 4 ? PenLine : undefined}
              disabled={(step === 3 && !eligible) || (step === 4 && !(assent && disclose))}
              action={() => (step < 4 ? setStep(step + 1) : onSign())}
              label={step === 1 ? "Send code" : step === 2 ? "Confirm code" : step < 4 ? "Next" : "Sign petition"}
            />
          </div>
        )
      ) : tab === "receipt" ? (
        <>
          <div className="cp-pet-toolbar">
            <h2>My signature</h2>
          </div>
          {signed ? (
            <>
              {receiptCard}
              {simReconsentNeeded > 0 && (
                <div className="cc-card cp-pet-rows">
                  {row(RefreshCw, "Petition wording updated (v" + version + ")", "Confirm renewed consent", () => {
                    setSimReconsentNeeded(0);
                    setSimMsg("Renewed consent recorded for v" + version + " (Practice).");
                  })}
                </div>
              )}
              <div className="cc-card cp-pet-rows">
                {row(UserRound, signerName, "+256 700 910 000 · Phone control simulated")}
                {row(MapPin, listing.area, `Self-declared (${signerRelation.replace(/_/g, " ")})`)}
                {row(PenLine, "Correct my details", "Update name before submission", () => setSheet("correct"))}
                {row(Undo2, "Withdraw signature", null, () => setWithdraw(true), true)}
              </div>
            </>
          ) : (
            <div className="cp-pet-empty">
              <span>
                <FileText size={30} />
              </span>
              <strong>Not signed yet</strong>
            </div>
          )}
          <PetitionDock
            back={toOverview}
            action={signed ? toOverview : begin}
            icon={signed ? undefined : PenLine}
            label={signed ? "Done" : "Sign petition"}
          />
        </>
      ) : tab === "manage" ? (
        <>
          <div className="cp-pet-toolbar">
            <h2>Manage (Practice)</h2>
          </div>
          <div className="cc-card cp-pet-manage-head">
            <img src={listing.image} alt="" />
            <div>
              <strong>{listing.title}</strong>
              <small>
                {listing.area} · v{version} · {handoverStage}
              </small>
              <PetitionProgress petition={p} />
            </div>
          </div>
          <PetitionTabs
            label="Practice manage sections"
            value={manageTab}
            onChange={setManageTab}
            options={[
              { value: "overview", label: "Overview" },
              { value: "signers", label: "Reviews & PDF", count: simPending },
              { value: "handover", label: "Handover" },
            ]}
          />
          {simMsg && <PetitionStatus tone="ok">{simMsg}</PetitionStatus>}

          {manageTab === "overview" && (
            <>
              <div className="cp-pet-stats">
                <div className="cp-pet-stat">
                  <strong>{p.counts.eligible}</strong>
                  <span>Eligible</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{simPending}</strong>
                  <span>To review</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{simWithdrawn}</strong>
                  <span>Withdrawn</span>
                </div>
                <div className="cp-pet-stat">
                  <strong>{simReconsentNeeded}</strong>
                  <span>Re-consent</span>
                </div>
              </div>
              <div className="cc-card cp-pet-rows">
                {row(Megaphone, "Add evidence / update", "Simulated privacy review before public display", () =>
                  setSheet("update"),
                )}
                {row(PenLine, "Amend wording & renew consent", `Current version v${version}`, () => setSheet("amend"))}
                {row(FileText, "Preview Public Summary & Restricted PDF", "Watermarked synthetic Practice samples", () =>
                  setSheet("pdf"),
                )}
                {row(RotateCcw, "Reset Practice simulation", "Restore default synthetic state", resetSimulation)}
              </div>
            </>
          )}

          {manageTab === "signers" && (
            <>
              <div className="cc-card cp-pet-detail-list">
                <strong>Shared-phone pending review (Practice)</strong>
                {simPending > 0 ? (
                  <div className="cp-pet-signer">
                    <strong>Synthetic Household Member [PRC-SH-01]</strong>
                    <small>Shared household phone · Pending organizer/staff review (excluded from eligible count)</small>
                    <div className="cp-pet-pair">
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--gold"
                        onClick={() => {
                          setSimPending(0);
                          setSimApprovedBonus((n) => n + 1);
                          setSimMsg("Approved shared-phone signer (eligible count +1).");
                        }}
                      >
                        Approve eligible
                      </button>
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--muted"
                        onClick={() => {
                          setSimPending(0);
                          setSimMsg("Rejected pending signer (eligible count unchanged).");
                        }}
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ) : (
                  <small>No pending signer exceptions right now.</small>
                )}
              </div>
              <div className="cc-card cp-pet-detail-list">
                <strong>Two-person restricted register export (Practice)</strong>
                <div className="cp-pet-pills">
                  <span className="cp-pet-pill cp-pet-pill--gold">Status: {exportStatus.replace(/_/g, " ")}</span>
                </div>
                <small>
                  PRACTICE SAMPLE ONLY — Requester cannot self-approve. An independent reviewer approves the exact package hash before download.
                </small>
                <div className="cp-pet-pair">
                  {exportStatus === "none" || exportStatus === "revoked" ? (
                    <button
                      type="button"
                      className="cp-pet-btn cp-pet-btn--gold"
                      onClick={() => {
                        setExportStatus("pending_approval");
                        setSimMsg("Restricted export requested — awaiting independent reviewer approval.");
                      }}
                    >
                      <ShieldCheck size={16} aria-hidden /> Request export
                    </button>
                  ) : exportStatus === "pending_approval" ? (
                    <button
                      type="button"
                      className="cp-pet-btn cp-pet-btn--gold"
                      onClick={() => {
                        setExportStatus("approved");
                        setSimMsg("Simulated independent reviewer approved restricted export (short-lived link active).");
                      }}
                    >
                      <CheckCircle2 size={16} aria-hidden /> Simulate independent approval
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--gold"
                        onClick={() => setSheet("pdf")}
                      >
                        <Download size={16} aria-hidden /> Preview synthetic PDF
                      </button>
                      <button
                        type="button"
                        className="cp-pet-btn cp-pet-btn--muted"
                        onClick={() => {
                          setExportStatus("revoked");
                          setSimMsg("Restricted export link revoked.");
                        }}
                      >
                        <XCircle size={16} aria-hidden /> Revoke
                      </button>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {manageTab === "handover" && (
            <div className="cc-card cp-pet-rows">
              {row(
                Truck,
                "Simulate handover & authority response",
                `Stage: ${handoverStage}${handoverRef ? " · Ref " + handoverRef : ""}`,
                () => setSheet("handover"),
              )}
              {outcomeNote && row(Flag, "Recorded Practice outcome", outcomeNote)}
            </div>
          )}

          <PetitionDock back={toOverview} action={toOverview} label="Done" />
        </>
      ) : (
        <>
          <div className="cp-pet-detail-hero">
            <img src={listing.image} alt="" />
            <div className="cp-pet-card cp-pet-hero-card">
              <div className="cp-pet-pills">
                <span className="cp-pet-pill cp-pet-pill--gold">{p.statusLabel}</span>
                <span className="cp-pet-pill">{listing.tag}</span>
              </div>
              <h2>{listing.title}</h2>
              <small>
                <MapPin size={14} className="inline" /> {listing.area}
                {listing.authority ? " · " + listing.authority : ""}
              </small>
              <button
                className="cp-pet-plain"
                type="button"
                aria-label="Signature goals"
                onClick={() => setSheet("goals")}
              >
                <PetitionProgress petition={p} markers />
              </button>
            </div>
          </div>
          <div className="cp-pet-tiles">
            <PetitionIconTile label="Comments" icon={MessageCircle} onClick={() => setComments(true)} />
            <PetitionIconTile label="Share" icon={Share2} onClick={() => setSheet("share")} />
            <PetitionIconTile
              label="Updates"
              icon={Megaphone}
              count={simUpdates.length}
              active={tab === "updates"}
              onClick={() => setTab("updates")}
            />
            <PetitionIconTile label="My signature" icon={FileText} onClick={() => setTab("receipt")} />
            <PetitionIconTile label="Manage" icon={Landmark} onClick={() => setTab("manage")} />
          </div>
          <PetitionTabs
            label="Petition views"
            value={tab as "overview" | "updates" | "timeline"}
            onChange={setTab}
            options={[
              { value: "overview", label: "About" },
              { value: "updates", label: "Updates", count: simUpdates.length },
              { value: "timeline", label: "Timeline" },
            ]}
          />
          {tab === "overview" && (
            <section className="cc-card cp-pet-about">
              <h3>What should change?</h3>
              <p>{listing.requestedAction ?? listing.summary}</p>
              <h3>About</h3>
              <p>{listing.story ?? listing.summary}</p>
              <div className="cp-pet-rows">
                {row(Users, listing.organizer, `Organizer · Version ${version}`)}
                {row(Info, "Details", "Who can sign · Privacy · Receiver", () => setSheet("details"))}
              </div>
            </section>
          )}
          {tab === "updates" &&
            (simUpdates.length ? (
              <div className="cp-pet-update-grid">
                {simUpdates.map((u, idx) => (
                  <div key={idx} className="cc-card cp-pet-update">
                    {idx === 0 && listing.updateImage && <img src={listing.updateImage} alt="" />}
                    <strong>{u.title}</strong>
                    <p>{u.body}</p>
                    <small>{u.status}</small>
                  </div>
                ))}
              </div>
            ) : (
              <div className="cp-pet-empty">
                <span>
                  <Megaphone size={30} />
                </span>
                <strong>No updates yet</strong>
              </div>
            ))}
          {tab === "timeline" && (
            <section className="cc-card">
              <div className="cp-pet-timeline">
                <div className="cp-pet-timeline-item">
                  <strong>Started (v{version})</strong>
                  <span>{listing.area}</span>
                </div>
                {simUpdates.map((u, idx) => (
                  <div key={idx} className="cp-pet-timeline-item">
                    <strong>{u.title}</strong>
                    <span>{u.body}</span>
                  </div>
                ))}
                {handoverStage !== "collecting" && (
                  <div className="cp-pet-timeline-item">
                    <strong>Practice handover: {handoverStage}</strong>
                    <span>{handoverRef || outcomeNote || "Simulated delivery lifecycle"}</span>
                  </div>
                )}
                {target &&
                  goals(target)
                    .filter((m) => p.counts.eligible >= m)
                    .map((m) => (
                      <div key={m} className="cp-pet-timeline-item">
                        <strong>{m.toLocaleString("en-UG")} signatures</strong>
                      </div>
                    ))}
              </div>
            </section>
          )}
          <ClarionActionRow state={engagement} onComments={() => setComments(true)} />
          {signed ? (
            <PetitionDock back={onBack} icon={FileText} action={() => setTab("receipt")} label="Signed" sublabel="View receipt" />
          ) : (
            <PetitionDock
              back={onBack}
              icon={PenLine}
              action={begin}
              label="Sign petition"
              sublabel={target ? "Goal " + target.toLocaleString("en-UG") : undefined}
            />
          )}
        </>
      )}

      <ClarionCommentsDrawer
        open={comments}
        onClose={() => setComments(false)}
        title={listing.title}
        kind="petition"
        state={engagement}
        onAction={begin}
      />
      {feedback && feedback !== "Signature added." && <PetitionStatus tone="ok">{feedback}</PetitionStatus>}

      {sheet === "details" && (
        <PetitionSheet title="Details" close={() => setSheet(null)}>
          <div className="cc-card cp-pet-rows">
            {row(Users, "Who can sign", listing.eligibility ?? "Supporters connected to " + listing.area)}
            {row(LockKeyhole, "Privacy", "Name & structured area only are shared; phone is verified for control only")}
            {row(Landmark, "Receiver", listing.authority ?? "Not confirmed yet")}
          </div>
          <PetitionDock action={() => setSheet(null)} label="Done" />
        </PetitionSheet>
      )}
      {sheet === "goals" && (
        <PetitionSheet title="Signature goals" close={() => setSheet(null)}>
          <div className="cp-pet-goal-summary">
            <PetitionRing pct={pct} />
            <div>
              <strong>
                {p.counts.eligible.toLocaleString("en-UG")}
                {target ? " / " + target.toLocaleString("en-UG") : ""}
              </strong>
            </div>
          </div>
          <div className="cc-card">
            {goals(target).map((m) => (
              <div key={m} className="cp-pet-goal" data-reached={p.counts.eligible >= m}>
                {p.counts.eligible >= m ? (
                  <CheckCircle2 size={20} />
                ) : m === target ? (
                  <Flag size={20} />
                ) : (
                  <Target size={20} />
                )}
                <strong>{m.toLocaleString("en-UG")} signatures</strong>
                <small>{p.counts.eligible >= m ? "Reached" : m === target ? "Goal" : "Next"}</small>
              </div>
            ))}
          </div>
          <PetitionDock
            action={signed ? () => setSheet(null) : begin}
            icon={signed ? undefined : PenLine}
            label={signed ? "Done" : "Sign petition"}
          />
        </PetitionSheet>
      )}
      {sheet === "share" && (
        <PetitionSheet
          title="Share preview (Practice)"
          close={() => {
            setSheet(null);
            setCopied(false);
          }}
        >
          <PetitionStatus tone="ok">Practice safe preview: no real SMS, WhatsApp, or emails are sent.</PetitionStatus>
          <div className="cp-pet-choice-grid">
            <button type="button" className="cp-pet-choice" onClick={() => void share()}>
              <span>
                <MessageCircle size={20} />
              </span>
              WhatsApp preview
            </button>
            <button type="button" className="cp-pet-choice" onClick={() => void share()}>
              <span>
                <MessageCircle size={20} />
              </span>
              SMS preview
            </button>
            <button type="button" className="cp-pet-choice" onClick={() => void share()}>
              <span>
                <Link2 size={20} />
              </span>
              Copy Practice link
            </button>
          </div>
          {copied && <PetitionStatus tone="ok">Practice link copied.</PetitionStatus>}
          <PetitionDock action={() => void share()} icon={Link2} label="Copy link" />
        </PetitionSheet>
      )}
      {sheet === "update" && (
        <PetitionSheet title="Post Practice update" close={() => setSheet(null)}>
          <CcTextField label="Title" value={newUpdateTitle} onChange={setNewUpdateTitle} placeholder="Site inspection scheduled" />
          <CcTextField label="Update / evidence note" value={newUpdateBody} onChange={setNewUpdateBody} multiline />
          <PetitionDock
            icon={Megaphone}
            disabled={newUpdateTitle.trim().length < 2}
            label="Save Practice update"
            action={() => {
              setSimUpdates((prev) => [
                { title: newUpdateTitle.trim(), body: newUpdateBody.trim() || "Practice evidence attached.", status: "Pending privacy review (Practice)" },
                ...prev,
              ]);
              setNewUpdateTitle("");
              setNewUpdateBody("");
              setSheet(null);
              setSimMsg("Update added to Practice queue (privacy review required before public display).");
            }}
          />
        </PetitionSheet>
      )}
      {sheet === "amend" && (
        <PetitionSheet title="Amend wording (Practice)" close={() => setSheet(null)}>
          <CcTextField label="Reason for material amendment" value={amendReason} onChange={setAmendReason} placeholder="Clarify road section and timeline" />
          <PetitionDock
            icon={RefreshCw}
            disabled={amendReason.trim().length < 4}
            label="Publish new version"
            action={() => {
              setVersion((v) => v + 1);
              setSimReconsentNeeded(1);
              if (exportStatus === "approved") setExportStatus("revoked");
              setAmendReason("");
              setSheet(null);
              setSimMsg("New version published. Prior export invalidated and signers notified to re-consent.");
            }}
          />
        </PetitionSheet>
      )}
      {sheet === "pdf" && (
        <PetitionSheet title="Practice PDF Preview" close={() => setSheet(null)}>
          <div className="cc-card cp-pet-detail-list">
            <span className="cp-pet-pill cp-pet-pill--gold">PRACTICE SAMPLE — SYNTHETIC DATA ONLY — NOT SUBMITTED</span>
            <strong>Public Summary PDF</strong>
            <small>
              {listing.title} · v{version} · {p.counts.eligible} eligible · {simPending} pending · {simWithdrawn} withdrawn · ZERO personal signer details.
            </small>
            <strong>Restricted Register PDF ({exportStatus})</strong>
            <small>
              {exportStatus === "approved"
                ? "Independently approved synthetic register ready for simulated handover. Never sent to any real authority."
                : "Locked until two-person independent approval is completed in Reviews & PDF."}
            </small>
          </div>
          <PetitionDock action={() => setSheet(null)} label="Done" />
        </PetitionSheet>
      )}
      {sheet === "handover" && (
        <PetitionSheet title="Practice Handover Lifecycle" close={() => setSheet(null)}>
          <CcTextField label="Simulated office reference / stamp" value={handoverRef} onChange={setHandoverRef} placeholder="PRC-STAMP-2026-01" />
          <CcTextField label="Simulated authority response / outcome" value={outcomeNote} onChange={setOutcomeNote} multiline placeholder="Council committee scheduled repair works." />
          <div className="cp-pet-pair">
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              onClick={() => {
                setHandoverStage("submitted");
                setSimMsg("Simulated submission recorded (awaiting acknowledgment).");
              }}
            >
              1. Submitted
            </button>
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--muted"
              onClick={() => {
                setHandoverStage("acknowledged");
                setSimMsg("Simulated authority acknowledgment recorded.");
              }}
            >
              2. Acknowledged
            </button>
            <button
              type="button"
              className="cp-pet-btn cp-pet-btn--gold"
              onClick={() => {
                setHandoverStage("resolved");
                setSheet(null);
                setSimMsg("Simulated official response & resolved outcome recorded.");
              }}
            >
              3. Resolved
            </button>
          </div>
        </PetitionSheet>
      )}
      {sheet === "correct" && (
        <PetitionSheet title="Correct my Practice details" close={() => setSheet(null)}>
          <CcTextField label="Full legal name" value={signerName} onChange={setSignerName} />
          <PetitionDock
            icon={FileCheck2}
            disabled={!signerName.trim()}
            label="Save correction"
            action={() => {
              setSheet(null);
              setSimMsg("Signer details corrected in Practice receipt.");
            }}
          />
        </PetitionSheet>
      )}
      <CcConfirm
        open={withdraw}
        icon={Undo2}
        title="Withdraw signature?"
        body="You can sign again later."
        confirmLabel="Withdraw"
        cancelLabel="Keep"
        onCancel={() => setWithdraw(false)}
        onConfirm={() => {
          setWithdraw(false);
          setSimWithdrawn((n) => n + 1);
          onWithdraw();
          setTab("overview");
        }}
      />
    </article>
  );
}
