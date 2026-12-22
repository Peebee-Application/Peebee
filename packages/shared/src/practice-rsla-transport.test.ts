import assert from "node:assert/strict";
import test from "node:test";
import {createPracticeFetch} from "./practice-runtime.js";
import {PRACTICE_MODE_STORAGE_KEY} from "./practice.js";
test("Rider actual Sandbox forwards only stage routes; local and isolated practice do not",async()=>{
  const values=new Map([["peebee_platform_environment","sandbox"]]);
  const old=Object.getOwnPropertyDescriptor(globalThis,"window");
  Object.defineProperty(globalThis,"window",{configurable:true,value:{localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)},location:{origin:"https://rider.test"}}});
  const calls:string[]=[];
  const network=(async(input:RequestInfo|URL)=>{calls.push(new URL(String(input)).pathname);return new Response(JSON.stringify({server:true}));}) as typeof fetch;
  const base="https://rider.test",stage="/v1/stages/prac_stage_x/finance/closeout";
  try{
    const rider=createPracticeFetch("rider",network);
    assert.equal((await (await rider(base+stage,{method:"POST"})).json()).server,true);
    const initial=calls.length;
    await rider(base+"/v1/stages-other");await createPracticeFetch("customer",network)(base+stage);
    assert.equal(calls.length,initial);
    values.set(PRACTICE_MODE_STORAGE_KEY,"1");await rider(base+stage,{method:"POST"});assert.equal(calls.length,initial);
    values.delete(PRACTICE_MODE_STORAGE_KEY);await createPracticeFetch("rider",network,{settings:{},user:{}})(base+stage,{method:"POST"});assert.equal(calls.length,initial);
  }finally{if(old)Object.defineProperty(globalThis,"window",old);else Reflect.deleteProperty(globalThis,"window");}
});
