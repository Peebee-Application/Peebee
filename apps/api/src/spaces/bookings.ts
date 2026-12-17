import {Hono} from 'hono'
import {z} from 'zod'
import {type Values,type Cluster,goods,kits,methods} from '@peebee/shared'
import {db,executeBatch,requireChangedRow} from '../db/client.js'
import {requireAuth} from '../auth/middleware.js'
import {getPlatformEnvironment as env} from '../lib/settings.js'
import {newId} from '../lib/ids.js'
import {active,getSpacesConfig} from './config.js'
import {values,contact,valid} from './validation.js'
import {notifyUser} from '../lib/webpush.js'
import {eventHook,paymentHooks} from './hooks.js'
export const bookingRoutes=new Hono()
const app=bookingRoutes
app.use('*',requireAuth)
const query="SELECT b.*,s.owner_id,s.authorized_manager_id,s.cluster,s.public_json,s.private_json,s.revision FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE s.environment=? AND (? IN (b.customer,s.owner_id) OR (?=s.authorized_manager_id AND s.status='verified_active' AND s.expires>unixepoch() AND b.status='confirmed'))"
app.get('/',async c=>{
 const user=c.get('user').sub
 const rows=(await db.execute({sql:query+' ORDER BY b.rowid DESC',args:[await env(),user,user]})).rows
 const results=[]
 for(const r of rows){
 const {id,starts,ends,status,cluster}=r
 const role=user===r.customer?'customer':user===r.owner_id?'owner':'manager'
 const p:Values=JSON.parse(String(r.private_json)),d:Values=JSON.parse(String(r.detail))
 const {exact_lat,exact_lng,plot_unit,access_notes}=p
 const events=(await db.execute({sql:'SELECT * FROM space_events WHERE booking=? ORDER BY rowid',args:[id]})).rows
 results.push({id,starts,ends,status,cluster,role,title:d.title,
 detail:role==='manager'?{category:d.category,quantity:d.quantity,kind:d.kind}:d,
 access:status==='confirmed'&&Date.now()<Number(ends)?{exact_lat,exact_lng,plot_unit,access_notes}:undefined,
 events:events.filter(e=>role!=='manager'||['intake','release','maintenance'].includes(String(e.kind))).map(e=>({id:e.id,kind:e.kind,mine:e.actor===user,payload:JSON.parse(String(e.payload)),recorded_at:e.recorded_at,confirmed_at:e.confirmed_at}))})
 }
 return c.json(results)
})
const request=z.object({space:z.string(),kind:z.enum(['viewing','booking']),start:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),units:z.coerce.number().int().positive(),quantity:z.coerce.number().int().positive().default(1),category:z.enum(goods).optional(),permitted:z.literal('yes').optional(),kit:z.enum(kits).optional(),company:z.string().max(120).optional(),tin:z.string().max(30).optional(),projector:z.literal('yes').optional(),refreshments:z.literal('yes').optional(),extra:z.coerce.number().int().nonnegative().default(0)})
export function addMonths(start:number,n:number){
 const date=new Date(start+10800000),day=date.getUTCDate()
 date.setUTCMonth(date.getUTCMonth()+n,1)
 const last=new Date(date)
 last.setUTCMonth(last.getUTCMonth()+1,0)
 date.setUTCDate(Math.min(day,last.getUTCDate()))
 return date.getTime()-10800000
}
app.post('/',async c=>{
 const input=request.safeParse(await c.req.json().catch(()=>null))
 if(!input.success)return c.json({error:'invalid_request'},400)
 const x=input.data,user=c.get('user').sub,config=await getSpacesConfig()
 const r=(await db.execute({sql:'SELECT * FROM spaces WHERE id=? AND environment=? AND '+active,args:[x.space,await env()]})).rows[0]
 if(!r||r.owner_id===user||r.authorized_manager_id===user||r.cluster==='stay')return c.notFound()
 const d:Values=JSON.parse(String(r.public_json))
 const home=r.cluster==='homes',office=r.cluster==='offices',storage=r.cluster==='storage',view=x.kind==='viewing'
 const start=Date.parse(x.start+':00+03:00')
 if(!Number.isFinite(start)||start<=Date.now()||new Date(start+10800000).toISOString().slice(0,16)!==x.start||view&&!home||home&&!view&&x.units<+d.minimum_months||storage&&(!x.category||!x.permitted||x.quantity>+d.capacity)||x.kit&&(!home||view||d.furnishing==='furnished')||office&&!!x.company!==!!x.tin||x.company&&contact(x.company))
 return c.json({error:'terms',message:'Check the start, minimum term, company details and permitted goods.'},400)
 const unit=home?'month':d.unit,quantity=storage?x.quantity:1
 const hours=unit==='hour'?1:unit==='half_day'?config.halfDayHours:office?config.dayHours:unit==='week'?168:24
 const extra=office?x.extra:0
 const end=view?start+config.viewingMinutes*60000:(unit==='month'?addMonths(start,x.units):start+x.units*hours*3600000)+extra*3600000
 const base=view?0:+d.rate*quantity*(home?1:x.units),deposit=home&&!view?+d.deposit:0
 const projector=office&&x.projector?+d.projector:0,refreshments=office&&x.refreshments?+d.refreshments:0,extraHours=office?extra*+d.extra_hour:0
 const subtotal=base+projector+refreshments+extraHours,fee=Math.round(subtotal*config.feeBps/10000),total=subtotal+deposit
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(end)||end<=start)return c.json({error:'range'},400)
 const id=newId('sb')
 const detail={title:d.title,kind:x.kind,revision:String(r.revision),currency:d.pricing_currency,unit:view?'viewing':unit,units:String(view?1:x.units),quantity:String(quantity),base:String(base),deposit:String(deposit),projector:String(projector),refreshments:String(refreshments),extra_hours:String(extraHours),included_platform_fee:String(fee),total:String(total),category:storage?x.category:undefined,kit:x.kit,company:office?x.company:undefined,tin:office?x.tin:undefined,efris:d.is_efris_ready,sandbox:await env()==='sandbox'&&config.sandboxPayment?'yes':'no'}
 const result=await db.execute({sql:"INSERT INTO space_bookings(id,space_id,customer,starts,ends,detail) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM space_bookings WHERE space_id=? AND status='confirmed' AND starts<? AND ends>?)",args:[id,x.space,user,start,end,JSON.stringify(detail),x.space,end,start]})
 if(!result.rowsAffected)return c.json({error:'occupied',message:'Choose another time.'},409)
 await alertUser(String(r.owner_id),String(r.cluster),id)
 return c.json({id})
})
async function alertUser(user:string,cluster:string,id:string){
 await notifyUser(user,{title:'Spaces',body:'Open Pbee for a booking update.',url:'/spaces/'+cluster,tag:id}).catch(()=>{})
}
const action=z.object({kind:z.enum(['chat','maintenance','report','intake','release','confirm','accept','cancel','pay','runner','support','extension']),payload:values})
app.post('/:id',async c=>{
 const input=action.safeParse(await c.req.json().catch(()=>null))
 if(!input.success)return c.json({error:'invalid'},400)
 const id=c.req.param('id')!,user=c.get('user').sub,environment=await env()
 const r=(await db.execute({sql:query+' AND b.id=?',args:[environment,user,user,id]})).rows[0]
 if(!r||r.status==='cancelled')return c.notFound()
 const {kind,payload:p}=input.data
 const owner=user===r.owner_id,customer=user===r.customer,manager=!owner&&!customer,paid=r.status==='confirmed'
 const d:Values=JSON.parse(String(r.detail))
 const bad=()=>c.json({error:'unavailable',message:'Check permissions, booking status and details. Keep contact and payment inside Pbee.'},409)
 const event={sql:'INSERT INTO space_events(id,booking,actor,kind,payload) VALUES(?,?,?,?,?)',args:[newId('se'),id,user,kind,JSON.stringify(p)]}
 if(kind==='accept'||kind==='cancel'){
 if(manager||paid||kind==='accept'&&(!owner||r.status!=='requested'))return bad()
 if(!(await db.execute({sql:'UPDATE space_bookings SET status=? WHERE id=? AND status=?',args:[kind==='accept'?'accepted':'cancelled',id,r.status]})).rowsAffected)return bad()
 }else if(kind==='pay'){
 const config=await getSpacesConfig()
 if(!customer||environment!=='sandbox'||!config.sandboxPayment||r.status!=='accepted'||!valid({method:methods},p)||Number(r.starts)<=Date.now())return bad()
 try{
 await executeBatch([{sql:"UPDATE space_bookings SET status='confirmed',paid_at=unixepoch() WHERE id=? AND status='accepted' AND EXISTS(SELECT 1 FROM spaces WHERE id=? AND revision=? AND "+active+")",args:[id,r.space_id,+d.revision]},requireChangedRow,
 {...event,args:[event.args[0],id,user,'payment',JSON.stringify(p)]},
 ...paymentHooks(id,d,String(r.owner_id),JSON.parse(String(r.private_json)).bank_account,p.method)])
 }catch{return bad()}
 }else if(kind==='confirm'){
 if(!paid||!valid({event:'text'},p))return bad()
 const update=await db.execute({sql:"UPDATE space_events SET confirmed_by=?,confirmed_at=CURRENT_TIMESTAMP WHERE booking=? AND id=? AND kind IN ('intake','release') AND confirmed_by IS NULL AND (actor=?)<>?",args:[user,id,p.event,r.customer,Number(customer)]})
 if(!update.rowsAffected)return bad()
 }else if(kind==='intake'||kind==='release'){
 const storage=r.cluster==='storage'
 if(!paid||r.cluster==='offices'||!valid(storage?{count:'positive',condition:'text',temperature:'text',photo:'text'}:{inventory:'text',yaka:'number',water:'number',photo:'text'},p))return bad()
 if(!(await db.execute({sql:'SELECT 1 FROM space_media WHERE booking=? AND id=? AND owner=?',args:[id,p.photo,user]})).rows.length)return bad()
 if(storage)p.category=d.category
 if(kind==='release'&&!(await db.execute({sql:"SELECT 1 FROM space_events WHERE booking=? AND kind='intake' AND confirmed_by IS NOT NULL",args:[id]})).rows.length)return bad()
 if(!(await db.execute({...event,sql:event.sql.replace('INSERT','INSERT OR IGNORE'),args:[...event.args.slice(0,4),JSON.stringify(p)]})).rowsAffected)return bad()
 }else if(kind==='runner'){
 if(!customer||!paid||r.cluster!=='storage'||Object.keys(p).length)return bad()
 await executeBatch([event,eventHook(id,'work.vetted_pickup',{space:r.space_id})])
 }else{
 if(manager||!valid({message:'textarea'},p)||contact(p.message)||['extension','maintenance'].includes(kind)&&!paid||kind==='report'&&!customer)return bad()
 await executeBatch([event,...(kind==='report'?[{sql:"UPDATE spaces SET status='suspended_flagged',authorized_manager_id=NULL,revision=revision+1 WHERE id=?",args:[r.space_id]}]:[]),...(['support','report','extension'].includes(kind)?[eventHook(id,kind,{event:event.args[0]})]:[])])
 }
 await alertUser(String(customer?r.owner_id:r.customer),String(r.cluster),id)
 return c.json({ok:true})
})
