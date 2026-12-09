import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth,requireRole} from "../auth/middleware.js";
import {db} from "../db/client.js";
import {hasColumn,hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";
import type {FoodItemInsight,FoodItemReactionKind,FoodItemReactionState,FoodItemReview} from "@peebee/shared";
import {demoFoodRestaurant} from "@peebee/shared/demo-food";

export const foodFeedbackRoutes=new Hono();
async function enabled(){return await hasTable("food_item_reviews")&&await hasColumn("list_items","source_menu_item_id");}
async function visible(id:string){return (await db.execute({sql:"SELECT id FROM restaurants WHERE id=? AND status='active' AND environment=?",args:[id,await getPlatformEnvironment()]})).rows.length>0;}
const empty:FoodItemInsight={averageRating:null,ratingCount:0,orderCount:0,recommendCount:0};
async function insight(itemId:string,environment:string):Promise<FoodItemInsight>{
 const [ratings,orders]=await Promise.all([
  db.execute({sql:"SELECT AVG(r.rating) AS average_rating,COUNT(*) AS rating_count,SUM(r.recommended) AS recommend_count FROM food_item_reviews r JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND o.environment=? AND o.stage IN ('Handover','Settle')",args:[itemId,environment]}),
  db.execute({sql:"SELECT COUNT(DISTINCT o.id) AS order_count FROM list_items l JOIN orders o ON o.list_id=l.list_id WHERE l.source_menu_item_id=? AND o.environment=? AND o.stage!='Cancelled'",args:[itemId,environment]})
 ]); const row=ratings.rows[0];return {averageRating:row.average_rating==null?null:Number(row.average_rating),ratingCount:Number(row.rating_count),recommendCount:Number(row.recommend_count??0),orderCount:Number(orders.rows[0].order_count)};
}
const DELIVERED="o.stage IN ('Handover','Settle')";
async function reactionsEnabled(){return await hasTable("food_item_reactions");}
/** Recommends count each customer once, whether they tapped Recommend or ticked it on their verified review. */
async function reactionState(itemId:string,environment:string,customer:string):Promise<FoodItemReactionState>{
 if(!await reactionsEnabled()){
  const legacy=await db.execute({sql:`SELECT SUM(r.recommended) AS recommend_count,MAX(CASE WHEN r.customer_id=? THEN r.recommended ELSE 0 END) AS mine FROM food_item_reviews r JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND o.environment=? AND ${DELIVERED}`,args:[customer,itemId,environment]});
  return {likeCount:0,recommendCount:Number(legacy.rows[0]?.recommend_count??0),myReactions:{like:false,recommend:!!Number(legacy.rows[0]?.mine??0)}};
 }
 const [likes,recommends,mine]=await Promise.all([
  db.execute({sql:"SELECT COUNT(*) AS n FROM food_item_reactions WHERE menu_item_id=? AND kind='like'",args:[itemId]}),
  db.execute({sql:`SELECT COUNT(*) AS n FROM (SELECT customer_id FROM food_item_reactions WHERE menu_item_id=? AND kind='recommend' UNION SELECT r.customer_id FROM food_item_reviews r JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND r.recommended=1 AND o.environment=? AND ${DELIVERED})`,args:[itemId,itemId,environment]}),
  db.execute({sql:`SELECT kind FROM food_item_reactions WHERE menu_item_id=? AND customer_id=? UNION SELECT 'recommend' FROM food_item_reviews r JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND r.customer_id=? AND r.recommended=1 AND o.environment=? AND ${DELIVERED}`,args:[itemId,customer,itemId,customer,environment]}),
 ]);
 const kinds=new Set(mine.rows.map(row=>String(row.kind)));
 return {likeCount:Number(likes.rows[0]?.n??0),recommendCount:Number(recommends.rows[0]?.n??0),myReactions:{like:kinds.has("like"),recommend:kinds.has("recommend")}};
}
async function visibleItem(id:string,itemId:string){return await visible(id)&&(await db.execute({sql:"SELECT id FROM menu_items WHERE id=? AND restaurant_id=? AND available=1",args:[itemId,id]})).rows.length>0;}
foodFeedbackRoutes.get("/restaurants/:id/menu/insights",requireAuth,async(c)=>{
 const id=String(c.req.param("id"));if(!await visible(id))return c.json({error:"not_found"},404);
 if(!await enabled())return c.json({items:{},available:false});
 const environment=await getPlatformEnvironment();
 const items=(await db.execute({sql:"SELECT id FROM menu_items WHERE restaurant_id=? AND available=1",args:[id]})).rows;
 const result:Record<string,FoodItemInsight>={};
 for(const item of items)result[String(item.id)]={...empty};
 const [ratingRows,orderRows]=await Promise.all([
  db.execute({sql:"SELECT r.menu_item_id,AVG(r.rating) AS average_rating,COUNT(*) AS rating_count,SUM(r.recommended) AS recommend_count FROM food_item_reviews r JOIN orders o ON o.id=r.order_id JOIN menu_items m ON m.id=r.menu_item_id WHERE m.restaurant_id=? AND o.environment=? AND o.stage IN ('Handover','Settle') GROUP BY r.menu_item_id",args:[id,environment]}),
  db.execute({sql:"SELECT l.source_menu_item_id,COUNT(DISTINCT o.id) AS order_count FROM list_items l JOIN orders o ON o.list_id=l.list_id WHERE o.restaurant_id=? AND o.environment=? AND o.stage!='Cancelled' GROUP BY l.source_menu_item_id",args:[id,environment]})
 ]);
 for(const row of ratingRows.rows){const key=String(row.menu_item_id);if(result[key])result[key]={...result[key],averageRating:Number(row.average_rating),ratingCount:Number(row.rating_count),recommendCount:Number(row.recommend_count??0)};}
 for(const row of orderRows.rows){const key=String(row.source_menu_item_id);if(result[key])result[key].orderCount=Number(row.order_count);}
 return c.json({items:result,available:true});
});
foodFeedbackRoutes.get("/restaurants/:id/trust",requireAuth,async(c)=>{
 const id=String(c.req.param("id"));
 const environment=await getPlatformEnvironment();
 const isSandboxDemo=environment==="sandbox"&&!!demoFoodRestaurant(id);
 if(!isSandboxDemo&&!await visible(id))return c.json({error:"not_found"},404);
 const menuReviewsAvailable=!isSandboxDemo&&await enabled();
 const ordersPromise=db.execute({sql:"SELECT COUNT(*) AS completed_order_count FROM orders WHERE restaurant_id=? AND environment=? AND stage IN ('Handover','Settle')",args:[id,environment]});
 const reviewsPromise=menuReviewsAvailable
  ? db.execute({sql:"SELECT AVG(r.rating) AS average_menu_rating,COUNT(*) AS menu_review_count FROM food_item_reviews r JOIN orders o ON o.id=r.order_id JOIN menu_items m ON m.id=r.menu_item_id WHERE m.restaurant_id=? AND o.environment=? AND o.stage IN ('Handover','Settle')",args:[id,environment]})
  : null;
 const [orders,reviews]=await Promise.all([ordersPromise,reviewsPromise]);
 const reviewRow=reviews?.rows[0];
 return c.json({averageMenuRating:reviewRow?.average_menu_rating==null?null:Number(reviewRow.average_menu_rating),menuReviewCount:Number(reviewRow?.menu_review_count??0),menuReviewsAvailable,completedOrderCount:Number(orders.rows[0]?.completed_order_count??0)});
});
foodFeedbackRoutes.get("/restaurants/:id/items/:itemId/reviews",requireAuth,async(c)=>{
 const id=String(c.req.param("id")),itemId=String(c.req.param("itemId"));
 if(!await visibleItem(id,itemId))return c.json({error:"not_found"},404);
 if(!await enabled())return c.json({...empty,available:false,reviews:[],myReview:null,eligibleOrderId:null,canReview:false,likeCount:0,myReactions:{like:false,recommend:false}});
 const environment=await getPlatformEnvironment(),customer=c.get("user").sub;
 const [metrics,reactions,rows,eligible,mine]=await Promise.all([
  insight(itemId,environment),
  reactionState(itemId,environment,customer),
  db.execute({sql:"SELECT r.id,r.rating,r.comment,r.recommended,r.created_at,u.name FROM food_item_reviews r JOIN users u ON u.id=r.customer_id JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND o.environment=? AND o.stage IN ('Handover','Settle') ORDER BY r.updated_at DESC,r.id DESC LIMIT 50",args:[itemId,environment]}),
  db.execute({sql:"SELECT o.id FROM orders o JOIN list_items l ON l.list_id=o.list_id WHERE o.customer_id=? AND o.restaurant_id=? AND o.environment=? AND o.stage IN ('Handover','Settle') AND l.source_menu_item_id=? ORDER BY o.created_at DESC LIMIT 1",args:[customer,id,environment,itemId]}),
  db.execute({sql:"SELECT r.id,r.rating,r.comment,r.recommended,r.created_at,u.name FROM food_item_reviews r JOIN users u ON u.id=r.customer_id JOIN orders o ON o.id=r.order_id WHERE r.menu_item_id=? AND r.customer_id=? AND o.environment=? AND o.stage IN ('Handover','Settle')",args:[itemId,customer,environment]})
 ]);
 const map=(r:Record<string,unknown>):FoodItemReview=>({id:String(r.id),rating:Number(r.rating),comment:r.comment==null?null:String(r.comment),recommended:!!r.recommended,authorName:String(r.name).split(/\s+/)[0],createdAt:String(r.created_at)});
 const eligibleOrderId=eligible.rows[0]?.id==null?null:String(eligible.rows[0].id);
 return c.json({...metrics,...reactions,available:true,reviews:rows.rows.map(map),myReview:mine.rows[0]?map(mine.rows[0]):null,eligibleOrderId,canReview:!!eligibleOrderId});
});
const reactionKind=z.enum(["like","recommend"]);
async function setReaction(c:Context,on:boolean){
 const id=String(c.req.param("id")),itemId=String(c.req.param("itemId")),parsed=reactionKind.safeParse(c.req.param("kind"));
 if(!parsed.success)return c.json({error:"invalid_kind"},400);
 if(!await visibleItem(id,itemId))return c.json({error:"not_found"},404);
 if(!await reactionsEnabled())return c.json({error:"reactions_unavailable",message:"Likes are being enabled. Please try again shortly."},503);
 const kind:FoodItemReactionKind=parsed.data,customer=c.get("user").sub,environment=await getPlatformEnvironment();
 if(on)await db.execute({sql:"INSERT INTO food_item_reactions(id,menu_item_id,customer_id,kind) VALUES(?,?,?,?) ON CONFLICT(menu_item_id,customer_id,kind) DO NOTHING",args:[newId("reaction"),itemId,customer,kind]});
 else await db.execute({sql:"DELETE FROM food_item_reactions WHERE menu_item_id=? AND customer_id=? AND kind=?",args:[itemId,customer,kind]});
 // A review's "I recommend this dish" tick follows the Recommend button, so the two never disagree.
 if(kind==="recommend"&&await enabled())await db.execute({sql:"UPDATE food_item_reviews SET recommended=? WHERE menu_item_id=? AND customer_id=? AND recommended<>?",args:[on?1:0,itemId,customer,on?1:0]});
 return c.json({ok:true,...await reactionState(itemId,environment,customer)});
}
foodFeedbackRoutes.put("/restaurants/:id/items/:itemId/reactions/:kind",requireAuth,requireRole("customer"),c=>setReaction(c,true));
foodFeedbackRoutes.delete("/restaurants/:id/items/:itemId/reactions/:kind",requireAuth,requireRole("customer"),c=>setReaction(c,false));
foodFeedbackRoutes.put("/restaurants/:id/items/:itemId/review",requireAuth,requireRole("customer"),async(c)=>{
 if(!await enabled())return c.json({error:"reviews_unavailable",message:"Dish reviews are being enabled. Please try again shortly."},503);
 const parsed=z.object({orderId:z.string(),rating:z.number().int().min(1).max(5),comment:z.string().trim().max(2000).optional(),recommended:z.boolean()}).safeParse(await c.req.json().catch(()=>({})));
 if(!parsed.success)return c.json({error:"invalid_body"},400);
 const itemId=String(c.req.param("itemId")),restaurantId=String(c.req.param("id")),customer=c.get("user").sub,d=parsed.data;
 const purchase=await db.execute({sql:"SELECT o.id FROM orders o JOIN list_items l ON l.list_id=o.list_id JOIN menu_items m ON m.id=l.source_menu_item_id WHERE o.id=? AND o.customer_id=? AND o.restaurant_id=? AND o.environment=? AND o.stage IN ('Handover','Settle') AND l.source_menu_item_id=? AND m.restaurant_id=?",args:[d.orderId,customer,restaurantId,await getPlatformEnvironment(),itemId,restaurantId]});
 if(!purchase.rows.length)return c.json({error:"verified_purchase_required",message:"You can review this dish after receiving an order containing it."},403);
 await db.execute({sql:"INSERT INTO food_item_reviews(id,menu_item_id,order_id,customer_id,rating,comment,recommended) VALUES(?,?,?,?,?,?,?) ON CONFLICT(menu_item_id,customer_id) DO UPDATE SET order_id=excluded.order_id,rating=excluded.rating,comment=excluded.comment,recommended=excluded.recommended,updated_at=datetime('now')",args:[newId("review"),itemId,d.orderId,customer,d.rating,d.comment||null,d.recommended?1:0]});
 if(await reactionsEnabled()){
  if(d.recommended)await db.execute({sql:"INSERT INTO food_item_reactions(id,menu_item_id,customer_id,kind) VALUES(?,?,?,'recommend') ON CONFLICT(menu_item_id,customer_id,kind) DO NOTHING",args:[newId("reaction"),itemId,customer]});
  else await db.execute({sql:"DELETE FROM food_item_reactions WHERE menu_item_id=? AND customer_id=? AND kind='recommend'",args:[itemId,customer]});
 }
 return c.json({ok:true});
});
