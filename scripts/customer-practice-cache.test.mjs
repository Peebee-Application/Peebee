import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../apps/customer/public/sw.js", import.meta.url), "utf8");
const layout = readFileSync(new URL("../apps/customer/app/layout.tsx", import.meta.url), "utf8");
for (const pathname of ["/practice", "/services/hire/practice"]) {
  test(`early theme script is valid JavaScript and never reads storage on ${pathname}`, () => {
    const template = layout.match(/const THEME_INIT_SCRIPT = (`[\s\S]*?`);/)[1];
    const script = vm.runInNewContext(template);
    const themes = [];
    let reads = 0;
    new vm.Script(script).runInNewContext({ location: { pathname }, document: { documentElement: { setAttribute: (...args) => themes.push(args) } }, localStorage: { getItem: () => { reads++; throw Error("forbidden"); } } });
    assert.equal(reads, 0);
    assert.deepEqual(themes, [["data-theme", "light"]]);
  });
}

for (const [url, referrer] of [
  ["/practice", ""], ["/services/hire/practice", ""],
  ["/_next/static/chunks/practice.js", "https://app.peebee.online/practice"],
  ["/_next/static/css/app.css", "https://app.peebee.online/services/hire/practice"],
]) {
  test(`existing service worker bypasses storage for ${url} from ${referrer || "direct navigation"}`, () => {
    let handler;
    const forbidden = () => { throw new Error("practice must not reach service-worker caching"); };
    const context = vm.createContext({ URL, Response, setTimeout, self: { location: new URL("https://app.peebee.online"), addEventListener: (event, callback) => { if (event === "fetch") handler = callback; } }, caches: { open: forbidden, match: forbidden }, fetch: forbidden });
    vm.runInContext(source, context);
    handler({ request: { url: `https://app.peebee.online${url}`, referrer, method: "GET", mode: "navigate" }, respondWith: forbidden, waitUntil: forbidden });
  });
}
