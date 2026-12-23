"use client";
import { useEffect,useState } from "react";
import Link from "next/link";
import {isPracticeMode} from "@peebee/shared";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
import {rememberReturnTo} from "../../../lib/return-to";
export default function InvitePage(){
 const [code,setCode]=useState("");
 useEffect(()=>{if(isCustomerUiPractice()||isPracticeMode())return;const v=new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase()??"";if(/^[A-Z0-9]{4,12}$/.test(v)){try{sessionStorage.setItem("peebee_invite_pending",JSON.stringify({code:v,exp:Date.now()+7*86400000}));}catch{}queueMicrotask(()=>setCode(v));}},[]);
 return <main className="mx-auto max-w-xl space-y-4 p-5"><h1 className="page-title">You’re invited to Peebee</h1>{code?<><p>Your invitation code: <strong>{code}</strong></p><p>Create or sign in to your Peebee account, verify it, then confirm the invitation in Account → Invite Friends. Invitations do not require a purchase.</p><Link href="/login" onClick={()=>rememberReturnTo("/account")} className="block rounded-full bg-gold px-4 py-3 text-center font-bold">Sign in or join Peebee</Link><Link href="/account" className="block rounded-full border px-4 py-3 text-center">Open my account</Link></>:<p>This invitation link is incomplete.</p>}</main>;
}