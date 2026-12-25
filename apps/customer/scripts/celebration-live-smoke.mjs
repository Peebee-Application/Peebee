import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Render the shipped organizer and guest components with real navigation hooks,
// drawers/calendar/selects and production CSS. Only auth, sharing and transport
// are synthetic. The separate API integration suite exercises actual handlers.
const require=createRequire(new URL('../../api/node_modules/tsx/package.json',import.meta.url));
const {build}=require('esbuild');
const root=fileURLToPath(new URL('..',import.meta.url));
const mocks={
 '../../lib/api':`export const getStoredToken=()=>window.fixtureGuest?null:'fixture-token'; export const errorMessage=e=>String(e); export const api={getCelebrationBirthdayReminders:async()=>({reminders:[]}),getWalletContacts:async()=>({available:true,contacts:[{id:"saved-1",recipientId:"fixture-recipient",name:"Saved Person",nickname:null,maskedPhone:"+256•••011"}]})};`,
 '../../lib/channels':`export const shareLink=async()=> 'copied';`,
 '../../lib/clarion-web-surface':`import {createContext} from 'react'; export const ClarionWebSurface=createContext(false);`,
 'next/navigation':`export const useSearchParams=()=>new URLSearchParams(window.location.search);`,
};
const {outputFiles}=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {ClarionCelebrationsLive} from './components/clarion/ClarionCelebrationsLive';import {CelebrationGuest} from './components/clarion/CelebrationGuest';import {useNavPrimaryAction} from './lib/nav-primary-action';import {ClarionWebSurface} from './lib/clarion-web-surface';import {ClarionHeaderProvider} from './components/clarion/clarion-header-context';function Host(){const action=useNavPrimaryAction();const [header,setHeader]=React.useState(null);const web=location.pathname.startsWith('/clarion-web');return <><div className="clr"><ClarionWebSurface.Provider value={web}><ClarionHeaderProvider onConfig={setHeader}>{!web&&header&&<><div role="tablist" aria-label="Celebrations filters">{header.tabs?.map(t=><button key={t.id} role="tab" aria-selected={header.activeTab===t.id} onClick={()=>header.onSelectTab?.(t.id)}>{t.label}</button>)}</div>{header.createAction&&<button onClick={header.createAction.onClick}>{header.createAction.label}</button>}</>}<ClarionCelebrationsLive/></ClarionHeaderProvider></ClarionWebSurface.Provider></div><nav aria-label="Primary navigation" style={{position:'fixed',bottom:0,left:0,right:0,zIndex:115,background:'#111',padding:8}}>{action&&<button type="button" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}</nav></>;}window.fixtureGuest=location.pathname.startsWith('/guest/');createRoot(document.getElementById('root')).render(window.fixtureGuest?<CelebrationGuest/>:<Host/>);`,loader:'tsx',resolveDir:root},bundle:true,write:false,platform:'browser',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NEXT_PUBLIC_API_URL':JSON.stringify('http://fixture-api.invalid')},plugins:[{name:'celebration-fixture',setup(b){b.onResolve({filter:/.*/},args=>args.path==='./lib/clarion-web-surface'?{path:'../../lib/clarion-web-surface',namespace:'fixture'}:mocks[args.path]?{path:args.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],resolveDir:root}));}}]});
const cssPaths=readdirSync(join(root,'.next/static'),{recursive:true}).filter(p=>p.endsWith('.css'));
const css=cssPaths.map(p=>readFileSync(join(root,'.next/static',p),'utf8')).join('\n');

// Exercise shipped components in an isolated browser fixture.
// No request is allowed to reach a payment provider, SMS sender, or real API.
const origin=process.env.CELEBRATION_URL??'http://localhost:3110';
if(!['127.0.0.1','localhost'].includes(new URL(origin).hostname)) throw Error('Use a local build; never run against production.');
const browser=await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{});
const fixtureDay=new Date(Date.now()+3*3600e3+2*86400e3).toISOString().slice(0,10);
const event={id:'test-celebration',template:'birthday',title:'Sample birthday',starts_at:`${fixtureDay}T08:00:00Z`,venue:'Private test venue',status:'draft'};
const invite='test-fixture-invite-not-real';
const existingOccasions=['wedding','anniversary','graduation','baby_shower','retirement','memorial','other'].map(occasion=>({id:'sample-'+occasion,template:'wedding',occasion,title:'Sample '+occasion,starts_at:event.starts_at,status:'draft'}));
const user={id:'test-owner',name:'Test organizer',phone:'+256700000000',role:'customer',phoneVerifiedAt:'2026-01-01T00:00:00Z',emailVerifiedAt:null};
let created=false, guests=[], wish=null, rsvp='invited', comments=[], updates=[];
const detail=()=>({owner:true,event,guests,profile:{occasion:'birthday',story:'A private occasion'},preview:{title:'Private invitation',venue:null,attendees:null,guestState:'private'},contentReady:true,wishes:wish?[{name:'Sample guest',text:wish}]:[],giftsReady:true,giftsEnabled:false,gifts:[],birthdayReminderReady:true,birthdayReminderEnabled:false,checkInStaff:[]});
const view=()=>({template:'birthday',occasion:'birthday',title:event.title,story:'A private occasion',startsAt:event.starts_at,venue:rsvp==='yes'?event.venue:null,guestName:'Sample guest',rsvp,admitted:false,pass:rsvp==='yes'?'fixture-pass':null,passSeconds:90,wish,birthdayReminderAvailable:false,gift:null});
const context=await browser.newContext({viewport:{width:390,height:844},storageState:{cookies:[],origins:[{origin,localStorage:[{name:'peebee_customer_token',value:'fixture-token'},{name:'peebee_customer_user',value:JSON.stringify(user)}]}]}});
await context.addInitScript(()=>{let attempt=0;Object.defineProperty(window,'ContactsManager',{value:function(){}});Object.defineProperty(navigator,'contacts',{value:{select:async(props,options)=>{if(JSON.stringify(props)!==JSON.stringify(['name','tel','email'])||options.multiple!==false)throw Error('Unexpected contact scope');return ++attempt===1?[]:[{name:['Sample guest'],tel:['+256700000001']}]}}});});
await context.route('**/*',async route=>{
 const u=new URL(route.request().url());if(u.origin===origin&&!u.pathname.startsWith('/v1/'))return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html data-theme=\"light\"><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head><body><div id=\"root\"></div></body></html>'});
 const p=u.pathname;const method=route.request().method();let body={};try{body=route.request().postDataJSON()??{}}catch{}
 const reply=(json,status=200)=>route.fulfill({status,json,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'}});
 if(method==='OPTIONS')return reply({});
 if(p==='/v1/clarion/celebrations'&&method==='GET')return reply({events:created?[event,...existingOccasions]:existingOccasions,profilesReady:true});
 if(p==='/v1/clarion/celebrations'&&method==='POST'){assert.equal(body.title,event.title);assert.equal(body.startsAt,event.starts_at.replace('Z','.000Z'));created=true;return reply({id:event.id});}
 if(p===`/v1/clarion/celebrations/${event.id}`)return reply(detail());
 if(p===`/v1/clarion/celebrations/${event.id}/publish`){event.status='published';return reply({});}
 if(p===`/v1/clarion/celebrations/${event.id}/invites`){if(body.savedContactId){assert.equal(body.savedContactId,'fixture-recipient');assert.equal(body.phone,undefined);}else if(body.email){assert.equal(body.email,'guest@example.test');assert.equal(body.phone,undefined);assert.equal(body.savedContactId,undefined);}else{assert.equal(body.phone,'+256700000001');assert.equal(body.savedContactId,undefined);}guests.push({id:body.savedContactId?'saved-guest':body.email?'email-guest':'sample-guest',name:body.name,status:'invited',checked_in_at:null,invite_version:1});return reply({link:`/guest/celebration?event=${event.id}&invite=${invite}`});}
 if(p===`/v1/clarion/celebrations/${event.id}/updates`){updates.push({id:'update-1',kind:'update',text:body.text,name:null,hidden:0});return reply({});}
 if(p===`/v1/clarion/celebrations/${event.id}/content`)return reply({entries:[...updates,...comments],wishes:wish?[{guest_id:'sample-guest',name:'Sample guest',text:wish,hidden:0}]:[]});
 if(p===`/v1/guest/celebration/${event.id}/code`){assert.equal(body.invite,invite);return reply({challenge:'fixture-challenge'});}
 if(p==='/v1/public/phone-proof/verify'){assert.equal(body.code,'123456');return reply({proof:'fixture-proof'});}
 if(p===`/v1/guest/celebration/${event.id}/view`){assert.equal(body.proof,'fixture-proof');return reply(view());}
 if(p===`/v1/guest/celebration/${event.id}/wish`){wish=body.text;return reply({});}
 if(p===`/v1/guest/celebration/${event.id}/rsvp`){rsvp=body.answer;return reply({});}
 if(p===`/v1/guest/celebration/${event.id}/comments`){comments.push({id:'comment-1',kind:'comment',text:body.text,name:'Sample guest'});return reply({});}
 if(p===`/v1/guest/celebration/${event.id}/content`)return reply({entries:[...updates,...comments],wishes:wish?[{name:'Sample guest',text:wish,updated_at:'2026-01-01'}]:[]});
 if(p.includes('birthday-reminders'))return reply({reminders:[]});
 if(p==='/v1/settings')return reply({settings:{platformEnvironment:'live',practiceModeEnabled:false,modules:{available:{},notices:{},display:'hide'}}});
 if(p==='/v1/channels/config')return reply({enabled:true});
 // Ignore unrelated shell services, never allow actual HTTP or payment.
 return reply({});
});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const open=async path=>{await page.goto(origin+path,{timeout:60000});await page.addStyleTag({content:css});await page.addScriptTag({content:outputFiles[0].text});};
try {
 // Public web surfaces have no app header registration. The real inline
 // occasion filters must feed the same Live list state.
 await open('/clarion-web/celebrations');
 const webFilters=page.getByRole('tablist',{name:'Filter by occasion'});
 await webFilters.getByRole('tab',{name:'Wedding',exact:true}).click();
 await page.locator('.celebration-event-card').filter({hasText:'Sample wedding'}).waitFor();
 assert.equal(await page.locator('.celebration-event-card').count(),1);
 await webFilters.getByRole('tab',{name:'All',exact:true}).click();
 await page.waitForFunction(n=>document.querySelectorAll('.celebration-event-card').length===n,existingOccasions.length);
 // Wait for list and verify all occasion covers render cleanly without horizontal overflow.
 await open('/clarion/celebrations');
 await page.getByRole('heading',{name:'Your celebrations'}).waitFor({timeout:60000});
 for(const example of existingOccasions){await page.locator('.celebration-event-card').filter({hasText:example.title}).locator('.celebration-cover[data-occasion="'+example.occasion+'"]').waitFor();}
 for(const width of [320,390,1024]){await page.setViewportSize({width,height:844});assert.ok(await page.locator('.celebration-event-card').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1));}
 await page.setViewportSize({width:390,height:844});
 const appFilters=page.getByRole('tablist',{name:'Celebrations filters'});
 await appFilters.getByRole('tab',{name:'Wedding',exact:true}).click();
 await page.locator('.celebration-event-card').filter({hasText:'Sample wedding'}).waitFor();
 assert.equal(await page.locator('.celebration-event-card').count(),1);
 await appFilters.getByRole('tab',{name:'All',exact:true}).click();
 await page.waitForFunction(n=>document.querySelectorAll('.celebration-event-card').length===n,existingOccasions.length);
 // 4-step create wizard
 await page.getByRole('button',{name:/Create celebration/i}).first().click();
 await page.getByRole('heading',{name:'New celebration'}).waitFor();
 await page.getByRole('radio',{name:'Wedding'}).click();
 await page.getByRole('radio',{name:'Birthday'}).click();
 await page.getByRole('button',{name:'Next',exact:true}).click();
 await page.getByRole('heading',{name:'Details'}).waitFor();
 await page.getByLabel('Title').fill(event.title);
 await page.getByRole('button',{name:'Next',exact:true}).click();
 await page.getByRole('heading',{name:'When & where'}).waitFor();
 const targetDate=new Date(`${fixtureDay}T12:00:00Z`);
 const monthName=targetDate.toLocaleDateString('en-US',{month:'long'});
 const yearStr=String(targetDate.getFullYear());
 for(let step=0;step<3;step++){
  if(await page.getByText(`${monthName} ${yearStr}`,{exact:true}).count()) break;
  await page.getByRole('button',{name:'Next month'}).click();
 }
 await page.getByRole('button',{name:targetDate.toDateString(),exact:true}).click();
 await page.getByRole('radio',{name:'Morning'}).click();
 await page.getByRole('radio',{name:/11:00/}).click();
 await page.getByLabel('Exact venue').fill(event.venue);
 await page.getByRole('button',{name:'Next',exact:true}).click();
 await page.getByRole('heading',{name:'Review'}).waitFor();
 await page.getByRole('button',{name:'Create draft',exact:true}).click();
 // Draft created -> Publish privately
 await page.getByRole('heading',{name:'Draft created'}).waitFor();
 await page.getByRole('button',{name:/Publish privately/i}).first().click();
 await page.getByRole('heading',{name:event.title,exact:true}).waitFor();
 await page.locator('.celebration-detail-head .celebration-cover[data-occasion=birthday]').waitFor();
 // Invite guests (phone contact, saved contact, email)
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 const invites=page.getByRole('dialog',{name:'Invite guests'});
 await invites.getByLabel('Search contacts').fill('no matching person');
 await invites.getByText('No matching contacts.').waitFor();
 await invites.getByLabel('Search contacts').fill('Saved');
 await invites.getByRole('button',{name:/Saved Person/}).click();
 assert.equal(await invites.getByLabel('Guest name').inputValue(),'Saved Person');
 assert.equal(guests.length,0);
 await invites.getByRole('button',{name:'Enter different'}).click();
 await invites.getByRole('radio',{name:'Email'}).click();
 await invites.getByLabel('Invited email').fill('guest@example.test');
 await invites.getByRole('radio',{name:'Phone'}).click();
 await invites.getByRole('button',{name:/Choose from phone contacts/}).click();
 await invites.getByText(/No contact selected/).waitFor();
 await invites.getByRole('button',{name:/Choose from phone contacts/}).click();
 await invites.getByText(/Contact selected/).waitFor();
 assert.equal(await invites.getByLabel('Guest name').inputValue(),'Sample guest');
 assert.equal(await invites.getByLabel('Invited phone').inputValue(),'+256700000001');
 await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByRole('dialog',{name:'Invite link ready'}).waitFor();
 await page.getByRole('dialog',{name:'Invite link ready'}).getByRole('button',{name:'Close'}).click();
 assert.equal(guests.length,1);
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 await invites.getByRole('button',{name:/Saved Person/}).click();
 await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByRole('dialog',{name:'Invite link ready'}).getByRole('button',{name:'Close'}).click();
 assert.equal(guests.length,2);assert.equal(guests[1].name,'Saved Person');
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 await invites.getByLabel('Guest name').fill('Email guest');
 await invites.getByRole('radio',{name:'Email'}).click();
 await invites.getByLabel('Invited email').fill('guest@example.test');
 await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByRole('dialog',{name:'Invite link ready'}).getByRole('button',{name:'Close'}).click();
 assert.equal(guests.length,3);assert.equal(guests[2].name,'Email guest');
 // Post update
 await page.getByRole('button',{name:/Updates/i}).first().click();
 await page.getByRole('button',{name:'Post update',exact:true}).first().click();
 const updateSheet=page.getByRole('dialog',{name:'Post update'});
 await updateSheet.getByLabel('New update').fill('Bring your good wishes');
 await page.getByRole('button',{name:'Post update',exact:true}).first().click();
 await page.getByText('Bring your good wishes').waitFor();
 // Signed-out guest page: private venue hidden before OTP/RSVP
 await page.evaluate(()=>{localStorage.removeItem('peebee_customer_token');localStorage.removeItem('peebee_customer_user');});
 await open(`/guest/celebration?event=${event.id}&invite=${invite}`);
 await page.getByRole('heading',{name:'Private invitation'}).waitFor({timeout:60000});
 assert.equal(await page.getByText(event.venue,{exact:true}).count(),0);
 await page.getByLabel('Invited phone number').fill('+256700000001');
 await page.getByRole('button',{name:'Send verification code'}).click();
 await page.getByLabel('Code digit 1').fill('123456');
 await page.getByRole('button',{name:'Verify and open invitation'}).click();
 await page.getByRole('heading',{name:event.title}).waitFor();
 await page.locator('.celebration-detail-head .celebration-cover[data-occasion=birthday]').waitFor();
 assert.equal(await page.getByText(event.venue,{exact:true}).count(),0);
 await page.locator('.celebration-guest-dock').getByRole('button',{name:'Write a birthday wish'}).click();
 const wishPanel=page.getByRole('dialog',{name:'Write a birthday wish'});
 await wishPanel.getByLabel('Your message').fill('Happy birthday!');
 await wishPanel.getByRole('button',{name:'Save wish'}).click();
 await page.locator('.celebration-guest-dock').getByRole('button',{name:'RSVP',exact:true}).click();
 const rsvpPanel=page.getByRole('dialog',{name:'Are you coming?'});
 await rsvpPanel.getByRole('radio',{name:"I'm coming"}).click();
 await rsvpPanel.getByRole('button',{name:'Save RSVP'}).click();
 await page.getByText(event.venue,{exact:true}).waitFor();
 assert.equal(rsvp,'yes');assert.equal(wish,'Happy birthday!');
 await page.getByRole('button',{name:/Updates/i}).first().click();
 await page.getByText('Bring your good wishes').waitFor();
 await open(`/guest/celebration?event=${event.id}&invite=${invite}`);
 await page.getByRole('radio',{name:'Email'}).click();
 await page.getByLabel('Invited email address').fill('guest@example.test');
 await page.getByRole('button',{name:'Send verification code'}).click();
 await page.getByLabel('Code digit 1').fill('123456');
 await page.getByRole('button',{name:'Verify and open invitation'}).click();
 await page.getByRole('heading',{name:event.title}).waitFor();
 assert.deepEqual(errors,[]); console.log('Celebrations organizer and guest browser fixture passed: create, publish, invite, update, verify, wish, RSVP, privacy and responsive actions.');
} catch(error){console.error('Fixture context:',(await page.locator('body').innerText()).slice(0,1800),errors);throw error;} finally {await browser.close();}
