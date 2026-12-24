export const SCHOOL_LESSON_TEMPLATES={
 foundations:["guided_activity","reading_story","practice_sheet"],
 academy:["concept","worked_example","practical_plan","revision"],
 compass:["seminar","case_study","research_prompt","practical_plan"],
} as const;
export type SchoolLessonStage=keyof typeof SCHOOL_LESSON_TEMPLATES;
export type SchoolLessonTemplate=(typeof SCHOOL_LESSON_TEMPLATES)[SchoolLessonStage][number];
export type SchoolLessonContent={template:SchoolLessonTemplate;title:string;objective:string;explanation:string;activity:string;homePractice:string;sourceReference:string};
export type SchoolLessonDraft=SchoolLessonContent & {teacherNotes:string};
export type SchoolLessonResponse={id:string;revision:number;learnerRef?:string;response:string;feedback:string|null;createdAt:string};
export type SchoolLessonView={ready:boolean;enabled:boolean;owner:boolean;teacher:boolean;student:boolean;stage:SchoolLessonStage|null;draft:{revision:number;status:"draft"|"submitted"|"rejected"|"published"|"withdrawn";content:SchoolLessonDraft}|null;published:{version:number;content:SchoolLessonContent;publishedAt:string}|null;responses:SchoolLessonResponse[];ownResponse:SchoolLessonResponse|null};
