export type SchoolReportRow={sessionId:string;sessionRef:string;endedAt:string;maxPoints:number;passPoints:number|null;points:number;resultRevision:number;sessionRevision:number;attendanceRevision:number};
export type SchoolInterimReport={id:string;schoolId:string;stage:"foundations"|"academy"|"compass";termLabel:string;version:number;issuedAt:string;rows:SchoolReportRow[]};
export type SchoolReportPreview={stage:SchoolInterimReport["stage"];termLabel:string;admissionRevision:number;dueCount:number;releasedCount:number;snapshot:string;rows:SchoolReportRow[]};
export type SchoolReportView={ready:boolean;preview:SchoolReportPreview|null;reports:SchoolInterimReport[]};
export type MySchoolReportsView={ready:boolean;reports:SchoolInterimReport[]};
