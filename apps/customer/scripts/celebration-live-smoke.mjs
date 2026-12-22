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
const {outputFiles}=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {ClarionCelebrationsLive} from './components/clarion/ClarionCelebrationsLive';import {CelebrationGuest} from './components/clarion/CelebrationGuest';import {useNavPrimaryAction} from './lib/nav-primary-action';function Host(){const action=useNavPrimaryAction();return <><div className="clr"><ClarionCelebrationsLive/></div><nav aria-label="Primary navigation">{action&&<button type="button" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}</nav></>;}window.fixtureGuest=location.pathname.startsWith('/guest/');createRoot(document.getElementById('root')).render(window.fixtureGuest?<CelebrationGuest/>:<Host/>);`,loader:'tsx',resolveDir:root},bundle:true,write:false,platform:'browser',jsx:'automatic',loader:{'.css':'empty'},define:{'process.env.NEXT_PUBLIC_API_URL':JSON.stringify('http://fixture-api.invalid')},plugins:[{name:'celebration-fixture',setup(b){b.onResolve({filter:/.*/},args=>mocks[args.path]?{path:args.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:mocks[args.path],resolveDir:root}));}}]});
const cssPaths=readdirSync(join(root,'.next/static'),{recursive:true}).filter(p=>p.endsWith('.css'));
const css=cssPaths.map(p=>readFileSync(join(root,'.next/static',p),'utf8')).join('\n');

// Exercise shipped components in an isolated browser fixture.
// No request is allowed to reach a payment provider, SMS sender, or real API.
const origin=process.env.CELEBRATION_URL??'http://localhost:3110';
if(!['127.0.0.1','localhost'].includes(new URL(origin).hostname)) throw Error('Use a local build; never run against production.');
const browser=await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{});
const fixtureDay=new Date(Date.now()+3*3600e3+2*86400e3).toISOString().slice(0,10);
const event={id:'test-celebration',template:'birthday',title:'Sample birthday',starts_at:`${fixtureDay}T09:00:00Z`,venue:'Private test venue',status:'draft'};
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
 await open('/clarion/celebrations');
 await page.getByRole('heading',{name:'Make the moment count'}).waitFor({timeout:60000});
 for(const example of existingOccasions){await page.locator('.celebration-event-card').filter({hasText:example.title}).locator('.celebration-cover[data-occasion="'+example.occasion+'"]').waitFor();}
 for(const width of [320,390,1024]){await page.setViewportSize({width,height:844});assert.ok(await page.locator('.celebration-event-card').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1));}
 await page.setViewportSize({width:390,height:844});
 const create=page.getByRole('button',{name:/Create celebration/i}).first();await create.click();
 const form=page.getByRole('dialog',{name:'Create private Celebration'});await form.getByLabel('Title').fill(event.title);
 await form.getByRole('combobox',{name:'Occasion'}).click();await page.getByRole('option',{name:'Wedding',exact:true}).click();
 await form.getByRole('combobox',{name:'Occasion'}).click();await page.getByRole('option',{name:'Birthday',exact:true}).click();
 await form.getByText('Date and time (Uganda)',{exact:true}).click();
 const year=form.getByRole('textbox',{name:'Calendar year'});
 await year.fill('1980');await year.press('Enter');await form.getByRole('button',{name:/^Month:/}).click();await form.getByRole('group',{name:'Month'}).getByRole('button',{name:'February',exact:true}).click();await form.getByRole('button',{name:new Date('1980-02-29T12:00').toLocaleDateString('en-UG',{weekday:'long',month:'long',day:'numeric',year:'numeric'}),exact:true}).waitFor();
 await form.getByRole('combobox',{name:'Choose year from list'}).click();await page.getByRole('option',{name:'1990',exact:true}).click();await form.getByText('February 1990',{exact:true}).waitFor();
 await form.getByRole('button',{name:'Ten years later'}).click();await form.getByText('February 2000',{exact:true}).waitFor();
 await year.fill('2090');await year.press('Enter');await form.getByText('February 2090',{exact:true}).waitFor();
 await year.fill(fixtureDay.slice(0,4));await year.press('Enter');await form.getByRole('button',{name:/^Month:/}).click();const monthName=new Date(`${fixtureDay}T12:00`).toLocaleDateString('en-UG',{month:'long'});await form.getByRole('group',{name:'Month'}).getByRole('button',{name:monthName,exact:true}).click();
 const dateName=new Date(`${fixtureDay}T12:00`).toLocaleDateString('en-UG',{weekday:'long',month:'long',day:'numeric',year:'numeric'});await form.getByRole('button',{name:dateName,exact:true}).click();
 await form.getByRole('button',{name:/^Hour:/}).click();await form.getByRole('group',{name:'Hour'}).getByRole('button',{name:'12',exact:true}).click();
 await form.getByRole('button',{name:/^Minute:/}).click();await form.getByRole('group',{name:'Minute'}).getByRole('button',{name:'00',exact:true}).click();await form.getByRole('button',{name:'Use this time'}).click();
 await form.getByLabel('Exact venue').fill(event.venue);await form.getByRole('button',{name:'Create draft'}).click();
 await page.getByRole('heading',{name:event.title,exact:true}).waitFor();await page.locator('.celebration-detail-head .celebration-cover[data-occasion=birthday]').waitFor();
 await page.getByRole('button',{name:/Publish privately/i}).first().click();
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 const invites=page.getByRole('dialog',{name:'Prepare guest invite'});await invites.getByLabel('Search contacts').fill('no matching person');await invites.getByText('No matching contacts.').waitFor();await invites.getByLabel('Search contacts').fill('Saved');await invites.getByRole('button',{name:/Saved Person/}).click();assert.equal(await invites.locator('input[name=savedContactId]').inputValue(),'fixture-recipient');assert.equal(await invites.getByLabel('Guest name').inputValue(),'Saved Person');assert.equal(await invites.locator('input[name=phone]').count(),0);assert.equal(guests.length,0);await invites.getByRole('button',{name:'Enter a different phone or email'}).click();assert.equal(await invites.locator('input[name=savedContactId]').count(),0);await invites.getByRole('radio',{name:'Email'}).check();await invites.getByLabel('Invited email').fill('invalid');assert.equal(await invites.getByLabel('Invited email').evaluate(el=>el.checkValidity()),false);await invites.getByLabel('Invited email').fill('guest@example.test');assert.equal(await invites.getByLabel('Invited email').evaluate(el=>el.checkValidity()),true);assert.equal(await invites.locator('input[name=phone]').count(),0);assert.equal(guests.length,0);await invites.getByRole('radio',{name:'Phone'}).check();assert.equal(await invites.locator('input[name=email]').count(),0);await invites.getByRole('button',{name:/Choose from phone contacts/}).click();await invites.getByText(/No contact selected/).waitFor();assert.equal(guests.length,0);await invites.getByRole('button',{name:/Choose from phone contacts/}).click();await invites.getByText(/Contact selected/).waitFor();assert.equal(await invites.getByLabel('Guest name').inputValue(),'Sample guest');assert.equal(await invites.getByLabel('Invited phone').inputValue(),'+256700000001');assert.equal(guests.length,0);await invites.getByLabel('Guest name').fill('Sample guest reviewed');await invites.getByLabel('Guest name').fill('Sample guest');await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByText('Invite link ready. It has not been sent.').waitFor();assert.equal(guests.length,1);
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 await invites.getByRole('button',{name:/Saved Person/}).click();
 await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByText('Invite link ready. It has not been sent.').waitFor();assert.equal(guests.length,2);assert.equal(guests[1].name,'Saved Person');
 await page.getByRole('button',{name:/Prepare invite/i}).first().click();
 await invites.getByLabel('Guest name').fill('Email guest');await invites.getByRole('radio',{name:'Email'}).check();await invites.getByLabel('Invited email').fill('guest@example.test');await invites.getByRole('button',{name:'Create invite link'}).click();
 await page.getByText('Invite link ready. It has not been sent.').waitFor();assert.equal(guests.length,3);assert.equal(guests[2].name,'Email guest');


 await page.getByRole('button',{name:'Updates',exact:true}).click();const updatesPanel=page.getByRole('dialog',{name:'Updates'});await updatesPanel.getByLabel('New update').fill('Bring your good wishes');await updatesPanel.getByRole('button',{name:'Post update'}).click();await updatesPanel.getByText('Bring your good wishes').waitFor();await updatesPanel.getByRole('button',{name:'Close sheet'}).click();
 // Signed-out guest page can open independently. No private venue before OTP/RSVP.
 await page.evaluate(()=>{localStorage.removeItem('peebee_customer_token');localStorage.removeItem('peebee_customer_user');});await open(`/guest/celebration?event=${event.id}&invite=${invite}`);await page.getByRole('heading',{name:'Private invitation'}).waitFor({timeout:60000});assert.equal(await page.getByText(event.venue,{exact:true}).count(),0);assert.equal(await page.locator('.celebration-cover').count(),0);
 await page.getByLabel('Invited phone number').fill('+256700000001');await page.getByRole('button',{name:'Send verification code'}).click();await page.getByLabel('Six digit code').fill('123456');await page.getByRole('button',{name:'Verify and open invitation'}).click();await page.getByRole('heading',{name:event.title}).waitFor();await page.locator('.celebration-detail-head .celebration-cover[data-occasion=birthday]').waitFor();
 assert.equal(await page.getByText(event.venue,{exact:true}).count(),0);await page.locator('.celebration-guest-dock').getByRole('button',{name:'Write a birthday wish'}).click();const wishPanel=page.getByRole('dialog',{name:'Leave a wish'});await wishPanel.getByLabel('Write a birthday wish').fill('Happy birthday!');await wishPanel.getByRole('button',{name:'Save wish'}).click();
 await page.locator('.celebration-guest-dock').getByRole('button',{name:'RSVP',exact:true}).click();await page.getByRole('dialog',{name:'Respond to invitation'}).getByRole('button',{name:'RSVP yes'}).click();await page.getByText(event.venue,{exact:true}).waitFor();assert.equal(rsvp,'yes');assert.equal(wish,'Happy birthday!');
 await page.getByRole('button',{name:'Updates',exact:true}).click();await page.getByRole('dialog',{name:'Updates'}).getByText('Bring your good wishes').waitFor();
 await page.getByRole('button',{name:'Close sheet'}).click();
 for(const width of [320,390,1024]){await page.setViewportSize({width,height:844});assert.equal(await page.locator('.celebration-guest-dock').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,`dock overflows on ${width}`);}
 await open(`/guest/celebration?event=${event.id}&invite=${invite}`);await page.getByRole('button',{name:'Email address',exact:true}).click();await page.getByLabel('Invited email address').fill('guest@example.test');await page.getByRole('button',{name:'Send verification code'}).click();await page.getByLabel('Six digit code').fill('123456');await page.getByRole('button',{name:'Verify and open invitation'}).click();await page.getByRole('heading',{name:event.title}).waitFor();
 assert.deepEqual(errors,[]); console.log('Celebrations organizer and guest browser fixture passed: create, publish, invite, update, verify, wish, RSVP, privacy and responsive actions.');
} catch(error){console.error('Fixture context:',(await page.locator('body').innerText()).slice(0,1800),errors);throw error;} finally {await browser.close();}
