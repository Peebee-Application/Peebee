/** Only provider-reported numeric token counts; no estimation or private text. */
export type TextUsage={inputTokens:number|null;outputTokens:number|null};
export type TextMetric=TextUsage&{task:"outline"|"lesson"|"quiz";route:string;outcome:"completed"|"empty"|"failed";elapsedMs:number};
function count(v:unknown):number|null{return typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100_000_000?v:null;}
export function reportedTextUsage(raw:unknown):TextUsage{
 if(!raw||typeof raw!=="object")return {inputTokens:null,outputTokens:null};
 const r=raw as Record<string,unknown>;
 const u=(r.usage&&typeof r.usage==="object"?r.usage:{}) as Record<string,unknown>;
 const g=(r.usageMetadata&&typeof r.usageMetadata==="object"?r.usageMetadata:{}) as Record<string,unknown>;
 return {inputTokens:count(u.prompt_tokens)??count(u.input_tokens)??count(g.promptTokenCount),
 outputTokens:count(u.completion_tokens)??count(u.output_tokens)??count(g.candidatesTokenCount)};
}
