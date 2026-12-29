import type { AiringView } from "../index.js";

export const KIND_LABEL: Record<AiringView["kind"], string> = { broadcast: "Broadcast", premiere: "Premiere" };

/** "2d 4h", "3h 12m", "4:09" — as precise as it needs to be for how far away it is. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

export function whenText(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}


/** Human-readable planned content time. The end buffer never counts as content or actual viewing. */
function durationText(seconds:number):string {
  const s=Math.max(0,Math.round(seconds));
  return [Math.floor(s/3600)?`${Math.floor(s/3600)}h`:"",Math.floor(s%3600/60)?`${Math.floor(s%3600/60)}m`:"",s%60?`${s%60}s`:""].filter(Boolean).join(" ")||"0s";
}

export function airingContentLabel(airing:Pick<AiringView,"durationSeconds"|"loops"|"scheduledContentSeconds">):string|null {
  const pass=airing.durationSeconds;
  if(!Number.isFinite(pass)||pass<=0)return null;
  const plays=Number.isInteger(airing.loops)&&airing.loops>0?airing.loops:1;
  const total=pass*plays;
  // Legacy servers and Practice payloads only have durationSeconds and loops.
  return plays>1?`Programme ${durationText(pass)} · ${plays} plays · Scheduled content ${durationText(total)}`:`Scheduled content ${durationText(total)}`;
}
