import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { PUBLIC_SHARED_EXACT, SW_UNCACHED_PUBLIC } from "@peebee/shared";

const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

function worker(options?: { fetch?: (input: Request | string, init?: RequestInit) => Promise<Response>; publicEntries?: [string, Response][] }) {
  const handlers = new Map<string, (event: Record<string, unknown>) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const deletedCaches: string[] = [];
  let claimed = false;
  const fetched: string[] = [];
  const badUrl = "https://app.peebee.online/_next/static/css/5a1d05881399c121.css";
  const leakedUrl = "https://app.peebee.online/_next/static/css/other-old.css";
  const goodUrl = "https://app.peebee.online/_next/static/chunks/app.js";
  const leakedCss = ".w-full,.w-scrim{position:fixed;inset:0}.w-full{z-index:60;display:flex}";
  const fixedCss = ".wallet-root .wallet-result{position:fixed;inset:0;z-index:60}";
  function bucket(name: string) {
    let map = stores.get(name);
    if (!map) { map = new Map(); stores.set(name, map); }
    return {
      match: async (request: Request | string) => map!.get(typeof request === "string" ? request : request.url)?.clone(),
      put: async (request: Request | string, response: Response) => { map!.set(typeof request === "string" ? request : request.url, response); },
      delete: async (request: Request | string) => map!.delete(typeof request === "string" ? request : request.url),
      keys: async () => [...map!.keys()].map((url) => new Request(url)),
    };
  }
  if (options?.publicEntries) stores.set("peebee-public-v1", new Map(options.publicEntries));
  stores.set("peebee-assets-v1", new Map([
    [badUrl, new Response(leakedCss, { headers: { "content-type": "text/css" } })],
    [leakedUrl, new Response(leakedCss, { headers: { "content-type": "text/css" } })],
    [goodUrl, new Response("ok", { headers: { "content-type": "text/javascript" } })],
    ["https://app.peebee.online/_next/static/css/fresh.css", new Response(fixedCss, { headers: { "content-type": "text/css" } })],
  ]));
  vm.runInNewContext(source, {
    URL, Request, Response, Headers, setTimeout, console,
    self: {
      location: new URL("https://app.peebee.online/sw.js"),
      addEventListener: (name: string, handler: (event: Record<string, unknown>) => void) => handlers.set(name, handler),
      skipWaiting: () => undefined,
      clients: { claim: async () => { claimed = true; }, matchAll: async () => [] },
    },
    caches: {
      open: async (name: string) => bucket(name),
      match: async (request: Request | string) => {
        const url = typeof request === "string" ? request : request.url;
        for (const map of stores.values()) if (map.has(url)) return map.get(url)!.clone();
        return undefined;
      },
      keys: async () => ["peebee-assets-v1", "peebee-public-v1", "peebee-pages-v13", "peebee-runtime-v12", "peebee-pages-v14", "peebee-runtime-v13", "peebee-pages-v15", "peebee-runtime-v14", "peebee-pages-v16", "peebee-runtime-v15", "peebee-pages-v17", "peebee-runtime-v16", "peebee-pages-v18", "peebee-runtime-v17", "peebee-pages-v19", "peebee-runtime-v18", "peebee-pages-v20", "peebee-runtime-v19", "peebee-pages-v21", "peebee-pages-v22", "peebee-runtime-v20", "peebee-runtime-v21"],
      delete: async (name: string) => { deletedCaches.push(name); stores.delete(name); return true; },
    },
    fetch: async (input: Request | string, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      fetched.push(url);
      if (options?.fetch) return options.fetch(input, init);
      return new Response("from-network", { status: 200, headers: { "content-type": "text/css" } });
    },
  });
  return { handlers, stores, deletedCaches, fetched, badUrl, leakedUrl, goodUrl, claimed: () => claimed };
}

test("customer worker drops stale pages and the leaked wallet CSS, and keeps other assets", async () => {
  const w = worker();
  assert.match(source, /peebee-pages-v22/);
  assert.match(source, /peebee-runtime-v21/);
  assert.match(source, /peebee-public-v1/);
  for (const path of PUBLIC_SHARED_EXACT) {
    if ((SW_UNCACHED_PUBLIC as readonly string[]).includes(path)) assert.doesNotMatch(source, new RegExp(`p === "${path.replace(/\//g, "\\/")}"`));
    else assert.match(source, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(source, /skipWaiting\(\)/);
  let done: Promise<unknown> | undefined;
  w.handlers.get("activate")!({ waitUntil: (promise: Promise<unknown>) => { done = promise; } });
  await done;
  assert.ok(w.claimed());
  assert.deepEqual(w.deletedCaches.sort(), ["peebee-pages-v13", "peebee-pages-v14", "peebee-pages-v15", "peebee-pages-v16", "peebee-pages-v17", "peebee-pages-v18", "peebee-pages-v19", "peebee-pages-v20", "peebee-pages-v21", "peebee-runtime-v12", "peebee-runtime-v13", "peebee-runtime-v14", "peebee-runtime-v15", "peebee-runtime-v16", "peebee-runtime-v17", "peebee-runtime-v18", "peebee-runtime-v19", "peebee-runtime-v20"]);
  const assets = w.stores.get("peebee-assets-v1")!;
  assert.equal(assets.has(w.badUrl), false);
  assert.equal(assets.has(w.leakedUrl), false);
  assert.equal(assets.has(w.goodUrl), true);
  assert.equal(assets.has("https://app.peebee.online/_next/static/css/fresh.css"), true);
  assert.equal(w.deletedCaches.includes("peebee-public-v1"), false);

  let response: Promise<Response> | undefined;
  w.handlers.get("fetch")!({
    request: new Request(w.badUrl),
    respondWith: (result: Promise<Response>) => { response = result; },
    waitUntil: () => undefined,
  });
  const served = await response!;
  assert.equal(await served.text(), "from-network");
  assert.equal(assets.has(w.badUrl), false);
});

test("settings and the catalogue survive a 500, and signing out keeps that public cache", async () => {
  const url = "https://api.peebee.online/v1/settings";
  const w = worker({
    publicEntries: [[url, new Response(JSON.stringify({ settings: { homeTemplates: { enabled: true } } }), { status: 200, headers: { "content-type": "application/json" } })]],
    fetch: async () => new Response(JSON.stringify({ error: "internal_error" }), { status: 500, headers: { "content-type": "application/json" } }),
  });
  let response: Promise<Response> | undefined;
  w.handlers.get("fetch")!({
    request: new Request(url),
    respondWith: (result: Promise<Response>) => { response = result; },
    waitUntil: () => undefined,
  });
  const served = await response!;
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("X-Peebee-Stale"), "1");
  assert.equal((await served.json() as { settings: { homeTemplates: { enabled: boolean } } }).settings.homeTemplates.enabled, true);

  let cleared: Promise<unknown> | undefined;
  w.handlers.get("message")!({ data: "clear-runtime-cache", waitUntil: (promise: Promise<unknown>) => { cleared = promise; } });
  await cleared;
  assert.equal(w.deletedCaches.includes("peebee-public-v1"), false);
  assert.equal(w.deletedCaches.includes("peebee-runtime-v21"), true);
});


test("private Pharmacy reads use the network, while the public directory stays available offline", async () => {
  const root = "https://api.peebee.online/v1/pharmacy/";
  const directory = `${root}pharmacies`;
  const cases = `${root}prescriptions`;
  const photo = `${root}prescriptions/fictional-demo/image`;
  const inbox = `${root}pharmacist/prescriptions`;
  const settings = `${root}me`;
  let online = true;
  const calls: { url: string; cache?: RequestCache }[] = [];
  const w = worker({
    publicEntries: [[directory, new Response("public-directory")]],
    fetch: async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      calls.push({ url, cache: init?.cache });
      if (!online) throw new Error("simulated offline");
      return new Response("fixture-from-network");
    },
  });
  function load(url: string) {
    let response: Promise<Response> | undefined;
    w.handlers.get("fetch")!({
      request: new Request(url),
      respondWith: (value: Promise<Response>) => { response = value; },
      waitUntil: () => undefined,
    });
    assert.ok(response, `expected the worker to handle ${url}`);
    return response;
  }
  for (const url of [cases, photo, inbox, settings]) {
    assert.equal(await (await load(url)).text(), "fixture-from-network");
    assert.deepEqual(calls.at(-1), { url, cache: "no-store" });
    for (const cache of w.stores.values()) assert.equal(cache.has(url), false);
  }
  online = false;
  assert.equal(await (await load(directory)).text(), "public-directory");
  await assert.rejects(load(cases), /simulated offline/);
});

test("Learn private requests and identity are never served from an unscoped service worker cache",async()=>{
  const base="https://api.peebee.online/v1/";
  const paths=["learn/courses/private","learn/media/asset?grant=expired","learn/courses/private/offline-bundle","auth/me"];
  let online=true;
  const calls:{url:string;cache?:RequestCache}[]=[];
  const w=worker({publicEntries:paths.map(path=>[base+path,new Response("previous account")]),fetch:async(input,init)=>{
    calls.push({url:typeof input==="string"?input:input.url,cache:init?.cache});
    if(!online)throw Error("network unavailable");
    return new Response("current account");
  }});
  function load(url:string){
    let response:Promise<Response>|undefined;
    w.handlers.get("fetch")!({request:new Request(url),respondWith:(value:Promise<Response>)=>{response=value;},waitUntil:()=>{}});
    assert.ok(response);return response;
  }
  for(const path of paths){
    assert.equal(await(await load(base+path)).text(),"current account");
    assert.equal(calls.at(-1)?.cache,"no-store");
  }
  online=false;
  for(const path of paths)await assert.rejects(load(base+path),/network unavailable/);
});
