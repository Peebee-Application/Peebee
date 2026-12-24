/** Bounded plain-text WebVTT import. No styling, external references, or markup. */
export type OriginalCaptionCue={startMs:number;endMs:number;text:string};
export type OriginalAccessibility={transcript:string;captionLanguage:string;captions:OriginalCaptionCue[]};
export const MAX_CAPTION_TEXT=64_000;
const stamp=(value:string):number|null=>{
 const m=value.match(/^(?:(\d{2}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/);
 if(!m)return null;
 const ms=(Number(m[1]??0)*3600+Number(m[2])*60+Number(m[3]))*1000+Number(m[4]);
 return ms<=7_200_000?ms:null;
};
export function parseOriginalAccessibility(input:{transcript:unknown;captionLanguage:unknown;captionsVtt:unknown}):OriginalAccessibility|null{
 if(typeof input.transcript!=="string"||input.transcript.length>40_000||
    typeof input.captionLanguage!=="string"||!/^([a-z]{2,3})(-[A-Za-z0-9]{2,8})?$/.test(input.captionLanguage)||
    typeof input.captionsVtt!=="string"||input.captionsVtt.length>MAX_CAPTION_TEXT)return null;
 const transcript=input.transcript.trim();
 const raw=input.captionsVtt.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim();
 if(!raw)return {transcript,captionLanguage:input.captionLanguage,captions:[]};
 // Only WEBVTT with simple timestamp pairs and text; reject embedded HTML,
 // STYLE, REGION, NOTE, URLs supplied as tags, cue formatting and overlaps.
 if(!/^WEBVTT\n\s*\n/.test(raw))return null;
 const blocks=raw.replace(/^WEBVTT\n\s*\n/,"").split(/\n[ \t]*\n/);
 if(blocks.length>500)return null;
 const captions:OriginalCaptionCue[]=[];
 for(const block of blocks){
   const lines=block.split("\n");
   const idx=lines[0]?.includes("-->")?0:1;
   if(idx===1&&!/^[a-zA-Z0-9_-]{1,80}$/.test(lines[0]??""))return null;
   const times=lines[idx]?.trim().match(/^(\S+)\s+-->\s+(\S+)$/);
   if(!times)return null;
   const startMs=stamp(times[1]),endMs=stamp(times[2]);
   const text=lines.slice(idx+1).join("\n").trim();
   if(startMs===null||endMs===null||endMs<=startMs||startMs<(captions.at(-1)?.endMs??0)||!text||text.length>500||/[<>\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)||text.includes("-->"))return null;
   captions.push({startMs,endMs,text});
 }
 return {transcript,captionLanguage:input.captionLanguage,captions};
}
const format=(ms:number)=>{const x=Math.floor(ms/1000);return [Math.floor(x/3600),Math.floor(x/60)%60,x%60].map(n=>String(n).padStart(2,"0")).join(":")+"."+String(ms%1000).padStart(3,"0");};
export function originalCaptionVtt(cues:readonly OriginalCaptionCue[],escapeForPlayer=false):string{
 if(!cues.length)return "";
 // Only the player serialization escapes literal entity characters. The
 // editor serialization round-trips the original human-readable text.
 return "WEBVTT\n\n"+cues.map(c=>format(c.startMs)+" --> "+format(c.endMs)+"\n"+(escapeForPlayer?c.text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"):c.text)).join("\n\n")+"\n";
}
