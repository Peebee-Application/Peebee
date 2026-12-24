"use client";
import {useEffect,useRef,useState} from "react";
import {isPracticeMode,type CampusLearnerProgramme} from "@peebee/shared";
import {api,getStoredToken,TOKEN_KEY} from "../../../lib/api";
import {isCustomerUiPractice} from "../../../lib/practice/mode";
export function MyCampusProgrammes(){
 const [rows,setRows]=useState<CampusLearnerProgramme[]>([]),scope=useRef<string|null>(null);
 async function load(){const token=getStoredToken();if(token!==scope.current){scope.current=token;setRows([])}if(!token||isPracticeMode()||isCustomerUiPractice()){setRows([]);return}try{const r=await api.myCampusProgrammes();if(getStoredToken()===token&&!isPracticeMode()&&!isCustomerUiPractice())setRows(r.ready?r.programmes:[])}catch{setRows([])}}
 useEffect(()=>{void load();const f=()=>void load();const reset=(e:StorageEvent)=>{if(e.key===TOKEN_KEY||e.key===null){setRows([]);void load()}};window.addEventListener("focus",f);window.addEventListener("storage",reset);const t=setInterval(f,30000);return()=>{window.removeEventListener("focus",f);window.removeEventListener("storage",reset);clearInterval(t)}},[]);
 if(isPracticeMode()||isCustomerUiPractice()||getStoredToken()!==scope.current||!rows.length)return null;
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold">My Campus programmes</h2><p className="text-sm">Private fictional internal curriculum and semester registration. Credits here are planned requirements, not awarded credits or an accredited qualification.</p>{rows.map(r=><article className="border-t pt-3 space-y-2" key={r.programme.id+":"+r.termLabel}><p className="font-semibold">{r.programme.programmeCode} · {r.programme.programmeName}</p><p>{r.schoolName} · {r.programme.faculty} / {r.programme.department}</p><p>{r.termLabel} · required {r.programme.minimumCredits} internal credits</p>{r.programme.subjectNames.map(s=><div className="flex justify-between gap-2" key={s.classId}><span>{s.name}</span><span>{s.credits} planned credits</span></div>)}</article>)}</section>
}
