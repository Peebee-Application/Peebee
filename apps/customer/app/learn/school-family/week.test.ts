import assert from 'node:assert/strict';
import test from 'node:test';
import {schoolWeek,schoolWeekGroups,utcSchoolDate} from './week';
const session=(id:string,startsAt:string)=>({id,startsAt,endsAt:startsAt,sessionRef:id,className:'Fictional class',kind:'lesson',attendance:null,lesson:null});
test('school family current week follows Kampala midnight rather than the device time zone',()=>{
 const sundayUtc=new Date('2026-12-27T21:05:00Z');
 assert.deepEqual(schoolWeek(sundayUtc),{start:'2026-12-28',end:'2027-01-03'});
 const grouped=schoolWeekGroups([session('old','2026-12-27 20:59:00'),session('monday','2026-12-27 21:00:00'),session('sunday','2027-01-03 20:59:00'),session('next','2027-01-03 21:00:00'),session('invalid','invalid')],sundayUtc);
 assert.deepEqual(grouped.days.map(d=>[d.date,d.sessions.map(s=>s.id)]),[['2026-12-28',['monday']],['2027-01-03',['sunday']]]);
 assert.equal(utcSchoolDate('2026-12-27 21:00:00')?.toISOString(),'2026-12-27T21:00:00.000Z');
});
