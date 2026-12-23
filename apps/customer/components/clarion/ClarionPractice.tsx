"use client";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { ClarionGroupRoom } from "./ClarionGroupRoom";
import { ClarionGroupsPracticeHome, ClarionGroupsPracticeCreate } from "./ClarionGroupsPractice";
import { ArrowUpDown, Bell, CalendarClock, Check, ChevronDown, Clock, HandHeart, Heart, MapPin, MessageCircle, Plus, Send, Share2, ShieldCheck, Sparkles, Users, UsersRound } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { CLARION_SECTIONS, type ClarionSection } from "../../lib/clarion-nav";
import { initialGroups, ME, type DsLaGroup } from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import {
  readClarionPracticeSlice,
  resetClarionPracticeProgress,
  writeClarionPracticeSlice,
} from "../../lib/practice/clarion-session";
import { BottomDrawer } from "../BottomDrawer";
import { AvatarStack, CampaignCard, CircleCard, GoldBar, GroupCard, PetitionCard, ProjectCard } from "./ClarionCards";
import {
  ApprovalGroupCard,
  PetitionPracticePanel,
  PracticeSessionBar,
  PrivateCampaignGate,
  ProjectResourcesCard,
  type ApprovalGroupStatus,
  type PetitionPracticeExtra,
} from "./ClarionPracticeExtras";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { useClarionSingleView } from "./clarion-single-view";
import { circleCardProps, DsLaPractice } from "./DsLaPractice";
import { DEMO_ACTIONS, DEMO_LISTINGS, DEMO_TEMPLATES, withPracticeListingResponses, type DemoAction, type DemoListing } from "./clarion-practice-data";
import { ClarionLanding, ClarionDiscoveryHeading, practiceAreaMatches } from "./ClarionLanding";
import { ClarionPracticeCelebrationsEntry } from "./ClarionCelebrationsPractice";
import { ClarionMilestonesSetup } from "./ClarionMilestonesSetup";
import { ClarionUpdatesSheet, LatestUpdateCard, useUpdatesSheet } from "./ClarionUpdates";
import { ClarionProjectDetail, type ProjectDetailModel } from "./ClarionProjectDetail";
import { practiceMilestoneUnit, practiceUpdatesFor, PRACTICE_DEFAULT_MILESTONES } from "./clarion-updates-practice";
import type { ClarionCommentPolicy } from "@peebee/shared";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import { ClarionCommentRules, ClarionCommentsDrawer, ClarionEngagementBar, useClarionEngagement, type ClarionKind } from "./ClarionEngagement";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { ClarionPetitionsHub } from "../clarion-petitions/ClarionPetitionsHub";

const AMOUNTS = [5_000, 10_000, 25_000];
const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
const noun = { projects: "Project", campaigns: "Campaign", petitions: "Petition", groups: "Group", dsla: "Circle" } as const;
const startLabel = (id: ClarionSection) => `Start a ${noun[id]}`;
const KIND: Record<Exclude<ClarionSection, "dsla">, ClarionKind> = { campaigns: "campaign", projects: "project", petitions: "petition", groups: "group" };
type Responses = Partial<Record<string, Partial<Record<DemoAction, number>>>>;
type Pending = { section: ClarionSection; open?: string; create?: boolean } | null;

const matches = (query: string, ...fields: (string | undefined)[]) => {
  const q = query.trim().toLowerCase();
  return !q || fields.some(field => field?.toLowerCase().includes(q));
};

export function ListingCard({ listing, onOpen, signed }: { listing: DemoListing; onOpen: () => void; signed?: boolean }) {
  switch (listing.section) {
    case "campaigns": return <CampaignCard item={listing} onOpen={onOpen} />;
    case "projects": return <ProjectCard item={listing} onOpen={onOpen} />;
    case "petitions": return <PetitionCard item={listing} onOpen={onOpen} signed={signed} />;
    case "groups": return <GroupCard item={listing} onOpen={onOpen} />;
  }
}

export function ClarionPractice({ section, onHome, query, projectFilter, initialOpen }: { section: ClarionSection; onHome: boolean; query: string; projectFilter: string; initialOpen?: string }) {
  const router = useRouter();
  const [responses, setResponses] = useState<Responses>(() => {
    return (readClarionPracticeSlice<Responses>("responses") ?? {}) as Responses;
  });
  const [published, setPublished] = useState<DemoListing[]>([]);
  const [groups, setGroups] = useState<DsLaGroup[]>(() => {
    const saved = readClarionPracticeSlice<{ groups?: DsLaGroup[] }>("circles");
    return saved?.groups?.length ? saved.groups : initialGroups();
  });
  useEffect(() => {
    writeClarionPracticeSlice("responses", responses as Record<string, Record<string, number>>);
  }, [responses]);
  const [pending, setPending] = useState<Pending>(null);
  // An item attached to a stream or live discovery card links here with ?open=<id>, straight to its detail.
  const params = useSearchParams();
  const openParam = initialOpen ?? params.get("open");
  const startParam = params.get("start") === "1" && !onHome && section === "projects";
  const [seenOpen, setSeenOpen] = useState<string | null>(null);
  if (openParam !== seenOpen) {
    setSeenOpen(openParam);
    if (openParam) {
      if (section === "dsla") {
        const resolved = openParam === "circle" ? "katabi" : openParam;
        if (groups.some((g) => g.id === resolved)) setPending({ section: "dsla", open: resolved });
      } else if (DEMO_LISTINGS.some((item) => item.id === openParam && item.section === section)) {
        setPending({ section, open: openParam });
      }
    }
  }
  const [startSheet, setStartSheet] = useState(false);

  function resetAllPractice() {
    resetClarionPracticeProgress();
    setResponses({});
    setPublished([]);
    setGroups(initialGroups());
  }

  function go(next: Pending) {
    setPending(next);
    setStartSheet(false);
    // Campaigns are created on the Clarion campaign form, the same screen as outside practice.
    if (next) router.push(next.create && next.section === "campaigns" ? "/clarion/campaigns/new" : CLARION_SECTIONS.find(item => item.id === next.section)!.href);
  }

  // Clarion module links stay in the bottom nav on Home; creation actions live on the page.
  useRegisterNavPrimaryAction(null);

  // Forget a pending open/create once the person moves to another section.
  if (pending && !onHome && pending.section !== section) setPending(null);
  const take = pending && pending.section === section && !onHome ? pending : null;
  return (
    <>
      {onHome ? (
        <ClarionPracticeHome {...{ responses, published, groups }} open={(s, id) => go({ section: s, open: id })} start={section => go({ section, create: true })} />
      ) : section === "dsla" ? (
        <DsLaPractice key={`dsla-${take?.open ?? ""}-${take?.create ? 1 : 0}`} groups={groups} setGroups={setGroups} query={query} initialId={take?.open} initialCreating={take?.create} />
      ) : section === "petitions" && !isCustomerUiPractice() ? (
        <ClarionPetitionsHub
          environment="practice"
          query={query}
          initialOpenSlug={take?.open === "streetlights" ? "streetlights-for-nakiwogo" : take?.open}
          initialCreating={Boolean(take?.create)}
        />
      ) : (
        <PracticeSection key={`${section}-${take?.open ?? ""}-${take?.create || startParam ? 1 : 0}`} {...{ section, responses, setResponses, published, setPublished, query, projectFilter }} initialOpen={take?.open} initialCreating={take?.create || startParam} onReset={resetAllPractice} />
      )}
      <BottomDrawer isOpen={startSheet} onClose={() => setStartSheet(false)} title="Start something new">
        <div className="clr-start-grid">
          {CLARION_SECTIONS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => go({ section: id, create: true })}>
              <span className="ph-icon-chip"><Icon size={24} strokeWidth={2} aria-hidden /></span>
              <span>{startLabel(id)}</span>
            </button>
          ))}
        </div>
      </BottomDrawer>
    </>
  );
}

function SectionHeading({ id, children }: { id: ClarionSection; children: ReactNode }) {
  const { href, icon: Icon } = CLARION_SECTIONS.find(item => item.id === id)!;
  return <div className="clr-sec"><h2><Icon aria-hidden />{children}</h2><Link href={href}>See all <span aria-hidden>›</span></Link></div>;
}

function ClarionPracticeHome({ responses, published, groups, open, start }: { responses: Responses; published: DemoListing[]; groups: DsLaGroup[]; open: (section: ClarionSection, id: string) => void; start: (section: ClarionSection) => void }) {
  const [area, setArea] = useState("");
  const listings = [...published, ...DEMO_LISTINGS].filter(item => practiceAreaMatches(item.area, area));
  const circles = groups.filter(g => g.members.includes(ME));
  // Private Circles and sample celebrations are not part of public local rankings.
  const sections = ["projects", "campaigns", "petitions", "groups"] as const;
  return (
    <div className="clr-home">
      <ClarionLanding practice onStart={start} />
      <ClarionDiscoveryHeading practice area={area} setArea={setArea} />
      {sections.map(id => {
        const label = CLARION_SECTIONS.find(section => section.id === id)!.label;
        const items = listings.filter(item => item.section === id);
        if (!items.length) return null;
        return <section key={id} aria-label={label}>
          <SectionHeading id={id}>{label}{area ? ` in ${area}` : ""}</SectionHeading>
          <div className={`clr-rail ${id === "petitions" ? "clr-rail--wide" : ""}`}>{items.map(item => <ListingCard key={item.id} listing={withPracticeListingResponses(item, responses[item.id])} signed={!!responses[item.id]?.sign} onOpen={() => open(id, item.id)} />)}</div>
        </section>;
      })}
      {!listings.length && <p role="status" className="clr-empty">No sample listings in this area. Try another area.</p>}
      <ClarionPracticeCelebrationsEntry />
      {!!circles.length && <section aria-label="Your private Practice Circles">
        <SectionHeading id="dsla">Your private Practice Circles</SectionHeading>
        <div className="clr-rail clr-rail--wide">{circles.map(g => <CircleCard key={g.id} {...circleCardProps(g)} onOpen={() => open("dsla", g.id)} />)}</div>
      </section>}
    </div>
  );
}

function PracticeSection({ section, responses, setResponses, published, setPublished, query, projectFilter, initialOpen, initialCreating, onReset }: {
  section: Exclude<ClarionSection, "dsla">;
  responses: Responses;
  setResponses: Dispatch<SetStateAction<Responses>>;
  published: DemoListing[];
  setPublished: Dispatch<SetStateAction<DemoListing[]>>;
  query: string;
  projectFilter: string;
  initialOpen?: string;
  initialCreating?: boolean;
  onReset: () => void;
}) {
  const review = useClarionPracticeReview();
  const router = useRouter();
  const all = [...published, ...DEMO_LISTINGS];
  const [opened, setOpened] = useState<DemoListing | null>(() => all.find(item => item.id === initialOpen) ?? null);
  const [action, setAction] = useState<DemoAction | null>(null);
  const [amount, setAmount] = useState(10_000);
  const [pledgeOpen, setPledgeOpen] = useState(false);
  const pledgeTrigger = useRef<HTMLElement | null>(null);
  const browseScroll = useRef(0);
  const [feedback, setFeedback] = useState("");
  const [creating, setCreating] = useState(!!initialCreating);
  const [milestones, setMilestones] = useState(PRACTICE_DEFAULT_MILESTONES);
  const [commentPolicy, setCommentPolicy] = useState<ClarionCommentPolicy>("public");
  const [unlockedPrivate, setUnlockedPrivate] = useState<Record<string, boolean>>(() => {
    return readClarionPracticeSlice<Record<string, boolean>>("projects") ?? {};
  });
  const [reservedResources, setReservedResources] = useState<Record<string, Record<string, boolean>>>(() => {
    const saved = readClarionPracticeSlice<{ reserved?: Record<string, Record<string, boolean>> }>("projects");
    return saved?.reserved ?? {};
  });
  const [petitionExtras, setPetitionExtras] = useState<Record<string, PetitionPracticeExtra>>(() => {
    return readClarionPracticeSlice<Record<string, PetitionPracticeExtra>>("petitions") ?? {};
  });
  const [groupApprovals, setGroupApprovals] = useState<Record<string, ApprovalGroupStatus>>(() => {
    return readClarionPracticeSlice<Record<string, ApprovalGroupStatus>>("groups") ?? {};
  });
  useEffect(() => {
    writeClarionPracticeSlice("projects", { ...unlockedPrivate, reserved: reservedResources });
  }, [unlockedPrivate, reservedResources]);
  useEffect(() => {
    writeClarionPracticeSlice("petitions", petitionExtras);
  }, [petitionExtras]);
  useEffect(() => {
    writeClarionPracticeSlice("groups", groupApprovals);
  }, [groupApprovals]);
  useClarionSingleView(!!opened || creating);
  const templates = DEMO_TEMPLATES.filter(option => option.section === section && !published.some(listing => listing.id === option.id));
  const template = templates[0] ?? null;

  function handleReset() {
    onReset();
    setUnlockedPrivate({});
    setReservedResources({});
    setPetitionExtras({});
    setGroupApprovals({});
    setFeedback("Practice progress reset.");
  }

  function restorePledgeFocus() {
    setPledgeOpen(false);
    requestAnimationFrame(() => pledgeTrigger.current?.focus({ preventScroll: true }));
  }
  function browse() {
    if (pledgeOpen) { restorePledgeFocus(); return; }
    setOpened(null); setAction(null); setFeedback(""); setCreating(false);
    requestAnimationFrame(() => document.querySelector(".customer-content-pane")?.scrollTo({ top: browseScroll.current }));
  }
  function open(listing: DemoListing) {
    browseScroll.current = document.querySelector(".customer-content-pane")?.scrollTop ?? 0;
    setOpened(listing); setAction(null); setAmount(10_000); setPledgeOpen(false); setFeedback("");
    requestAnimationFrame(() => document.querySelector(".customer-content-pane")?.scrollTo({ top: 0 }));
  }

  function record(kind: DemoAction, value: number) {
    if (!opened) return;
    const id = opened.id;
    setResponses(current => current[id]?.[kind] ? current : { ...current, [id]: { ...current[id], [kind]: value } });
    setPracticeClarionSupporter(KIND[opened.section], id);
    if (kind === "sign") {
      setPetitionExtras(prev => ({ ...prev, [id]: { ...(prev[id] ?? {}), withdrawn: false } }));
    }
    setFeedback(DEMO_ACTIONS[kind].done);
    setAction(null);
  }

  function run(kind: DemoAction) {
    if (!opened || responses[opened.id]?.[kind]) return;
    setFeedback("");
    if (kind === "give") {
      if (opened.section === "campaigns") {
        pledgeTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setPledgeOpen(true);
        return;
      }
      if (action !== "give") { setAction("give"); return; }
      review({ type: "payment", name: opened.title, purpose: "Project donation", amount, onConfirm: () => record("give", amount) });
    } else if (kind === "paid") {
      review({ type: "payment", name: opened.title, purpose: "First month of membership", amount: opened.fee ?? 10_000, onConfirm: () => record("paid", 1) });
    } else if (kind === "sign") {
      if (opened.eligibility && !petitionExtras[opened.id]?.eligibleConfirmed) {
        setFeedback("Confirm the Practice eligibility criteria before signing.");
        document.getElementById("practice-petition-eligibility")?.focus();
        return;
      }
      review({ type: "signature", name: opened.title, description: opened.summary, onConfirm: () => record("sign", 1) });
    } else record(kind, 1);
  }

  function publish() {
    if (!template) return;
    setPublished(current => current.some(listing => listing.id === template.id) ? current : [template, ...current]);
    setPracticeClarionPolicy(KIND[template.section], template.id, commentPolicy);
    setCreating(false);
    open(template);
    setFeedback("Published.");
  }

  const isLockedPrivateCampaign = Boolean(opened && opened.section === "campaigns" && opened.visibility === "private" && !unlockedPrivate[opened.id]);
  const pendingActions = opened ? opened.actions.filter(kind => !responses[opened.id]?.[kind]) : [];
  const main = action ?? (opened?.section === "campaigns" && pendingActions.includes("give") ? "give" : pendingActions[0]) ?? null;
  const done = opened && !main ? DEMO_ACTIONS[opened.actions[0]].selected : null;

  useRegisterNavBack(!!opened || creating, browse, 5);
  useRegisterNavPrimaryAction(
    creating && section==="groups" ? null : creating ? { tone: "gold", label: "Publish", sublabel: template ? `New ${noun[section].toLowerCase()}` : undefined, icon: Send, disabled: !template, onClick: publish }
      : opened && !isLockedPrivateCampaign ? main ? {
        tone: "gold",
        label: main === "give" && opened.section === "campaigns" ? "Pledge" : main === "give" && action === "give" ? "Continue" : main === "paid" ? "Join" : DEMO_ACTIONS[main].label,
        detail: main === "give" && action === "give" ? money(amount) : main === "paid" ? `${money(opened.fee ?? 10_000)} / month` : undefined,
        icon: main === "give" ? HandHeart : main === "join" || main === "paid" ? UsersRound : main === "rsvp" ? CalendarClock : undefined,
        onClick: () => run(main),
      } : { tone: "gold", label: done ?? "Done", disabled: true, onClick: () => {} }
      : null,
    1,
  );

  if (creating && section==="groups" && template) return <ClarionGroupsPracticeCreate template={template} onCancel={browse} onPublish={listing=>{
    setPublished(current => [listing,...current.filter(item=>item.id!==listing.id)]);
    setResponses(current=>({...current,[listing.id]:{...current[listing.id],join:1,...(listing.fee?{paid:1}:{})}}));
    setPracticeClarionPolicy("group",listing.id,commentPolicy);
    setCreating(false);open(listing);setFeedback("Your Practice group is ready.");
  }}/>;
  if (creating) return (
    <section className="clr-create" aria-label={`New ${noun[section].toLowerCase()}`}>
      <h2 className="clr-h2">New {noun[section].toLowerCase()}</h2>
      {template ? <ListingCard listing={template} onOpen={() => {}} /> : <p className="clr-empty">Already published</p>}
      {template && <ClarionMilestonesSetup value={milestones} onChange={setMilestones} goal={template.goal ?? template.target ?? 0} unit={practiceMilestoneUnit(section)} />}
      {template && <ClarionCommentRules kind={KIND[section]} value={commentPolicy} onChange={setCommentPolicy} />}
    </section>
  );

  if (opened) {
    const withResp = withPracticeListingResponses(opened, responses[opened.id]);
    if (opened.section === "projects") {
      return (
        <div className="space-y-3">
          <PracticeSessionBar onReset={handleReset} />
          <PracticeProjectView
            listing={withResp}
            action={action}
            amount={amount}
            setAmount={setAmount}
            feedback={feedback}
            volunteered={!!responses[opened.id]?.volunteer}
            onBack={browse}
            onFund={main ? () => run(main) : undefined}
            onVolunteerToggle={() => run("volunteer")}
            reserved={reservedResources[opened.id] ?? {}}
            onToggleReserve={(resId) =>
              setReservedResources(prev => ({
                ...prev,
                [opened.id]: { ...(prev[opened.id] ?? {}), [resId]: !prev[opened.id]?.[resId] },
              }))
            }
          />
        </div>
      );
    }
    if (opened.section === "campaigns") {
      if (isLockedPrivateCampaign) {
        return (
          <div className="space-y-3">
            <PracticeSessionBar onReset={handleReset} />
            <PrivateCampaignGate
              listing={opened}
              onUnlock={() => setUnlockedPrivate(prev => ({ ...prev, [opened.id]: true }))}
            />
          </div>
        );
      }
      return (
        <div className="space-y-3">
          <PracticeSessionBar onReset={handleReset} />
          <PracticeCampaignView
            key={opened.id}
            listing={withResp}
            feedback={feedback}
            secondary={pendingActions.filter(kind => kind !== main)}
            run={run}
            onGive={pendingActions.includes("give") ? () => run("give") : undefined}
          />
          {pledgeOpen && <CampaignPledgeSheet title={opened.title} onClose={restorePledgeFocus} onContinue={selected => {
            setPledgeOpen(false);
            review({ type: "payment", name: opened.title, purpose: "Campaign donation", amount: selected, onConfirm: () => record("give", selected) });
          }} />}
        </div>
      );
    }
    if (opened.section === "groups") {
      return (
        <div className="space-y-3">
          <PracticeSessionBar onReset={handleReset} />
          <PracticeGroupView
            listing={withResp}
            joined={!!(responses[opened.id]?.join || responses[opened.id]?.paid)}
            feedback={feedback}
            onJoin={main ? () => run(main) : undefined}
            approvalStatus={groupApprovals[opened.id] ?? "none"}
            setApprovalStatus={(next) => setGroupApprovals(prev => ({ ...prev, [opened.id]: next }))}
          />
        </div>
      );
    }
    return (
      <div className="space-y-3">
        <PracticeSessionBar onReset={handleReset} />
        <ListingDetail
          listing={withResp}
          action={action}
          amount={amount}
          setAmount={setAmount}
          feedback={feedback}
          secondary={pendingActions.filter(kind => kind !== main)}
          run={run}
          onAction={main ? () => run(main) : undefined}
          signed={!!responses[opened.id]?.sign}
          petitionExtra={petitionExtras[opened.id] ?? {}}
          onPetitionExtraChange={(next) => {
            if (next.eligibleConfirmed !== petitionExtras[opened.id]?.eligibleConfirmed) setFeedback("");
            setPetitionExtras(prev => ({ ...prev, [opened.id]: next }));
          }}
          onWithdrawSignature={() => {
            setResponses(current => {
              const entry = { ...(current[opened.id] ?? {}) };
              delete entry.sign;
              return { ...current, [opened.id]: entry };
            });
            setFeedback("Practice signature withdrawn.");
          }}
        />
      </div>
    );
  }

  if(section==="groups") {
    const groupListings=all.filter(listing=>listing.section==="groups"&&(listing.visibility!=="private"||published.some(p=>p.id===listing.id))&&matches(query,listing.title,listing.area,listing.tag,listing.summary));
    return <ClarionGroupsPracticeHome groups={groupListings.map(g=>withPracticeListingResponses(g,responses[g.id]))} joined={id=>!!(responses[id]?.join||responses[id]?.paid)} pending={id=>groupApprovals[id]==="pending"} onOpen={g=>open(all.find(item=>item.id===g.id)??g)} onCreate={()=>{if(template)setCreating(true);else{setFeedback("Reset Practice to create another sample group.");const existing=published.find(p=>p.section==="groups");if(existing)open(existing);}}}/>;
  }
  const listings = all.filter(listing => listing.section === section && listing.visibility !== "private" && matches(query, listing.title, listing.area, listing.tag, listing.summary)
    && (section !== "projects" || projectFilter === "all" || (projectFilter === "give" && listing.actions.includes("give")) || (projectFilter === "volunteer" && listing.actions.includes("volunteer"))));
  return (
    <ul className="clr-list" aria-label={CLARION_SECTIONS.find(item => item.id === section)!.label}>
      {listings.map(listing => <li key={listing.id}><ListingCard listing={withPracticeListingResponses(listing, responses[listing.id])} signed={!!responses[listing.id]?.sign} onOpen={() => open(listing)} /></li>)}
      {!listings.length && <li className="clr-empty">No matches</li>}
    </ul>
  );
}

function PracticeGroupView({ listing, joined, feedback, onJoin, approvalStatus, setApprovalStatus }: {
  listing: DemoListing; joined: boolean; feedback: string; onJoin?: () => void;
  approvalStatus: ApprovalGroupStatus; setApprovalStatus: (next: ApprovalGroupStatus) => void;
}) {
  const sheet = useUpdatesSheet();
  const source = {
    mode: "practice" as const, key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: "groups", title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, supporters: listing.supporters }),
  };
  const membership=<section className="grp-panel space-y-3" aria-label="Membership">
    <h3 className="grp-section-title">Membership</h3>
    <div className="grp-panel grp-status"><Users size={21} aria-hidden/><div><strong>{listing.fee?"Standard":"Free"}</strong><p className="clr-meta">{listing.fee ? money(listing.fee)+" a month · Practice dues" : "Chat and free posts"}</p></div><span className="grp-badge">{joined?"Joined":listing.fee?"Practice":"Free"}</span></div>
    <p className="clr-meta">No real membership, payment, or notification is created.</p>
    {onJoin&&!joined&&listing.visibility!=="approval"&&<button type="button" className="clr-btn clr-btn--gold w-full" onClick={onJoin}>Join group<ChevronDown size={18} aria-hidden/></button>}
    {(feedback||joined)&&<p role="status" className="clr-feedback">{feedback||"Practice membership active."}</p>}
  </section>;
  const info=<div className="grp-panel space-y-2"><p>{listing.summary}</p><dl className="grp-facts"><div><dt>Members</dt><dd>{listing.supporters}</dd></div><div><dt>Joining</dt><dd>{listing.visibility==="approval"?"Approval":listing.visibility==="private"?"Invite only":"Open"}</dd></div><div><dt>Area</dt><dd>{listing.area}</dd></div></dl><div className="flex items-center gap-2 text-xs"><AvatarStack people={listing.people} count={listing.supporters}/> <span>Fictional members</span></div></div>;
  return <article className="grp-ui grp-practice-detail space-y-3" aria-labelledby="group-title" data-groups-practice-redesign="detail">
    {!joined?<div className="grp-panel grp-preview"><div className="grp-cover-wrap"><img className="grp-cover" src={listing.image} alt=""/><span className="grp-overlay-badge">{listing.visibility==="approval"?"Approval":listing.visibility==="private"?"Invite only":"Open"}</span></div><h1 className="page-title" id="group-title">{listing.title}</h1><p className="clr-meta"><MapPin aria-hidden/>{listing.area}</p><div className="flex items-center gap-2 text-xs"><AvatarStack people={listing.people} count={listing.supporters}/><span>{listing.supporters} example members</span></div><p>{listing.summary}</p></div>:
    <div className="grp-room-head"><div className="grp-room-profile"><div className="grp-room-image"><img className="grp-cover" src={listing.image} alt=""/></div><div><h1 className="page-title" id="group-title">{listing.title}</h1><span className="clr-meta"><strong>{listing.supporters}</strong> example members · Practice</span></div></div></div>}
    {listing.visibility==="approval"&&!joined&&<ApprovalGroupCard status={approvalStatus} joined={joined} fee={listing.fee} onRequest={()=>setApprovalStatus("pending")} onSimulateApprove={()=>setApprovalStatus("approved")} onSimulateReject={()=>setApprovalStatus("rejected")} onPayDues={onJoin}/>}
    {!joined&&membership}
    <section className="space-y-3" aria-label="Group activity">
      <ClarionGroupRoom key={listing.id} joined={joined} growers={listing.id==="garden"} image={listing.updateImage??listing.image} info={info}/>
      <LatestUpdateCard image={listing.updateImage} text={listing.update} onOpen={sheet.show}/>
      <ClarionEngagementBar type="group" id={listing.id} kind="group" title={listing.title} share={{url:`/clarion/groups?practice=ui&open=${encodeURIComponent(listing.id)}`,title:listing.title,text:"Try this fictional group in Clarion Practice."}}/>
    </section>
    {joined&&membership}
    <ClarionUpdatesSheet open={sheet.open} onClose={sheet.hide} title={listing.title} source={source}/>
  </article>;
}

function ListingDetail({ listing, action, amount, setAmount, feedback, secondary, run, onAction, signed, petitionExtra, onPetitionExtraChange, onWithdrawSignature }: {
  listing: DemoListing; action: DemoAction | null; amount: number; setAmount: (value: number) => void;
  feedback: string; secondary: DemoAction[]; run: (kind: DemoAction) => void; onAction?: () => void;
  signed?: boolean; petitionExtra?: PetitionPracticeExtra; onPetitionExtraChange?: (next: PetitionPracticeExtra) => void; onWithdrawSignature?: () => void;
}) {
  const { raised = 0, supporters } = listing;
  const value = listing.goal ? Math.min(100, Math.round((raised / listing.goal) * 100)) : listing.target ? Math.min(100, Math.round((supporters / listing.target) * 100)) : 0;
  const sheet = useUpdatesSheet();
  const source = {
    mode: "practice" as const, key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: listing.section, title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, raised, goal: listing.goal, target: listing.target, supporters }),
  };
  return (
    <article className="clr-detail clarion-immersive-detail" data-clarion-practice-detail="petition" aria-labelledby="clr-detail-title">
      <div className="clr-detail-cover"><img src={listing.image} alt="" />{listing.tag && <span className="clr-glass-chip">{listing.tag}</span>}{listing.stage && <span className="clr-stage clr-stage--detail"><span>{listing.stage}</span></span>}</div>
      <h2 id="clr-detail-title" className="clr-detail-title">{listing.title}</h2>
      <p className="clr-meta"><MapPin aria-hidden />{listing.area} · {listing.organizer}</p>
      <div className="clr-stat">
        {listing.goal ? <>
          <p className="clr-stat-big"><b>{money(raised)}</b><span>of {money(listing.goal)}</span></p>
          <GoldBar value={value} label="Funding progress" />
          <p className="clr-stat-row"><span><UsersRound aria-hidden />{supporters} supporters</span>{listing.daysLeft !== undefined && <span><CalendarClock aria-hidden />{listing.daysLeft} days left</span>}</p>
        </> : listing.target ? <>
          <p className="clr-stat-big"><b>{supporters.toLocaleString("en-UG")}</b><span>of {listing.target.toLocaleString("en-UG")} signatures</span></p>
          <GoldBar value={value} label="Signatures" />
        </> : <p className="clr-stat-row clr-stat-row--group"><AvatarStack people={listing.people} count={supporters} /><span><b>{supporters}</b> members</span></p>}
      </div>
      <p className="clr-summary">{listing.summary}</p>
      {listing.section === "petitions" && onPetitionExtraChange && onWithdrawSignature && (
        <PetitionPracticePanel
          listing={listing}
          signed={!!signed}
          extra={petitionExtra ?? {}}
          onUpdate={onPetitionExtraChange}
          onWithdraw={onWithdrawSignature}
        />
      )}
      <ClarionEngagementBar type={KIND[listing.section]} id={listing.id} kind={KIND[listing.section]} title={listing.title} onAction={onAction}
        share={{ url: `/clarion/${listing.section}?practice=ui&open=${encodeURIComponent(listing.id)}`, title: listing.title, text: `${listing.title} · ${listing.area}. Try this fictional listing in Peebee Clarion Practice.` }} />
      <LatestUpdateCard image={listing.updateImage} text={listing.update} onOpen={sheet.show} />
      <ClarionUpdatesSheet open={sheet.open} onClose={sheet.hide} title={listing.title} source={source} />
      {action === "give" && (
        <div className="clr-amounts" role="group" aria-label="Amount">
          {AMOUNTS.map(option => <button key={option} type="button" aria-pressed={option === amount} onClick={() => setAmount(option)}>{money(option)}</button>)}
        </div>
      )}
      {feedback && <p role="status" className="clr-feedback">{feedback}</p>}
      {secondary.length > 0 && !action && (
        <div className="clr-secondary">{secondary.map(kind => <button key={kind} type="button" onClick={() => run(kind)}>{DEMO_ACTIONS[kind].label}</button>)}</div>
      )}
    </article>
  );
}

/** Keep Practice project detail inside the real Peebee dock at every width. */
function PracticeProjectView({
  listing,
  action,
  amount,
  setAmount,
  feedback,
  volunteered,
  onBack,
  onFund,
  onVolunteerToggle,
  reserved,
  onToggleReserve,
}: {
  listing: DemoListing;
  action: DemoAction | null;
  amount: number;
  setAmount: (v: number) => void;
  feedback: string;
  volunteered: boolean;
  onBack: () => void;
  onFund?: () => void;
  onVolunteerToggle: () => void;
  reserved: Record<string, boolean>;
  onToggleReserve: (resId: string) => void;
}) {
  const raised = listing.raised ?? 0;
  const goal = listing.goal ?? 1_000_000;
  const step = listing.step ?? ([2, 4] as const);
  const isSchoolKits = listing.id === "outreach";
  const isWeddingPlan = listing.id === "wedding-ceremony-plan";
  const stages = isWeddingPlan
    ? [
        { n: 1, name: "Venue & church booking", budgetUgx: Math.round(goal * 0.25), status: "done" as const, note: "Lakeside garden venue and ceremony slot confirmed by the organizing committee." },
        { n: 2, name: "Catering, cake & décor deposits", budgetUgx: Math.round(goal * 0.35), status: "active" as const, note: "Active committee milestone · supplier quotes and tastings tracked in Practice." },
        { n: 3, name: "Photography, sound & transport", budgetUgx: Math.round(goal * 0.25), status: "upcoming" as const, note: "Scheduled after Stage 2 vendor sign-off." },
        { n: 4, name: "Ceremony rehearsal & handover", budgetUgx: Math.round(goal * 0.15), status: "upcoming" as const, note: "Final seating, usher roster, and ceremony day check-in." },
      ]
    : [
        { n: 1, name: isSchoolKits ? "Confirm the kit list" : "Site Survey & Permit", budgetUgx: Math.round(goal * 0.18), status: step[0] > 1 ? ("done" as const) : ("active" as const), note: isSchoolKits ? "Adult coordinator agreed the supplies and kit count." : "Initial site verification & community sign-off" },
        { n: 2, name: listing.stage ?? "Core Delivery", budgetUgx: Math.round(goal * 0.40), status: step[0] > 2 ? ("done" as const) : step[0] === 2 ? ("active" as const) : ("upcoming" as const), note: isSchoolKits ? "Count and pack the 36 remaining kits." : "Active funding stage · escrow-protected contractor payout" },
        { n: 3, name: isSchoolKits ? "Check supplies" : "Finishing & Equipment", budgetUgx: Math.round(goal * 0.28), status: step[0] > 3 ? ("done" as const) : step[0] === 3 ? ("active" as const) : ("upcoming" as const), note: isSchoolKits ? "Team checks the count before handover." : "Escrow locked until prior stage proof is verified" },
        { n: 4, name: isSchoolKits ? "School handover" : "Inspection & Handover", budgetUgx: Math.round(goal * 0.14), status: step[0] >= 4 ? ("done" as const) : ("upcoming" as const), note: isSchoolKits ? "Coordinator confirms the number received; no pupil information is shared." : "Final quality audit & public community launch" },
      ];
  const projectModel: ProjectDetailModel = {
    id: listing.id,
    entityType: "project",
    title: listing.title,
    category: listing.tag,
    location: listing.area,
    image: listing.image,
    stage: listing.stage ?? "In progress",
    step,
    lead: listing.organizer,
    leadVerified: true,
    leadBadge: isSchoolKits || isWeddingPlan ? "Practice organizer" : "KYC Verified",
    contractor: isWeddingPlan ? "Lakeside Events & Catering (Practice)" : isSchoolKits ? "Outreach packing team" : "Verified Local Contractor",
    goalUgx: goal,
    raisedUgx: raised,
    releasedUgx: Math.round(goal * (isWeddingPlan ? 0.25 : 0.18)),
    releasedLabel: "Stage 1",
    contributorCount: listing.supporters,
    daysLeft: listing.daysLeft ?? 21,
    aboutParagraphs: listing.story?.split("\n\n") ?? [
      listing.summary,
      `Funds for ${listing.title} are released strictly stage by stage in Peebee Escrow. Each delivery milestone requires photo evidence and community sign-off before the next tranche is unlocked.`,
    ],
    stages,
    gallery: [
      { id: `${listing.id}-g1`, url: listing.image, title: listing.title, date: "Stage 1", tag: "Cover", caption: listing.summary },
      { id: `${listing.id}-g2`, url: listing.updateImage, title: isSchoolKits ? "The first 24 kits" : "Latest Site Progress", date: "Recent", tag: listing.stage ?? "Update", caption: listing.update },
    ],
    contributors: isSchoolKits ? [
      { id: "kit-1", seq: 3, name: "Joseph M.", amountUgx: 60_000, message: "For the exercise books.", timeLabel: "Today", repeat: true },
      { id: "kit-2", seq: 2, name: "Dorothy N.", amountUgx: 40_000, message: "Thanks for sharing the kit list.", timeLabel: "Yesterday", repeat: false },
      { id: "kit-3", seq: 1, name: "Hassan M.", amountUgx: 35_000, message: "Happy to help with Saturday packing.", timeLabel: "2 days ago", repeat: false },
    ] : [
      { id: "p1", seq: 3, name: "Joseph Mugisha", amountUgx: 500_000, message: "Standing with the community!", timeLabel: "45m ago", repeat: true },
      { id: "p2", seq: 2, name: "Dorothy Nankya", amountUgx: 250_000, message: "Great milestone transparency.", timeLabel: "3h ago", repeat: true },
      { id: "p3", seq: 1, name: "Hassan Mukasa", amountUgx: 150_000, message: null, timeLabel: "1d ago", repeat: false },
    ],
    volunteerCount: 12,
    canVolunteer: listing.actions.includes("volunteer"),
  };
  const updatesSource = {
    mode: "practice" as const,
    key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: listing.section, title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, raised, goal, supporters: listing.supporters }),
  };
  const shareInfo = { url: `/clarion/projects?practice=ui&open=${encodeURIComponent(listing.id)}`, title: listing.title, text: `${listing.title} · ${listing.area}. Try this fictional listing in Peebee Clarion Practice.` };

  return (
    <div className="clarion-immersive-detail" data-clarion-practice-detail="project">
        <ClarionProjectDetail
          project={projectModel}
          updatesSource={updatesSource}
          updatesCount={2}
          shareInfo={shareInfo}
          showDock={false}
          onBack={onBack}
          onFund={onFund}
          onVolunteerToggle={onVolunteerToggle}
          volunteered={volunteered}
          extraContent={
            <>
              <ProjectResourcesCard listing={listing} reserved={reserved} onToggleReserve={onToggleReserve} />
              {action === "give" && (
                <div className="clr-amounts" role="group" aria-label="Amount">
                  {AMOUNTS.map((option) => (
                    <button key={option} type="button" aria-pressed={option === amount} onClick={() => setAmount(option)}>
                      {money(option)}
                    </button>
                  ))}
                </div>
              )}
              {feedback && <p role="status" className="clr-feedback">{feedback}</p>}
            </>
          }
        />
    </div>
  );
}

function CampaignPledgeSheet({ title, onClose, onContinue }: { title: string; onClose: () => void; onContinue: (amount: number) => void }) {
  const [suggested, setSuggested] = useState<number | null>(10_000);
  const [custom, setCustom] = useState("");
  const value = suggested ?? (/^\d+$/.test(custom.trim()) ? Number(custom.trim()) : 0);
  const valid = Number.isSafeInteger(value) && value > 0;
  return createPortal(
    <BottomDrawer isOpen title="Pledge amount" onClose={onClose} overlayClassName="z-[95]">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (valid) onContinue(value); }}>
        <p className="text-sm text-ink-500">{title} · Practice only. No money moves.</p>
        <div className="clr-amounts" role="group" aria-label="Suggested amounts">
          {AMOUNTS.map(option => <button key={option} type="button" autoFocus={option === 10_000} aria-pressed={suggested === option}
            onClick={() => { setSuggested(option); setCustom(""); }}>{money(option)}</button>)}
        </div>
        <label className="block" htmlFor="clarion-custom-pledge">Custom amount (UGX)</label>
        <input id="clarion-custom-pledge" className="clr-field" type="text" inputMode="numeric" autoComplete="off"
          maxLength={16} aria-invalid={suggested === null && !!custom.trim() && !valid}
          value={custom} onChange={event => { setSuggested(null); setCustom(event.target.value); }} />
        <button type="submit" className="clr-btn clr-btn--gold w-full" disabled={!valid}>Continue to checkout</button>
      </form>
    </BottomDrawer>, document.body
  );
}

/** Campaign Practice uses the native detail and actual bottom-bar action across widths. */
function PracticeCampaignView({
  listing,
  feedback,
  secondary,
  run,
  onGive,
}: {
  listing: DemoListing;
  feedback: string;
  secondary: DemoAction[];
  run: (kind: DemoAction) => void;
  onGive?: () => void;
}) {
  const engagement = useClarionEngagement("campaign", listing.id);
  const updatesSheet = useUpdatesSheet();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [trustOpen, setTrustOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [supportersOpen, setSupportersOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<"recent" | "top" | "repeat" | "order" | "alpha">("recent");
  const [orderAsc, setOrderAsc] = useState(false);
  const [alphaAsc, setAlphaAsc] = useState(true);

  const raised = listing.raised ?? 0;
  const goal = listing.goal ?? 1_500_000;
  const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;
  const releasedUgx = Math.round(raised * 0.35);

  const practiceDonors = useMemo(
    () => [
      { seq: 3, name: "Dr. Kenneth M.", amountUgx: 250_000, message: "Standing with Kigungu!", createdAt: new Date(Date.now() - 18 * 60_000).toISOString(), repeat: true },
      { seq: 2, name: "Amina N.", amountUgx: 100_000, message: "Count us in this Saturday.", createdAt: new Date(Date.now() - 90 * 60_000).toISOString(), repeat: true },
      { seq: 1, name: "Brian Kato", amountUgx: 50_000, message: null, createdAt: new Date(Date.now() - 5 * 3600_000).toISOString(), repeat: false },
    ],
    [],
  );

  const displayedDonors = useMemo(() => {
    const arr = [...practiceDonors];
    if (activeFilter === "top") return arr.sort((a, b) => b.amountUgx - a.amountUgx);
    if (activeFilter === "repeat") return arr.filter((d) => d.repeat);
    if (activeFilter === "order") return arr.sort((a, b) => (orderAsc ? a.seq - b.seq : b.seq - a.seq));
    if (activeFilter === "alpha") return arr.sort((a, b) => (alphaAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
    return arr;
  }, [practiceDonors, activeFilter, orderAsc, alphaAsc]);

  const story = listing.story ?? listing.summary + "\n\n" + listing.update;

  const updatesSource = {
    mode: "practice" as const,
    key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: listing.section, title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, raised, goal, supporters: listing.supporters }),
  };
  const shareInfo = { url: `/clarion/campaigns?practice=ui&open=${encodeURIComponent(listing.id)}`, title: listing.title, text: `${listing.title} · ${listing.area}. Try this fictional listing in Peebee Clarion Practice.` };
  const e = engagement.engagement;
  const liked = !!e?.liked;

  return (
    <div className="clarion-immersive-detail" data-clarion-practice-detail="campaign">
        <article className="cp-page !px-0 !pt-2" aria-labelledby="clr-practice-camp-title">
          <section className="cp-stack">
            <div className="cp-top">
              <div className="cp-cover">
                <img src={listing.image} alt="" />
                <div className="cp-cover-scrim" aria-hidden />
                <div className="cp-cover-overlay">
                  <span className="cp-live-pill">
                    <span className="cp-live-dot" aria-hidden />
                    Practice · {listing.area}
                  </span>
                  <h1 id="clr-practice-camp-title" className="cp-cover-title">{listing.title}</h1>
                </div>
              </div>
              <div className="cp-progress">
                <div className="cp-money-head">
                  <div className="cp-money-copy">
                    <span className="cp-raised">{money(raised)}</span>
                    <span className="cp-goal">raised of {money(goal)}</span>
                  </div>
                  <span className="cp-pct-tag">{pct}%</span>
                </div>
                <GoldBar value={pct} label="Funding progress" />
                <div className="cp-stats-row">
                  <span className="cp-stat-item"><Users size={15} aria-hidden />{listing.supporters} donors</span>
                  <span className="cp-today-pill"><Sparkles size={13} aria-hidden />12 today</span>
                  <span className="cp-stat-item"><Clock size={15} aria-hidden />{listing.daysLeft ?? 14}d left</span>
                </div>
              </div>
            </div>

            <div className="cp-trust cp-trust--campaign">
              <button type="button" className="cp-trust-trigger" aria-expanded={trustOpen} aria-controls="cp-practice-verification" onClick={() => setTrustOpen((v) => !v)}>
                <span className="cp-trust-left cp-trust-label-pill">
                  <span className="cp-trust-icon" aria-hidden><ShieldCheck size={14} /></span>
                  <span>Verified &amp; Protected</span>
                </span>
                <ChevronDown className="cp-trust-chev" data-open={trustOpen ? "true" : undefined} aria-hidden />
              </button>
              <div id="cp-practice-verification" className="cp-trust-panel" hidden={!trustOpen} data-open={trustOpen ? "true" : undefined}>
                <div className="cp-trust-inner">
                  <div className="cp-trust-rows">
                    <p className="cp-trust-note">Example verification and payout details. No real money moves in Practice.</p>
                    <div className="cp-trust-row">
                      <span className="cp-trust-label">Organizer</span>
                      <div className="cp-trust-val">
                        <span>{listing.organizer}</span>
                        <span className="cp-vbadge cp-vbadge--ok"><Check size={11} aria-hidden />Sample ID check</span>
                      </div>
                    </div>
                    <div className="cp-trust-row">
                      <span className="cp-trust-label">Beneficiary</span>
                      <div className="cp-trust-val"><span>{listing.area}</span></div>
                    </div>
                    <div className="cp-trust-row">
                      <span className="cp-trust-label">Amount released</span>
                      <div className="cp-trust-val"><span>{money(releasedUgx)}</span></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div className="cp-eng-bar cp-eng-bar--campaign" role="group" aria-label="Updates, likes and comments">
            <button type="button" className="cp-eng-pill" onClick={updatesSheet.show}>
              <Bell aria-hidden /><span>Updates</span><span className="cp-eng-pill__badge">2</span>
            </button>
            <button type="button" className="cp-eng-pill" aria-pressed={liked} disabled={!e} onClick={() => void engagement.toggleLike()}>
              <Heart aria-hidden /><span>{e?.likes ?? 0}</span>
            </button>
            <button type="button" className="cp-eng-pill" onClick={() => setCommentsOpen(true)}>
              <MessageCircle aria-hidden /><span>Comments</span><span className="cp-eng-pill__badge">{e?.comments ?? 0}</span>
            </button>
            <button type="button" className="cp-eng-pill cp-practice-share" onClick={() => void engagement.share(shareInfo)}>
              <Share2 aria-hidden /><span>{engagement.copied ? "Copied" : "Share"}</span>
            </button>
          </div>

          <section className="cp-card">
            <h2 className="cp-card-title">About</h2>
            <div className="cp-story-wrap" data-clamped={!storyOpen ? "true" : undefined}>
              <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.6] text-ink">{story}</p>
              {!storyOpen && <div className="cp-story-fade" aria-hidden />}
            </div>
            <button type="button" className="cp-story-toggle" onClick={() => setStoryOpen((v) => !v)}>
              {storyOpen ? "Show less" : "Read more"}
            </button>
          </section>

          <section className="cp-sup-card">
            <button type="button" className="cp-sup-trigger" aria-expanded={supportersOpen} onClick={() => setSupportersOpen((v) => !v)}>
              <div className="cp-sup-left">
                <strong>Supporters</strong>
                <span>{listing.supporters} people have given</span>
              </div>
              <div className="cp-sup-right">
                <AvatarStack people={listing.people} count={listing.supporters} size="sm" />
                <ChevronDown className="cp-trust-chev" data-open={supportersOpen ? "true" : undefined} aria-hidden />
              </div>
            </button>
            <div className="cp-sup-panel" data-open={supportersOpen ? "true" : undefined}>
              <div className="cp-sup-inner">
                <div className="cp-sup-body">
                  <div className="cp-sup-filters">
                    {(["recent", "top", "repeat"] as const).map((k) => (
                      <button key={k} type="button" className="cp-sup-chip" aria-pressed={activeFilter === k} onClick={() => setActiveFilter(k)}>
                        {k === "recent" ? "Recent" : k === "top" ? "Top" : "Repeat"}
                      </button>
                    ))}
                    <button type="button" className="cp-sup-chip cp-sup-chip--icon" aria-pressed={activeFilter === "order"} aria-label="Sort by order" onClick={() => { if (activeFilter === "order") setOrderAsc((v) => !v); else { setActiveFilter("order"); setOrderAsc(true); } }}>
                      <ArrowUpDown size={15} aria-hidden />
                    </button>
                    <button type="button" className="cp-sup-chip" aria-pressed={activeFilter === "alpha"} onClick={() => { if (activeFilter === "alpha") setAlphaAsc((v) => !v); else { setActiveFilter("alpha"); setAlphaAsc(true); } }}>
                      {alphaAsc ? "A–Z" : "Z–A"}
                    </button>
                  </div>
                  <div className="cp-sup-list">
                    {displayedDonors.map((d) => (
                      <div key={d.seq} className="cp-sup-row">
                        <span className="cp-sup-av">{d.name.slice(0, 1)}</span>
                        <div className="cp-sup-info">
                          <span className="cp-sup-name">{d.name}{d.repeat && <span className="cp-sup-tag">Repeat</span>}</span>
                          {d.message && <p className="cp-sup-msg">“{d.message}”</p>}
                        </div>
                        <span className="cp-sup-amt">{money(d.amountUgx)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {feedback && <p role="status" className="clr-feedback">{feedback}</p>}
          {secondary.length > 0 && (
            <div className="clr-secondary">
              {secondary.map((kind) => (
                <button key={kind} type="button" onClick={() => run(kind)}>
                  {DEMO_ACTIONS[kind].label}
                </button>
              ))}
            </div>
          )}
        </article>

        <ClarionUpdatesSheet open={updatesSheet.open} onClose={updatesSheet.hide} title={listing.title} source={updatesSource} />
        <ClarionCommentsDrawer open={commentsOpen} onClose={() => setCommentsOpen(false)} title={listing.title} kind="campaign" state={engagement} onAction={onGive} />
    </div>

  );
}
