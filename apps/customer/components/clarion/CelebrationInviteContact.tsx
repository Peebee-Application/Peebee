"use client";

import { useEffect, useRef, useState } from "react";
import { BookUser } from "lucide-react";
import { canPickGuestContact, pickGuestContact } from "../../lib/celebration-contact";

/** Only the user's selected phone-book record is returned, and nothing is submitted. */
export function CelebrationInviteContact({busy}:{busy:boolean}) {
  const [supported]=useState(canPickGuestContact);
  const [picking,setPicking]=useState(false);
  const [name,setName]=useState("");
  const [phone,setPhone]=useState("");
  const [notice,setNotice]=useState("");
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  async function pick(){
    const current=++generation.current;setNotice("");setPicking(true);
    try {
      const person=await pickGuestContact();
      if(current!==generation.current)return;
      if(!person){setNotice("No contact selected. You can enter the details manually.");return;}
      setName(person.name);setPhone(person.phone);
      if(!person.phone)setNotice("This contact has no phone number. Enter it manually.");
      else setNotice("Contact selected. Review the invitation details before creating a link.");
    }catch{if(current===generation.current)setNotice("Could not open the phone book. You can enter the details manually.");}
    finally{if(current===generation.current)setPicking(false);}
  }
  return <div className="space-y-3">
    {supported?<button type="button" disabled={busy||picking} className="clr-btn w-full flex items-center justify-center gap-2" onClick={pick}><BookUser aria-hidden size={18}/>{picking?"Opening phone book…":"Choose from phone book"}</button>:<p className="clr-meta">Phone book access is not supported here. Enter the guest’s details.</p>}
    <label className="block">Guest name<input name="name" className="clr-field w-full" required maxLength={80} value={name} onChange={e=>setName(e.target.value)} /></label>
    <label className="block">Invited phone<input name="phone" type="tel" className="clr-field w-full" required maxLength={30} value={phone} onChange={e=>setPhone(e.target.value)} /></label>
    {notice&&<p role="status" className="clr-meta">{notice}</p>}
    <p className="clr-meta">Creating a link does not send an invitation. You choose when to share it.</p>
  </div>;
}
