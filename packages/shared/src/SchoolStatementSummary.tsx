"use client";
import type {SchoolStatementSnapshot} from "./school-statement-types.js";
import {statementStage} from "./school-statement-html.js";
export function SchoolStatementSummary({snapshot:s}:{snapshot:SchoolStatementSnapshot}){
 return <div className="space-y-2"><p className="font-semibold break-words">{s.schoolName} · {statementStage(s)}</p><p className="text-sm break-words">{s.learnerRef} · {s.periodRef} · {s.intakeLabel}</p><p className="text-sm">{s.periodStart} – {s.periodEnd}</p><p>{s.outcome.replaceAll("_"," ")}</p><p>{s.passedSubjects}/{s.subjectCount} subjects met school criteria{s.stage==="compass"?` · ${s.reviewedCredits}/${s.minimumCredits} internal reviewed credits`:""}</p><div className="space-y-1">{s.subjects.map((x,i)=><div key={i} className="flex flex-wrap justify-between gap-2 border-t pt-1"><span className="break-words">{x.name}</span><span>{x.points}/{x.maxPoints} · {x.passed?"Met":"Review required"}{s.stage==="compass"?` · ${x.passed?x.credits:0} credits`:""}</span></div>)}</div><p className="text-sm">Finalized {s.finalizedAt} UTC</p></div>
}
