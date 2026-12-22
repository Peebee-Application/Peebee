"use client";

import { useEffect, useRef, useState } from "react";
import { BookUser, ChevronRight, Search, Check } from "lucide-react";
import type { WalletContact } from "@peebee/shared";
import { api } from "../../lib/api";
import { canPickGuestContact, pickGuestContact } from "../../lib/celebration-contact";

const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join("")||"?" ;

/** The Wallet recipient selector pattern, without revealing saved phone numbers. */
export function CelebrationInviteContact({busy}:{busy:boolean}) {
  const [supported]=useState(canPickGuestContact);
  const [picking,setPicking]=useState(false);
  const [name,setName]=useState("");
  const [phone,setPhone]=useState("");
  const [email,setEmail]=useState("");
  const [addressType,setAddressType]=useState<"phone"|"email">("phone");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [contacts,setContacts]=useState<WalletContact[]>([]);
  const [selected,setSelected]=useState<WalletContact|null>(null);
  const [loading,setLoading]=useState(true);
  const [loadFailed,setLoadFailed]=useState(false);
  const generation=useRef(0);
  const nameInput=useRef<HTMLInputElement>(null);
  async function loadContacts(current:number) {
    setLoading(true);setLoadFailed(false);
    try {
      const result=await api.getWalletContacts();
      if(current===generation.current)setContacts(result.contacts);
    }catch{if(current===generation.current)setLoadFailed(true);}
    finally{if(current===generation.current)setLoading(false);}
  }
  useEffect(()=>{
    const current=++generation.current;
    void api.getWalletContacts().then(result=>{if(current===generation.current){setContacts(result.contacts);setLoading(false);}}).catch(()=>{if(current===generation.current){setLoadFailed(true);setLoading(false);}});
    return()=>{generation.current=current+1;};
  },[]);
  async function pick(){
    if(!supported){manual();setNotice("Phone book access is not supported here. Enter the guest's details.");return;}
    const current=generation.current;setNotice("");setPicking(true);
    try {
      const person=await pickGuestContact();
      if(current!==generation.current)return;
      if(!person){setNotice("No contact selected. You can enter the details manually.");return;}
      setSelected(null);setName(person.name);setPhone(person.phone);setEmail(person.email);setAddressType(!person.phone&&person.email?"email":"phone");
      if(!person.phone&&!person.email)setNotice("This contact has no phone or email. Enter it manually.");
      else setNotice("Contact selected. Review the invitation details before creating a link.");
      nameInput.current?.focus();
    }catch{if(current===generation.current)setNotice("Could not open the phone book. You can enter the details manually.");}
    finally{if(current===generation.current)setPicking(false);}
  }
  function manual(){setSelected(null);setName("");setPhone("");setEmail("");setAddressType("phone");setNotice("");nameInput.current?.focus();}
  function choose(person:WalletContact) {
    setSelected(person);setName(person.nickname||person.name);setPhone("");setEmail("");setAddressType("phone");
    setNotice("Saved contact selected. Review the guest name before creating a link.");
    nameInput.current?.focus();
  }
  const normalized=query.trim().toLowerCase();
  const filtered=contacts.filter(p=>!normalized||[p.name,p.nickname??"",p.maskedPhone].some(value=>value.toLowerCase().includes(normalized)));
  return <div className="space-y-3">
    <label className="flex min-h-11 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3">
      <Search size={18} aria-hidden className="shrink-0 text-ink-500"/>
      <input className="min-w-0 w-full bg-transparent text-sm outline-none" placeholder="Search contacts" aria-label="Search contacts" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
    </label>
    <button type="button" disabled={busy||picking} onClick={pick} className="flex w-full items-center gap-3 rounded-2xl border border-gold/45 bg-gold/10 px-3.5 py-3 text-left transition hover:bg-gold/15">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold text-ink-gold"><BookUser size={18} aria-hidden/></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold">{picking?"Opening phone book…":"Choose from phone contacts"}</span><span className="block text-xs text-ink-500">{supported?"Choose a contact":"Add a contact manually"}</span></span>
      <ChevronRight size={16} className="shrink-0 text-ink-500"/>
    </button>
    <div className="space-y-1.5">
      <div className="flex items-center justify-between px-1">
        <p className="text-[11px] font-extrabold uppercase tracking-wider text-ink-500">Saved</p>
        <button type="button" onClick={manual} disabled={busy||picking} className="text-xs font-bold text-gold">+ Add contact</button>
      </div>
      {loading?<p role="status" className="px-1 py-2 text-sm text-ink-500">Loading contacts…</p>:loadFailed?<div className="flex justify-between items-center gap-2"><p role="alert" className="text-sm text-ink-500">Could not load saved contacts.</p><button type="button" className="clr-btn" onClick={()=>void loadContacts(generation.current)}>Retry</button></div>:filtered.length?<div className="divide-y divide-[var(--border-faint)] rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
      {filtered.map(person=><button type="button" disabled={busy||picking} key={person.recipientId} aria-pressed={selected?.recipientId===person.recipientId} onClick={()=>choose(person)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-[rgb(var(--surface-muted)/0.5)]">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink-gold">{initials(person.nickname||person.name)}</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{person.nickname||person.name}</span><span className="block truncate text-xs text-ink-500">{person.maskedPhone}</span></span>
        {selected?.recipientId===person.recipientId?<Check size={16} className="shrink-0 text-ink-500" aria-hidden/>:<ChevronRight size={16} className="shrink-0 text-ink-500" aria-hidden/>}
      </button>)}
      </div>:<p className="px-1 py-2 text-sm text-ink-500">{query.trim()?"No matching contacts.":"No saved contacts."}</p>}
    </div>
    <div className="space-y-2">
      <label className="block">Guest name<input ref={nameInput} name="name" className="clr-field w-full" required maxLength={80} value={name} onChange={e=>setName(e.target.value)} /></label>
      {selected?<><input type="hidden" name="savedContactId" value={selected.recipientId}/><p className="clr-meta">Saved contact: {selected.maskedPhone || 'email on file'}</p><button type="button" className="clr-btn" onClick={manual} disabled={busy}>Enter a different phone or email</button></>:<><fieldset className="space-y-1"><legend className="text-sm font-bold">Invite using</legend><div className="grid grid-cols-2 gap-2">
        <label className="celebration-choice"><input type="radio" name="inviteAddressType" checked={addressType==="phone"} onChange={()=>setAddressType("phone")}/><span>Phone</span></label>
        <label className="celebration-choice"><input type="radio" name="inviteAddressType" checked={addressType==="email"} onChange={()=>setAddressType("email")}/><span>Email</span></label>
      </div></fieldset>{addressType==="phone"?<label className="block">Invited phone<input name="phone" type="tel" className="clr-field w-full" required minLength={6} maxLength={30} autoComplete="tel" value={phone} onChange={e=>setPhone(e.target.value)} /></label>:<label className="block">Invited email<input name="email" type="email" className="clr-field w-full" required maxLength={254} autoComplete="email" autoCapitalize="none" value={email} onChange={e=>setEmail(e.target.value)}/></label>}</>}
    </div>
    {notice&&<p role="status" className="clr-meta">{notice}</p>}
    <p className="clr-meta">Creating a link does not send an invitation. You choose when to share it.</p>
  </div>;
}
