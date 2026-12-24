import test from "node:test";
import assert from "node:assert/strict";
import {checklistSelectionKey,clearLearnFormativeState,emptyFormativeState,formativeKey,readFormativeState,writeFormativeState} from "@peebee/shared/learn-interactions";
test("formative checklist is local, isolated by viewer/course/revision and cleared on logout",()=>{
 const data=new Map<string,string>([["unrelated","keep"]]);
 const storage={get length(){return data.size;},key:(i:number)=>[...data.keys()][i]??null,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}};
 const scope={viewerId:"u1",courseId:"cake",revision:1};
 const a=checklistSelectionKey("slide1","item1"),b=checklistSelectionKey("slide2","item1");
 const state={polls:{poll1:"answer"},decisions:{decision1:"option"},checks:{[a]:true,[b]:false}};
 writeFormativeState(scope,state,storage);
 assert.deepEqual(readFormativeState(scope,storage),state);
 for(const wrong of [{...scope,viewerId:"u2"},{...scope,courseId:"other"},{...scope,revision:2},null])assert.deepEqual(readFormativeState(wrong,storage),emptyFormativeState());
 assert.ok(formativeKey(scope));assert.equal(formativeKey(null),null);
 assert.notEqual(a,b);
 writeFormativeState(scope,{...state,checks:JSON.parse('{"__proto__":true,"valid":true,"bad":"yes"}')},storage);
 assert.deepEqual(readFormativeState(scope,storage).checks,{valid:true});
 clearLearnFormativeState(storage);
 assert.deepEqual([...data.entries()],[["unrelated","keep"]]);
});
