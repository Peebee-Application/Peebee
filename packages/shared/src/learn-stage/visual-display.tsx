"use client";
import {useEffect,useMemo,useRef,useState,type ImgHTMLAttributes} from "react";
import type {learnStudioMethods} from "../learn-studio-client.js";
import type {CourseSlideV2} from "../ai/providers.js";
type Api=ReturnType<typeof learnStudioMethods>;
const stored=(url:string|null|undefined)=>!!url&&/\/(?:v1|api)\/learn\/media\/[^/?#]+(?:[?#]|$)/.test(url)&&!url.startsWith("blob:")&&!url.startsWith("data:");

/** Keep canonical URLs in the editable lesson; resolve short-lived links for
 * display only. Never store the grant in a course or an offline bundle. */
function useVisualLinks(raw:readonly string[],api:Api|undefined,courseId?:string,lessonId?:string){
 const entries=raw.filter(stored);
 const key=JSON.stringify([courseId,lessonId,entries]);
 const apiRef=useRef(api);apiRef.current=api;
 const [resolved,setResolved]=useState<{key:string;urls:Record<string,string>}>({key:"",urls:{}});
 useEffect(()=>{
   if(!entries.length||!apiRef.current||!courseId)return;
   let active=true;
   const load=async()=>{
     const pairs=await Promise.all(entries.map(async url=>{try{return [url,await apiRef.current!.learnStudioAudioPlaybackUrl(url,{courseId,lessonId})] as const;}catch{return [url,null] as const;}}));
     if(active)setResolved({key,urls:Object.fromEntries(pairs.filter((p):p is readonly [string,string]=>!!p[1]))});
   };
   void load();
   const timer=window.setInterval(()=>void load(),240_000);
   return()=>{active=false;window.clearInterval(timer);};
 },[key,courseId,lessonId,!!api]);
 return (url:string|null|undefined)=>{
   if(!url)return null;
   if(!stored(url)||!api||!courseId)return url;
   return resolved.key===key?resolved.urls[url]??null:null;
 };
}
export function useLearnVisualDisplayUrl(raw:string|null|undefined,api?:Api,courseId?:string,lessonId?:string){
 return useVisualLinks(raw?[raw]:[],api,courseId,lessonId)(raw);
}
export function useAuthorizedSlideVisuals(slide:CourseSlideV2|undefined,api:Api,courseId:string):CourseSlideV2|undefined{
 const urls=useMemo(()=>Array.from(new Set([slide?.media?.url,...(slide?.items??[]).map(i=>i.imageUrl)].filter((u):u is string=>!!u))),[slide]);
 const resolve=useVisualLinks(urls,api,courseId,slide?.lessonId);
 if(!slide)return slide;
 const mediaUrl=resolve(slide.media?.url);
 return {...slide,media:slide.media&&mediaUrl?{...slide.media,url:mediaUrl}:undefined,items:slide.items?.map(item=>({...item,imageUrl:resolve(item.imageUrl)??undefined}))};
}
export function LearnVisualImage({api,courseId,lessonId,src,...props}:Omit<ImgHTMLAttributes<HTMLImageElement>,"src">&{src?:string|null;api:Api;courseId:string;lessonId?:string}){
 const display=useLearnVisualDisplayUrl(src,api,courseId,lessonId);
 return display?<img {...props} src={display} referrerPolicy="no-referrer"/>:null;
}
