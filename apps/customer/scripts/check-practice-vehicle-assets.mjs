import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const root = new URL("../public/vehicles/practice/", import.meta.url);
const credits = JSON.parse(readFileSync(new URL("credits.json",root), "utf8"));
const files = readdirSync(root).filter(s=>s.endsWith(".webp"));
assert.equal(files.length, Object.keys(credits).length);
for (const name of files) {
  const photo=readFileSync(new URL(name,root));
  assert.equal(photo.subarray(0,4).toString(),"RIFF");
  assert.equal(photo.subarray(8,12).toString(),"WEBP");
  assert.ok(photo.length<250_000, `${name} exceeds Practice photo budget`);
  const credit=credits[name.slice(0,-5)];
  assert.ok(credit?.author && credit.source && credit.license, `${name} missing attribution`);
}
for(const name of ["toyota-wish-2013","toyota-voxy-2014","toyota-corolla-axio","toyota-hiace-panel-van","isuzu-dmax-pickup","isuzu-npr-box-truck","hino-500-truck","mercedes-s-class","range-rover-vogue","lincoln-town-car-limousine","lexus-es-300h","toyota-hiace-taxi","toyota-hiace-high-roof-15"]) assert.ok(files.includes(name+".webp"),name);
console.log(`${files.length} Practice vehicle WebP images and credits verified`);
