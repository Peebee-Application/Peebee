"use client";
import Link from "next/link";
import { ChevronLeft, Compass, FolderHeart, Megaphone, Cake, Plus, ShieldCheck, ScrollText, UsersRound, PiggyBank } from "lucide-react";
import { useSyncExternalStore } from "react";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { type WebSection, sections } from "./sections";

const subscribe = () => () => {};
export function WebDetailFrame({ section, children, createHub = false }: { section: WebSection; children: React.ReactNode; createHub?: boolean }) {
  const practice = useSyncExternalStore(subscribe, isCustomerUiPractice, () => false);
  const suffix = practice ? "?practice=ui" : "";
  const title = sections.find(s => s.id === section)?.title;
  return <div className="cw">
    <a className="cw-skip" href="#clarion-web-detail">Skip to content</a>
    <header className="cw-top"><div>
      <Link className="cw-brand" href={"/clarion-web" + suffix}><img src="/brand/peebee-logo-white.png" alt="" width="42" height="42" /><span><strong>Clarion</strong><small>by Peebee</small></span></Link>
      <nav className="cw-topnav" aria-label="Featured sections"><Link href={"/clarion-web" + suffix}>Discover</Link><Link href={"/clarion-web/projects" + suffix}>Projects</Link><Link href={"/clarion-web/campaigns" + suffix}>Campaigns</Link><Link href={"/clarion-web/celebrations" + suffix}>Celebrations</Link></nav>
      <Link className="cw-button cw-top-create" href={"/clarion-web/create" + suffix}><Plus size={18} aria-hidden /> Create</Link>
    </div></header>
    <div className="cw-frame">
      <aside className="cw-sidebar"><nav aria-label="Clarion sections">
        <Link href={"/clarion-web" + suffix}><Compass size={20} aria-hidden />Discover</Link>
        {sections.map(({ id, title }) => { const Icon = {projects: FolderHeart, campaigns: Megaphone, celebrations: Cake, petitions: ScrollText, groups: UsersRound, circles: PiggyBank}[id]; return <Link key={id} href={"/clarion-web/" + id + suffix} aria-current={!createHub && section === id ? "page" : undefined}><Icon size={20} aria-hidden />{title}</Link>; })}
      </nav></aside><main className="cw-main cw-detail-main" id="clarion-web-detail">
      <Link className="cw-back" href={(createHub ? "/clarion-web" : "/clarion-web/" + section) + suffix}><ChevronLeft size={18} aria-hidden />{createHub ? "Discover Clarion" : title}</Link>
      {practice && <p className="cw-practice"><ShieldCheck size={17} aria-hidden /><strong>Practice mode.</strong> Fictional examples. Nothing is sent.</p>}
      {children}
      <footer className="cw-foot"><span>Clarion by Peebee</span><Link href={"/clarion-web" + suffix}>Discover Clarion</Link><Link href="/help">Get help</Link></footer>
    </main></div>
    <nav className="cw-mobile" aria-label="Clarion mobile navigation">
      {([{id:"",label:"Discover",Icon:Compass},{id:"projects",label:"Projects",Icon:FolderHeart},{id:"campaigns",label:"Campaigns",Icon:Megaphone},{id:"celebrations",label:"Celebrations",Icon:Cake}] as const).map(({id,label,Icon}) =>
      <Link key={id} href={"/clarion-web" + (id ? "/" + id : "") + suffix} aria-current={section === id ? "page" : undefined}><Icon size={20} aria-hidden />{label}</Link>)}
    </nav>
  </div>;
}

export function WebDetailStory({ title, label, image, children, action }: { title: string; label: string; image: string; children: React.ReactNode; action: React.ReactNode }) {
  return <>
    <div className="cw-detail-hero"><img src={image} alt="" /><div><span>{label}</span><h1>{title}</h1></div></div>
    <div className="cw-detail-columns"><div className="cw-story">{children}</div><aside className="cw-actionbox" aria-label="How to take part">{action}</aside></div>
  </>;
}
