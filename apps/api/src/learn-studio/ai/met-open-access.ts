import {getR2Bucket,r2IsReady} from "../../storage/r2.js";
import {safePublicVisualQuery,type LicensedImage} from "./licensed-images.js";

const host="https://collectionapi.metmuseum.org/public/collection";
const prefix="public-cache/learn-licensed-images/v1/met/";
const ttl=24*60*60*1000;
const validId=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const clean=(v:unknown,max=240)=>typeof v==="string"?v.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,max):"";
const canonicalUrl=(id:number)=>`https://www.metmuseum.org/art/collection/search/${id}`;
const cc0="https://creativecommons.org/publicdomain/zero/1.0/";
function validImage(url:unknown):url is string{
  if(typeof url!=="string"||url.length>1500)return false;
  try{const u=new URL(url);return u.protocol==="https:"&&u.hostname==="images.metmuseum.org"&&/\.(?:jpg|jpeg)$/i.test(u.pathname)&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}
}

export function parseMetOpenAccessObject(value:unknown,id:number):LicensedImage|null{
  const o=value as Record<string,unknown>|null;
  if(!o||o.objectID!==id||!validId(id)||o.isPublicDomain!==true)return null;
  // Data rights alone are not enough: require a corresponding verified JPEG.
  const url=validImage(o.primaryImageSmall)?o.primaryImageSmall:validImage(o.primaryImage)?o.primaryImage:null;
  const title=clean(o.title);if(!url||!title)return null;
  const maker=clean(o.artistDisplayName)||clean(o.culture)||"Maker not recorded";
  const date=clean(o.objectDate,100);
  const label=`${title}${date?" ("+date+")":""}`;
  const source=canonicalUrl(id);
  return {id:`met-${id}`,url,sourceUrl:source,creator:maker,license:"CC0 1.0",licenseUrl:cc0,
    attribution:`${label} — ${maker}; The Metropolitan Museum of Art Open Access (CC0), ${source}`,
    alt:`Museum collection object: ${label}`.slice(0,140)};
}
type Cache={get:(id:number)=>Promise<unknown>;put:(id:number,entry:unknown)=>Promise<void>};
function durableCache():Cache|undefined{
  if(!r2IsReady())return;
  const bucket=getR2Bucket();return {
    async get(id){const obj=await bucket.get(prefix+id+".json");if(!obj||(obj.size!=null&&obj.size>8000))return null;return new Response(obj.body).json();},
    async put(id,entry){await bucket.put(prefix+id+".json",JSON.stringify(entry),{httpMetadata:{contentType:"application/json"}});},
  };
}
function cachedAsset(v:unknown,id:number,now:number):LicensedImage|null{
  const entry=v as {asset?:LicensedImage;fetchedAt?:number}|null;const a=entry?.asset;
  return entry&&a&&Number.isFinite(entry.fetchedAt)&&entry.fetchedAt!<=now&&now-entry.fetchedAt!<ttl&&a.id===`met-${id}`&&a.sourceUrl===canonicalUrl(id)&&validImage(a.url)&&a.license==="CC0 1.0"&&a.licenseUrl===cc0&&typeof a.alt==="string"&&typeof a.attribution==="string"&&typeof a.creator==="string"?a:null;
}

/** Uses the current paginated v1.1 search API, never stores private queries,
 * and verifies each object's own public-domain flag. Metadata cache by public
 * object ID only. No paid or generated image fallback. */
export function createMetOpenAccessSearch(getCache=durableCache,request:typeof fetch=(...args)=>fetch(...args),now=Date.now){
  return async(query:string,limit=4):Promise<LicensedImage[]>=>{
    const q=safePublicVisualQuery(query);if(!q)return [];
    const bounded=Math.max(1,Math.min(6,Math.floor(limit)));
    try{
      const params=new URLSearchParams({q,hasImages:"true",limit:String(bounded),offset:"0"});
      const response=await request(`${host}/v1.1/search?${params}`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(3500)});
      if(!response.ok)return [];
      const data=await response.json() as {objectIDs?:unknown[]|null};
      const ids=[...new Set((data.objectIDs??[]).filter(validId))].slice(0,bounded);
      const cache=getCache(),time=now();
      const results=await Promise.all(ids.map(async id=>{
        try{const hit=cachedAsset(await cache?.get(id),id,time);if(hit)return hit;}catch{}
        try{
          const res=await request(`${host}/v1/objects/${id}`,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(3500)});
          if(!res.ok)return null;
          const asset=parseMetOpenAccessObject(await res.json(),id);if(!asset)return null;
          try{await cache?.put(id,{asset,fetchedAt:time});}catch{}
          return asset;
        }catch{return null;}
      }));
      return results.filter((a):a is LicensedImage=>a!==null);
    }catch{return [];}
  };
}
export const searchMetOpenAccess=createMetOpenAccessSearch();
