"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {api} from "../../lib/api";
export function SproutsFamilyEntry(){
 const [show,setShow]=useState(false);
 useEffect(()=>{let active=true;api.sproutsFamily().then(v=>{if(active)setShow(v.ready&&v.guardians.length>0)}).catch(()=>{});return()=>{active=false}},[]);
 return show?<Link href="/learn/sprouts-family" className="block rounded-2xl border p-4 font-semibold">Sprouts family · Sandbox</Link>:null;
}
