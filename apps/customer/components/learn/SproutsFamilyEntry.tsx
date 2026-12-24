"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {api} from "../../lib/api";
import {isPracticeMode} from "@peebee/shared";
import {isCustomerUiPractice} from "../../lib/practice/mode";
export function SproutsFamilyEntry(){
 const [show,setShow]=useState(false),[academic,setAcademic]=useState(false),[guardians,setGuardians]=useState(false);
 useEffect(()=>{if(isCustomerUiPractice()||isPracticeMode())return;let active=true;api.sproutsFamily().then(v=>{if(active)setShow(v.ready&&v.guardians.length>0)}).catch(()=>{});api.myAcademicAccounts().then(v=>{if(active)setAcademic(v.ready&&v.roles.length>0)}).catch(()=>{});api.myAcademicGuardians().then(v=>{if(active)setGuardians(v.ready&&v.links.length>0)}).catch(()=>{});return()=>{active=false}},[]);
 return <>{show&&<Link href="/learn/sprouts-family" className="block rounded-2xl border p-4 font-semibold">Sprouts family · Sandbox</Link>}{academic&&<Link href="/learn/school-schedule" className="block rounded-2xl border p-4 font-semibold">School schedule · Sandbox</Link>}{guardians&&<Link href="/learn/school-family" className="block rounded-2xl border p-4 font-semibold">School family · Sandbox</Link>}</>;
}
