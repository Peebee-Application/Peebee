"use client";

/* eslint-disable @next/next/no-img-element */
import { CalendarClock, HandHeart, MapPin, Plus, Send, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { CLARION_SECTIONS, type ClarionSection } from "../../lib/clarion-nav";
import { initialGroups, ME, type DsLaGroup } from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { BottomDrawer } from "../BottomDrawer";
import { AvatarStack, CampaignCard, CircleCard, GoldBar, GroupCard, PetitionCard, ProjectCard } from "./ClarionCards";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { useClarionSingleView } from "./clarion-single-view";
import { circleCardProps, DsLaPractice } from "./DsLaPractice";
import { DEMO_ACTIONS, DEMO_LISTINGS, DEMO_TEMPLATES, withPracticeListingResponses, type DemoAction, type DemoListing } from "./clarion-practice-data";
import { ClarionMilestonesSetup } from "./ClarionMilestonesSetup";
import { ClarionUpdatesSheet, LatestUpdateCard, useUpdatesSheet } from "./ClarionUpdates";
import { ClarionProjectDetail, type ProjectDetailModel } from "./ClarionProjectDetail";
import { practiceMilestoneUnit, practiceUpdatesFor, PRACTICE_DEFAULT_MILESTONES } from "./clarion-updates-practice";
import type { ClarionCommentPolicy } from "@peebee/shared";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import { ClarionCommentRules, ClarionEngagementBar, type ClarionKind } from "./ClarionEngagement";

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

export function ClarionPractice({ section, onHome, query }: { section: ClarionSection; onHome: boolean; query: string }) {
  const router = useRouter();
  const [responses, setResponses] = useState<Responses>({});
  const [published, setPublished] = useState<DemoListing[]>([]);
  const [groups, setGroups] = useState<DsLaGroup[]>(initialGroups);
  const [pending, setPending] = useState<Pending>(null);
  // An item attached to a stream links here with ?open=<id>, straight to its detail.
  const openParam = useSearchParams().get("open");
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
        <ClarionPracticeHome {...{ query, responses, published, groups }} open={(s, id) => go({ section: s, open: id })} />
      ) : section === "dsla" ? (
        <DsLaPractice key={`dsla-${take?.open ?? ""}-${take?.create ? 1 : 0}`} groups={groups} setGroups={setGroups} query={query} initialId={take?.open} initialCreating={take?.create} />
      ) : (
        <PracticeSection key={`${section}-${take?.open ?? ""}-${take?.create ? 1 : 0}`} {...{ section, responses, setResponses, published, setPublished, query }} initialOpen={take?.open} initialCreating={take?.create} />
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

function ClarionPracticeHome({ query, responses, published, groups, open }: { query: string; responses: Responses; published: DemoListing[]; groups: DsLaGroup[]; open: (section: ClarionSection, id: string) => void }) {
  const listings = [...published, ...DEMO_LISTINGS].filter(item => matches(query, item.title, item.area, item.tag));
  const circles = groups.filter(g => g.members.includes(ME) && matches(query, g.name));
  return (
    <div className="clr-home">
      {CLARION_SECTIONS.map(({ id, label }) => {
        if (id === "dsla") return circles.length ? (
          <section key={id} aria-label={label}>
            <SectionHeading id={id}>{label}</SectionHeading>
            <div className="clr-rail clr-rail--wide">{circles.map(g => <CircleCard key={g.id} {...circleCardProps(g)} onOpen={() => open("dsla", g.id)} />)}</div>
          </section>
        ) : null;
        const items = listings.filter(item => item.section === id);
        if (!items.length) return null;
        return (
          <section key={id} aria-label={label}>
            <SectionHeading id={id}>{label}</SectionHeading>
            <div className={`clr-rail ${id === "petitions" ? "clr-rail--wide" : ""}`}>{items.map(item => <ListingCard key={item.id} listing={withPracticeListingResponses(item, responses[item.id])} signed={!!responses[item.id]?.sign} onOpen={() => open(id, item.id)} />)}</div>
          </section>
        );
      })}
      {!listings.length && !circles.length && <p className="clr-empty">No matches</p>}
    </div>
  );
}

function PracticeSection({ section, responses, setResponses, published, setPublished, query, initialOpen, initialCreating }: {
  section: Exclude<ClarionSection, "dsla">;
  responses: Responses;
  setResponses: Dispatch<SetStateAction<Responses>>;
  published: DemoListing[];
  setPublished: Dispatch<SetStateAction<DemoListing[]>>;
  query: string;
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
    if (opened.section === "projects") {
      const raised = withResp.raised ?? 0;
      const goal = withResp.goal ?? 1_000_000;
      const step = withResp.step ?? ([2, 4] as const);
      const stages = [
        { n: 1, name: "Site Survey & Permit", budgetUgx: Math.round(goal * 0.18), status: step[0] > 1 ? "done" as const : "active" as const, note: "Initial site verification & community sign-off" },
        { n: 2, name: withResp.stage ?? "Core Delivery", budgetUgx: Math.round(goal * 0.40), status: step[0] > 2 ? "done" as const : step[0] === 2 ? "active" as const : "upcoming" as const, note: "Active funding stage · escrow-protected contractor payout" },
        { n: 3, name: "Finishing & Equipment", budgetUgx: Math.round(goal * 0.28), status: step[0] > 3 ? "done" as const : step[0] === 3 ? "active" as const : "upcoming" as const, note: "Escrow locked until prior stage proof is verified" },
        { n: 4, name: "Inspection & Handover", budgetUgx: Math.round(goal * 0.14), status: step[0] >= 4 ? "done" as const : "upcoming" as const, note: "Final quality audit & public community launch" },
      ];
      const projectModel: ProjectDetailModel = {
        id: withResp.id,
        entityType: "project",
        title: withResp.title,
        category: withResp.tag,
        location: withResp.area,
        image: withResp.image,
        stage: withResp.stage ?? "In progress",
        step,
        lead: withResp.organizer,
        leadVerified: true,
        leadBadge: "KYC Verified",
        contractor: "Verified Local Contractor",
        goalUgx: goal,
        raisedUgx: raised,
        releasedUgx: Math.round(goal * 0.18),
        releasedLabel: "Stage 1",
        contributorCount: withResp.supporters,
        daysLeft: withResp.daysLeft ?? 21,
        aboutParagraphs: [
          withResp.summary,
          `Funds for ${withResp.title} are released strictly stage by stage in Peebee Escrow. Each delivery milestone requires photo evidence and community sign-off before the next tranche is unlocked.`,
        ],
        stages,
        gallery: [
          { id: `${withResp.id}-g1`, url: withResp.image, title: withResp.title, date: "Stage 1", tag: "Cover", caption: withResp.summary },
          { id: `${withResp.id}-g2`, url: withResp.updateImage, title: "Latest Site Progress", date: "Recent", tag: withResp.stage ?? "Update", caption: withResp.update },
        ],
        contributors: [
          { id: "p1", seq: 3, name: "Joseph Mugisha", amountUgx: 500_000, message: "Standing with the community!", timeLabel: "45m ago", repeat: true },
          { id: "p2", seq: 2, name: "Dorothy Nankya", amountUgx: 250_000, message: "Great milestone transparency.", timeLabel: "3h ago", repeat: true },
          { id: "p3", seq: 1, name: "Hassan Mukasa", amountUgx: 150_000, message: null, timeLabel: "1d ago", repeat: false },
        ],
        volunteerCount: 12,
        canVolunteer: withResp.actions.includes("volunteer"),
      };
      const updatesSource = {
        mode: "practice" as const,
        key: withResp.id,
        seed: () => practiceUpdatesFor({ id: withResp.id, kind: withResp.section, title: withResp.title, tag: withResp.tag, update: withResp.update, image: withResp.image, updateImage: withResp.updateImage, raised, goal, supporters: withResp.supporters }),
      };
      return (
        <ClarionProjectDetail
          project={projectModel}
          updatesSource={updatesSource}
          updatesCount={2}
          shareInfo={{ url: `/clarion/projects?open=${encodeURIComponent(withResp.id)}`, title: withResp.title, text: `${withResp.title} · ${withResp.area}. Join in on Peebee Clarion.` }}
          showDock={false}
          onFund={main ? () => run(main) : undefined}
          onVolunteerToggle={() => run("volunteer")}
          volunteered={!!responses[opened.id]?.volunteer}
          extraContent={
            <>
              {action === "give" && (
                <div className="clr-amounts" role="group" aria-label="Amount">
                  {AMOUNTS.map(option => <button key={option} type="button" aria-pressed={option === amount} onClick={() => setAmount(option)}>{money(option)}</button>)}
                </div>
              )}
              {feedback && <p role="status" className="clr-feedback">{feedback}</p>}
            </>
          }
        />
      );
    }
    return <ListingDetail listing={withResp} action={action} amount={amount} setAmount={setAmount} feedback={feedback}
      secondary={pendingActions.filter(kind => kind !== main)} run={run} onAction={main ? () => run(main) : undefined} />;
  }

  const listings = all.filter(listing => listing.section === section && matches(query, listing.title, listing.area, listing.tag));
  return (
    <ul className="clr-list" aria-label={CLARION_SECTIONS.find(item => item.id === section)!.label}>
      {listings.map(listing => <li key={listing.id}><ListingCard listing={withPracticeListingResponses(listing, responses[listing.id])} signed={!!responses[listing.id]?.sign} onOpen={() => open(listing)} /></li>)}
      {!listings.length && <li className="clr-empty">No matches</li>}
    </ul>
  );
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
        share={{ url: `/clarion/${listing.section}?open=${encodeURIComponent(listing.id)}`, title: listing.title, text: `${listing.title} · ${listing.area}. Join in on Peebee Clarion.` }} />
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
