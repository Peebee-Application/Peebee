import {z} from "zod";
const text=(max:number)=>z.string().trim().min(1).max(max);
export const studioBlockCopySchema=z.object({
  title:text(300),subtitle:z.string().max(2000).default(""),
  items:z.array(z.object({id:text(160),title:text(300),subtitle:z.string().max(1200).default("")})).max(12).default([]),
}).refine(copy=>new Set(copy.items.map(i=>i.id)).size===copy.items.length,"Duplicate card IDs");
export type StudioBlockCopy=z.infer<typeof studioBlockCopySchema>;
export const rewriteRequestSchema=z.object({
  revision:z.number().int().positive(),blockId:text(160),copy:studioBlockCopySchema,
  instruction:z.enum(["clarify","shorten","make_practical"]),
  confirmEducationalText:z.literal(true),
});
export const rewriteOutputSchema=z.object({
  title:text(300),subtitle:z.string().max(2000),
  items:z.array(z.object({id:text(160),title:text(300),subtitle:z.string().max(1200)})).max(12)
});
export function privateOrUnsafeText(s:string){
  return /https?:\/\/|www\.|@|\b(?:\+?\d[\s()-]*){8,}\b|\b(?:password|api[-_ ]?key|student (?:number|id)|home address|national id|phone number)\b|<[^>]*>/i.test(s);
}
export function validateBlockRewrite(input:StudioBlockCopy, candidate:unknown):StudioBlockCopy|null{
  const result=rewriteOutputSchema.safeParse(candidate);
  if(!result.success||result.data.items.length!==input.items.length||
    result.data.items.some((item,i)=>item.id!==input.items[i].id)||
    privateOrUnsafeText([result.data.title,result.data.subtitle,...result.data.items.flatMap(i=>[i.title,i.subtitle])].join(" ")))return null;
  // Model may change text only. It cannot change identity, sources, media, layout, grading or narration.
  return result.data;
}
