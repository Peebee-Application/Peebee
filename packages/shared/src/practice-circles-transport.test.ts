import assert from "node:assert/strict";
import test from "node:test";
import { createPracticeFetch } from "./practice-runtime.js";
import { PRACTICE_MODE_STORAGE_KEY } from "./practice.js";

test("platform Sandbox forwards only Circle routes, while local/UI Practice never forwards them",async()=>{
 const values=new Map<string,string>([["peebee_platform_environment","sandbox"]]);
 const localStorage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)};
 const old=Object.getOwnPropertyDescriptor(globalThis,"window");
 Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage,location:{origin:"https://customer.test"}}});
 const requests:string[]=[];
 const real=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  requests.push((init?.method??"GET")+" "+url.pathname);
  return new Response(JSON.stringify({server:true}),{headers:{"Content-Type":"application/json"}});
 }) as typeof fetch;
 const origin="https://customer.test";
 const paths=["/v1/clarion/circles","/v1/clarion/circles/c1/meetings","/v1/clarion/circles/c1/finance","/v1/clarion/circles/c1/finance/cy1/collections","/v1/clarion/circle-invitations","/v1/clarion/circle-finance/former","/v1/clarion/circle-cash/former","/v1/clarion/circles/c1/cash/records"];
 try{
  const customer=createPracticeFetch("customer",real);
  for(const path of paths){const r=await customer(origin+path,{method:path.endsWith("/collections")?"POST":"GET"});assert.equal((await r.json()).server,true,path);}
  assert.equal(requests.length,paths.length);
  for(const path of ["/v1/clarion/circles-other","/v1/clarion/circle-finance/unrelated","/v1/clarion/circle-invitations-other"]){
   await customer(origin+path);assert.equal(requests.length,paths.length,"no unrelated sandbox request");
  }
  const rider=createPracticeFetch("rider",real);
  await rider(origin+paths[0]);assert.equal(requests.length,paths.length,"customer-only scope");
  values.set(PRACTICE_MODE_STORAGE_KEY,"1");
  for(const path of paths)await customer(origin+path,{method:"POST"});
  assert.equal(requests.length,paths.length,"browser-local Practice remains isolated");
  const isolated=createPracticeFetch("customer",real,{settings:{},user:{}});
  values.delete(PRACTICE_MODE_STORAGE_KEY);
  for(const path of paths)await isolated(origin+path,{method:"POST"});
  assert.equal(requests.length,paths.length,"UI Practice remains isolated even if platform is Sandbox");
  values.set("peebee_platform_environment","live");
  await customer(origin+paths[3],{method:"POST"});
  assert.equal(requests.length,paths.length+1,"normal Live transport behavior unchanged; server owns finance gate");
 }finally{if(old)Object.defineProperty(globalThis,"window",old);else Reflect.deleteProperty(globalThis,"window");}
});
