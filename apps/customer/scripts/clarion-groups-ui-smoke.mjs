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
 "../../lib/api":`export const errorMessage=e=>String(e);export const getStoredToken=()=>"synthetic"; const request=async(path,method="GET",body)=>{const res=await fetch("http://fixture-api.invalid/v1"+path,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!res.ok)throw Error(await res.text());return res.json();}; export const api={clarionGroups:(path="",method,body)=>request("/clarion/groups"+path,method,body),clarionProjects:path=>request("/clarion/projects"+path),getWalletContacts:async()=>({contacts:[]})};`,
 "../../lib/clarion-web-surface":`import React from "react";export function ClarionLink(props){return React.createElement("a",props);}`,
 "../../lib/practice/mode":`export const isCustomerUiPractice=()=>false;`,
 "@peebee/shared":`export class ApiError extends Error{}`,
};
const {outputFiles}=await build({stdin:{contents:`import React,{useState} from "react";import {createRoot} from "react-dom/client";import {ClarionGroupsLive} from "./components/clarion/ClarionGroupsLive";import {useNavPrimaryAction,useNavBack} from "./lib/nav-primary-action";import {ClarionSingleViewContext} from "./components/clarion/clarion-single-view";function Host(){const action=useNavPrimaryAction(),back=useNavBack(),[single,setSingle]=useState(false),[query,setQuery]=useState("");return <ClarionSingleViewContext.Provider value={setSingle}><div className="clr">{!single&&<h1 className="page-title">Groups</h1>}<ClarionGroupsLive query={query} onQueryChange={setQuery}/></div><nav aria-label="Primary navigation">{back&&<button onClick={back}>Back</button>}{action&&<button disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}</nav></ClarionSingleViewContext.Provider>}createRoot(document.getElementById("root")).render(<Host/>);`,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},define:{"process.env.NEXT_PUBLIC_API_URL":JSON.stringify("http://fixture-api.invalid")},plugins:[{name:"groups-fixture",setup(b){b.onResolve({filter:/.*/},args=>mocks[args.path]?{path:args.path,namespace:"fixture"}:undefined);b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:mocks[args.path],resolveDir:root}));}}]});
const css=readdirSync(join(root,".next/static"),{recursive:true}).filter(p=>p.endsWith(".css")).map(p=>readFileSync(join(root,".next/static",p),"utf8")).join("\n");

const origin=process.env.GROUPS_URL??"http://localhost:3110";
if(!["127.0.0.1","localhost"].includes(new URL(origin).hostname))throw Error("Use a local build, never production.");
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined,args:["--no-sandbox"]});
const user={id:"u1",accountCode:"GROUP1",name:"Test member",phone:null,email:"test@example.test",role:"customer",status:"active",phoneVerifiedAt:null,emailVerifiedAt:"2026-01-01T00:00:00Z",defaultMatchingMode:"first_to_claim",passwordSet:true,adminRole:null,forcePasswordChange:false,hasProfilePhoto:false};
const policy={allowedAdmissions:["open","approval","private"],allowedPublishRoles:["owner","moderator","publisher","member"],allowMemberListVisible:true,allowComments:true,profilesReady:true,reportsReady:true};
const groups=[{id:"garden",name:"Entebbe Community Growers",description:"Share local growing tips and seedlings.",cover:"/clarion/garden.webp",admission:"open",my_status:"active",my_role:"owner"},{id:"skills",name:"Entebbe Skills Circle",description:"Learn practical skills with the community.",cover:"/clarion/skills.webp",admission:"approval",my_status:null,my_role:null}];
const messages=[{id:"m1",user_id:"u2",author_name:"Grace",body:"Are the seed packs the same mix?",created_at:"2026-12-23T12:00:00Z"}];
const posts=[{id:"p1",kind:"poll",title:"What should we grow next?",body:"Choose a crop",thumbnail:null,author_name:"Grace",visibility_tier:"free",options_json:JSON.stringify(["Tomatoes","Onions"]),offer_quantity:null,offer_reserved:0,my_vote:null,my_reservation:null,comment_tier:"free",canComment:true,poll_results:[]},{id:"p2",kind:"offer",title:"Seed packs",body:"Collect Saturday at the garden",thumbnail:"/clarion/update-garden.webp",author_name:"Grace",visibility_tier:"free",options_json:null,offer_quantity:30,offer_reserved:12,my_vote:null,my_reservation:null,comment_tier:"free",canComment:true,poll_results:[]}];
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
 await page.locator(".grp-discover-card").filter({hasText:"Entebbe Skills Circle"}).click();
 await page.getByRole("button",{name:"Request to join",exact:true}).first().click();
 await page.getByRole("dialog",{name:"Join group"}).getByRole("button",{name:"Request to join"}).click();
 await page.getByText("Request sent. An organizer must approve it.").waitFor();
 await page.locator(".grp-chips").getByRole("button",{name:"All",exact:true}).click();
 await page.locator(".grp-carousel-card").filter({hasText:"Entebbe Community Growers"}).click();
 await page.getByRole("button",{name:"Chat",exact:true}).waitFor();
 await page.getByRole("textbox",{name:"Message the group"}).fill("Hello group!");
 await page.locator(".grp-composer").getByRole("button",{name:"Send message"}).click();
 await page.getByText("Hello group!",{exact:true}).waitFor();
 await page.getByRole("group",{name:"Group channels"}).getByRole("button",{name:/Posts/}).click();
 await page.getByRole("button",{name:"Tomatoes",exact:true}).click();
 await page.getByRole("dialog",{name:"What should we grow next?"}).getByRole("button",{name:"Vote",exact:true}).click();
 await page.getByText("Vote recorded.",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Reserve one",exact:true}).click();
 await page.getByRole("dialog",{name:"Seed packs"}).getByRole("button",{name:"Reserve one",exact:true}).click();
 await page.getByRole("button",{name:"Cancel reservation",exact:true}).waitFor();
 await page.getByRole("button",{name:"Info",exact:true}).click();
 await page.getByRole("button",{name:"Members",exact:true}).click();
 await page.getByRole("dialog",{name:"Members"}).getByRole("textbox",{name:"Search members"}).fill("Grace");
 await page.getByText("Grace",{exact:true}).last().waitFor();
 await page.getByRole("dialog",{name:"Members"}).getByRole("button",{name:"Manage member",exact:true}).click();
 await page.getByRole("dialog",{name:"Manage member"}).getByRole("button",{name:"Remove member",exact:true}).click();
 await page.getByRole("dialog",{name:"Remove member?"}).getByRole("button",{name:"Cancel",exact:true}).click();
 await page.getByRole("button",{name:"Close sheet",exact:true}).click();
 await page.emulateMedia({colorScheme:"dark"});
 await page.evaluate(()=>document.documentElement.setAttribute("data-theme","dark"));
 await page.getByRole("group",{name:"Group channels"}).getByRole("button",{name:"Chat",exact:true}).click();
 await page.screenshot({path:"/tmp/groups-ui-chat-dark.png",fullPage:true});
 await page.getByRole("navigation",{name:"Primary navigation"}).getByRole("button",{name:"Back",exact:true}).click();
 await page.getByRole("navigation",{name:"Primary navigation"}).getByRole("button",{name:"Create group",exact:true}).click();
 const createSheet=page.getByRole("dialog",{name:"Create group",exact:true});
 await createSheet.getByLabel("Group name").fill("Device photo group");
 await createSheet.getByRole("button",{name:"Next",exact:true}).click();
 await createSheet.getByLabel("Upload cover photo").setInputFiles({name:"cover.png",mimeType:"image/png",buffer:fixtureImage});
 await createSheet.getByLabel("Zoom photo").press("End");
  const cropFrame=createSheet.getByRole("group",{name:"Drag photo to reposition"});
  const cropPreview=createSheet.getByRole("img",{name:"Photo cropping preview"});
  await cropPreview.waitFor();
  const cropBefore=await cropPreview.evaluate(img=>img.style.left);
  const cropBox=await cropFrame.boundingBox();
  assert.ok(cropBox);
  await page.mouse.move(cropBox.x+cropBox.width/2,cropBox.y+cropBox.height/2);
  await page.mouse.down();
  await page.mouse.move(cropBox.x+cropBox.width/2+25,cropBox.y+cropBox.height/2+10,{steps:4});
  await page.mouse.up();
  assert.notEqual(await cropPreview.evaluate(img=>img.style.left),cropBefore,"photo can be repositioned");
  await createSheet.getByRole("button",{name:"Use photo",exact:true}).click();
  await createSheet.locator('img[alt="Selected group photo"]').waitFor();
 await createSheet.locator('img[alt="Selected group photo"]').evaluate(img=>img.decode());
 for(let i=0;i<3;i++)await createSheet.getByRole("button",{name:"Next",exact:true}).click();
 await createSheet.getByRole("button",{name:"Create group",exact:true}).click();
 await createSheet.getByRole("alert").waitFor();
 await createSheet.getByRole("button",{name:"Create group",exact:true}).click();
 await page.getByRole("dialog",{name:"Group created",exact:true}).getByText("Your group is ready").waitFor();
 assert.ok(requests.some(x=>x.path==="/v1/clarion/groups"&&x.data.name==="Device photo group"&&x.data.cover===photoPath));
 assert.equal(errors.length,0,errors.join("\n"));
 assert.ok(requests.some(x=>x.path.endsWith("/messages")&&x.data.requestId));
 console.log("Groups UI synthetic browser test passed: discovery, filters, approval, chat, poll confirmation, offer reservation, members and removal cancellation.");
}catch(error){await page.screenshot({path:"/tmp/groups-ui-failure.png",fullPage:true}).catch(()=>{});throw error;}finally{await browser.close();}

