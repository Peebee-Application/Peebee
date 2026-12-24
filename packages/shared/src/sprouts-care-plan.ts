/** Fictional care profile flags. Never a diagnosis, treatment or medication authorization. */
export const SPROUTS_FOOD_AVOID=['milk','eggs','peanuts','tree_nuts','wheat','soy','fish','shellfish','other_school_plan'] as const;
export const SPROUTS_CARE_SUPPORT=['mobility','communication','sensory','feeding_assistance','toileting_assistance','settling_in','other_school_plan'] as const;
export type SproutsFoodAvoid=typeof SPROUTS_FOOD_AVOID[number];
export type SproutsCareSupport=typeof SPROUTS_CARE_SUPPORT[number];
export type SproutsCarePlanContent={foodAvoid:SproutsFoodAvoid[];support:SproutsCareSupport[];dietaryPreference:'none_declared'|'vegetarian'|'vegan'|'school_plan';emergencyPlanOnFile:boolean};
export type SproutsCarePlan={id:string;schoolId:string;learnerRef:string;version:number;status:'proposed'|'approved'|'rejected';content:SproutsCarePlanContent;proposedAt:string;reviewedAt:string|null};
export type SproutsCarePlanFamilyView={ready:boolean;enabled:boolean;plans:SproutsCarePlan[]};
export type SproutsCarePlanStaffRow={visitId:string;schoolId:string;learnerRef:string;responsibilityRevision:number;roomRef:string;plan:SproutsCarePlan|null;pendingReview:boolean;acknowledged:boolean};
export type SproutsCarePlanStaffView={ready:boolean;enabled:boolean;visits:SproutsCarePlanStaffRow[]};
