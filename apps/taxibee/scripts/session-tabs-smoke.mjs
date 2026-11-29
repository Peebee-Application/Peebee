import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {handleRequest} from '../src/worker.mjs';
import {COOKIE_NAME} from '../src/session.mjs';
const original=globalThis.fetch, writes=[];
globalThis.fetch=async(url,init)=>{
 if(url.pathname.startsWith('/v1/auth/login'))return Response.json({token:url.pathname.endsWith('-b')?'private-b':'private-a'});
 if(init.method==='POST')writes.push(init.headers.get('authorization'));
 const auth=init.headers.get('authorization');
 return ['Bearer private-a','Bearer private-b'].includes(auth)?Response.json({user:auth.endsWith('-b')?'b':'a'}):Response.json({error:'unauthorized'},{status:401});
};
const source=await readFile(new URL('../src/browser-session.mjs',import.meta.url),'utf8');
const server=createServer(async(req,res)=>{
 const response=await handleRequest(new Request(`http://localhost:${server.address().port}${req.url}`,{method:req.method,headers:req.headers}),{ASSETS:{fetch:async r=>new URL(r.url).pathname==='/browser-session.mjs'?new Response(source,{headers:{'Content-Type':'text/javascript'}}):new Response('<!doctype html><title>Session tab boundary</title>',{headers:{'Content-Type':'text/html'}})}});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
try{
 const context=await browser.newContext(),a=await context.newPage();const base=`http://localhost:${server.address().port}`;await a.goto(base);
 await a.evaluate(async()=>{const {createBrowserSession}=await import('/browser-session.mjs');const d=await(await fetch('/api/v1/auth/login',{method:'POST'})).json();localStorage.setItem('token',d.token);window.bound=createBrowserSession(localStorage,sessionStorage,'token');});
 const b=await context.newPage();await b.goto(base);await b.evaluate(async()=>{const {createBrowserSession}=await import('/browser-session.mjs');window.bound=createBrowserSession(localStorage,sessionStorage,'token');const d=await(await fetch('/api/v1/auth/login-b',{method:'POST'})).json();window.bound.set(d.token,true);});
 const rejected=await a.evaluate(async()=>({current:window.bound.current(),status:(await fetch('/api/v1/wallet',{method:'POST',headers:{Authorization:'Bearer '+window.bound.getToken()}})).status}));
 assert.equal(rejected.current,false);assert.equal(rejected.status,401);assert.deepEqual(writes,[],'stale account write must not reach backend');
 await a.evaluate(()=>window.bound.clear());
 const current=await b.evaluate(async()=>({current:window.bound.current(),data:await(await fetch('/api/v1/wallet',{headers:{Authorization:'Bearer '+window.bound.getToken()}})).json()}));
 assert.equal(current.current,true);assert.equal(current.data.user,'b');
 const cookie=(await context.cookies()).find(c=>c.name===COOKIE_NAME);assert.ok(cookie?.httpOnly&&cookie.secure);assert.equal(cookie.value,'private-b');
 console.log('PASS: two tabs share real HttpOnly cookie; stale account cannot write or clear the newer account binding');
}finally{await browser.close();server.close();globalThis.fetch=original;}
