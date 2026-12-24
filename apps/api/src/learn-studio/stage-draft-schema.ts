import {z} from "zod";
const id=z.string().min(1).max(160);
const short=z.string().max(300);
const url=z.string().max(4096).refine(s=>s===""||/^https?:\/\//i.test(s)||/^\/(?!\/)[^\x00-\x20]*$/.test(s),"Use an approved HTTPS or internal media URL");
const rasterData=z.string().max(500_000).refine(s=>{
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
  if(!match||match[2].length%4!==0)return false;
  try{
    const bytes=Uint8Array.from(atob(match[2].slice(0,32)),c=>c.charCodeAt(0));
    return match[1]==="png"?[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):
      match[1]==="jpeg"?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
      String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP";
  }catch{return false;}
},"Creator image must be a bounded PNG, JPEG or WebP raster");
const caption=z.object({id,text:z.string().max(4000),highlightIndex:z.number().int().min(0).max(100).nullable(),hotspotIndex:z.number().int().min(0).max(100).nullable().optional(),audioCueUrl:url.optional(),estSeconds:z.number().finite().min(0).max(3600)});
const item=z.object({id,title:short,subtitle:z.string().max(1200).optional(),badge:short.optional(),icon:z.object({pack:z.enum(["health","phosphor","lucide","emoji"]),name:short,fallbackEmoji:short,tone:z.enum(["emerald","sky","amber","rose","indigo"]).optional()}).optional(),imageUrl:url.optional(),imageSource:z.object({id,url,alt:short,sourceUrl:url,creator:short,license:short,licenseUrl:url,attribution:z.string().max(1000),width:z.number().positive().optional(),height:z.number().positive().optional()}).optional(),variant:z.enum(["neutral","positive","negative"]).optional(),meta:short.optional()});
const media=z.object({kind:z.enum(["stock","ai_generated","upload","icon_fallback"]),url:z.union([url,rasterData]),rightsConfirmed:z.boolean().optional(),thumbUrl:url.optional(),alt:z.string().max(600),focalPoint:z.object({x:z.number().min(0).max(100),y:z.number().min(0).max(100)}).optional(),sourceProvider:z.enum(["wikimedia","pexels","unsplash","openverse","met-open-access","flux-schnell","studio-curated"]).optional(),attribution:z.string().max(1000).optional(),licenseUrl:url.optional(),hotspots:z.array(z.object({id,x:z.number().min(0).max(100),y:z.number().min(0).max(100),label:short,detail:z.string().max(1200)})).max(30).optional()}).refine(m=>!m.url.startsWith("data:")||(m.kind==="upload"&&m.rightsConfirmed===true),"Confirm the rights to a creator-provided inline raster.");
const quiz=z.object({id,scenario:short.optional(),prompt:z.string().max(1200),options:z.array(z.object({id,label:short,text:z.string().max(600)})).min(2).max(12),correctOptionId:id,explanation:z.string().max(2000),remediationStage:z.number().int().min(1),remediationLabel:short});
const slide=z.object({
  id,lessonId:id.optional(),template:z.enum(["hero_cover","pointers_grid","process_flow","split_spotlight","stat_impact","myth_vs_fact","timeline_story","interactive_poll","scenario_quiz","cheat_sheet","chart_visual","text_image_split","cards_group"]),
  theme:z.enum(["emerald","sky","amber","rose","indigo","daylight"]).optional(),tag:short,title:z.string().min(1).max(300),subtitle:z.string().max(2000).optional(),
  statValue:short.optional(),statUnit:short.optional(),statLabel:short.optional(),media:media.optional(),items:z.array(item).max(50).optional(),
  poll:z.object({question:z.string().max(1000),options:z.array(z.object({id,label:short,votes:z.number().finite().min(0),followUpCaption:z.string().max(1000)})).max(12)}).optional(),
  quiz:z.array(quiz).max(50).optional(),decision:z.object({prompt:z.string().max(1200),choices:z.array(z.object({id,label:short,isBest:z.boolean(),feedback:z.string().max(1200)})).max(12)}).optional(),
  checklist:z.array(z.object({id,text:z.string().max(1000)})).max(50).optional(),
  sources:z.array(z.object({title:short,org:short,note:z.string().max(1500)})).max(50).optional(),
  chart:z.object({type:z.enum(["bar","pie","donut","line"]),title:short,unit:short.optional(),source:z.string().max(1000).optional(),isIllustrative:z.boolean().optional(),showLegend:z.boolean().optional(),accessibleSummary:z.string().max(1000),series:z.array(z.object({label:short,value:z.number().finite().min(-1e12).max(1e12),color:short.optional()})).min(1).max(50)}).optional(),
  audioScript:z.string().max(16000),captions:z.array(caption).max(500),defaultSearchQuery:short.optional(),
  audioUrl:url.nullable().optional(),narrationRequired:z.boolean().optional(),narrationStatus:z.enum(["not_required","pending","rendering","ready","failed"]).optional(),narrationPlayable:z.boolean().optional(),
  narrationError:z.string().max(1600).nullable().optional(),narrationProvider:short.nullable().optional(),narrationLanguage:short.nullable().optional()
});
export const stageDraftSchema=z.array(z.object({stageNumber:z.number().int().positive(),moduleNumber:z.number().int().positive(),moduleTitle:short,title:short,shortTitle:short,assessmentWeight:z.number().min(0).max(100).optional(),hardFloorPercent:z.number().min(0).max(100).optional(),slides:z.array(slide).min(1).max(60)})).min(1).max(80)
  .refine(stages=>new Set(stages.map(st=>st.stageNumber)).size===stages.length,"Stage numbers must be unique")
  .refine(stages=>{const ids=stages.flatMap(st=>st.slides.map(sl=>sl.id));return new Set(ids).size===ids.length;},"Block IDs must be unique within the draft")
  .refine(stages=>stages.every(st=>st.slides.every(sl=>[sl.items,sl.checklist,sl.poll?.options,sl.decision?.choices].every(group=>!group||new Set(group.map(item=>item.id)).size===group.length))),"Interactive item IDs must be unique within a block")
  .refine(stages=>JSON.stringify(stages).length<=1_500_000,"Stage draft is too large");
