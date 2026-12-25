import type {SchoolGuardianDashboard} from '@peebee/shared';
type Session=SchoolGuardianDashboard['sessions'][number];
const timeZone='Africa/Kampala';
const localDay=(d:Date)=>new Date(d.getTime()+3*60*60_000).toISOString().slice(0,10);
export function utcSchoolDate(raw:string):Date|null{
 const sql=raw.replace(' ','T');
 const date=new Date(/(?:Z|[+-]\d\d:\d\d)$/i.test(sql)?sql:sql+'Z');
 return Number.isNaN(date.getTime())?null:date;
}
export function schoolWeek(now=new Date()){
 const shifted=new Date(now.getTime()+3*60*60_000),offset=(shifted.getUTCDay()+6)%7;
 const start=new Date(Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),shifted.getUTCDate()-offset));
 const end=new Date(start.getTime()+6*86400_000);
 return {start:start.toISOString().slice(0,10),end:end.toISOString().slice(0,10)};
}
export function schoolWeekGroups(sessions:Session[],now=new Date()){
 const week=schoolWeek(now),days=new Map<string,Session[]>();
 for(const session of sessions){const date=utcSchoolDate(session.startsAt);if(!date)continue;const day=localDay(date);if(day<week.start||day>week.end)continue;days.set(day,[...(days.get(day)??[]),session]);}
 return {...week,days:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,sessions])=>({date,sessions:sessions.sort((a,b)=>(utcSchoolDate(a.startsAt)?.getTime()??0)-(utcSchoolDate(b.startsAt)?.getTime()??0))}))};
}
export function schoolDayLabel(day:string){return new Intl.DateTimeFormat('en-UG',{weekday:'long',day:'numeric',month:'short',timeZone}).format(new Date(day+'T00:00:00Z'));}
export function schoolTime(raw:string){const date=utcSchoolDate(raw);return date?new Intl.DateTimeFormat('en-UG',{hour:'numeric',minute:'2-digit',timeZone}).format(date):'Time unavailable';}
export function schoolDateTime(raw:string){const date=utcSchoolDate(raw);return date?new Intl.DateTimeFormat('en-UG',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone}).format(date):'Time unavailable';}
