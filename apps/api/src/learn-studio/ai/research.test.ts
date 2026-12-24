import test from "node:test";
import assert from "node:assert/strict";
import { createResearchService } from "./research.js";
import { curriculumReferences } from "./curriculum-references.js";

test("research cache uses public page IDs and revision links, reuses fresh extracts and refuses expired entries", async () => {
  const store = new Map<number, unknown>();
  let upstreamReads = 0;
  let searches = 0;
  let clock = 1_000_000_000;
  let fail = false;
  const request: typeof fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "en.wikipedia.org");
    if (url.searchParams.get("list") === "search") {
      searches++;
      return Response.json({ query: { search: [{ pageid: 12 }, { pageid: 99 }] } });
    }
    upstreamReads++;
    if (fail) return new Response(null, { status: 503 });
    assert.equal(url.searchParams.get("pageids"), upstreamReads === 1 ? "12|99" : "99");
    return Response.json({ query: { pages: {
      12: { ns: 0, pageid: 12, lastrevid: 34, title: "Napoleon", extract: "An educational reference extract with enough factual material to be useful." },
      99: { ns: 2, pageid: 99, lastrevid: 35, title: "User:private", extract: "This material is not a public encyclopedia article and should never be cached." },
    } } });
  };
  const getCache = () => ({ get: async (id: number) => store.get(id), put: async (id: number, value: unknown) => { store.set(id, value); } });
  const research = createResearchService(getCache, request, () => clock);
  const first = await research("History of Napoleon");
  assert.equal(first.sources.length, 1);
  assert.equal(first.sources[0].revisionId, 34);
  assert.match(first.sources[0].url, /oldid=34/);
  assert.equal(store.size, 1);
  assert.doesNotMatch(JSON.stringify([...store]), /History of Napoleon/);
  const second = await research("Napoleon and France");
  assert.equal(second.sources[0].title, "Napoleon");
  assert.equal(searches, 2);
  assert.equal(upstreamReads, 2, "missing unsafe page is not cached");
  const beforePrivate = searches;
  assert.equal((await research("student@example.com do my homework")).sources.length, 0);
  assert.equal(searches, beforePrivate);
  clock += 24 * 60 * 60 * 1000 + 1;
  fail = true;
  assert.equal((await research("Napoleon")).sources.length, 0, "expired data is not used when network fails");
});

test("a confirmed canonical source is reused by a different request without a second extraction", async () => {
  const store = new Map<number, unknown>();
  let reads = 0;
  const request: typeof fetch = async input => {
    const url = new URL(String(input));
    if (url.searchParams.has("srsearch")) return Response.json({ query: { search: [{ pageid: 1 }] } });
    reads++;
    return Response.json({ query: { pages: { 1: { pageid: 1, ns: 0, lastrevid: 2, title: "Cake", extract: "A reference on cakes, baking and the ingredients used in making them." } } } });
  };
  const service = createResearchService(() => ({
    get: async id => store.get(id),
    put: async (id, value) => { store.set(id, value); },
  }), request);
  await service("How to bake a cake");
  const cached = await service("Cake basics");
  assert.equal(reads, 1);
  assert.equal(cached.sources.length, 1);
});

test("curriculum references require a specific reviewed Uganda physics level; exam guidance is distinct and coverage is not certified", () => {
  const s = curriculumReferences("Physics: electricity", "Uganda UCE S4");
  assert.equal(s.references.length, 2);
  assert.match(s.references[0].url, /ncdc\.go\.ug/);
  assert.match(s.references[1].url, /uneb\.ac\.ug/);
  assert.match(s.disclosure, /not been verified/);
  for (const other of ["Uganda A-level", "United Kingdom GCSE", "Uganda primary", "Uganda AEP lower secondary", "Uganda old curriculum UCE", "Uganda"]) {
    assert.equal(curriculumReferences("Physics", other).references.length, 0, other);
  }
});

test("reviewed subject references and precise S4 evidence never imply complete official coverage",()=>{
  for(const subject of ["Mathematics","Biology","Chemistry","Geography","History and Political Education","English Language","Literature in English","Entrepreneurship","ICT","General Science"]){
    const result=curriculumReferences(subject,"Uganda UCE");
    assert.equal(result.references.length,2,subject);
    assert.match(result.references[0].title,new RegExp(subject,"i"));
    assert.match(result.disclosure,/not been verified/);
  }
  const maths=curriculumReferences("Linear programming","Uganda S4 Mathematics");
  assert.equal(maths.references.length,3);
  assert.match(maths.references[2].url,/#page=60$/);
  assert.match(maths.guidance,/admissible region/);
  const biology=curriculumReferences("Food chains and food webs","Uganda S4 Biology");
  assert.match(biology.references[2].url,/#page=48$/);
  for(const intake of ["Uganda UCE Mathematics Biology","Uganda S2 Mathematics","Uganda A level Mathematics","Uganda primary Mathematics","Uganda old curriculum UCE Mathematics"]){
    assert.notEqual(curriculumReferences("Linear programming",intake).references.length,3,intake);
  }
  assert.equal(curriculumReferences("History and mathematics","Uganda lower secondary").references.length,0);
});

test("S4 Uganda physics requests use reviewed page-specific competencies without certifying exam coverage",()=>{
 const targeted=curriculumReferences("Ohm's law and resistance","Uganda UCE S4 Physics");
 assert.equal(targeted.references.length,3);
 assert.match(targeted.references[2].url,/#page=48$/);
 assert.match(targeted.guidance,/V=IR/);
 const revision=curriculumReferences("Physics exam revision","Uganda Senior 4 Physics");
 assert.deepEqual(revision.references.slice(2).map(r=>Number(r.url.split("page=")[1])),[47,48,49,50,51,52,53]);
 assert.match(revision.disclosure,/not a complete mapping/);
 assert.equal(curriculumReferences("Physics exam revision","Uganda UCE Physics").references.length,2);
 assert.equal(curriculumReferences("Ohm's law","Uganda S3 Physics").references.length,2);
 assert.equal(curriculumReferences("Ohm's law","Uganda old curriculum UCE S4 Physics").references.length,0);
});
