export type SproutsGuard = { id:string; learnerRef:string; schoolId:string; guardianId:string; status:"invited"|"accepted"|"verified"|"revoked" };
export type SproutsCollector = { id:string; schoolId:string; guardianLinkId:string; learnerRef:string; collectorRef:string; status:"proposed"|"approved"|"revoked"; approvedDay:string|null };
export type SproutsVisit = { id:string; schoolId:string; learnerRef:string; careDay:string; state:"in_care"|"held"|"released"; dropoffRef:string; receivedAt:string; releasedAt:string|null };
export type SproutsPickup = { id:string; visitId:string; collectorId:string; guardianLinkId:string; status:"authorized"|"revoked"|"consumed"; expiresAt:string };
export type SproutsCareEvent = { id:string; visitId:string; kind:string; note:string; occurredAt:string };
export type SproutsCareView = { ready:boolean; day:string; guardians:SproutsGuard[]; collectors:SproutsCollector[]; visits:SproutsVisit[]; pickups:SproutsPickup[]; events:SproutsCareEvent[] };
