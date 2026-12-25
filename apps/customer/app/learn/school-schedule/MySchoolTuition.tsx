"use client";
import {useEffect,useRef,useState} from "react";
import {isPracticeMode,type SchoolTuitionRecord} from "@peebee/shared";
import {api,getStoredToken,TOKEN_KEY} from "../../../lib/api";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
const money=(n:number)=>"UGX "+n.toLocaleString("en-UG");
export function MySchoolTuition({kind}:{kind:SchoolTuitionRecord["payerKind"]}){
 const [rows,setRows]=useState<SchoolTuitionRecord[]>([]),scope=useRef<string|null>(null),seq=useRef(0);
 async function load(){const n=++seq.current,token=getStoredToken();if(token!==scope.current){scope.current=token;setRows([])}if(!token||isPracticeMode()||isCustomerUiPractice()){setRows([]);return}try{const r=await api.mySchoolTuition();if(n===seq.current&&getStoredToken()===token&&!isPracticeMode()&&!isCustomerUiPractice())setRows(r.ready?r.records.filter(x=>x.payerKind===kind):[])}catch{if(n===seq.current)setRows([])}}
 useEffect(()=>{void load();const f=()=>void load();const reset=(e:StorageEvent)=>{if(e.key===TOKEN_KEY||e.key===null){setRows([]);void load()}};window.addEventListener("focus",f);window.addEventListener("storage",reset);const t=setInterval(f,30000);return()=>{seq.current++;window.removeEventListener("focus",f);window.removeEventListener("storage",reset);clearInterval(t)}},[kind]);
 if(isPracticeMode()||isCustomerUiPractice()||getStoredToken()!==scope.current||!rows.length)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My school tuition</h2><p className="text-sm">Private fictional obligations issued by your school. No payment is collected in this workspace.</p>{rows.map(r=><article className="border-t pt-3 space-y-1" key={r.id}><p className="font-semibold">{r.schoolName} · {r.label}</p><p>{r.learnerRef} · {r.termLabel}</p><p>Gross {money(r.grossUgx)} · waiver {money(r.waiverUgx)}</p><p>{r.status==="void"?"Voided by school":money(r.netUgx)+" · due "+r.dueDay}</p></article>)}</section>
}
