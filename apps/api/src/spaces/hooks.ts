import {newId} from '../lib/ids.js'
import type {Values} from '@peebee/shared'
export function eventHook(booking:string,topic:string,data:unknown,due=Date.now()){
 return {sql:'INSERT INTO space_outbox(id,booking,topic,payload,due) VALUES(?,?,?,?,?)',args:[newId('so'),booking,topic,JSON.stringify(data),due]}
}
export function paymentHooks(id:string,invoice:Values,owner:string,bank:string,method:string){
 const sandbox=true
 return [eventHook(id,'escrow.held',{sandbox,method,providers:['Flutterwave','Pesapal 3.0','Yo! Payments'],invoice}),
 eventHook(id,'efris.invoice',{sandbox,invoice}),
 eventHook(id,'eft.pending',{sandbox,owner,bank,amount:+invoice.total-+invoice.deposit-+invoice.included_platform_fee,currency:invoice.currency}),
 ...(invoice.kit?[eventHook(id,'marketplace.kit',{kit:invoice.kit})]:[])]
}
