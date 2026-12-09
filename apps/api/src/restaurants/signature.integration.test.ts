import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClient,type InArgs} from '@libsql/client/node';
import {Hono} from 'hono';
import {signToken} from '../auth/jwt.js';
import {setD1Binding,type D1Database} from '../db/client.js';
import {splitSqlStatements} from '../db/split-sql.js';
import {resetSchemaCache} from '../lib/schema.js';
import {setPlatformEnvironment,setServiceSwitches} from '../lib/settings.js';
import {setR2Binding,type R2Bucket} from '../storage/r2.js';
import {backgroundRoutes} from './backgrounds.js';
import {signatureRoutes,rankSignatureDishes,type SignatureDish} from './signature.js';
import {menuRoutes} from './menu.js';
import {customerRestaurantRoutes} from './customer.js';

async function setup(){
  resetSchemaCache();
  const client=createClient({url:'file::memory:'});
  const migrations=join(process.cwd(),'src/db/migrations');
  for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())
    for(const sql of splitSqlStatements(readFileSync(join(migrations,file),'utf8'))) await client.execute(sql);
  const state=new WeakMap<object,{sql:string;args:InArgs}>();
  const prepare=(sql:string)=>{const data={sql,args:[] as InArgs};const st={bind(...a:unknown[]){data.args=a as InArgs;return st;},async all(){const r=await client.execute(data);return {results:r.rows,success:true,meta:{changes:r.rowsAffected}};}};state.set(st,data);return st;};
  setD1Binding({prepare,async batch(sts:Parameters<D1Database['batch']>[0]){const rs=await client.batch(sts.map(s=>state.get(s)!),'write');return rs.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected}}));}} as unknown as D1Database);
  return client;
}

test('rankSignatureDishes ranks by orders, then open, then venue order, and caps each venue at three',()=>{
  const mk=(id:string,venue:string,orders:number,rank:number,open=1)=>({restaurant:{id:venue,is_open:open},item:{id,name:id},orderCount:orders,signatureRank:rank,hasRequiredOptions:false}) as SignatureDish;
  const out=rankSignatureDishes([mk('a1','a',0,2),mk('a2','a',0,1),mk('b1','b',9,1),mk('a3','a',1,3),mk('a4','a',0,4),mk('c1','c',0,1,0)],10);
  assert.deepEqual(out.map(d=>d.item.id),['b1','a3','a2','a1','c1']);
  assert.equal(rankSignatureDishes([mk('a1','a',0,1),mk('b1','b',0,1)],1).length,1);
});

test('Signature dishes: owner list (add, reorder, remove), public menu exposure and the venue-type endpoint',async()=>{
  process.env.JWT_SECRET='signature-tests-only';
  const client=await setup();
  try{
    await setPlatformEnvironment('live');await setServiceSwitches({food:true});
    await client.execute("INSERT INTO users(id,name,password_hash,role,email) VALUES('owner','O','h','customer','o@x.test'),('owner2','O2','h','customer','o2@x.test'),('buyer','B','h','customer','b@x.test'),('sandowner','S','h','customer','s@x.test')");
    await client.execute(`INSERT INTO restaurants(id,owner_id,name,status,is_open,environment,business_type,phone) VALUES
      ('lake','owner','Lake','active',1,'live','restaurant','0700000000'),('home','owner2','Home','active',1,'live','kitchen',NULL),('sand','sandowner','Sand','active',1,'sandbox','restaurant',NULL)`);
    await client.execute(`INSERT INTO menu_items(id,restaurant_id,name,price,available,is_featured) VALUES
      ('pilau','lake','Chicken pilau',18000,1,0),('samosa','lake','Beef samosas',7000,1,0),('tilapia','lake','Tilapia',28000,1,1),('gone','lake','Sold out',1000,0,0),
      ('stew','home','Stew',15000,1,0),('sandx','sand','Sand dish',1,1,0)`);
    await client.execute("INSERT INTO menu_item_options(id,menu_item_id,name,required,multi_select) VALUES('size','pilau','Size',1,0)");
    await client.execute("INSERT INTO menu_item_option_choices(id,option_id,name,price_delta) VALUES('reg','size','Regular',0),('lg','size','Large',5000)");
    const owner=await signToken({sub:'owner',role:'customer'}),owner2=await signToken({sub:'owner2',role:'customer'}),buyer=await signToken({sub:'buyer',role:'customer'});
    const app=new Hono().route('/v1',signatureRoutes).route('/v1',menuRoutes).route('/v1',customerRestaurantRoutes);
    const put=(itemIds:unknown,t=owner)=>app.request('/v1/restaurants/me/menu/signature',{method:'PUT',headers:{Authorization:`Bearer ${t}`,'Content-Type':'application/json'},body:JSON.stringify({itemIds})});
    const ranks=async()=>Object.fromEntries((await client.execute("SELECT id,signature_rank FROM menu_items WHERE restaurant_id='lake' ORDER BY id")).rows.map(r=>[r.id,r.signature_rank]));
    const list=async(type='restaurant',t=buyer)=>{const r=await app.request(`/v1/food/signature-dishes?type=${type}`,{headers:{Authorization:`Bearer ${t}`}});return {status:r.status,body:await r.json() as {dishes:SignatureDish[];paused?:boolean;error?:string}};};

    assert.equal((await app.request('/v1/restaurants/me/menu/signature',{method:'PUT'})).status,401);
    assert.equal((await put(['pilau'],buyer)).status,404,'not a food business');
    assert.equal((await put(['stew'])).status,400,'another venue\u2019s dish');
    assert.equal((await put(['pilau','pilau'])).status,400);
    assert.equal((await put(Array.from({length:13},(_,i)=>`x${i}`))).status,400);
    assert.equal((await put(['samosa','pilau'])).status,200);
    assert.deepEqual(await ranks(),{gone:null,pilau:2,samosa:1,tilapia:null});
    assert.equal((await put(['pilau','samosa'])).status,200,'reorder');
    assert.deepEqual(await ranks(),{gone:null,pilau:1,samosa:2,tilapia:null});
    assert.equal((await put(['pilau'])).status,200,'remove');
    assert.deepEqual(await ranks(),{gone:null,pilau:1,samosa:null,tilapia:null});
    assert.equal((await put(['pilau','samosa','gone'])).status,200);

    const own=await (await app.request('/v1/restaurants/me/menu',{headers:{Authorization:`Bearer ${owner}`}})).json() as {uncategorizedItems:{id:string;signature_rank:number|null}[]};
    assert.equal(own.uncategorizedItems.find(i=>i.id==='gone')?.signature_rank,3,'owner sees sold-out signature dishes');
    const pub=await (await app.request('/v1/restaurants/lake/menu',{headers:{Authorization:`Bearer ${buyer}`}})).json() as {uncategorizedItems:{id:string;signature_rank:number|null}[]};
    assert.equal(pub.uncategorizedItems.find(i=>i.id==='samosa')?.signature_rank,2,'public menu carries the rank');

    // Popularity: samosas have two live orders, one cancelled order does not count.
    await client.execute("INSERT INTO lists(id,customer_id,title) VALUES('l1','buyer','a'),('l2','buyer','b'),('l3','buyer','c')");
    await client.execute("INSERT INTO list_items(id,list_id,name,source_menu_item_id) VALUES('i1','l1','Samosa','samosa'),('i2','l2','Samosa','samosa'),('i3','l3','Pilau','pilau')");
    await client.execute("INSERT INTO orders(id,list_id,customer_id,restaurant_id,stage,environment) VALUES('o1','l1','buyer','lake','Settle','live'),('o2','l2','buyer','lake','Create','live'),('o3','l3','buyer','lake','Cancelled','live')");
    const restaurants=await list();
    assert.equal(restaurants.status,200);
    assert.deepEqual(restaurants.body.dishes.map(d=>d.item.id),['samosa','pilau'],'sold-out hidden, most ordered first');
    const [samosa,pilau]=restaurants.body.dishes;
    assert.equal(samosa.orderCount,2);assert.equal(samosa.hasRequiredOptions,false);assert.equal(samosa.restaurant.name,'Lake');
    assert.equal(samosa.restaurant.phone,undefined,'no phone numbers');assert.equal(samosa.restaurant.owner_id,undefined);
    assert.equal(pilau.hasRequiredOptions,true);assert.equal((pilau.item.options as {choices:unknown[]}[])[0].choices.length,2);
    assert.deepEqual((await list('kitchen')).body.dishes,[],'kitchen has no signature dishes yet');
    assert.equal((await put(['stew'],owner2)).status,200);
    assert.deepEqual((await list('kitchen')).body.dishes.map(d=>d.item.id),['stew']);
    assert.equal((await list('bakery')).body.dishes.length,0);
    assert.equal((await list('nope')).status,400);
    await client.execute("UPDATE restaurants SET status='suspended' WHERE id='lake'");
    assert.equal((await list()).body.dishes.length,0,'inactive venues drop out');
    await client.execute("UPDATE restaurants SET status='active' WHERE id='lake'");
    await setServiceSwitches({food:false});
    assert.equal((await list()).body.paused,true);
    await setServiceSwitches({food:true});

    // Sandbox: demo venues contribute their signature dishes.
    await setPlatformEnvironment('sandbox');
    const sandbox=await list();
    assert.ok(sandbox.body.dishes.some(d=>d.item.id==='demo-food-lakeview-item-1'),'demo signature dish');
    assert.ok(sandbox.body.dishes.every(d=>d.restaurant.business_type==='restaurant'||d.restaurant.business_type==null));
    assert.ok(!sandbox.body.dishes.some(d=>d.restaurant.id==='lake'),'live venues stay out of the sandbox');
  } finally {setD1Binding(undefined);client.close();}
});

test('Signature dishes fall back to featured dishes before migration 0192',async()=>{
  process.env.JWT_SECRET='signature-tests-only';
  const client=await setup();
  try{
    await client.execute('DROP INDEX idx_menu_items_signature');
    await client.execute('ALTER TABLE menu_items DROP COLUMN signature_rank');
    resetSchemaCache();
    await setPlatformEnvironment('live');await setServiceSwitches({food:true});
    await client.execute("INSERT INTO users(id,name,password_hash,role,email) VALUES('owner','O','h','customer','o@x.test')");
    await client.execute("INSERT INTO restaurants(id,owner_id,name,status,is_open,environment,business_type) VALUES('lake','owner','Lake','active',1,'live','restaurant')");
    await client.execute("INSERT INTO menu_items(id,restaurant_id,name,price,available,is_featured) VALUES('a','lake','A',1,1,1),('b','lake','B',1,1,0)");
    const owner=await signToken({sub:'owner',role:'customer'});
    const app=new Hono().route('/v1',signatureRoutes);
    const r=await app.request('/v1/food/signature-dishes?type=restaurant',{headers:{Authorization:`Bearer ${owner}`}});
    assert.deepEqual((await r.json() as {dishes:SignatureDish[]}).dishes.map(d=>d.item.id),['a']);
    const p=await app.request('/v1/restaurants/me/menu/signature',{method:'PUT',headers:{Authorization:`Bearer ${owner}`,'Content-Type':'application/json'},body:JSON.stringify({itemIds:['a']})});
    assert.equal(p.status,503);
  } finally {setD1Binding(undefined);client.close();}
});

test('Venue backgrounds: owner upload and removal per variant, visibility like the cover',async()=>{
  process.env.JWT_SECRET='signature-tests-only';
  const client=await setup();
  try{
    await setPlatformEnvironment('live');
    await client.execute("INSERT INTO users(id,name,password_hash,role,admin_role,email) VALUES('owner','O','h','customer',NULL,'o@x.test'),('other','X','h','customer',NULL,'x@x.test'),('admin','A','h','admin','super_admin','a@x.test')");
    await client.execute("INSERT INTO restaurants(id,owner_id,name,status,environment) VALUES('food','owner','Kitchen','pending_approval','live')");
    const owner=await signToken({sub:'owner',role:'customer'}),other=await signToken({sub:'other',role:'customer'}),admin=await signToken({sub:'admin',role:'admin'});
    const objects=new Map<string,ArrayBuffer>();
    setR2Binding({put:async(key:string,value:ArrayBuffer)=>{objects.set(key,value);},get:async(key:string)=>{const data=objects.get(key);return data?{body:new Blob([data]).stream(),httpMetadata:{contentType:'image/webp'}}:null;},delete:async()=>{}} as unknown as R2Bucket);
    const app=new Hono().route('/v1',backgroundRoutes);
    const upload=(variant:string,token=owner,type='image/webp',contents='day-bytes')=>{const form=new FormData();form.append('file',new File([contents],'bg.webp',{type}));return app.request(`/v1/restaurants/me/background?variant=${variant}`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});};
    const get=(variant:string,token=other)=>app.request(`/v1/restaurants/food/background?variant=${variant}`,{headers:{Authorization:`Bearer ${token}`}});
    assert.equal((await upload('light',other)).status,404);
    assert.equal((await upload('sepia')).status,400);
    assert.equal((await upload('light',owner,'text/plain')).status,400);
    assert.equal(objects.size,0);
    const day=await upload('light');assert.equal(day.status,200);
    const night=await upload('dark',owner,'image/webp','night-bytes');assert.equal(night.status,200);
    const row=(await client.execute("SELECT background_key,background_dark_key,cover_key FROM restaurants WHERE id='food'")).rows[0];
    assert.ok(String(row.background_key).startsWith('restaurants/food/backgrounds/'));assert.ok(String(row.background_dark_key).startsWith('restaurants/food/backgrounds/'));assert.equal(row.cover_key,null);
    assert.equal((await get('light')).status,403,'pending venue is private');
    assert.equal((await get('light',owner)).status,200);assert.equal((await get('dark',admin)).status,200);
    await client.execute("UPDATE restaurants SET status='active' WHERE id='food'");
    assert.equal(await (await get('light')).text(),'day-bytes');
    assert.equal(await (await get('dark')).text(),'night-bytes');
    assert.equal((await app.request('/v1/restaurants/me/background?variant=dark',{method:'DELETE',headers:{Authorization:`Bearer ${owner}`}})).status,200);
    assert.equal((await get('dark')).status,404);
    assert.equal((await get('light')).status,200,'removing the evening photo keeps the daytime one');
    await client.execute("UPDATE restaurants SET environment='sandbox' WHERE id='food'");
    assert.equal((await get('light')).status,403);
  } finally {setD1Binding(undefined);setR2Binding(undefined);client.close();}
});
