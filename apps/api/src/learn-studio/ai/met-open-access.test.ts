import test from "node:test";
import assert from "node:assert/strict";
import {createMetOpenAccessSearch,parseMetOpenAccessObject} from "./met-open-access.js";
import {safePublicVisualQuery} from "./licensed-images.js";

const object={objectID:12,isPublicDomain:true,title:"Napoleon",artistDisplayName:"Unknown artist",objectDate:"early 19th century",primaryImageSmall:"https://images.metmuseum.org/CRDImages/ep/web-large/public.jpg"};
test("museum image rights are verified per object; no missing metadata, wrong host, protected or unbounded URL accepted",()=>{
  const row=parseMetOpenAccessObject(object,12)!;
  assert.equal(row.license,"CC0 1.0");
  assert.match(row.sourceUrl,/metmuseum\.org\/art\/collection\/search\/12/);
  assert.match(row.alt,/Museum collection object/);
  assert.match(row.attribution,/Metropolitan Museum of Art/);
  assert.equal(parseMetOpenAccessObject({...object,isPublicDomain:false},12),null);
  assert.equal(parseMetOpenAccessObject({...object,primaryImageSmall:"https://example.org/photo.jpg"},12),null);
  assert.equal(parseMetOpenAccessObject({...object,primaryImageSmall:"https://images.metmuseum.org/x.svg"},12),null);
  assert.equal(parseMetOpenAccessObject(object,7),null);
});
test("museum discovery uses paginated current API, bounded lookups, durable public object IDs, fresh license evidence and private-input refusal",async()=>{
  let reads=0,searches=0,clock=1000000,fail=false;
  const cache=new Map<number,unknown>();
  const request:typeof fetch=async input=>{
    const url=new URL(String(input));
    assert.equal(url.hostname,"collectionapi.metmuseum.org");
    if(url.pathname.endsWith("/v1.1/search")){searches++;assert.equal(url.searchParams.get("hasImages"),"true");assert.equal(url.searchParams.get("limit"),"4");return Response.json({objectIDs:[12,13,13,14]});}
    reads++;
    if(fail)return new Response(null,{status:503});
    const id=Number(url.pathname.split("/").pop());
    return Response.json({...object,objectID:id,isPublicDomain:id===12});
  };
  const search=createMetOpenAccessSearch(()=>({get:async id=>cache.get(id),put:async(id,v)=>{cache.set(id,v);}}),request,()=>clock);
  const first=await search("Napoleon artwork");
  assert.equal(first.length,1);assert.equal(reads,3);assert.deepEqual([...cache.keys()],[12]);
  assert.doesNotMatch(JSON.stringify([...cache]),/Napoleon artwork/);
  assert.equal((await search("Napoleon portrait")).length,1);assert.equal(reads,5,"only one cached object was accepted");
  const before=searches;assert.equal((await search("my address is 123 secret street")).length,0);assert.equal(searches,before);
  assert.equal(safePublicVisualQuery("student@example.com history"),null);
  clock+=86400001;fail=true;assert.equal((await search("Napoleon")).length,0);
});
