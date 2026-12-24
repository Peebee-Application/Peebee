import assert from "node:assert/strict";
import test from "node:test";
import {createPracticeFetch,PRACTICE_MODE_STORAGE_KEY} from "@peebee/shared";
test("actual school Sandbox uses the scoped API for both apps; Practice remains local",async()=>{
 const values=new Map([["peebee_platform_environment","sandbox"]]);
 const old=Object.getOwnPropertyDescriptor(globalThis,"window");
 Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)},location:{origin:"https://schools.test"}}});
 const requests:string[]=[];
 const network=(async(input:RequestInfo|URL,init?:RequestInit)=>{requests.push((init?.method??"GET")+" "+new URL(String(input)).pathname);return new Response(JSON.stringify({server:true}),{headers:{"Content-Type":"application/json"}})}) as typeof fetch;
 const base="https://schools.test",paths=["/v1/schools/s/admissions","/v1/schools/s/academic-statements","/v1/school-staff/me","/v1/school-staff/me/a/accept","/v1/academic/me/statements","/v1/academic/me/guardians/g/statements","/v1/sprouts/family/pickup","/v1/academic/sessions/x/room"];
 try{
  for(const role of ["customer","learner"] as const){
   const fetcher=createPracticeFetch(role,network);
   for(const path of paths)assert.equal((await (await fetcher(base+path,{method:"POST"})).json()).server,true,path);
  }
  const count=requests.length;
  const customer=createPracticeFetch("customer",network),learner=createPracticeFetch("learner",network);
  for(const path of ["/v1/schools-other","/v1/school-staff/other","/v1/academic-other","/v1/sprouts-other","/v1/learn-studio/irrelevant"])await customer(base+path);
  await createPracticeFetch("rider",network)(base+paths[0]);assert.equal(requests.length,count);
  values.set(PRACTICE_MODE_STORAGE_KEY,"1");
  for(const path of paths){await customer(base+path,{method:"POST"});await learner(base+path);}
  assert.equal(requests.length,count,"local Practice cannot contact the School API");
  values.delete(PRACTICE_MODE_STORAGE_KEY);
  const isolated=createPracticeFetch("learner",network,{settings:{},user:{}});
  for(const path of paths)await isolated(base+path,{method:"POST"});
  assert.equal(requests.length,count,"isolated UI Practice cannot contact actual School API");
  values.set("peebee_platform_environment","live");await customer(base+paths[0]);assert.equal(requests.length,count+1,"normal live transport unchanged; server denies unsafe operations");
 }finally{if(old)Object.defineProperty(globalThis,"window",old);else Reflect.deleteProperty(globalThis,"window");}
});
