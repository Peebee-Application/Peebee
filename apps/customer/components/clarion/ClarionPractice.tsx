"use client";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { ClarionGroupRoom } from "./ClarionGroupRoom";
import { ArrowUpDown, Bell, CalendarClock, Check, ChevronDown, Clock, HandHeart, Heart, MapPin, MessageCircle, Plus, Send, ShieldCheck, Sparkles, Users, UsersRound } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { CLARION_SECTIONS, type ClarionSection } from "../../lib/clarion-nav";
import { initialGroups, ME, type DsLaGroup } from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { BottomDrawer } from "../BottomDrawer";
import { AvatarStack, CampaignCard, CircleCard, GoldBar, GroupCard, PetitionCard, ProjectCard } from "./ClarionCards";
import { ClarionDesktopFooter, ClarionDesktopHeader } from "./ClarionDesktopChrome";
import { ClarionCampaignDesktop, ClarionProjectDesktop } from "./ClarionDesktopViews";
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
import type { CauseView, ClarionCommentPolicy } from "@peebee/shared";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import { ClarionCommentRules, ClarionCommentsDrawer, ClarionEngagementBar, useClarionEngagement, type ClarionKind } from "./ClarionEngagement";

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
  const [responses, setResponses] = useState<Responses>({});
  const [published, setPublished] = useState<DemoListing[]>([]);
  const [groups, setGroups] = useState<DsLaGroup[]>(initialGroups);
  const [pending, setPending] = useState<Pending>(null);
  // An item attached to a stream links here with ?open=<id>, straight to its detail.
  const params = useSearchParams();
  const openParam = initialOpen ?? params.get("open");
  const startParam = params.get("start") === "1" && !onHome && section === "projects";
  const [seenOpen, setSeenOpen] = useState<string | null>(null);
  if (openParam !== seenOpen) {
    setSeenOpen(openParam);
    if (openParam && DEMO_LISTINGS.some(item => item.id === openParam && item.section === section)) setPending({ section, open: openParam });
  }
  const [startSheet, setStartSheet] = useState(false);

  function go(next: Pending) {
    setPending(next);
    setStartSheet(false);
    // Campaigns are created on the Clarion campaign form, the same screen as outside practice.
    if (next) router.push(next.create && next.section === "campaigns" ? "/clarion/campaigns/new" : CLARION_SECTIONS.find(item => item.id === next.section)!.href);
  }

  // On All the button names the first type and opens the sheet so another type can be picked;
  // with a type tab selected on the home, it starts that type directly.
  const homeType: ClarionSection = onHome && section !== "projects" ? section : "campaigns";
  useRegisterNavPrimaryAction(onHome ? {
    tone: "gold", label: startLabel(homeType), icon: Plus,
    onClick: () => homeType === "campaigns" && section === "projects" ? setStartSheet(true) : go({ section: homeType, create: true }),
  } : null);

  // Forget a pending open/create once the person moves to another section.
  if (pending && !onHome && pending.section !== section) setPending(null);
  const take = pending && pending.section === section && !onHome ? pending : null;
  return (
    <>
      {onHome ? (
        <ClarionPracticeHome {...{ responses, published, groups }} open={(s, id) => go({ section: s, open: id })} start={section => go({ section, create: true })} />
      ) : section === "dsla" ? (
        <DsLaPractice key={`dsla-${take?.open ?? ""}-${take?.create ? 1 : 0}`} groups={groups} setGroups={setGroups} query={query} initialId={take?.open} initialCreating={take?.create} />
      ) : (
        <PracticeSection key={`${section}-${take?.open ?? ""}-${take?.create || startParam ? 1 : 0}`} {...{ section, responses, setResponses, published, setPublished, query, projectFilter }} initialOpen={take?.open} initialCreating={take?.create || startParam} />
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

function PracticeSection({ section, responses, setResponses, published, setPublished, query, projectFilter, initialOpen, initialCreating }: {
  section: Exclude<ClarionSection, "dsla">;
  responses: Responses;
  setResponses: Dispatch<SetStateAction<Responses>>;
  published: DemoListing[];
  setPublished: Dispatch<SetStateAction<DemoListing[]>>;
  query: string;
  projectFilter: string;
  initialOpen?: string;
  initialCreating?: boolean;
}) {
  const review = useClarionPracticeReview();
  const router = useRouter();
  const all = [...published, ...DEMO_LISTINGS];
  const [opened, setOpened] = useState<DemoListing | null>(() => all.find(item => item.id === initialOpen) ?? null);
  const [action, setAction] = useState<DemoAction | null>(null);
  const [amount, setAmount] = useState(10_000);
  const [feedback, setFeedback] = useState("");
  const [creating, setCreating] = useState(!!initialCreating);
  const [milestones, setMilestones] = useState(PRACTICE_DEFAULT_MILESTONES);
  const [commentPolicy, setCommentPolicy] = useState<ClarionCommentPolicy>("public");
  useClarionSingleView(!!opened || creating);
  const templates = DEMO_TEMPLATES.filter(option => option.section === section && !published.some(listing => listing.id === option.id));
  const template = templates[0] ?? null;

  function browse() { setOpened(null); setAction(null); setFeedback(""); setCreating(false); }
  function open(listing: DemoListing) { setOpened(listing); setAction(null); setAmount(10_000); setFeedback(""); window.scrollTo?.({ top: 0 }); }

  function record(kind: DemoAction, value: number) {
    if (!opened) return;
    const id = opened.id;
    setResponses(current => current[id]?.[kind] ? current : { ...current, [id]: { ...current[id], [kind]: value } });
    setPracticeClarionSupporter(KIND[opened.section], id);
    setFeedback(DEMO_ACTIONS[kind].done);
    setAction(null);
  }

  function run(kind: DemoAction) {
    if (!opened || responses[opened.id]?.[kind]) return;
    setFeedback("");
    if (kind === "give") {
      if (action !== "give") { setAction("give"); return; }
      review({ type: "payment", name: opened.title, purpose: opened.section === "campaigns" ? "Campaign donation" : "Project donation", amount, onConfirm: () => record("give", amount) });
    } else if (kind === "paid") {
      review({ type: "payment", name: opened.title, purpose: "First month of membership", amount: opened.fee ?? 10_000, onConfirm: () => record("paid", 1) });
    } else if (kind === "sign") {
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

  const pendingActions = opened ? opened.actions.filter(kind => !responses[opened.id]?.[kind]) : [];
  const main = action ?? pendingActions[0] ?? null;
  const done = opened && !main ? DEMO_ACTIONS[opened.actions[0]].selected : null;

  useRegisterNavBack(!!opened || creating, browse, 5);
  useRegisterNavPrimaryAction(
    creating ? { tone: "gold", label: "Publish", sublabel: template ? `New ${noun[section].toLowerCase()}` : undefined, icon: Send, disabled: !template, onClick: publish }
      : opened ? main ? {
        tone: "gold",
        label: main === "give" && action === "give" ? "Continue" : main === "paid" ? "Join" : DEMO_ACTIONS[main].label,
        detail: main === "give" && action === "give" ? money(amount) : main === "paid" ? `${money(opened.fee ?? 10_000)} / month` : undefined,
        icon: main === "give" ? HandHeart : main === "join" || main === "paid" ? UsersRound : main === "rsvp" ? CalendarClock : undefined,
        onClick: () => run(main),
      } : { tone: "gold", label: done ?? "Done", disabled: true, onClick: () => {} }
      : { tone: "gold", label: startLabel(section), icon: Plus, onClick: () => section === "campaigns" ? router.push("/clarion/campaigns/new") : setCreating(true) },
    1,
  );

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
    const directPay = () =>
      review({
        type: "payment",
        name: opened.title,
        purpose: opened.section === "campaigns" ? "Campaign donation" : "Project contribution",
        amount,
        onConfirm: () => record("give", amount),
      });
    if (opened.section === "projects") {
      return (
        <PracticeProjectView
          listing={withResp}
          action={action}
          amount={amount}
          setAmount={setAmount}
          feedback={feedback}
          volunteered={!!responses[opened.id]?.volunteer}
          onBack={browse}
          onFund={main ? () => run(main) : undefined}
          onDesktopFund={directPay}
          onVolunteerToggle={() => run("volunteer")}
        />
      );
    }
    if (opened.section === "campaigns") {
      return (
        <PracticeCampaignView
          listing={withResp}
          action={action}
          amount={amount}
          setAmount={setAmount}
          feedback={feedback}
          secondary={pendingActions.filter(kind => kind !== main)}
          run={run}
          onBack={browse}
          onGive={main ? () => run(main) : undefined}
          onDesktopGive={directPay}
        />
      );
    }
    if (opened.section === "groups") {
      return <PracticeGroupView listing={withResp} joined={!!(responses[opened.id]?.join || responses[opened.id]?.paid)}
        feedback={feedback} onJoin={main ? () => run(main) : undefined} />;
    }
    return <ListingDetail listing={withResp} action={action} amount={amount} setAmount={setAmount} feedback={feedback}
      secondary={pendingActions.filter(kind => kind !== main)} run={run} onAction={main ? () => run(main) : undefined} />;
  }

  const listings = all.filter(listing => listing.section === section && matches(query, listing.title, listing.area, listing.tag, listing.summary)
    && (section !== "projects" || projectFilter === "all" || (projectFilter === "give" && listing.actions.includes("give")) || (projectFilter === "volunteer" && listing.actions.includes("volunteer"))));
  return (
    <ul className="clr-list" aria-label={CLARION_SECTIONS.find(item => item.id === section)!.label}>
      {listings.map(listing => <li key={listing.id}><ListingCard listing={withPracticeListingResponses(listing, responses[listing.id])} signed={!!responses[listing.id]?.sign} onOpen={() => open(listing)} /></li>)}
      {!listings.length && <li className="clr-empty">No matches</li>}
    </ul>
  );
}

function PracticeGroupView({ listing, joined, feedback, onJoin }: {
  listing: DemoListing; joined: boolean; feedback: string; onJoin?: () => void;
}) {
  const sheet = useUpdatesSheet();
  const source = {
    mode: "practice" as const, key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: "groups", title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, supporters: listing.supporters }),
  };
  return <article className="clr-group-page" aria-labelledby="group-title">
    <div className="clr-group-cover"><img src={listing.image} alt="" /></div>
    <div className="clr-group-summary home-card">
      <div className="clr-group-icon"><UsersRound size={26} aria-hidden /></div>
      <div><p className="clr-meta">Community group · Practice</p><h2 id="group-title">{listing.title}</h2>
        <p className="clr-meta"><MapPin aria-hidden />{listing.area} · Hosted by {listing.organizer}</p></div>
      <div className="clr-group-members"><AvatarStack people={listing.people} count={listing.supporters} /><span><b>{listing.supporters}</b> example members</span></div>
      <p>{listing.summary}</p>
    </div>
    <div className="clr-group-content">
      <section className="cp-card space-y-3" aria-label="Group activity">
        <h3 className="cp-card-title">From the group</h3>
        <ClarionGroupRoom key={listing.id} joined={joined} growers={listing.id === "garden"} image={listing.updateImage ?? listing.image} />
        <LatestUpdateCard image={listing.updateImage} text={listing.update} onOpen={sheet.show} />
        <ClarionEngagementBar type="group" id={listing.id} kind="group" title={listing.title}
          share={{ url: `/clarion/groups?practice=ui&open=${encodeURIComponent(listing.id)}`, title: listing.title, text: "Try this fictional group in Clarion Practice." }} />
      </section>
      <section className="cp-card space-y-3" aria-label="Membership">
        <h3 className="cp-card-title">Membership</h3>
        <p>{listing.fee ? `${money(listing.fee)} a month · Practice dues` : "Free to join in Practice"}</p>
        <p className="clr-meta">No real membership, payment, or notification is created.</p>
        {onJoin && !joined && <button className="cp-eng-pill" type="button" onClick={onJoin}>Join group</button>}
        {(feedback || joined) && <p role="status" className="clr-feedback">{feedback || "Practice membership active."}</p>}
      </section>
    </div>
    <ClarionUpdatesSheet open={sheet.open} onClose={sheet.hide} title={listing.title} source={source} />
  </article>;
}

function ListingDetail({ listing, action, amount, setAmount, feedback, secondary, run, onAction }: {
  listing: DemoListing; action: DemoAction | null; amount: number; setAmount: (value: number) => void;
  feedback: string; secondary: DemoAction[]; run: (kind: DemoAction) => void; onAction?: () => void;
}) {
  const { raised = 0, supporters } = listing;
  const value = listing.goal ? Math.min(100, Math.round((raised / listing.goal) * 100)) : listing.target ? Math.min(100, Math.round((supporters / listing.target) * 100)) : 0;
  const sheet = useUpdatesSheet();
  const source = {
    mode: "practice" as const, key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: listing.section, title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, raised, goal: listing.goal, target: listing.target, supporters }),
  };
  return (
    <article className="clr-detail" aria-labelledby="clr-detail-title">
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

/** Practice mode Project view: renders the new mobile Project UI on mobile and the dedicated Desktop/Tablet Project UI on md+. */
function PracticeProjectView({
  listing,
  action,
  amount,
  setAmount,
  feedback,
  volunteered,
  onBack,
  onFund,
  onDesktopFund,
  onVolunteerToggle,
}: {
  listing: DemoListing;
  action: DemoAction | null;
  amount: number;
  setAmount: (v: number) => void;
  feedback: string;
  volunteered: boolean;
  onBack: () => void;
  onFund?: () => void;
  onDesktopFund: () => void;
  onVolunteerToggle: () => void;
}) {
  const engagement = useClarionEngagement("project", listing.id);
  const raised = listing.raised ?? 0;
  const goal = listing.goal ?? 1_000_000;
  const step = listing.step ?? ([2, 4] as const);
  const isSchoolKits = listing.id === "outreach";
  const stages = [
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
    leadBadge: isSchoolKits ? "Practice organizer" : "KYC Verified",
    contractor: isSchoolKits ? "Outreach packing team" : "Verified Local Contractor",
    goalUgx: goal,
    raisedUgx: raised,
    releasedUgx: Math.round(goal * 0.18),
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
    <>
      <div className="md:hidden">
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

      <div className="clr-desktop-stage hidden md:block">
        <ClarionDesktopHeader returnTo={`/clarion/projects?practice=ui&open=${encodeURIComponent(listing.id)}`} />
        <ClarionProjectDesktop
          project={projectModel}
          updatesSource={updatesSource}
          enabledFilters={["recent", "top", "repeat", "order", "alpha"]}
          engagement={engagement}
          volunteered={volunteered}
          onBack={onBack}
          onFund={onDesktopFund}
          onShare={() => void engagement.share(shareInfo)}
          onVolunteerToggle={onVolunteerToggle}
        />
        <ClarionDesktopFooter />
      </div>
    </>
  );
}

/** Practice mode Campaign view: renders the new two-piece mobile Campaign UI on mobile and the dedicated Desktop/Tablet Campaign UI on md+. */
function PracticeCampaignView({
  listing,
  action,
  amount,
  setAmount,
  feedback,
  secondary,
  run,
  onBack,
  onGive,
  onDesktopGive,
}: {
  listing: DemoListing;
  action: DemoAction | null;
  amount: number;
  setAmount: (v: number) => void;
  feedback: string;
  secondary: DemoAction[];
  run: (kind: DemoAction) => void;
  onBack: () => void;
  onGive?: () => void;
  onDesktopGive: () => void;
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

  const causeModel: CauseView = {
    id: listing.id,
    slug: listing.id,
    title: listing.title,
    story: listing.story ?? `${listing.summary}\n\n${listing.update}\n\nEvery contribution is held safely in Peebee Escrow and released transparently to ${listing.organizer}.`,
    coverUrl: listing.image,
    beneficiary: listing.area,
    goalUgx: goal,
    raisedUgx: raised,
    percent: pct,
    donorCount: listing.supporters,
    todayDonorCount: 12,
    endsAt: new Date(Date.now() + (listing.daysLeft ?? 14) * 86_400_000).toISOString(),
    daysLeft: listing.daysLeft ?? 14,
    status: "live",
    fundingMode: "keep",
    publishedAt: new Date().toISOString(),
    organizerVerified: true,
    organizerAccountType: "individual",
    releasedUgx,
    channel: { handle: listing.id, displayName: listing.organizer, avatarUrl: null, verified: true },
    updates: [{ id: `${listing.id}-u1`, body: listing.update, createdAt: new Date().toISOString() }],
    donors: practiceDonors,
  };

  const updatesSource = {
    mode: "practice" as const,
    key: listing.id,
    seed: () => practiceUpdatesFor({ id: listing.id, kind: listing.section, title: listing.title, tag: listing.tag, update: listing.update, image: listing.image, updateImage: listing.updateImage, raised, goal, supporters: listing.supporters }),
  };
  const shareInfo = { url: `/clarion/campaigns?practice=ui&open=${encodeURIComponent(listing.id)}`, title: listing.title, text: `${listing.title} · ${listing.area}. Try this fictional listing in Peebee Clarion Practice.` };
  const e = engagement.engagement;
  const liked = !!e?.liked;

  return (
    <>
      {/* Mobile Campaign View */}
      <div className="md:hidden">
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
          </div>

          <section className="cp-card">
            <h2 className="cp-card-title">About</h2>
            <div className="cp-story-wrap" data-clamped={!storyOpen ? "true" : undefined}>
              <p className="whitespace-pre-wrap break-words text-[16px] leading-[1.6] text-ink">{causeModel.story}</p>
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
          {secondary.length > 0 && !action && (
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

      {/* Dedicated Desktop & Tablet Campaign View */}
      <div className="clr-desktop-stage hidden md:block">
        <ClarionDesktopHeader returnTo={`/clarion/campaigns?practice=ui&open=${encodeURIComponent(listing.id)}`} />
        <ClarionCampaignDesktop
          cause={causeModel}
          accepting={true}
          statusLabel={`Live · ${listing.area}`}
          needsSignIn={false}
          organizerName={listing.organizer}
          organizerVerified={true}
          enabledFilters={["recent", "top", "repeat", "order", "alpha"]}
          engagement={engagement}
          updatesSource={updatesSource}
          onBack={onBack}
          onGive={onDesktopGive}
          onShare={() => void engagement.share(shareInfo)}
          onReport={() => {}}
          onSignIn={() => {}}
        />
        <ClarionDesktopFooter />
      </div>
    </>
  );
}
