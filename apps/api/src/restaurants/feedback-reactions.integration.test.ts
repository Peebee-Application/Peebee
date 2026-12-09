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
import {customerRestaurantRoutes} from './customer.js';
import {foodFeedbackRoutes} from './feedback.js';

type Feedback={likeCount:number;recommendCount:number;myReactions:{like:boolean;recommend:boolean};canReview:boolean;eligibleOrderId:string|null;reviews:Array<{recommended:boolean}>};

test('Dish likes and recommends are open to customers, counted once each, and stay in step with order-gated reviews',async()=>{
  process.env.JWT_SECRET='food-reactions-tests-only';resetSchemaCache();
  const client=createClient({url:'file::memory:'});
  const migrations=join(process.cwd(),'src/db/migrations');
  for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())
    for(const sql of splitSqlStatements(readFileSync(join(migrations,file),'utf8')))await client.execute(sql);
  const state=new WeakMap<object,{sql:string;args:InArgs}>();
  const prepare=(sql:string)=>{const data={sql,args:[] as InArgs};const statement={bind(...args:unknown[]){data.args=args as InArgs;return statement;},async all(){const result=await client.execute(data);return {results:result.rows,success:true,meta:{changes:result.rowsAffected}};}};state.set(statement,data);return statement;};
  setD1Binding({prepare,async batch(statements:Parameters<D1Database['batch']>[0]){const results=await client.batch(statements.map(s=>{const r=state.get(s);assert.ok(r);return r;}),'write');return results.map(result=>({results:result.rows,success:true,meta:{changes:result.rowsAffected}}));}} as unknown as D1Database);
  try{
    await setPlatformEnvironment('live');await setServiceSwitches({food:true});
    await client.execute("INSERT INTO users(id,name,password_hash,role,email) VALUES('owner','Owner','h','customer','owner@example.test'),('buyer','Amina Nakitto','h','customer','buyer@example.test'),('fan','Brian Okello','h','customer','fan@example.test'),('rider','Rider','h','rider','rider@example.test')");
    await client.execute("INSERT INTO restaurants(id,owner_id,name,status,is_open,environment,lat,lng) VALUES('food','owner','Kitchen','active',1,'live',0.3,32.5)");
    await client.execute("INSERT INTO menu_items(id,restaurant_id,name,price) VALUES('dish','food','Chicken pilau',18000),('gone','food','Old dish',5000)");
    await client.execute("UPDATE menu_items SET available=0 WHERE id='gone'");
    const buyer=await signToken({sub:'buyer',role:'customer'}),fan=await signToken({sub:'fan',role:'customer'}),rider=await signToken({sub:'rider',role:'rider'});
    const app=new Hono().route('/v1',customerRestaurantRoutes).route('/v1',foodFeedbackRoutes);
    const call=(path:string,token=buyer,method='GET',body?:unknown)=>app.request('/v1'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const feedback=async(token=buyer)=>await (await call('/restaurants/food/items/dish/reviews',token)).json() as Feedback;

    // Nobody has reacted or ordered yet.
    let fb=await feedback();
    assert.deepEqual([fb.likeCount,fb.recommendCount,fb.myReactions,fb.canReview],[0,0,{like:false,recommend:false},false]);

    // Anyone signed in as a customer can like or recommend, without an order; repeats are idempotent.
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',fan,'PUT')).status,200);
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',fan,'PUT')).status,200);
    const recommended=await call('/restaurants/food/items/dish/reactions/recommend',fan,'PUT');assert.equal(recommended.status,200);
    const body=await recommended.json() as {likeCount:number;recommendCount:number;myReactions:{like:boolean;recommend:boolean}};
    assert.deepEqual([body.likeCount,body.recommendCount,body.myReactions],[1,1,{like:true,recommend:true}]);
    fb=await feedback(fan);assert.deepEqual([fb.likeCount,fb.recommendCount,fb.myReactions.like,fb.canReview],[1,1,true,false]);
    fb=await feedback();assert.deepEqual([fb.likeCount,fb.myReactions],[1,{like:false,recommend:false}],'my reactions are per customer');
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',fan,'DELETE')).status,200);
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',fan,'DELETE')).status,200,'removing twice is fine');
    assert.equal((await feedback(fan)).likeCount,0);

    // Bad input and the wrong people are refused.
    assert.equal((await call('/restaurants/food/items/dish/reactions/love',fan,'PUT')).status,400);
    assert.equal((await call('/restaurants/food/items/missing/reactions/like',fan,'PUT')).status,404);
    assert.equal((await call('/restaurants/food/items/gone/reactions/like',fan,'PUT')).status,404);
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',rider,'PUT')).status,403);
    assert.equal((await app.request('/v1/restaurants/food/items/dish/reactions/like',{method:'PUT'})).status,401);

    // Reviews stay order-gated: a delivered order unlocks canReview and posting.
    const created=await call('/restaurants/food/order',buyer,'POST',{items:[{menuItemId:'dish',quantity:1}],destinationArea:'Kampala',destinationAddress:'Home',destinationLat:0.4,destinationLng:32.5,paymentRail:'escrow'});
    assert.equal(created.status,201,await created.clone().text());
    const order=(await created.json() as {order:{id:string}}).order;
    const review={orderId:order.id,rating:5,comment:'Lovely',recommended:true};
    assert.equal((await feedback()).canReview,false,'an undelivered order cannot be reviewed');
    assert.equal((await call('/restaurants/food/items/dish/review',buyer,'PUT',review)).status,403);
    assert.equal((await call('/restaurants/food/items/dish/review',fan,'PUT',review)).status,403,'reacting is not ordering');
    await client.execute({sql:"UPDATE orders SET stage='Handover' WHERE id=?",args:[order.id]});
    fb=await feedback();assert.equal(fb.canReview,true);assert.equal(fb.eligibleOrderId,order.id);
    assert.equal((await call('/restaurants/food/items/dish/review',buyer,'PUT',review)).status,200);

    // A recommending review and the Recommend button are one recommend, not two.
    fb=await feedback();assert.equal(fb.recommendCount,2);assert.equal(fb.myReactions.recommend,true);
    assert.equal((await call('/restaurants/food/items/dish/reactions/recommend',buyer,'PUT')).status,200);
    assert.equal((await feedback()).recommendCount,2);
    // Taking the recommend back also clears the review tick.
    assert.equal((await call('/restaurants/food/items/dish/reactions/recommend',buyer,'DELETE')).status,200);
    fb=await feedback();assert.equal(fb.recommendCount,1);assert.equal(fb.myReactions.recommend,false);assert.equal(fb.reviews[0].recommended,false);
    // And an updated review without the tick removes a recommend made with the button.
    assert.equal((await call('/restaurants/food/items/dish/reactions/recommend',buyer,'PUT')).status,200);
    assert.equal((await feedback()).reviews[0].recommended,true);
    assert.equal((await call('/restaurants/food/items/dish/review',buyer,'PUT',{...review,recommended:false})).status,200);
    fb=await feedback();assert.equal(fb.recommendCount,1);assert.equal(fb.myReactions.recommend,false);

    // Before the reactions table exists, likes are refused politely and recommends fall back to review ticks.
    await client.execute('DROP TABLE food_item_reactions');resetSchemaCache();
    assert.equal((await call('/restaurants/food/items/dish/reactions/like',fan,'PUT')).status,503);
    fb=await feedback();assert.equal(fb.likeCount,0);assert.equal(fb.recommendCount,0);
  }finally{setD1Binding(undefined);resetSchemaCache();client.close();}
});

test('Migration 0191 carries existing review recommends over as reactions',()=>{
  const sql=readFileSync(join(process.cwd(),'src/db/migrations/0191_food_item_reactions.sql'),'utf8');
  assert.match(sql,/UNIQUE \(menu_item_id, customer_id, kind\)/);
  assert.match(sql,/FROM food_item_reviews\s+WHERE recommended = 1/);
});
