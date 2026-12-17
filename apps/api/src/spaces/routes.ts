import {Hono} from 'hono'
import {z} from 'zod'
import {commonFields,formats,privateFields,companyFields,reviewFields,type Values} from '@peebee/shared'
import {db,executeBatch} from '../db/client.js'
import {inPractice} from '../db/practice-context.js'
import {requireAuth,requireRole} from '../auth/middleware.js'
import {requirePermission} from '../admin/permissions.js'
import {migrationPending} from '../lib/guards.js'
import {getPlatformEnvironment as env} from '../lib/settings.js'
import {newId} from '../lib/ids.js'
import {active,getSpacesConfig} from './config.js'
import {valid,values,safePublic} from './validation.js'
import {bookingRoutes} from './bookings.js'
import {mediaRoutes} from './media.js'

export const spacesRoutes=new Hono()
const app=spacesRoutes
app.use('*',async(c,next)=>{
 c.header('Cache-Control','private, no-store')
 if(inPractice()||!(await getSpacesConfig()).enabled)return c.json({error:'closed',message:'Spaces is currently unavailable.'},503)
 return await migrationPending(c,'0201_spaces.sql','spaces','space_reviews','space_bookings','space_events','space_outbox','space_media')??next()
})
app.route('/bookings',bookingRoutes)
app.route('/media',mediaRoutes)
const admin=[requireAuth,requireRole('admin'),requirePermission('settings.manage')] as const
async function list(mode:'mine'|'admin'|'public',arg=''){
 const filter=mode==='mine'?'owner_id=?':mode==='public'?'cluster=? AND '+active:'1'
 const rows=(await db.execute({sql:"SELECT id,cluster,status,revision,public_json"+(mode==='public'?'':',private_json')+" FROM spaces WHERE environment=? AND "+filter+" ORDER BY rowid DESC",args:mode==='admin'?[await env()]:[await env(),arg]})).rows
 return Promise.all(rows.map(async r=>({id:r.id,cluster:r.cluster,status:r.status,revision:r.revision,data:JSON.parse(String(r.public_json)),
 ...(r.private_json?{privateData:JSON.parse(String(r.private_json))}:{}),
 ...(mode==='admin'?{history:(await db.execute({sql:'SELECT reviewer,decision,evidence,recorded_at FROM space_reviews WHERE space_id=? ORDER BY rowid DESC',args:[r.id]})).rows}:{} )
 })))
}
app.get('/',async c=>c.json(await list('public',c.req.query('cluster'))))
app.use('*',requireAuth)
app.get('/mine',async c=>c.json(await list('mine',c.get('user').sub)))
app.get('/admin',...admin,async c=>c.json(await list('admin')))
const submission=z.object({cluster:z.enum(['homes','offices','storage','stay']),data:values,privateData:values,id:z.string().optional(),revision:z.number().int().optional()})
app.post('/',async c=>{
 const body=submission.safeParse(await c.req.json().catch(()=>null))
 if(!body.success)return c.json({error:'invalid'},400)
 const {cluster,data,privateData:p,id:previous,revision}=body.data
 const owner=c.get('user').sub,environment=await env()
 if(!valid({...commonFields,...formats[cluster]},data)||!safePublic(data)||!valid({...privateFields,...(p.owner_type==='company'?companyFields:{})},p)||Math.abs(+p.exact_lat)>90||Math.abs(+p.exact_lng)>180||p.manager_id===owner||+data.move_out_cleaning>+data.deposit)
 return c.json({error:'invalid',message:'Check the fields, photos, deposit and GPS pin. Remove contact details from public text.'},400)
 const id=cluster==='stay'?data.stay_id:previous??newId('sp')
 if(cluster==='stay'&&(!(await db.execute({sql:'SELECT 1 FROM stay_listings WHERE owner_id=? AND environment=? AND id=?',args:[owner,environment,id]})).rows.length||previous&&previous!==id))return c.json({error:'stay_missing'},400)
 for(const line of data.photos.split('\n')){
 if(!(await db.execute({sql:'SELECT 1 FROM space_media WHERE id=? AND owner=? AND environment=? AND booking IS NULL',args:[line.split(':')[1],owner,environment]})).rows.length)return c.json({error:'photo_missing'},400)
 }
 const params=[JSON.stringify(data),JSON.stringify(p),id,environment,owner,cluster]
 const result=await db.execute(previous?{sql:"UPDATE spaces SET public_json=?,private_json=?,authorized_manager_id=NULL,status='pending_docs',revision=revision+1 WHERE id=? AND environment=? AND owner_id=? AND cluster=? AND blacklisted=0 AND revision=?",args:[...params,revision??-1]}:
 {sql:"INSERT OR IGNORE INTO spaces(public_json,private_json,id,environment,owner_id,cluster,status) SELECT ?,?,?,?,?,?,'pending_docs' WHERE NOT EXISTS(SELECT 1 FROM spaces WHERE owner_id=? AND environment=? AND blacklisted=1)",args:[...params,owner,environment]})
 return result.rowsAffected?c.json({id}):c.json({error:'conflict'},409)
})
app.post('/admin/:id',...admin,async c=>{
 const input=z.object({decision:z.enum(['review','approve','flag','reject','blacklist']),revision:z.number().int(),evidence:values}).safeParse(await c.req.json().catch(()=>null))
 if(!input.success)return c.json({error:'invalid'},400)
 const id=c.req.param('id')!,reviewer=c.get('user').sub
 const r=(await db.execute({sql:'SELECT * FROM spaces WHERE id=? AND environment=? AND revision=? AND blacklisted=0',args:[id,await env(),input.data.revision]})).rows[0]
 if(!r||reviewer===r.owner_id)return c.json({error:'conflict'},409)
 const p:Values=JSON.parse(String(r.private_json))
 let {decision,evidence:e,revision}=input.data
 if(decision==='review'&&!['pending_docs','suspended_flagged','verified_active'].includes(String(r.status)))return c.json({error:'state'},409)
 if(decision==='approve'){
 if(r.status!=='verification_in_progress'||!valid(reviewFields,e))return c.json({error:'incomplete'},400)
 if(e.off_platform_collection==='yes')decision='blacklist'
 else if(e.ownership!=='yes'||e.authorized!=='yes')decision='reject'
 else if(e.available_and_price!=='yes'||e.payout_match!=='yes'||e.physical_site_verification_status!=='passed'||e[p.owner_type==='company'?'ursb_company_check_status':'nira_id_check_status']!=='passed'||p.title_reference&&(e.mlhud_ugnlis_title_check!=='passed'||e.proprietor_match!=='passed')||r.cluster==='stay'&&e.utb_licence_status!=='passed'||Object.values(e).includes('failed'))decision='flag'
 }
 const status=decision==='approve'?'verified_active':decision==='review'?'verification_in_progress':'suspended_flagged'
 const months=(await getSpacesConfig()).reviewMonths
 const changed=await executeBatch([{sql:"UPDATE spaces SET status=?,revision=revision+1,blacklisted=?,authorized_manager_id=?,expires=unixepoch('now',?) WHERE id=? AND revision=?",args:[status,Number(decision==='blacklist'),decision==='approve'&&p.manager_id?p.manager_id:null,'+'+months+' months',id,revision]},
 {sql:'INSERT INTO space_reviews(id,space_id,reviewer,decision,evidence) SELECT ?,?,?,?,? WHERE changes()=1',args:[newId('rev'),id,reviewer,decision,JSON.stringify(e)]}])
 return changed[0]?c.json({status}):c.json({error:'stale'},409)
})
