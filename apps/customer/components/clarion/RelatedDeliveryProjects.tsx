"use client";
import { useEffect,useState } from "react";
import { api } from "../../lib/api";
import { ClarionLink } from "../../lib/clarion-web-surface";
type Related={title:string;summary:string;id?:string;status?:string;previewOnly:boolean};
/** Existing modules render their own project link, with no fallback to unapproved private records. */
export function RelatedDeliveryProjects({kind,targetId,web=false}:{kind:"campaign"|"group";targetId:string;web?:boolean}){
 const [result,setResult]=useState<{key:string;rows:Related[]}|null>(null),key=kind+":"+targetId;
 useEffect(()=>{let current=true;void api.clarionProjects<{projects:Related[]}>("/linked/"+kind+"/"+encodeURIComponent(targetId)).then(r=>{if(current)setResult({key,rows:r.projects});}).catch(()=>{if(current)setResult({key,rows:[]});});return()=>{current=false;};},[key,kind,targetId]);
 if(result?.key!==key||!result.rows.length)return null;
 return <section className="clr-inset space-y-2" aria-label="Linked delivery projects"><h2 className="clr-h3">{kind==="group"?"Group projects":"Related delivery project"}</h2>{kind==="campaign"&&<p>Informational project link. Campaign receipts and project finances are not counted twice.</p>}{result.rows.map((r,i)=><article key={r.id??i} className="clr-card p-3"><strong>{r.title}</strong><p>{r.summary}</p>{r.previewOnly?<p className="clr-meta">Approved public preview only. The private project is not discoverable.</p>:r.id&&<ClarionLink className="clr-btn" href={(web?"/clarion-web/projects":"/clarion/projects")+"?open="+encodeURIComponent(r.id)}>View project</ClarionLink>}</article>)}</section>;
}
