"use client";
import {useEffect,useState} from "react";
import {adminRequest,requestErrorMessage} from "../../../lib/admin-request";
type Capacity={ready:boolean;onsiteLimit:number;revision:number;enrolmentLimit:number};
export function SchoolTimetableCapacity({schoolId,canManage}:{schoolId:string;canManage:boolean}){
 const [state,setState]=useState<Capacity|null>(null),[limit,setLimit]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function load(){const v=await adminRequest<Capacity>("/admin/school-timetable/"+encodeURIComponent(schoolId)+"/capacity");setState(v);setLimit(v.onsiteLimit)}
 useEffect(()=>{setState(null);void load().catch(()=>{})},[schoolId]);
 if(!state?.ready)return null;
 async function save(){if(!state||!canManage)return;setBusy(true);setMessage("");try{await adminRequest("/admin/school-timetable/"+encodeURIComponent(schoolId)+"/capacity",{method:"PUT",body:{revision:state.revision,onsiteLimit:limit}});await load();setMessage("Sandbox physical capacity saved.")}catch(e){setMessage(requestErrorMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-2xl border p-4 space-y-3"><h2 className="font-bold text-lg">Physical timetable capacity</h2><p className="text-sm">Foundations, Academy and Campus. This on-site limit is separate from the total academic enrolment ceiling ({state.enrolmentLimit}). Remote cohort participants do not occupy physical seats. New capacity must accommodate future scheduled sessions.</p><label className="block">Maximum students physically on campus at once<input type="number" min={0} max={state.enrolmentLimit} value={limit} onChange={e=>setLimit(Number(e.target.value))} className="w-full rounded-xl border p-3"/></label><button disabled={!canManage||busy||!Number.isInteger(limit)||limit<0||limit>state.enrolmentLimit} className="rounded-xl bg-gold text-black p-3" onClick={()=>void save()}>Save physical capacity</button>{message&&<p role="status">{message}</p>}</section>
}
