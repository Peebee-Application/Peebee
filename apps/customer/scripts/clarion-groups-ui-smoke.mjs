import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Mount the shipped Groups component with real drawers, navigation hooks and
// production CSS. Use isolated transport fixtures, as in celebration-live-smoke.
const require=createRequire(new URL("../../api/node_modules/tsx/package.json",import.meta.url));
const {build}=require("esbuild");
const root=fileURLToPath(new URL("..",import.meta.url));
const mocks={
 "../../lib/api":`export const errorMessage=e=>String(e);export const getStoredToken=()=>"synthetic"; const request=async(path,method="GET",body)=>{const res=await fetch("http://fixture-api.invalid/v1"+path,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!res.ok)throw Error(await res.text());return res.json();}; export const api={clarionGroups:(path="",method,body)=>request("/clarion/groups"+path,method,body),clarionProjects:path=>request("/clarion/projects"+path),getWalletContacts:async()=>({contacts:[]}),clarionGroupTopicVoice:async()=>({id:"v1"}),clarionGroupTopicVoiceBlob:async()=>new Blob([])};`,
 "../../lib/clarion-web-surface":`import React from "react";export function ClarionLink(props){return React.createElement("a",props);}`,
 "../../lib/practice/mode":`export const isCustomerUiPractice=()=>false;`,
 "@peebee/shared":`export class ApiError extends Error{}; export * from "../../packages/shared/src/clarion-group-topics.ts";`,
};
mocks["../../../lib/api"]=mocks["../../lib/api"];
const {outputFiles}=await build({stdin:{contents:`import React,{useState} from "react";import {createRoot} from "react-dom/client";import {ClarionGroupsLive} from "./components/clarion/ClarionGroupsLive";import {useNavPrimaryAction,useNavBack} from "./lib/nav-primary-action";import {useNavSlot} from "./lib/nav-slot";import {ClarionSingleViewContext} from "./components/clarion/clarion-single-view";import {ClarionHeaderProvider} from "./components/clarion/clarion-header-context";function Host(){const action=useNavPrimaryAction(),back=useNavBack(),slot=useNavSlot(),[single,setSingle]=useState(false),[query,setQuery]=useState(""),[header,setHeader]=useState(null);return <ClarionSingleViewContext.Provider value={setSingle}><div className="clr"><ClarionHeaderProvider onConfig={setHeader}>{!single&&<><h1 className="page-title">Groups</h1>{header&&<><div role="tablist" aria-label="Groups filters">{header.tabs?.map(t=><button key={t.id} role="tab" aria-selected={header.activeTab===t.id} onClick={()=>header.onSelectTab?.(t.id)}>{t.label}</button>)}</div><input type="search" aria-label="Search groups" placeholder="Search groups" value={query} onChange={e=>setQuery(e.target.value)}/>{header.onOpenFilter&&<button onClick={header.onOpenFilter}>{header.filterAriaLabel}</button>}{header.createAction&&<button onClick={header.createAction.onClick}>{header.createAction.label}</button>}</>}</>}<ClarionGroupsLive query={query} onQueryChange={setQuery}/></ClarionHeaderProvider></div><nav aria-label="Primary navigation" className="customer-nav" style={{position:"fixed",bottom:0,left:0,right:0,display:"flex",gap:8,padding:8}}>{back&&<button onClick={back}>Back</button>}{action?<button disabled={action.disabled} onClick={action.onClick}>{action.label}</button>:slot}</nav></ClarionSingleViewContext.Provider>}createRoot(document.getElementById("root")).render(<Host/>);`,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},define:{"process.env.NEXT_PUBLIC_API_URL":JSON.stringify("http://fixture-api.invalid")},plugins:[{name:"groups-fixture",setup(b){b.onResolve({filter:/.*/},args=>mocks[args.path]?{path:args.path,namespace:"fixture"}:undefined);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root}));}}]});
const css=readdirSync(join(root,".next/static"),{recursive:true}).filter(p=>p.endsWith(".css")).map(p=>readFileSync(join(root,".next/static",p),"utf8")).join("\n");

const origin=process.env.GROUPS_URL??"http://localhost:3110";
if(!["127.0.0.1","localhost"].includes(new URL(origin).hostname))throw Error("Use a local build, never production.");
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]});
const user={id:"u1",accountCode:"GROUP1",name:"Test member",phone:null,email:"test@example.test",role:"customer",status:"active",phoneVerifiedAt:null,emailVerifiedAt:"2026-01-01T00:00:00Z",defaultMatchingMode:"first_to_claim",passwordSet:true,adminRole:null,forcePasswordChange:false,hasProfilePhoto:false};
const policy={allowedAdmissions:["open","approval","private"],allowedPublishRoles:["owner","moderator","publisher","member"],allowMemberListVisible:true,allowComments:true,profilesReady:true,reportsReady:true};
const groups=[{id:"garden",name:"Entebbe Community Growers",description:"Share local growing tips and seedlings.",cover:"/clarion/garden.webp",admission:"open",my_status:"active",my_role:"owner"},{id:"skills",name:"Entebbe Skills Circle",description:"Learn practical skills with the community.",cover:"/clarion/skills.webp",admission:"approval",my_status:null,my_role:null}];
const messages=[{id:"m1",user_id:"u2",author_name:"Grace",body:"Are the seed packs the same mix?",created_at:"2026-12-23T12:00:00Z"}];
const posts=[{id:"p1",kind:"poll",title:"What should we grow next?",body:"Choose a crop",thumbnail:null,author_name:"Grace",visibility_tier:"free",options_json:JSON.stringify(["Tomatoes","Onions"]),offer_quantity:null,offer_reserved:0,my_vote:null,my_reservation:null,comment_tier:"free",canComment:true,poll_results:[]},{id:"p2",kind:"offer",title:"Seed packs",body:"Collect Saturday at the garden",thumbnail:"/clarion/update-garden.webp",author_name:"Grace",visibility_tier:"free",options_json:null,offer_quantity:30,offer_reserved:12,my_vote:null,my_reservation:null,comment_tier:"free",canComment:true,poll_results:[]}];
const topic=()=>({id:"gtopic_general_garden",groupId:"garden",title:"General",icon:"chat",colour:"gold",isGeneral:true,isPinned:true,posting:"everyone",isClosed:false,sortOrder:0,createdAt:"2026-12-23T12:00:00Z",updatedAt:"2026-12-23T12:00:00Z",lastMessageAt:messages[messages.length-1].created_at,unread:0,muted:false,canPost:true,lastMessage:{id:messages[messages.length-1].id,authorName:messages[messages.length-1].author_name,body:messages[messages.length-1].body,createdAt:messages[messages.length-1].created_at,mine:false}});
const members=[{user_id:"u1",member_name:"Test member",role:"owner",tier:"free",status:"active"},{user_id:"u2",member_name:"Grace",role:"member",tier:"free",status:"active"}];
const requests=[];let rejectCreate=true;const photoPath="/v1/clarion/groups/media/live/u1/fixture.png";const fixtureImage=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGPUqnVlIAUwkaR6VMOohiGlAQAFCgEMJKBG3QAAAABJRU5ErkJggg==","base64");
const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,content-type"};
const json=(data,status=200)=>({status,headers,contentType:"application/json",body:JSON.stringify(data)});
const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:"light",storageState:{cookies:[],origins:[{origin,localStorage:[{name:"peebee_customer_token",value:"synthetic"},{name:"peebee_customer_user",value:JSON.stringify(user)}]}]}});
await ctx.route("**/*",async route=>{
 const url=new URL(route.request().url());const path=url.pathname;const method=route.request().method();
 if(url.origin===origin&&path==="/clarion/groups")return route.fulfill({status:200,contentType:"text/html",body:'<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>'}); 
 if(url.origin===origin&&!path.startsWith("/v1/"))return route.continue();
 if(method==="OPTIONS")return route.fulfill({status:204,headers,body:""});
 if(path==="/v1/auth/me")return route.fulfill(json({user}));
 if(path==="/v1/settings")return route.fulfill(json({settings:{practiceModeEnabled:true,platformEnvironment:"live",modules:{available:{},notices:{},display:"hide"}}}));
 if(path==="/v1/channels/config")return route.fulfill(json({enabled:true,causes:{enabled:true},practiceDiscovery:{enabled:true,disabledExamples:[]}}));
 if(path==="/v1/public/causes")return route.fulfill(json({causes:[]}));
 if(path.startsWith("/v1/clarion/projects/linked/"))return route.fulfill(json({projects:[]}));
 if(path==="/v1/clarion/groups/media"&&method==="POST"){assert.match(route.request().headers()["content-type"],/multipart\/form-data/);return route.fulfill(json({path:photoPath},201));}
 if(path===photoPath)return route.fulfill({status:200,headers,contentType:"image/png",body:fixtureImage});
 if(path==="/v1/clarion/groups"){
   if(method==="GET")return route.fulfill(json({groups,policy}));
   const data=route.request().postDataJSON();if(rejectCreate){rejectCreate=false;return route.fulfill(json({message:"Temporary creation error"},503));}requests.push({path,data});groups.push({id:"new",name:data.name,description:data.description,cover:data.cover,admission:data.admission,my_status:"active",my_role:"owner"});return route.fulfill(json({id:"new"}));
 }
 if(path==="/v1/clarion/groups/skills/join"){groups[1].my_status="pending";return route.fulfill(json({status:"pending"}));}
 const match=path.match(/^\/v1\/clarion\/groups\/([^/]+)(.*)$/);
 if(match){
   const g=groups.find(x=>x.id===match[1]);const part=match[2];if(!g)return route.fulfill(json({error:"not_found"},404));
   if(!part)return route.fulfill(json({billingAvailable:false,paidTiersReady:false,complimentaryTiersAllowed:false,group:{...g,publishRole:"member",memberListVisible:true},me:{user_id:"u1",role:"owner",tier:"free"},messages,posts,members,policy}));
   if(part==="/topics")return route.fulfill(json({topics:[topic()],canManage:true,maxTopics:25}));
   if(part==="/topics/gtopic_general_garden/messages"){if(method==="POST"){const data=route.request().postDataJSON();requests.push({path,data});messages.push({id:"m"+(messages.length+1),user_id:"u1",author_name:"Test member",body:data.body,created_at:new Date().toISOString()});return route.fulfill(json({id:"m"+messages.length},201));}
     return route.fulfill(json({topic:topic(),messages:messages.map(m=>({id:m.id,topicId:"gtopic_general_garden",userId:m.user_id,authorName:m.author_name,body:m.body,createdAt:m.created_at,kind:"text"})),hasMore:false,canManage:true}));}
   if(part.startsWith("/topics/"))return route.fulfill(json({ok:true}));
   if(part==="/tier")return route.fulfill(json({schemaReady:true,groupTier:"standard",billingStatus:"free",ownedCircle:null}));
   if(part==="/messages"){const data=route.request().postDataJSON();requests.push({path,data});messages.push({id:"m2",user_id:"u1",author_name:"Test member",body:data.body,created_at:new Date().toISOString()});return route.fulfill(json({}));}
   if(part==="/posts/p1/vote"){const data=route.request().postDataJSON();posts[0].my_vote=data.option;requests.push({path,data});return route.fulfill(json({recorded:true}));}
   if(part==="/posts/p2/reserve"){posts[1].my_reservation="reserved";posts[1].offer_reserved++;return route.fulfill(json({result:"reserved"}));}
 }
 return route.fulfill(json({}));
});
const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
try{
 await page.goto(origin+"/clarion/groups",{waitUntil:"domcontentloaded",timeout:90000});
 await page.addStyleTag({content:css});await page.addScriptTag({content:outputFiles[0].text});
 await page.getByRole("heading",{name:"Your groups"}).waitFor({timeout:60000});
 await page.screenshot({path:"/tmp/groups-ui-home-light.png",fullPage:true});
 await page.getByRole("button",{name:"Filter groups",exact:true}).click();
 await page.getByRole("dialog",{name:"Filter groups"}).getByRole("button",{name:"Approval",exact:true}).click();
 await page.getByRole("button",{name:"Show 1",exact:true}).click();
 assert.equal(await page.getByRole("heading",{name:"Your groups"}).count(),0);
 const navBar=page.getByRole("navigation",{name:"Primary navigation"});
 const nav=label=>navBar.getByRole("button",{name:label,exact:true}).click();
 await page.locator(".gx-gcard").filter({hasText:"Entebbe Skills Circle"}).click();
 await nav("Request to join");
 await page.getByRole("dialog",{name:"Join"}).waitFor();
 await nav("Request to join");
 await page.getByText("Request sent",{exact:true}).waitFor();
 await nav("Done");
 await page.getByRole("tablist",{name:"Groups filters"}).getByRole("tab",{name:"All",exact:true}).click();
 await page.locator(".gx-mini").filter({hasText:"Entebbe Community Growers"}).click();
 // The group has its own bottom menu; Chat opens on the topic list.
 const channels=navBar.getByRole("tablist",{name:"Group menu"});
 await channels.getByRole("tab",{name:"Chat",exact:true}).waitFor();
 assert.equal(await page.getByRole("heading",{name:"Entebbe Community Growers"}).count(),1,"header shows only the group");
 assert.equal(await navBar.getByRole("button",{name:"Topic",exact:true}).count(),1,"leaders add topics from the bottom bar");
 await page.locator(".gx-topic").filter({hasText:"General"}).click();
 await page.getByRole("tablist",{name:"Topics"}).waitFor();
 assert.equal(await navBar.getByRole("tablist",{name:"Group menu"}).count(),0,"the composer replaces the menu in a thread");
 await navBar.getByRole("button",{name:"Record voice message",exact:true}).waitFor();
 await navBar.getByRole("textbox",{name:"Message General"}).fill("Hello group!");
 assert.equal(await navBar.getByRole("button",{name:"Record voice message",exact:true}).count(),0,"typing swaps the mic for Send");
 await navBar.getByRole("button",{name:"Send",exact:true}).click();
 await page.locator(".gx-msg.me").filter({hasText:"Hello group!"}).waitFor();
 await page.screenshot({path:"/tmp/groups-ui-topic-thread.png",fullPage:true});
 await nav("Back");
 await channels.getByRole("tab",{name:"Posts",exact:true}).click();
 await page.getByRole("group",{name:"Poll options"}).getByRole("button",{name:/Tomatoes/}).click();
 await page.getByRole("dialog",{name:"What should we grow next?"}).waitFor();
 await nav("Vote");
 await page.getByText("Vote recorded.",{exact:true}).first().waitFor();
 await page.getByRole("button",{name:"Reserve one",exact:true}).first().click();
 await page.getByRole("dialog",{name:"Seed packs"}).waitFor();
 await nav("Reserve one");
 await page.getByText("One item reserved.",{exact:true}).first().waitFor();
 await channels.getByRole("tab",{name:"Members",exact:true}).click();
 await page.getByRole("button",{name:/All members/}).click();
 await page.getByRole("textbox",{name:"Search members"}).fill("Grace");
 await page.getByText("Grace",{exact:true}).last().waitFor();
 await page.getByRole("button",{name:"Manage member",exact:true}).click();
 await page.getByRole("dialog",{name:"Manage member"}).getByRole("button",{name:"Remove member",exact:true}).click();
 await page.getByRole("dialog",{name:"Remove Grace?"}).getByRole("button",{name:"Cancel",exact:true}).click();
 await page.getByRole("dialog",{name:"Manage member"}).getByRole("button",{name:"Close sheet",exact:true}).click();
 await nav("Back");
 await page.emulateMedia({colorScheme:"dark"});
 await page.evaluate(()=>document.documentElement.setAttribute("data-theme","dark"));
 await channels.getByRole("tab",{name:"Chat",exact:true}).click();
 await page.screenshot({path:"/tmp/groups-ui-chat-dark.png",fullPage:true});
 await nav("Back");
 await page.getByRole("button",{name:"Create group",exact:true}).click();
 await page.getByLabel("Group name").fill("Device photo group");
 await nav("Next");
 await page.getByLabel("Upload cover photo").setInputFiles({name:"cover.png",mimeType:"image/png",buffer:fixtureImage});
 await page.getByRole("slider",{name:"Zoom photo"}).press("End");
 const cropFrame=page.getByRole("group",{name:"Drag photo to reposition"});
 const cropPreview=page.getByRole("img",{name:"Photo cropping preview"});
 await cropPreview.waitFor();
 const cropBefore=await cropPreview.evaluate(img=>img.style.left);
 const cropBox=await cropFrame.boundingBox();
 assert.ok(cropBox);
 await page.mouse.move(cropBox.x+cropBox.width/2,cropBox.y+cropBox.height/2);
 await page.mouse.down();
 await page.mouse.move(cropBox.x+cropBox.width/2+25,cropBox.y+cropBox.height/2+10,{steps:4});
 await page.mouse.up();
 assert.notEqual(await cropPreview.evaluate(img=>img.style.left),cropBefore,"photo can be repositioned");
 await page.getByRole("button",{name:"Use photo",exact:true}).click();
 await page.locator('img[alt="Selected group photo"]').waitFor();
 await page.locator('img[alt="Selected group photo"]').evaluate(img=>img.decode());
 for(let i=0;i<4;i++)await nav("Next");
 await page.getByText("Device photo group",{exact:true}).first().waitFor();
 await nav("Create group");
 await page.getByRole("alert").waitFor();
 await nav("Create group");
 await page.getByText("Your group is ready",{exact:true}).waitFor();
 assert.ok(requests.some(x=>x.path==="/v1/clarion/groups"&&x.data.name==="Device photo group"&&x.data.cover===photoPath));
 assert.equal(errors.length,0,errors.join("\n"));
 assert.ok(requests.some(x=>x.path.endsWith("/messages")&&x.data.requestId));
 console.log("Groups UI synthetic browser test passed: discovery, filters, approval, chat, poll confirmation, offer reservation, members and removal cancellation.");
}catch(error){await page.screenshot({path:"/tmp/groups-ui-failure.png",fullPage:true}).catch(()=>{});throw error;}finally{await browser.close();}

