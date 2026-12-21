"use client";

import type { CauseView } from "@peebee/shared";
import { ArrowRight, Cake, CalendarClock, ChevronLeft, ChevronRight, Compass, FolderHeart, HandHeart, Heart, LockKeyhole, MapPin, Megaphone, PiggyBank, Plus, ScrollText, Search, Share2, ShieldCheck, UsersRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { DEMO_LISTINGS } from "../clarion/clarion-practice-data";
import { sections, type WebSection } from "./sections";

type CardKind = WebSection | "birthday" | "wedding";
type Card = { kind: CardKind; stage?: string; step?: readonly [number, number]; days?: number; people?: readonly string[]; id: string; title: string; description: string; label: string; image: string; href: string; detail?: string; area?: string; percent?: number };
type Catalogue = { status: "loading" | "error" } | { status: "ready"; records: CauseView[] };
const icons = { projects: FolderHeart, campaigns: Megaphone, celebrations: Cake, petitions: ScrollText, groups: UsersRound, circles: PiggyBank };
const web = (section: WebSection | "home", practice: boolean) => "/clarion-web" + (section === "home" ? "" : "/" + section) + (practice ? "?practice=ui" : "");
const samplePath = (section: WebSection, id: string) => "/clarion-web/" + section + "/" + encodeURIComponent(id) + "?practice=ui";
const ugx = (n: number) => "UGX " + n.toLocaleString("en-UG");
const subscribe = () => () => {};
const lookup = (s: WebSection) => sections.find(item => item.id === s)!;

const book: Card = { id: "books", kind: "projects", stage: "Collecting books", title: "Thirty books for our school", label: "Books wanted", image: "/clarion/practice-books-cover.webp", description: "Offer a primary-school storybook. The coordinator confirms the handover.", href: samplePath("projects", "books"), area: "Entebbe", detail: "30 books · no money" };
const occasions: Card[] = [
  { id: "birthday", kind: "birthday", title: "Amina’s birthday", label: "Fictional birthday", image: "/demo-food/chocolate-celebration-cake.webp", description: "Send a wish or try an RSVP. Giving is never required to attend.", href: samplePath("celebrations", "birthday") },
  { id: "wedding", kind: "wedding", title: "Maya and Daniel’s wedding", label: "Fictional wedding", image: "/clarion/update-garden.webp", description: "Try an RSVP or a simulated pledge and see what remains outstanding.", href: samplePath("celebrations", "wedding") },
];
const circle: Card = { id: "circle", kind: "circles", title: "Katabi Neighbours Circle", label: "Invite-only example", image: "/clarion/circle-katabi.webp", description: "Try a mock approval request. Private records and balances are not shown.", href: samplePath("circles", "circle") };
function practiceCards(section: WebSection): Card[] {
  if (section === "celebrations") return occasions;
  if (section === "circles") return [circle];
  const cards = DEMO_LISTINGS.filter(r => r.section === section).map(r => ({
    id: r.id, kind: r.section, stage: r.stage, step: r.step, days: r.daysLeft, people: r.people, title: r.title, description: r.summary, label: r.tag, image: r.image, area: r.area,
    href: samplePath(r.section, r.id),
    detail: r.raised != null && r.goal ? ugx(r.raised) + " raised" : r.target ? r.supporters + " signatures" : r.supporters + " participants",
    percent: r.raised != null && r.goal ? r.raised / r.goal * 100 : r.target ? r.supporters / r.target * 100 : undefined,
  }));
  return section === "projects" ? [book, ...cards] : cards;
}
function liveCard(c: CauseView, section: "campaigns" | "projects"): Card {
  return { id: c.id, kind: section, stage: section === "projects" ? "Fundraising" : undefined, days: c.daysLeft, title: c.title, description: c.beneficiary ? "Beneficiary: " + c.beneficiary : "View the story, progress and organizer’s latest updates.", label: "Public fundraiser", image: c.coverUrl ?? "/clarion/school-kits.webp",
    href: "/clarion-web/" + section + "/" + encodeURIComponent(c.slug), detail: ugx(c.raisedUgx) + " raised", percent: c.goalUgx > 0 ? c.raisedUgx / c.goalUgx * 100 : undefined };
}

function CardView({ item }: { item: Card }) {
  const [share, setShare] = useState<"idle" | "copied" | "failed">("idle");
  const shareable = !item.href.includes("?practice=");
  const value = item.percent == null ? null : Math.round(Math.min(100, Math.max(0, item.percent)));
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(item.href, window.location.origin).href);
      setShare("copied");
    } catch { setShare("failed"); }
  };
  const cover = (content?: React.ReactNode) => <div className="cw-cover"><img src={item.image} alt="" loading="lazy" />{content}</div>;
  const place = item.area && <p className="cw-place"><MapPin size={14} aria-hidden />{item.area}</p>;
  const meter = value != null && <progress aria-label={(item.kind === "petitions" ? "Signature progress: " : "Funding progress: ") + item.title} value={value} max={100} />;
  const openLabel = item.kind === "projects" ? "View project" : item.kind === "campaigns" ? "View campaign" : item.kind === "birthday" || item.kind === "wedding" ? "Open example" : item.kind === "circles" ? "Explore private Circle" : item.kind === "petitions" ? "Read petition" : "View group";
  const arrow = <ArrowRight size={17} aria-hidden />;
  const next = <span className="cw-cardnext">{openLabel}{arrow}</span>;

  return <article className={"cw-card cw-card--" + item.kind} data-card-kind={item.kind}>
    <Link href={item.href} className="cw-cardlink" aria-label={item.title + " · " + openLabel}>
      {item.kind === "campaigns" ? <>
        {cover(<><span>{item.label}</span>{item.days != null && item.days > 0 && <span className="cw-card-days"><CalendarClock size={14} aria-hidden />{item.days} days left</span>}</>)}
        <div className="cw-cardbody">{place}<h3>{item.title}</h3><p>{item.description}</p>{meter}
          <div className="cw-cardmetric">{item.detail && <strong>{item.detail}</strong>}{value != null && <b>{value}% of goal</b>}</div>{next}
        </div>
      </> : item.kind === "projects" ? <>
        {cover(<span className="cw-card-stage">{item.stage ?? item.label}{item.step && <i aria-label={"Stage " + item.step[0] + " of " + item.step[1]}>{Array.from({ length: item.step[1] }, (_, n) => <i key={n} data-reached={n < item.step![0]} />)}</i>}</span>)}
        <div className="cw-cardbody"><div className="cw-project-intro"><div>{place}<h3>{item.title}</h3></div>{value != null && <div className="cw-project-ring" role="progressbar" aria-label={"Funding progress: " + item.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
          <svg viewBox="0 0 48 48" aria-hidden><circle cx="24" cy="24" r="19" /><circle cx="24" cy="24" r="19" pathLength="100" strokeDasharray={value + " 100"} /></svg><b>{value}%</b>
        </div>}</div><p>{item.description}</p>{item.detail && <strong className="cw-detail">{item.detail}</strong>}{next}</div>
      </> : item.kind === "birthday" ? <>
        {cover(<span><Cake size={15} aria-hidden /> Birthday · Example</span>)}
        <div className="cw-invitation"><span>Make a wish</span><h3>{item.title}</h3><p>Leave a little joy in the guestbook.</p>{next}</div>
      </> : item.kind === "wedding" ? <>
        <div className="cw-wedding-ornament" aria-hidden><Heart size={24} /><span>M <i>&amp;</i> D</span></div>
        <div className="cw-invitation"><span>Wedding · Example</span><h3>{item.title}</h3><p>An invitation to celebrate together.</p>{next}</div>
      </> : item.kind === "petitions" ? <>
        <div className="cw-petition-top"><img src={item.image} alt="" loading="lazy" /><div><span className="cw-soft-tag">{item.label}</span><h3>{item.title}</h3></div></div>
        <div className="cw-cardbody"><p>{item.description}</p>{place}{meter}{item.detail && <strong className="cw-detail">{item.detail}</strong>}{next}</div>
      </> : item.kind === "circles" ? <>
        <div className="cw-circle-art"><img src={item.image} alt="" loading="lazy" /><div><span><LockKeyhole size={15} aria-hidden /> Invite-only example</span><h3>{item.title}</h3><p>{item.description}</p>{next}</div></div>
      </> : <>
        {cover(<span>{item.label}</span>)}
        {item.people?.length ? <div className="cw-group-faces" aria-hidden>{item.people.slice(0, 3).map(person => <img key={person} src={person} alt="" loading="lazy" />)}</div> : null}
        <div className="cw-cardbody">{place}<h3>{item.title}</h3><p>{item.description}</p>{item.detail && <strong className="cw-detail">{item.detail}</strong>}{next}</div>
      </>}
    </Link>
    {shareable && <div className="cw-cardshare"><button type="button" aria-label={"Copy public link for " + item.title} onClick={() => void copyLink()}><Share2 size={16} aria-hidden /> Copy public link</button><span role="status">{share === "copied" ? "Link copied." : share === "failed" ? "Open the page and copy its address." : ""}</span></div>}
  </article>;
}
function Rail({ id, title, items, href, note }: { id: string; title: string; items: Card[]; href: string; note?: string }) {
  const list = useRef<HTMLUListElement>(null);
  const slide = (dir: number) => list.current?.scrollBy({ left: dir * (list.current.firstElementChild?.getBoundingClientRect().width ?? 280), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  return <section className="cw-section" aria-labelledby={id}><div className="cw-sectionhead">
    <div><h2 id={id}>{title}</h2>{note && <p>{note}</p>}</div><div className="cw-rail-controls">
      {items.length > 1 && <><button type="button" aria-label={"Previous " + title} onClick={() => slide(-1)}><ChevronLeft size={18} /></button><button type="button" aria-label={"Next " + title} onClick={() => slide(1)}><ChevronRight size={18} /></button></>}
      <Link href={href}>See all</Link>
    </div></div>
    <ul ref={list} className="cw-rail" aria-label={title}>{items.map(item => <li key={item.id}><CardView item={item} /></li>)}</ul>
  </section>;
}
const featured = [
  { id: "projects", title: "Start something good.", description: "Find a project, give your time or offer what’s needed. See what your community gets done together.", image: "/clarion/practice-books-cover.webp", action: "Explore projects" },
  { id: "campaigns", title: "Rally for a cause.", description: "Bring people together, volunteer for a campaign or help fund a clear goal.", image: "/clarion/practice-cleanup-cover.webp", action: "Explore campaigns" },
  { id: "celebrations", title: "Make someone’s day.", description: "Explore fictional birthdays and weddings without making anyone’s private event public.", image: "/demo-food/chocolate-celebration-cake.webp", action: "View celebrations" },
  { id: "petitions", title: "Give an idea a voice.", description: "Explore how people can come together behind a shared request.", image: "/clarion/zebra-crossing.webp", action: "View petitions" },
] as const;

export function ClarionWeb({ section }: { section: "home" | WebSection }) {
  const practice = useSyncExternalStore(subscribe, isCustomerUiPractice, () => null);
  const inPractice = practice === true;
  const { config } = useChannelsConfig();
  const [catalogue, setCatalogue] = useState<Catalogue>({ status: "loading" });
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("");
  const [community, setCommunity] = useState("");
  const [giving, setGiving] = useState(false);
  const [hero, setHero] = useState(0);
  useEffect(() => {
    if (practice !== false) return;
    let active = true;
    api.publicCauses().then(result => {
      if (active) setCatalogue({ status: "ready", records: result.causes.filter(c => c.status === "live") });
    }, () => { if (active) setCatalogue({ status: "error" }); });
    return () => { active = false; };
  }, [practice, attempt]);
  const live = catalogue.status === "ready" ? catalogue.records.map(c => liveCard(c, section === "projects" ? "projects" : "campaigns")) : [];
  const cards = section === "home" ? [] : inPractice ? practiceCards(section) : section === "projects" || section === "campaigns" ? live : [];
  const areas = [...new Set(cards.flatMap(item => item.area ? [item.area] : []))].sort();
  const sampleAreas = [...new Set(DEMO_LISTINGS.map(item => item.area))].sort();
  const found = cards.filter(item => (!area || item.area === area) && (!giving || item.percent != null) && [item.title, item.label, item.area, item.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const liveSection = section === "projects" || section === "campaigns";
  const f = featured[hero];
  const start = inPractice || (practice === false && config?.enabled && config.causes?.enabled);
  const create = "/clarion-web/create" + (inPractice ? "?practice=ui" : "");
  const newCampaign = "/clarion-web/campaigns/new" + (inPractice ? "?practice=ui" : "");
  const activeSection = section === "home" ? null : lookup(section);
  const nav = [{ id:"home", title:"Discover", icon:Compass }, ...sections.map(x => ({ ...x, icon: icons[x.id] }))] as const;
  const modeLink = inPractice ? web(section, false) : web(section, true);
  const currentTitle = activeSection?.title ?? "Clarion";
  const loading = !inPractice && (practice === null || catalogue.status === "loading");

  return <div className="cw">
    <a className="cw-skip" href="#clarion-main">Skip to content</a>
    <header className="cw-top"><div>
      <Link className="cw-brand" href={web("home", inPractice)} aria-label="Clarion home"><img src="/brand/peebee-logo-white.png" alt="" width="42" height="42" /><span><strong>Clarion</strong><small>by Peebee</small></span></Link>
      <nav className="cw-topnav" aria-label="Featured sections"><Link href={web("home", inPractice)}>Discover</Link><Link href={web("projects", inPractice)}>Projects</Link><Link href={web("campaigns", inPractice)}>Campaigns</Link></nav>
      <div className="cw-top-actions"><a className="cw-mode" href={modeLink} data-practice-exit={inPractice ? "true" : undefined}>{inPractice ? "Exit Practice" : "Try Practice"}</a><Link className="cw-button cw-top-create" href={create}><Plus size={18} aria-hidden /> Create</Link></div>
    </div></header>
    <div className={section === "home" ? "cw-frame cw-frame--home" : "cw-frame"}>
      {section !== "home" && <aside className="cw-sidebar"><nav aria-label="Clarion sections">{nav.map(({ id, icon: Icon, title }) => <Link key={id} href={web(id, inPractice)} aria-current={section === id ? "page" : undefined}><Icon size={20} aria-hidden />{title}</Link>)}</nav>
        <div className="cw-sidenote"><ShieldCheck size={23} aria-hidden /><strong>Help with confidence</strong><p>See what’s public, what’s private, and what happens after you contribute.</p></div>
      </aside>}
      <main id="clarion-main" className="cw-main">
        <h1 className="page-title">{currentTitle}</h1>
        {inPractice && <p className="cw-practice"><ShieldCheck size={17} aria-hidden /> <strong>Practice mode.</strong> Fictional examples. No real payments, signatures or invitations.</p>}
        {section === "home" ? <>
          <section aria-label="What you can do on Clarion" className="cw-hero">
            <img key={f.id} src={f.image} alt="" />
            <div className="cw-hero-copy"><span>GOOD GROWS TOGETHER</span><h2>{f.title}</h2><p>{f.description}</p>
              <div><Link className="cw-button" href={web(f.id, inPractice)}>{f.action}<ArrowRight size={18} aria-hidden /></Link><Link className="cw-button cw-button-alt" href={create}>Create</Link></div>
            </div>
            <div className="cw-hero-options" aria-label="Choose a featured action">{featured.map((slide, index) => <button type="button" key={slide.id} aria-label={slide.action} aria-pressed={hero === index} onClick={() => setHero(index)} />)}</div>
          </section>
          <nav className="cw-shortcuts" aria-label="Browse Clarion">{sections.map(({ id, title }) => { const Icon = icons[id]; return <Link key={id} href={web(id, inPractice)}><span><Icon size={21} aria-hidden /></span>{title}</Link>; })}</nav>
          {inPractice ? <>
            <section className="cw-local" aria-labelledby="cw-local-title"><div><h2 id="cw-local-title">In the community</h2><p>Select a sample area. No location access is requested.</p></div><label className="cw-select"><span className="sr-only">Choose a sample area</span><select value={community} onChange={event => setCommunity(event.target.value)}><option value="">All sample areas</option>{sampleAreas.map(value => <option key={value}>{value}</option>)}</select></label></section>
            {sections.map(s => {
              const items = practiceCards(s.id).filter(card => !community || !card.area || card.area === community);
              return items.length ? <Rail key={s.id} id={"rail-" + s.id} title={s.title} items={items} href={web(s.id, true)} note={s.id === "celebrations" || s.id === "circles" ? "Fictional examples, not local listings" : community || "Fictional examples from Entebbe and Wakiso"} /> : null;
            })}
          </> : <>
            {loading ? <p role="status" className="cw-empty">Loading the public catalogue…</p> : catalogue.status === "error" ? <div className="cw-empty" role="status">The public catalogue couldn’t load. <button onClick={() => { setCatalogue({ status:"loading" }); retry(n => n + 1); }}>Try again</button></div> : live.length ? <Rail id="public-causes" title="Campaigns and funded projects" items={live} href={web("projects", false)} note="Published calls. Location is shown only when available." /> : <section className="cw-empty"><h2>No public fundraisers right now</h2><p>Try a fictional example while the public catalogue is empty.</p><a href={web("home", true)}>Open Practice</a></section>}
            <Rail id="celebration-examples" title="Try Celebrations" items={occasions} href={web("celebrations", false)} note="Made-up events that show how the feature works. Real private events stay private." />
            <div className="cw-invite"><HandHeart size={25} aria-hidden /><div><h2>Help in more than one way</h2><p>See what offering books, volunteering or signing a petition looks like before you take part.</p></div><a className="cw-button" href={web("home", true)}>Explore Practice</a></div>
          </>}
        </> : <>
          <p className="cw-intro">{activeSection?.description}</p>
          {liveSection && !inPractice && <p className="cw-helper">Projects and campaigns currently share the published fundraiser catalogue. Verified location filters aren’t available yet.</p>}
          {section === "campaigns" && <div className="cw-workspace">{start && <Link className="cw-button" href={newCampaign}><Plus size={18} aria-hidden /> Start a campaign</Link>}<Link href={"/clarion-web/campaigns/mine" + (inPractice ? "?practice=ui" : "")}>My campaigns</Link></div>}
          {(liveSection || inPractice) && <div className="cw-filters" role="search" aria-label={"Search " + currentTitle.toLowerCase()}>
            <label className="cw-search"><Search size={20} aria-hidden /><span className="sr-only">Search {currentTitle.toLowerCase()}</span><input type="search" placeholder={"Search " + currentTitle.toLowerCase()} maxLength={80} value={query} onChange={e => setQuery(e.target.value)} /></label>
            {areas.length > 1 && <label className="cw-select"><span className="sr-only">Area</span><select value={area} onChange={e => setArea(e.target.value)}><option value="">All sample areas</option>{areas.map(area => <option key={area}>{area}</option>)}</select></label>}
            {inPractice && (section === "projects" || section === "campaigns") && <button type="button" className="cw-filter" aria-pressed={giving} onClick={() => setGiving(x => !x)}>Fundraising</button>}
          </div>}
          {liveSection && loading ? <p className="cw-empty" role="status">Loading…</p> : liveSection && !inPractice && catalogue.status === "error" ? <p className="cw-empty" role="status">Couldn’t load the catalogue. <button onClick={() => { setCatalogue({ status:"loading" }); retry(n => n + 1); }}>Try again</button></p>
          : found.length ? <ul className="cw-list" aria-label={currentTitle}>{found.map(item => <li key={item.id}><CardView item={item} /></li>)}</ul>
          : section === "celebrations" && !inPractice ? <Rail id="examples" title="Celebration examples" items={occasions} href={web("celebrations", true)} note="Fictional birthdays and weddings, not public event listings." />
          : <div className="cw-empty"><h2>{liveSection || inPractice ? "No matching entries" : "Available in Practice"}</h2><p>{liveSection && query ? "Try a different search." : inPractice ? "Try another search or sample area." : "There’s no public live listing here yet. Explore the fictional examples without joining anything."}</p>{!inPractice && <a href={web(section, true)}>Open Practice</a>}</div>}
        </>}
        <footer className="cw-foot"><span>Clarion by Peebee</span><a href={modeLink} data-practice-exit={inPractice ? "true" : undefined}>{inPractice ? "Exit Practice" : "Try Practice"}</a><Link href="/help">Get help</Link></footer>
      </main>
    </div>
    <nav className="cw-mobile" aria-label="Clarion mobile navigation">{nav.filter(x => ["home","projects","campaigns","celebrations"].includes(x.id)).map(({ id, title, icon: Icon }) => <Link key={id} href={web(id, inPractice)} aria-current={section === id ? "page" : undefined}><Icon size={20} aria-hidden />{title}</Link>)}</nav>
  </div>;
}
