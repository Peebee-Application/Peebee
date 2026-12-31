"use client";
/* eslint-disable @next/next/no-img-element */
import { BarChart3, Calendar, Check, ChevronRight, Crown, DoorOpen, Eye, Gift, LockKeyhole, Megaphone, MessageCircle, Newspaper, Plus, Send, Shield, Star, User, UserCheck, Users, X } from "lucide-react";
import { useState } from "react";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../lib/nav-primary-action";
import { PbCalendar, PbChips, PbChoiceCard, PbDropdown, PbSlider, PbStepper, PbTimeTiles, PbToggleRow } from "../../ui/PeebeeControls";
import { GroupPhotoPicker } from "../GroupPhotoPicker";
import { Sheet, Thumb } from "./GroupBits";
import { admissionLabels, ugx, type Admission, type GroupInfo, type Policy, type Post, type Role, type Tier } from "./model";

const COVERS = ["/clarion/garden.webp", "/clarion/skills.webp", "/clarion/book-club.webp", "/clarion/runners.webp"];
const ADMISSION_CARDS: { value: Admission; title: string; icon: typeof DoorOpen }[] = [{ value: "open", title: "Anyone", icon: DoorOpen }, { value: "approval", title: "I approve", icon: UserCheck }, { value: "private", title: "Invite only", icon: LockKeyhole }];
const PUBLISH_CARDS: { value: Role; title: string; icon: typeof User }[] = [{ value: "owner", title: "Only me", icon: User }, { value: "moderator", title: "Moderators", icon: Shield }, { value: "publisher", title: "Publishers", icon: Megaphone }, { value: "member", title: "Everyone", icon: Users }];
export type TierDraft = { tier: "standard" | "vip"; enabled: boolean; priceUgx: number; periodDays: number };
export type GroupDetails = { name: string; description: string; cover: string | null; admission: Admission; publishRole: Role; memberListVisible: boolean; groupTier?: "standard" | "pro" };

function Steps({ n, at }: { n: number; at: number }) { return <div className="gx-steps" style={{ ["--n" as string]: n }} aria-label={"Step " + (at + 1) + " of " + n}>{Array.from({ length: n }, (_, i) => <i key={i} data-on={i <= at || undefined} />)}</div>; }

function CoverChoices({ cover, setCover, disabled }: { cover: string; setCover: (c: string) => void; disabled?: boolean }) {
  return <div className="gx-bleed" role="group" aria-label="Cover photos">{COVERS.map((c, i) => <button key={c} type="button" className="gx-cover-pick" aria-label={"Cover " + (i + 1)} aria-pressed={cover === c} disabled={disabled} onClick={() => setCover(c)}><img src={c} alt="" /></button>)}</div>;
}

function TierEditor({ t, set, icon: Icon, label }: { t: TierDraft; set: (t: TierDraft) => void; icon: typeof Star; label: string }) {
  return <div className="gx-card gx-sec">
    <PbToggleRow icon={Icon} label={label} sub={t.enabled ? undefined : ugx(t.priceUgx)} checked={t.enabled} onChange={enabled => set({ ...t, enabled })} />
    {t.enabled && <>
      <div className="gx-amount"><b>{ugx(t.priceUgx)}</b><small>per {t.periodDays === 365 ? "year" : t.periodDays + " days"}</small></div>
      <PbSlider label={label + " price"} min={1000} max={100000} step={500} buttonStep={1000} value={t.priceUgx} onChange={priceUgx => set({ ...t, priceUgx })} ticks={["1K", "50K", "100K"]} valueText={ugx(t.priceUgx)} />
      <PbChips label={label + " price presets"} value={t.priceUgx} onChange={priceUgx => set({ ...t, priceUgx })} options={[5000, 10000, 20000, 50000].map(v => ({ value: v, label: v.toLocaleString("en-UG") }))} />
      <div className="gx-tiles gx-tiles--3" role="group" aria-label={label + " period"}>{[30, 90, 365].map(d => <PbChoiceCard key={d} layout="compact" title={d === 365 ? "1 year" : d + " days"} selected={t.periodDays === d} onSelect={() => set({ ...t, periodDays: d })} />)}</div>
    </>}
  </div>;
}

export function CreateGroupFlow({ policy, busy, onCancel, submit, groupsProEnabled = false }: { policy: Policy; busy: boolean; onCancel: () => void; submit: (details: GroupDetails, tiers: TierDraft[]) => void; groupsProEnabled?: boolean }) {
  const admissions = ADMISSION_CARDS.filter(a => policy.allowedAdmissions.includes(a.value));
  const publishers = PUBLISH_CARDS.filter(p => policy.allowedPublishRoles.includes(p.value));
  const [step, setStep] = useState(0), [name, setName] = useState(""), [description, setDescription] = useState(""), [cover, setCover] = useState(""), [uploading, setUploading] = useState(false);
  const [groupTier, setGroupTier] = useState<"standard" | "pro">("standard");
  const [admission, setAdmission] = useState<Admission>(admissions.find(a => a.value === "approval")?.value ?? admissions[0]?.value ?? "open");
  const [publishRole, setPublishRole] = useState<Role>(publishers.find(p => p.value === "publisher")?.value ?? publishers[0]?.value ?? "owner");
  const [listVisible, setListVisible] = useState(policy.allowMemberListVisible);
  const [tiers, setTiers] = useState<TierDraft[]>([{ tier: "standard", enabled: false, priceUgx: 10000, periodDays: 30 }, { tier: "vip", enabled: false, priceUgx: 25000, periodDays: 30 }]);
  const titles = ["Name your group", "Photo and about", "Who can join?", "Who can post?", "Paid tiers", "Preview"];
  const last = titles.length - 1, valid = name.trim().length >= 2 && !uploading;
  const details = (): GroupDetails => ({ name: name.trim(), description: description.trim(), cover: cover.trim() || null, admission, publishRole, memberListVisible: policy.allowMemberListVisible && listVisible, groupTier: groupsProEnabled ? groupTier : "standard" });
  const next = () => { if (!valid) return; if (step < last) setStep(step + 1); else submit(details(), tiers.filter(t => t.enabled)); };
  useRegisterNavPrimaryAction({ label: step === last ? "Create group" : "Next", icon: step === last ? Check : ChevronRight, disabled: !valid || busy, busy: busy && step === last, onClick: next, ...(step === 4 ? { companion: { label: "Skip", onClick: () => { setTiers(ts => ts.map(t => ({ ...t, enabled: false }))); setStep(last); } } } : {}) }, 5);
  useRegisterNavBack(true, () => step > 0 ? setStep(step - 1) : onCancel(), 5);
  const enabled = tiers.filter(t => t.enabled);
  return <section className="gx gx-create" aria-label="Create group" data-groups-screen={"create-" + (step + 1)}>
    <Steps n={titles.length} at={step} />
    <h1 className="page-title">{titles[step]}</h1>
    {step === 0 && <>
      <label className="gx-sec"><span className="pb-label">Group name</span><input className="gx-field" value={name} onChange={e => setName(e.target.value)} maxLength={120} placeholder="Name your group" autoFocus /></label>
      {groupsProEnabled && <div className="gx-sec">
        <span className="pb-label">Group type</span>
        <div className="pb-list">
          <PbChoiceCard icon={Users} title="Groups" sub="Community chat, posts, polls & optional built-in Circle" selected={groupTier === "standard"} onSelect={() => setGroupTier("standard")} />
          <PbChoiceCard icon={Crown} title="Groups Pro" sub="Readiness checklist, passbook, cashbook & USSD/SMS" selected={groupTier === "pro"} onSelect={() => setGroupTier("pro")} />
        </div>
      </div>}
    </>}
    {step === 1 && <>
      {policy.profilesReady && <><GroupPhotoPicker value={cover} onChange={setCover} onUploading={setUploading} label="Upload cover photo" />{!cover.startsWith("/v1/") && !cover.startsWith("blob:") && <CoverChoices cover={cover} setCover={setCover} disabled={uploading} />}</>}
      <label className="gx-sec"><span className="pb-label">About</span><textarea className="gx-field" value={description} onChange={e => setDescription(e.target.value)} maxLength={400} placeholder="What is this group about?" /></label>
    </>}
    {step === 2 && <><div className="pb-list">{admissions.map(a => <PbChoiceCard key={a.value} icon={a.icon} title={a.title} selected={admission === a.value} onSelect={() => setAdmission(a.value)} />)}</div>
      {policy.allowMemberListVisible && <div className="gx-card"><PbToggleRow icon={Eye} label="Show member list" checked={listVisible} onChange={setListVisible} /></div>}</>}
    {step === 3 && <div className="gx-tiles">{publishers.map(p => <PbChoiceCard key={p.value} layout="tile" icon={p.icon} title={p.title} selected={publishRole === p.value} onSelect={() => setPublishRole(p.value)} />)}</div>}
    {step === 4 && <>{tiers.map((t, i) => <TierEditor key={t.tier} t={t} label={t.tier === "vip" ? "VIP" : "Standard"} icon={t.tier === "vip" ? Crown : Star} set={nt => setTiers(ts => ts.map((x, j) => j === i ? nt : x))} />)}</>}
    {step === 5 && <>
      <div className="gx-gcard" aria-label="Group preview"><div className="im"><Thumb cover={cover || null} name={name} /><span className="gx-pill gx-pill--glass">{admissionLabels[admission]}</span></div><div className="bd"><div className="gx-sp"><h3>{name.trim()}</h3>{description.trim() && <p>{description.trim()}</p>}</div></div></div>
      <div className="gx-card gx-kv"><div><span className="k">Type</span><span className="v">{groupTier === "pro" ? "Groups Pro" : "Groups"}</span></div><div><span className="k">Join</span><span className="v">{ADMISSION_CARDS.find(a => a.value === admission)?.title}</span></div><div><span className="k">Posts</span><span className="v">{PUBLISH_CARDS.find(p => p.value === publishRole)?.title}</span></div><div><span className="k">Member list</span><span className="v">{policy.allowMemberListVisible && listVisible ? "Shown" : "Hidden"}</span></div><div><span className="k">Paid tiers</span><span className="v">{enabled.length ? enabled.map(t => (t.tier === "vip" ? "VIP " : "Standard ") + ugx(t.priceUgx)).join(" · ") : "Free only"}</span></div></div>
    </>}
  </section>;
}

export function GroupSettingsScreen({ initial, policy, busy, save, archive }: { initial: GroupInfo; policy: Policy; busy: boolean; save: (details: GroupDetails) => void; archive?: () => void }) {
  const [name, setName] = useState(initial.name), [description, setDescription] = useState(initial.description), [cover, setCover] = useState(initial.cover ?? ""), [uploading, setUploading] = useState(false);
  const [admission, setAdmission] = useState<Admission>(initial.admission), [publishRole, setPublishRole] = useState<Role>(initial.publishRole), [listVisible, setListVisible] = useState(initial.memberListVisible);
  const admissions = ADMISSION_CARDS.filter(a => policy.allowedAdmissions.includes(a.value) || a.value === initial.admission);
  const publishers = PUBLISH_CARDS.filter(p => policy.allowedPublishRoles.includes(p.value) || p.value === initial.publishRole);
  useRegisterNavPrimaryAction({ label: "Save", icon: Check, disabled: busy || uploading || name.trim().length < 2, onClick: () => save({ name: name.trim(), description: description.trim(), cover: cover.trim() || null, admission, publishRole, memberListVisible: policy.allowMemberListVisible && listVisible }) }, 5);
  return <section className="gx gx-settings" aria-label="Group settings" data-groups-screen="settings">
    <h1 className="page-title">Settings</h1>
    <label className="gx-sec"><span className="pb-label">Group name</span><input className="gx-field" value={name} onChange={e => setName(e.target.value)} maxLength={120} /></label>
    <label className="gx-sec"><span className="pb-label">About</span><textarea className="gx-field" value={description} onChange={e => setDescription(e.target.value)} maxLength={400} /></label>
    {policy.profilesReady && <GroupPhotoPicker value={cover} onChange={setCover} onUploading={setUploading} label="Change cover photo" />}
    <div className="gx-sec"><span className="pb-label">Who can join</span><div className="gx-tiles gx-tiles--3">{admissions.map(a => <PbChoiceCard key={a.value} layout="tile" icon={a.icon} title={a.title} selected={admission === a.value} onSelect={() => setAdmission(a.value)} />)}</div></div>
    <PbDropdown label="Who can post" icon={Megaphone} value={publishRole} onChange={setPublishRole} options={publishers.map(p => ({ value: p.value, label: p.title, icon: p.icon }))} />
    {policy.allowMemberListVisible && <div className="gx-card"><PbToggleRow icon={Eye} label="Show member list" checked={listVisible} onChange={setListVisible} /></div>}
    {archive && <button type="button" className="pb-btn pb-btn--red-outline" disabled={busy} onClick={archive}>Archive group</button>}
  </section>;
}

const KINDS: { value: Post["kind"]; title: string; icon: typeof Newspaper }[] = [{ value: "article", title: "Post", icon: Newspaper }, { value: "announcement", title: "Notice", icon: Megaphone }, { value: "poll", title: "Poll", icon: BarChart3 }, { value: "offer", title: "Offer", icon: Gift }];
export function PostComposer({ owner, allowComments, tiersAllowed, busy, submit, editing }: { owner: boolean; allowComments: boolean; tiersAllowed: boolean; busy: boolean; submit: (body: unknown) => void; editing?: Post | null }) {
  const [kind, setKind] = useState<Post["kind"]>(editing?.kind ?? "article"), [title, setTitle] = useState(editing?.title ?? ""), [text, setText] = useState(editing?.body ?? ""), [thumbnail, setThumbnail] = useState(editing?.thumbnail ?? ""), [uploading, setUploading] = useState(false);
  const [visibility, setVisibility] = useState<Tier>(editing?.visibility_tier ?? "free"), [commentTier, setCommentTier] = useState<Tier | "off">((editing?.comment_tier as Tier | "off") ?? (allowComments ? "free" : "off"));
  const [options, setOptions] = useState(["", ""]), [quantity, setQuantity] = useState(editing?.offer_quantity ?? 10);
  const [pickupDate, setPickupDate] = useState<string>(editing?.pickup_date ?? "");
  const [pickupTime, setPickupTime] = useState<"morning" | "afternoon" | "evening" | null>(editing?.pickup_time ?? null);
  const [dateSheet, setDateSheet] = useState(false);
  const kinds = KINDS.filter(k => k.value !== "offer" || owner);
  const cleanOptions = options.map(v => v.trim()).filter(Boolean);
  const valid = title.trim().length >= 2 && text.trim().length > 0 && !uploading && (editing || kind !== "poll" || cleanOptions.length >= 2);
  const publish = () => {
    if (!valid) return;
    if (editing) {
      submit({ title: title.trim(), body: text.trim(), thumbnail: thumbnail || null, ...(editing.kind === "offer" ? { quantity, pickupDate: pickupDate || null, pickupTime: pickupTime || null } : {}) });
      return;
    }
    submit({ kind, title: title.trim(), body: text.trim(), thumbnail: thumbnail || null, visibilityTier: tiersAllowed ? visibility : "free", commentTier: allowComments ? (tiersAllowed ? commentTier : commentTier === "off" ? "off" : "free") : "off", ...(kind === "poll" ? { options: cleanOptions } : {}), ...(kind === "offer" ? { quantity, ...(pickupDate ? { pickupDate } : {}), ...(pickupTime ? { pickupTime } : {}) } : {}) });
  };
  useRegisterNavPrimaryAction({ label: editing ? "Save" : "Publish", icon: editing ? Check : Send, disabled: !valid || busy, busy, onClick: publish }, 5);
  const seeOptions = [{ value: "free" as Tier, label: "All", icon: Users }, ...(tiersAllowed ? [{ value: "standard" as Tier, label: "Standard and VIP", icon: Star }, { value: "vip" as Tier, label: "VIP only", icon: Crown }] : [])];
  const commentOptions = [{ value: "free" as Tier | "off", label: "All", icon: Users }, ...(tiersAllowed ? [{ value: "standard" as Tier | "off", label: "Standard and VIP", icon: Star }, { value: "vip" as Tier | "off", label: "VIP only", icon: Crown }] : []), { value: "off" as Tier | "off", label: "Off", icon: X }];
  return <section className="gx gx-compose" aria-label={editing ? "Edit post" : "New post"} data-groups-screen="compose">
    <h1 className="page-title">{editing ? "Edit post" : "New post"}</h1>
    {!editing && <div className="gx-tiles" role="group" aria-label="Post type">{kinds.map(k => <PbChoiceCard key={k.value} icon={k.icon} title={k.title} selected={kind === k.value} onSelect={() => setKind(k.value)} />)}</div>}
    <label><span className="sr-only">Title</span><input className="gx-field" aria-label="Title" placeholder={kind === "poll" ? "Question" : "Title"} value={title} maxLength={120} onChange={e => setTitle(e.target.value)} /></label>
    <label><span className="sr-only">Text</span><textarea className="gx-field" aria-label="Text" placeholder="Write something" value={text} maxLength={4000} onChange={e => setText(e.target.value)} /></label>
    {!editing && kind === "poll" && <div className="gx-sec" role="group" aria-label="Poll choices">{options.map((o, i) => <div key={i} className="gx-row"><input className="gx-field" aria-label={"Choice " + (i + 1)} placeholder={"Choice " + (i + 1)} value={o} maxLength={80} onChange={e => setOptions(a => a.map((v, j) => j === i ? e.target.value : v))} />{options.length > 2 && <button type="button" className="pb-round" aria-label={"Remove choice " + (i + 1)} onClick={() => setOptions(a => a.filter((_, j) => j !== i))}><X size={20} /></button>}</div>)}{options.length < 6 && <button type="button" className="pb-btn" onClick={() => setOptions(a => [...a, ""])}><Plus size={20} aria-hidden />Add choice</button>}</div>}
    {kind === "offer" && <div className="gx-card gx-sec">
      <span className="pb-label">Free items</span>
      <PbStepper label="Quantity" value={quantity} min={1} max={10000} onChange={setQuantity} unit="items" />
      <button type="button" className="gx-card gx-card--button" onClick={() => setDateSheet(true)}><span className="pb-ico pb-ico--grey"><Calendar size={20} aria-hidden /></span><span className="gx-sp gx-t">{pickupDate || "Pick-up date (optional)"}</span>{pickupDate && <span className="gx-s">Change</span>}<ChevronRight size={20} aria-hidden /></button>
      <PbTimeTiles label="Pick-up time" value={pickupTime} onChange={v => setPickupTime(v as "morning" | "afternoon" | "evening")} />
    </div>}
    <GroupPhotoPicker value={thumbnail} onChange={setThumbnail} onUploading={setUploading} label="Add photo" />
    {!editing && (tiersAllowed || allowComments) && <div className="gx-tiles">
      {tiersAllowed && <PbDropdown label="Who sees" icon={Eye} value={visibility} onChange={setVisibility} options={seeOptions} />}
      {allowComments && <PbDropdown label="Comments" icon={MessageCircle} value={commentTier} onChange={setCommentTier} options={commentOptions} />}
    </div>}
    <Sheet open={dateSheet} title="Pick-up date" onClose={() => setDateSheet(false)}>
      <PbCalendar value={pickupDate} onChange={d => { setPickupDate(d); setDateSheet(false); }} />
      {pickupDate && <button type="button" className="pb-btn" onClick={() => { setPickupDate(""); setDateSheet(false); }}>Clear date</button>}
    </Sheet>
  </section>;
}

