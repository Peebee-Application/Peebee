"use client";
import { ClarionProjectsLive } from "../clarion/ClarionProjectsLive";

import { clarionWebsiteUrl, type ClarionWebsiteLinks, type CauseView } from "@peebee/shared";
import { ArrowRight, Cake, CalendarClock, ChevronLeft, ChevronRight, Compass, Facebook, FolderHeart, HandHeart, Heart, Instagram, LockKeyhole, MapPin, Megaphone, Pause, PiggyBank, Play, Plus, ScrollText, Search, Share2, ShieldCheck, UsersRound, Youtube } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../../lib/api";
import { useChannelsConfig } from "../../lib/channels";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { CampaignCard, GroupCard, PetitionCard, ProjectCard, type ClarionCardData } from "../clarion/ClarionCards";
import { DEMO_LISTINGS } from "../clarion/clarion-practice-data";
import { sections, type WebSection } from "./sections";

type CardKind = WebSection | "birthday" | "wedding";
type Card = { app?: ClarionCardData; kind: CardKind; stage?: string; step?: readonly [number, number]; days?: number; people?: readonly string[]; id: string; title: string; description: string; label: string; image: string; href: string; detail?: string; area?: string; percent?: number };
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
    app: r, id: r.id, kind: r.section, stage: r.stage, step: r.step, days: r.daysLeft, people: r.people, title: r.title, description: r.summary, label: r.tag, image: r.image, area: r.area,
    href: samplePath(r.section, r.id),
    detail: r.raised != null && r.goal ? ugx(r.raised) + " raised" : r.target ? r.supporters + " signatures" : r.supporters + " participants",
    percent: r.raised != null && r.goal ? r.raised / r.goal * 100 : r.target ? r.supporters / r.target * 100 : undefined,
  }));
  return section === "projects" ? [book, ...cards] : cards;
}
function liveCard(c: CauseView, section: "campaigns" | "projects"): Card {
  return { app: { id: c.id, title: c.title, image: c.coverUrl ?? "/clarion/school-kits.webp", organizer: c.channel?.displayName ?? c.beneficiary ?? undefined, raised: c.raisedUgx, goal: c.goalUgx, supporters: c.donorCount, countKind: "donations", daysLeft: c.daysLeft, stage: section === "projects" ? "Fundraising" : undefined }, id: c.id, kind: section, stage: section === "projects" ? "Fundraising" : undefined, days: c.daysLeft, title: c.title, description: c.beneficiary ? "Beneficiary: " + c.beneficiary : "View the story, progress and organizer’s latest updates.", label: "Public fundraiser", image: c.coverUrl ?? "/clarion/school-kits.webp",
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
function SharedDiscoveryCard({ item }: { item: Card }) {
  if (item.kind === "projects") {
    const data = item.app ?? { id: item.id, title: item.title, image: item.image, tag: item.label, area: item.area, stage: item.stage, supporters: 0 };
    return <ProjectCard item={data} href={item.href} />;
  }
  if (item.kind === "campaigns" && item.app) return <CampaignCard item={item.app} href={item.href} />;
  if (item.kind === "petitions" && item.app) return <PetitionCard item={item.app} href={item.href} />;
  if (item.kind === "groups" && item.app) return <GroupCard item={item.app} href={item.href} />;
  return <CardView item={item} />;
}

const featured = [
  { id: "campaigns", title: "Good causes bring us together.", description: "Start a campaign, rally your community and give people a clear way to help.", image: "/clarion/practice-cleanup-cover.webp", action: "Explore campaigns", caption: "Rally people around a cause" },
  { id: "projects", title: "Make good things happen.", description: "Give your time, offer supplies or help a community project reach its next milestone.", image: "/clarion/school-kits.webp", action: "Explore projects", caption: "Help a project move forward" },
  { id: "celebrations", title: "Make someone’s day.", description: "Celebrate a birthday, bring wedding guests together or send a wish that means something.", image: "/clarion/practice-wedding-cover.webp", action: "View celebrations", caption: "Celebrate life together" },
  { id: "petitions", title: "Give an idea a voice.", description: "Get behind a local change and follow what happens after the signatures.", image: "/clarion/zebra-crossing.webp", action: "View petitions", caption: "Stand up for change" },
  { id: "groups", title: "Find your people.", description: "Meet others working on the things you care about and pitch in together.", image: "/clarion/garden.webp", action: "Explore groups", caption: "Connect with a community" },
  { id: "circles", title: "Support each other.", description: "Explore how private, member-run Circles help people plan and save together.", image: "/clarion/circle-katabi.webp", action: "Explore Circles", caption: "Discover member-run Circles" },
] as const;

function DesktopDiscover({ practice, catalogue, create, retry, links }: { practice: boolean; catalogue: Catalogue; create: string; retry: () => void; links?: ClarionWebsiteLinks }) {
  const [hero, setHero] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [category, setCategory] = useState<WebSection>("projects");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPlaying(!motion.matches);
    const stop = () => { if (motion.matches) setPlaying(false); };
    motion.addEventListener("change", stop);
    return () => motion.removeEventListener("change", stop);
  }, []);
  useEffect(() => {
    if (!playing || hovering || focused) return;
    const tick = window.setInterval(() => { if (!document.hidden) setHero(index => (index + 1) % featured.length); }, 6500);
    return () => window.clearInterval(tick);
  }, [playing, hovering, focused]);
  const f = featured[hero], HeroIcon = icons[f.id];
  const section = lookup(category);
  const fromCatalogue = category === "campaigns" || category === "projects";
  const examples = practice || !fromCatalogue;
  const cards = examples ? practiceCards(category) : catalogue.status === "ready" ? catalogue.records.map(c => liveCard(c, category)) : [];
  const found = cards.filter(card => [card.title, card.label, card.area, card.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const destination = category === "celebrations" ? web(category, practice) : web(category, examples);
  return <>
    <div className="cw-hero-surround">
      <p className="cw-announcement">{practice ? "Practice · Fictional examples. No real payments, signatures or invitations." : "Bring people together. Help a good idea grow."} <a href={web("home", !practice)} data-practice-exit={practice ? "true" : undefined}>{practice ? "Exit Practice" : "Try Practice"}</a></p>
    <section className="cw-hero cw-feature-stage" aria-label="Explore Clarion features"
      onPointerEnter={() => setHovering(true)} onPointerLeave={() => setHovering(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
      <div className="cw-feature-copy">
      <nav className="cw-hero-nav" aria-label="Featured sections">
        <Link className="cw-brand" href={web("home", practice)} aria-label="Clarion home"><img src="/brand/peebee-logo-light.png" alt="" width="42" height="42" /><span><strong>Clarion</strong><small>by Peebee</small></span></Link>
        <Link href={web("projects", practice)}>Discover Projects</Link><Link href={web("campaigns", practice)}>Campaigns</Link>
      </nav>
      <div key={f.id} className="cw-feature-reveal">
        <span className="cw-feature-kicker"><HeroIcon size={17} aria-hidden /> {lookup(f.id).title}</span>
        <h2>{f.title}</h2><p>{f.description}</p>
        <div className="cw-feature-actions"><Link className="cw-button" href={web(f.id, practice || f.id === "circles" || f.id === "groups" || f.id === "petitions")}>{f.action}<ArrowRight size={18} aria-hidden /></Link><Link className="cw-secondary" href={create}>Create</Link></div>
      </div>
        <div className="cw-feature-controls" aria-label="Feature preview controls">
          {featured.map((slide, index) => <button type="button" className="cw-feature-indicator" key={slide.id} aria-label={"Show " + lookup(slide.id).title} aria-pressed={hero === index} onClick={() => { setHero(index); setPlaying(false); }}><span aria-hidden="true" /></button>)}
          <button type="button" className="cw-feature-toggle" aria-label={playing ? "Pause feature preview" : "Play feature preview"} onClick={() => setPlaying(v => !v)}>{playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />}</button>
        </div>
      </div>
      <div key={f.id + "-art"} className="cw-feature-art cw-feature-reveal" aria-hidden="true">
        <img src={f.image} alt="" fetchPriority={hero === 0 ? "high" : "auto"} />
        <div className="cw-feature-overlay"><span><HeroIcon size={36} /></span><strong>{lookup(f.id).title}</strong><small>{f.caption}</small></div>
      </div>
    </section>
    </div>
    <div className="cw-home-bottom"><section className="cw-discovery" aria-label="Browse Clarion">
      <div className="cw-discovery-filter">
        <div className="filter-bar cw-discovery-tabs" aria-label="Filter Clarion" role="group">{featured.map(({ id }) => <button key={id} type="button" aria-pressed={category === id} onClick={() => { setCategory(id); setQuery(""); }}>{lookup(id).title}</button>)}</div>
        <label className="cw-discovery-search field-box"><span className="sr-only">Search {section.title.toLowerCase()}</span><input type="search" placeholder={"Search " + section.title.toLowerCase()} maxLength={80} value={query} onChange={e => setQuery(e.currentTarget.value)} /><Search size={19} aria-hidden /></label>
      </div>
      <div className="cw-discovery-layout">
        <div className="cw-discovery-intro">
          <span>DISCOVER CLARION</span><h2>{section.title}</h2><p>{section.description}</p>
          {examples && <p className="cw-example-note">Fictional examples</p>}
          {!examples && <p className="cw-example-note">Published fundraisers</p>}
          <Link className="cw-discovery-all" aria-label={"View all " + section.title.toLowerCase()} href={destination}>View all <ArrowRight size={17} aria-hidden /></Link>
        </div>
        {!examples && catalogue.status === "loading" ? <p role="status" className="cw-discovery-empty">Loading {section.title.toLowerCase()}…</p> :
          !examples && catalogue.status === "error" ? <p className="cw-discovery-empty">Couldn’t load results. <button type="button" onClick={retry}>Try again</button></p> :
          found.length ? <DiscoveryShelf key={category + query} items={found} title={section.title} /> :
          <p className="cw-discovery-empty">{query ? "No matches. Try a different search." : "There’s nothing to show here yet."}</p>}
      </div>
    </section><DiscoveryFooter practice={practice} links={links} /></div>
  </>;
}

function DiscoveryShelf({ items, title }: { items: Card[]; title: string }) {
  const rail = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState({ start: true, end: false });
  const update = () => {
    const node = rail.current;
    if (node) setPosition({ start: node.scrollLeft < 2, end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 2 });
  };
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    update();
    return () => observer.disconnect();
  }, []);
  const move = (direction: number) => {
    const node = rail.current;
    const card = node?.firstElementChild;
    if (!node || !card) return;
    const gap = parseFloat(getComputedStyle(node).columnGap) || 0;
    node.scrollBy({ left: direction * 3 * (card.getBoundingClientRect().width + gap), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  return <div className="cw-discovery-shelf">
    <ul ref={rail} className="cw-discovery-cards" data-tail={items.length > 3 ? (3 - items.length % 3) % 3 : 0} aria-label={title} onScroll={update}>{items.map(item => <li key={item.id}><SharedDiscoveryCard item={item} /></li>)}</ul>
    {items.length > 3 && <div className="cw-discovery-paging" aria-label={title + " card pages"}>
      <button type="button" aria-label={"Previous " + title.toLowerCase()} disabled={position.start} onClick={() => move(-1)}><ChevronLeft size={18} aria-hidden /></button>
      <span>Browse {items.length} {title.toLowerCase()}</span>
      <button type="button" aria-label={"Next " + title.toLowerCase()} disabled={position.end} onClick={() => move(1)}><ChevronRight size={18} aria-hidden /></button>
    </div>}
  </div>;
}

function DiscoveryFooter({ practice, links }: { practice: boolean; links?: ClarionWebsiteLinks }) {
  const destination = (key: keyof ClarionWebsiteLinks) => clarionWebsiteUrl(links?.[key]);
  const download = (key: keyof ClarionWebsiteLinks, label: string, children: React.ReactNode) => destination(key)
    ? <a className="cw-store-badge" href={destination(key)} target="_blank" rel="noopener noreferrer" aria-label={label}>{children}</a>
    : <span className="cw-store-badge" aria-label={label + " · coming soon"}>{children}</span>;
  return <footer className="cw-discovery-footer">
    <div className="cw-footer-columns">
      <div className="cw-footer-about"><h2>About Clarion</h2><p>A place to rally around good causes, support community projects and celebrate together.</p><a href={web("home", !practice)} data-practice-exit={practice ? "true" : undefined}>{practice ? "Exit Practice" : "Try Practice"}</a></div>
      <div><h2>Explore Clarion</h2><nav aria-label="Explore Clarion">{sections.map(section => <Link key={section.id} href={web(section.id, practice)}>{section.title}</Link>)}</nav></div>
      <div><h2>More from Peebee</h2><nav aria-label="Peebee services"><Link href="/move">Rides &amp; delivery</Link><Link href="/food">Food</Link><Link href="/services">Services</Link><Link href="/learn">Learn</Link></nav></div>
      <div><h2>Stay connected</h2><nav aria-label="Peebee support"><Link href="/help">Get help</Link><a href="mailto:support@peebee.online">Email Peebee</a><a href="https://app.peebee.online/">Open Peebee</a></nav></div>
    </div>
    <div className="cw-footer-connect">
      <div className="cw-footer-social" aria-label="Social media">{[{ name: "Facebook", key: "facebookUrl", icon: Facebook }, { name: "Instagram", key: "instagramUrl", icon: Instagram }, { name: "YouTube", key: "youtubeUrl", icon: Youtube }].map(({name, key, icon: Icon}) => destination(key as keyof ClarionWebsiteLinks) ? <a key={key} href={destination(key as keyof ClarionWebsiteLinks)} target="_blank" rel="noopener noreferrer" aria-label={name}><Icon size={20} aria-hidden /></a> : <span key={key} role="img" aria-label={name} title={name}><Icon size={20} aria-hidden /></span>)}</div>
      <div className="cw-footer-downloads" aria-label="Download Peebee">
        {download("playStoreUrl", "Get Peebee on Google Play", <><svg viewBox="0 0 24 24" width="24" height="26" aria-hidden><path d="M3 2 14 12 3 22Z M14 12l4-4 4 4-4 4Z M4 2l13 5-4 4Z M4 22l13-5-4-4Z" fill="currentColor" /></svg><span><small>GET IT ON</small><strong>Google Play</strong>{!destination("playStoreUrl") && <em>Coming soon</em>}</span></>)}
        {download("appStoreUrl", "Download Peebee on the App Store", <><svg viewBox="0 0 24 28" width="24" height="28" aria-hidden><path d="M16 1c0 3-2 5-5 5 0-3 2-5 5-5ZM20 10c-4 2-4 7 0 9-1 4-3 7-5 7-2 0-2-1-4-1s-3 1-4 1c-3 0-6-6-6-11 0-5 3-8 6-8 2 0 3 1 4 1 2 0 3-1 5-1 2 0 3 1 4 3Z" fill="currentColor" /></svg><span><small>Download on the</small><strong>App Store</strong>{!destination("appStoreUrl") && <em>Coming soon</em>}</span></>)}
      </div>
    </div>
    <div className="cw-footer-legal"><small>© {new Date().getFullYear()} Clarion by Peebee</small><nav aria-label="Legal"><a href="https://peebee.online/privacy">Privacy policy</a><a href="https://peebee.online/terms">Terms of use</a><a href="https://peebee.online/delete-account">Account deletion</a></nav></div>
  </footer>;
}

export function ClarionWeb({ section }: { section: "home" | WebSection }) {
  const practice = useSyncExternalStore(subscribe, isCustomerUiPractice, () => null);
  const inPractice = practice === true;
  const { config } = useChannelsConfig();
  const [catalogue, setCatalogue] = useState<Catalogue>({ status: "loading" });
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("");
  const [giving, setGiving] = useState(false);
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
  const found = cards.filter(item => (!area || item.area === area) && (!giving || item.percent != null) && [item.title, item.label, item.area, item.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const liveSection = section === "projects" || section === "campaigns";
  const start = inPractice || (practice === false && config?.enabled && config.causes?.enabled);
  const create = "/clarion-web/create" + (inPractice ? "?practice=ui" : "");
  const newCampaign = "/clarion-web/campaigns/new" + (inPractice ? "?practice=ui" : "");
  const activeSection = section === "home" ? null : lookup(section);
  const nav = [{ id:"home", title:"Discover", icon:Compass }, ...sections.map(x => ({ ...x, icon: icons[x.id] }))] as const;
  const modeLink = inPractice ? web(section, false) : web(section, true);
  const currentTitle = activeSection?.title ?? "Clarion";
  const loading = !inPractice && (practice === null || catalogue.status === "loading");

  return <div className={section === "home" ? "cw cw--desktop-home" : "cw"}>
    <a className="cw-skip" href="#clarion-main">Skip to content</a>
    {section !== "home" && <header className="cw-top"><div>
      <Link className="cw-brand" href={web("home", inPractice)} aria-label="Clarion home"><img src="/brand/peebee-logo-white.png" alt="" width="42" height="42" /><span><strong>Clarion</strong><small>by Peebee</small></span></Link>
      <nav className="cw-topnav" aria-label="Featured sections"><Link href={web("home", inPractice)}>Discover</Link><Link href={web("projects", inPractice)}>Projects</Link><Link href={web("campaigns", inPractice)}>Campaigns</Link></nav>
      <div className="cw-top-actions"><a className="cw-mode" href={modeLink} data-practice-exit={inPractice ? "true" : undefined}>{inPractice ? "Exit Practice" : "Try Practice"}</a><Link className="cw-button cw-top-create" href={create}><Plus size={18} aria-hidden /> Create</Link></div>
    </div></header>}
    <div className={section === "home" ? "cw-frame cw-frame--home" : "cw-frame"}>
      {section !== "home" && <aside className="cw-sidebar"><nav aria-label="Clarion sections">{nav.map(({ id, icon: Icon, title }) => <Link key={id} href={web(id, inPractice)} aria-current={section === id ? "page" : undefined}><Icon size={20} aria-hidden />{title}</Link>)}</nav>
        <div className="cw-sidenote"><ShieldCheck size={23} aria-hidden /><strong>Help with confidence</strong><p>See what’s public, what’s private, and what happens after you contribute.</p></div>
      </aside>}
      <main id="clarion-main" className="cw-main">
        <h1 className={section === "home" ? "sr-only" : "page-title"}>{currentTitle}</h1>
        {inPractice && section !== "home" && <p className="cw-practice"><ShieldCheck size={17} aria-hidden /> <strong>Practice mode.</strong> Fictional examples. No real payments, signatures or invitations.</p>}
        {section === "home" ? <DesktopDiscover practice={inPractice} catalogue={catalogue} create={create} links={config?.website} retry={() => { setCatalogue({ status:"loading" }); retry(n => n + 1); }} /> : section === "projects" && practice === false ? <ClarionProjectsLive desktop fallback={<><p className="cw-helper">The project workspace is not active. Existing fundraising appeals remain available under Campaigns.</p>{loading ? <p role="status">Loading…</p> : found.length ? <ul className="cw-list" aria-label="Legacy appeals">{found.map(item => <li key={item.id}><SharedDiscoveryCard item={item} /></li>)}</ul> : <p>No projects available.</p>}</>} /> : <>
          <p className="cw-intro">{activeSection?.description}</p>
          {liveSection && !inPractice && <p className="cw-helper">Projects and campaigns currently share the published fundraiser catalogue. Verified location filters aren’t available yet.</p>}
          {section === "campaigns" && <div className="cw-workspace">{start && <Link className="cw-button" href={newCampaign}><Plus size={18} aria-hidden /> Start a campaign</Link>}<Link href={"/clarion-web/campaigns/mine" + (inPractice ? "?practice=ui" : "")}>My campaigns</Link></div>}
          {(liveSection || inPractice) && <div className="cw-filters" role="search" aria-label={"Search " + currentTitle.toLowerCase()}>
            <label className="cw-search"><Search size={20} aria-hidden /><span className="sr-only">Search {currentTitle.toLowerCase()}</span><input type="search" placeholder={"Search " + currentTitle.toLowerCase()} maxLength={80} value={query} onChange={e => setQuery(e.target.value)} /></label>
            {areas.length > 1 && <label className="cw-select"><span className="sr-only">Area</span><select value={area} onChange={e => setArea(e.target.value)}><option value="">All sample areas</option>{areas.map(area => <option key={area}>{area}</option>)}</select></label>}
            {inPractice && (section === "projects" || section === "campaigns") && <button type="button" className="cw-filter" aria-pressed={giving} onClick={() => setGiving(x => !x)}>Fundraising</button>}
          </div>}
          {liveSection && loading ? <p className="cw-empty" role="status">Loading…</p> : liveSection && !inPractice && catalogue.status === "error" ? <p className="cw-empty" role="status">Couldn’t load the catalogue. <button onClick={() => { setCatalogue({ status:"loading" }); retry(n => n + 1); }}>Try again</button></p>
          : found.length ? <ul className="cw-list" aria-label={currentTitle}>{found.map(item => <li key={item.id}><SharedDiscoveryCard item={item} /></li>)}</ul>
          : section === "celebrations" && !inPractice ? <Rail id="examples" title="Celebration examples" items={occasions} href={web("celebrations", true)} note="Fictional birthdays and weddings, not public event listings." />
          : <div className="cw-empty"><h2>{liveSection || inPractice ? "No matching entries" : "Available in Practice"}</h2><p>{liveSection && query ? "Try a different search." : inPractice ? "Try another search or sample area." : "There’s no public live listing here yet. Explore the fictional examples without joining anything."}</p>{!inPractice && <a href={web(section, true)}>Open Practice</a>}</div>}
        </>}
        {section !== "home" && <footer className="cw-foot"><span>Clarion by Peebee</span><a href={modeLink} data-practice-exit={inPractice ? "true" : undefined}>{inPractice ? "Exit Practice" : "Try Practice"}</a><Link href="/help">Get help</Link></footer>}
      </main>
    </div>
    <nav className="cw-mobile" aria-label="Clarion mobile navigation">{nav.filter(x => ["home","projects","campaigns","celebrations"].includes(x.id)).map(({ id, title, icon: Icon }) => <Link key={id} href={web(id, inPractice)} aria-current={section === id ? "page" : undefined}><Icon size={20} aria-hidden />{title}</Link>)}</nav>
  </div>;
}
