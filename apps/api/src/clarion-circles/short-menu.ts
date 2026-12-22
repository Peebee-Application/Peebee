import { db,requireChangedRow,type DbStatement } from "../db/client.js";
import { getSetting,getPlatformEnvironment } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { configuredSmsProvider,smsIsReal } from "../lib/sms-gateway.js";
import { CircleMeetingError } from "./service.js";
import { cycleFor,active,retained,atomic } from "./finance.js";
import type { CircleShortScreen,CircleShortResponse,CircleShortIntent,CircleSmsTemplate,CircleChannelConfig } from "@peebee/shared";
type Row=Record<string,unknown>;
const fail=(status:400|403|404|409|503,code:string,message:string):never=>{throw new CircleMeetingError(status,code,message);};
const rows=async(sql:string,args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows as Row[];
const first=async(sql:string,args:unknown[]) => (await rows(sql,args))[0];
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
const now=()=>Math.floor(Date.now()/1000);
const money=(n:unknown)=>"UGX "+String(Number(n??0));
const menu=(text:string,actions:{choice:string;label:string}[],amountInput=false,terminal=false):CircleShortScreen=>({text,actions,amountInput,terminal});
const back=[{choice:"0",label:"Back"}],end={choice:"9",label:"End"};
const terminal=menu("Session ended. No funds moved.",[],false,true);
export async function schemaReady(){return await hasTable("clarion_circle_short_sessions")&&await hasTable("clarion_circle_short_steps")&&await hasTable("clarion_circle_short_intents");}
const ttl=async()=>Math.min(600,Math.max(60,Math.round(Number(await getSetting("clarion_circle_short_menu_ttl_seconds"))||180)));
export async function readiness():Promise<CircleChannelConfig>{
 return {schemaReady:await schemaReady(),environment:await getPlatformEnvironment(),shortMenuEnabled:await getSetting("clarion_circle_short_menu_enabled")==="1",smsPreviewEnabled:await getSetting("clarion_circle_sms_preview_enabled")==="1",ttlSeconds:await ttl(),ussdTransportReady:false,smsProvider:await configuredSmsProvider(),smsCredentialsPresent:await smsIsReal(),smsDeliveryVerified:false};
}
async function context(circle:string,cycle:string,user:string,requireFeature=true){
 const ctx=await cycleFor(circle,cycle,user,false,true);
 if(ctx.environment!=="sandbox"||!await schemaReady()||(requireFeature&&await getSetting("clarion_circle_short_menu_enabled")!=="1"))fail(503,"short_menu_unavailable","Authenticated short-menu preview is disabled or unavailable. No operator dial-in is configured.");
 const accepted=!!await first("SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?",[cycle,user]);
 return {...ctx,accepted};
}
type Ctx=Awaited<ReturnType<typeof context>>;
function root(ctx:Ctx){
 const actions=[{choice:"1",label:"My balances"},{choice:"2",label:"My loan status"},{choice:"3",label:"My recent payments"}];
 if(ctx.accepted&&ctx.cycle.status==="open"){
  if(!ctx.former)actions.push({choice:"4",label:"Prepare shares"});
  actions.push({choice:"5",label:"Prepare repayment"});
  if(!ctx.former)actions.push({choice:"6",label:"Prepare loan request"});
 }
 actions.push(end);
 return menu(actions.map(a=>a.choice+". "+a.label).join("\n"),actions);
}
function response(session:Row,screen:CircleShortScreen,nextSequence:number):CircleShortResponse{return {sessionId:String(session.id),nextSequence,expiresAt:Number(session.expires_at),screen};}
export async function start(circleId:string,cycleId:string,userId:string,requestKey:string){
 const ctx=await context(circleId,cycleId,userId);
 const prior=await first("SELECT * FROM clarion_circle_short_sessions WHERE circle_id=? AND cycle_id=? AND user_id=? AND request_key=?",[circleId,cycleId,userId,requestKey]);
 if(prior){if(prior.closed===1||Number(prior.expires_at)<=now()||Number(prior.former)!==(ctx.former?1:0))fail(409,"menu_expired","This session expired or membership changed. Start a new session.");const last=await first("SELECT response_json FROM clarion_circle_short_steps WHERE session_id=? AND sequence=?",[prior.id,Number(prior.next_seq)-1]);return last?JSON.parse(String(last.response_json)) as CircleShortResponse:response(prior,root(ctx),1);}
 const id=newId("csm"),expiresAt=now()+await ttl();
 const access=ctx.former?retained(cycleId,userId):active(cycleId,userId);
 try{await atomic([...access,
 st("DELETE FROM clarion_circle_short_steps WHERE expires_at<?",now()),
 st("UPDATE clarion_circle_short_sessions SET closed=1 WHERE circle_id=? AND cycle_id=? AND user_id=? AND closed=0",circleId,cycleId,userId),
 st("INSERT INTO clarion_circle_short_sessions(id,circle_id,cycle_id,user_id,environment,request_key,former,node,expires_at) VALUES(?,?,?,?,'sandbox',?,?,'root',?)",id,circleId,cycleId,userId,requestKey,ctx.former?1:0,expiresAt)]);
 }catch(err){const winner=await first("SELECT * FROM clarion_circle_short_sessions WHERE circle_id=? AND cycle_id=? AND user_id=? AND request_key=? AND closed=0",[circleId,cycleId,userId,requestKey]);if(winner)return response(winner,root(ctx),Number(winner.next_seq));throw err;}
 return response({id,expires_at:expiresAt},root(ctx),1);
}
type Draft={kind:"shares"|"repayment"|"loan";amount:number;shares:number;loanId:string|null};
async function ownLoan(cycle:string,user:string){return first("SELECT id,amount,interest_amount,repaid,status,due_at FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status='disbursed' ORDER BY created_at DESC LIMIT 1",[cycle,user]);}
async function transition(ctx:Ctx,userId:string,node:string,choice:string):Promise<{node:string;screen:CircleShortScreen;draft?:Draft}>{
 const cycleId=String(ctx.cycle.id),canPrepare=ctx.accepted&&ctx.cycle.status==="open";
 const rootScreen=()=>({node:"root",screen:root(ctx)});
 const show=(text:string)=>({node:"result",screen:menu(text+"\n0 Back; 9 End",[...back,end])});
 if(choice==="0")return rootScreen();
 if(!["shares_amount","repay_amount","loan_amount"].includes(node)&&choice==="9")return {node:"closed",screen:terminal};
 if(node==="root"){
  if(choice==="1"){
   const h=await first("SELECT shares,paid FROM clarion_circle_holdings WHERE cycle_id=? AND user_id=?",[cycleId,userId]);
   const w=await first("SELECT wallet_balance_sandbox FROM users WHERE id=?",[userId]);
   // Cash is not a digital share or spendable wallet balance.
   return show("Confirmed shares: "+Number(h?.shares??0)+"\nPaid savings: "+money(h?.paid)+"\nYour Sandbox wallet: "+money(w?.wallet_balance_sandbox));
  }
  if(choice==="2"){
   const l=await ownLoan(cycleId,userId);
   if(l)return show("Active loan: "+money(l.amount)+"\nUnpaid: "+money(Number(l.amount)+Number(l.interest_amount)-Number(l.repaid))+"\nFinal due: "+String(l.due_at??"").slice(0,10));
   const requested=await first("SELECT COUNT(*) n FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status='requested'",[cycleId,userId]);
   return show(Number(requested?.n)>0?"Loan request awaiting independent decision.":"No unpaid disbursed loan.");
  }
  if(choice==="3"){
   const collections=await rows("SELECT kind,amount,status,created_at FROM clarion_circle_collections WHERE cycle_id=? AND user_id=? ORDER BY created_at DESC LIMIT 3",[cycleId,userId]);
   const fine=await hasTable("clarion_circle_fine_collections")?await rows("SELECT 'fine' kind,amount,status,created_at FROM clarion_circle_fine_collections WHERE cycle_id=? AND user_id=? ORDER BY created_at DESC LIMIT 3",[cycleId,userId]):[];
   const entries=[...collections,...fine].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,3);
   return show(entries.length?entries.map(r=>r.kind+" "+money(r.amount)+" "+r.status).join("\n"):"No personal payment records.");
  }
  if(choice==="4"&&canPrepare&&!ctx.former)return {node:"shares_amount",screen:menu("Enter whole shares. Each "+money(ctx.cycle.share_price)+". 0 Back.",back,true)};
  if(choice==="5"&&canPrepare){const l=await ownLoan(cycleId,userId);if(!l)return show("No unpaid loan.");return {node:"repay_amount",screen:menu("Enter repayment UGX, up to "+(Number(l.amount)+Number(l.interest_amount)-Number(l.repaid))+". 0 Back.",back,true)};}
  if(choice==="6"&&canPrepare&&!ctx.former){const h=await first("SELECT paid FROM clarion_circle_holdings WHERE cycle_id=? AND user_id=?",[cycleId,userId]);return {node:"loan_amount",screen:menu("Enter requested loan UGX. Savings-based limit "+money(Number(h?.paid??0)*Number(ctx.cycle.max_loan_multiple))+". 0 Back.",back,true)};}
 }
 if(["shares_amount","repay_amount","loan_amount"].includes(node)&&canPrepare){
  const n=Number(choice);
  if(!Number.isSafeInteger(n)||n<=0||n>1_000_000_000)return show("Enter a valid whole amount.");
  if(node==="shares_amount"&&!ctx.former){const amount=n*Number(ctx.cycle.share_price);if(!Number.isSafeInteger(amount)||amount>1_000_000_000)return show("Amount exceeds supported limit.");return {node:"prepared",screen:show("Review "+money(amount)+" for "+n+" shares in Peebee. No funds moved.").screen,draft:{kind:"shares",amount,shares:n,loanId:null}};}
  if(node==="repay_amount"){const l=await ownLoan(cycleId,userId);if(!l||n>Number(l.amount)+Number(l.interest_amount)-Number(l.repaid))return show("Amount exceeds current unpaid loan.");return {node:"prepared",screen:show("Review repayment "+money(n)+" in Peebee. No funds moved.").screen,draft:{kind:"repayment",amount:n,shares:0,loanId:String(l.id)}};}
  if(node==="loan_amount"&&!ctx.former){const h=await first("SELECT paid FROM clarion_circle_holdings WHERE cycle_id=? AND user_id=?",[cycleId,userId]);if(n>Number(h?.paid??0)*Number(ctx.cycle.max_loan_multiple))return show("Amount exceeds your savings-based limit.");if(await first("SELECT 1 FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status IN ('requested','disbursed')",[cycleId,userId]))return show("An active loan or request already exists.");return {node:"prepared",screen:show("Review loan request "+money(n)+" in Peebee. No application or funds sent.").screen,draft:{kind:"loan",amount:n,shares:0,loanId:null}};}
 }
 return rootScreen();
}
async function bound(circle:string,cycle:string,user:string,id:string,allowClosed=false){
 const ctx=await context(circle,cycle,user);
 const session=await first("SELECT * FROM clarion_circle_short_sessions WHERE id=? AND circle_id=? AND cycle_id=? AND user_id=? AND environment='sandbox'",[id,circle,cycle,user]);
 if(!session)return fail(404,"menu_session_missing","Session not found.");
 if(Number(session.expires_at)<=now()||(!allowClosed&&session.closed===1)||Number(session.former)!==(ctx.former?1:0))fail(409,"menu_expired","Session expired or membership changed. Start again.");
 return {ctx,session};
}
export async function step(circleId:string,cycleId:string,userId:string,sessionId:string,sequence:number,choice:string){
 const {ctx,session}=await bound(circleId,cycleId,userId,sessionId,true);
 const prior=await first("SELECT choice,response_json FROM clarion_circle_short_steps WHERE session_id=? AND sequence=?",[sessionId,sequence]);
 if(prior){if(prior.choice!==choice)fail(409,"menu_replay_conflict","That step was already answered.");return JSON.parse(String(prior.response_json)) as CircleShortResponse;}
 if(session.closed===1||sequence!==Number(session.next_seq))fail(409,"menu_sequence","Session closed or step out of order.");
 const next=await transition(ctx,userId,String(session.node),choice);
 const intentId=next.draft?newId("csi"):null;
 if(intentId){next.screen.intentId=intentId;next.screen.reviewUrl="/clarion/circles?circle="+encodeURIComponent(circleId)+"&finance="+encodeURIComponent(cycleId)+"&menuIntent="+encodeURIComponent(intentId);}
 const result=response(session,next.screen,sequence+1),access=ctx.former?retained(cycleId,userId):active(cycleId,userId);
 try{await atomic([...access,
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_short_menu_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END"),
 st("UPDATE clarion_circle_short_sessions SET node=?,next_seq=next_seq+1,closed=? WHERE id=? AND user_id=? AND closed=0 AND next_seq=? AND expires_at>?",next.node,next.screen.terminal?1:0,sessionId,userId,sequence,now()),requireChangedRow,
 ...(next.draft?[st(`INSERT INTO clarion_circle_short_intents(id,session_id,sequence,circle_id,cycle_id,user_id,environment,kind,amount,shares,loan_id,expires_at)
 SELECT ?,?,?,?,?,?,'sandbox',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_cycles cy JOIN clarion_circle_finance_acceptances a ON a.cycle_id=cy.id AND a.user_id=? WHERE cy.id=? AND cy.circle_id=? AND cy.environment='sandbox' AND cy.status='open')`,intentId,sessionId,sequence,circleId,cycleId,userId,next.draft.kind,next.draft.amount,next.draft.shares,next.draft.loanId,session.expires_at,userId,cycleId,circleId),requireChangedRow]:[]),
 st("INSERT INTO clarion_circle_short_steps(session_id,sequence,choice,response_json,expires_at) VALUES(?,?,?,?,?)",sessionId,sequence,choice,JSON.stringify(result),session.expires_at)]);
 }catch(err){const raced=await first("SELECT choice,response_json FROM clarion_circle_short_steps WHERE session_id=? AND sequence=?",[sessionId,sequence]);if(raced?.choice===choice)return JSON.parse(String(raced.response_json)) as CircleShortResponse;throw err;}
 return result;
}
export async function intent(circleId:string,cycleId:string,userId:string,id:string):Promise<CircleShortIntent>{
 const ctx=await context(circleId,cycleId,userId,false);
 const item=await first("SELECT * FROM clarion_circle_short_intents WHERE id=? AND circle_id=? AND cycle_id=? AND user_id=? AND environment='sandbox'",[id,circleId,cycleId,userId]);
 if(!item)return fail(404,"prepared_intent_missing","Prepared intent not found.");
 if(!ctx.accepted||ctx.cycle.status!=="open"||Number(item.expires_at)<=now()||(ctx.former&&item.kind!=="repayment"))fail(409,"prepared_intent_expired","Draft expired or eligibility changed. Prepare again.");
 return {id:String(item.id),kind:item.kind as CircleShortIntent["kind"],amount:Number(item.amount),shares:Number(item.shares),loanId:item.loan_id?String(item.loan_id):null,expiresAt:Number(item.expires_at),requestKey:"menu:"+String(item.id)};
}
export async function memberStatus(circleId:string,cycleId:string,userId:string){
 const ctx=await cycleFor(circleId,cycleId,userId,false,true);
 const sandbox=ctx.environment==="sandbox";
 return {shortMenuEnabled:sandbox&&await schemaReady()&&await getSetting("clarion_circle_short_menu_enabled")==="1",smsPreviewEnabled:sandbox&&await getSetting("clarion_circle_sms_preview_enabled")==="1",ussdTransportReady:false,smsDeliveryVerified:false};
}
export async function smsPreview(circleId:string,cycleId:string,userId:string,template:CircleSmsTemplate){
 const ctx=await cycleFor(circleId,cycleId,userId,false,true);
 if(ctx.environment!=="sandbox"||await getSetting("clarion_circle_sms_preview_enabled")!=="1")fail(503,"sms_preview_off","SMS template preview is disabled.");
 const messages:Record<CircleSmsTemplate,string>={payment_update:"Peebee: A private payment update is ready. Sign in to Peebee to review it.",loan_update:"Peebee: A private Circle update is ready. Sign in to Peebee to review it.",meeting_reminder:"Peebee: You have a private reminder. Sign in to check your schedule.",circle_action:"Peebee: A private action may need your attention. Sign in to review."};
 return {template,text:messages[template],sent:false,delivery:"preview_only" as const};
}
