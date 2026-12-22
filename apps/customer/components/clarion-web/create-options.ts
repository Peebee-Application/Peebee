export const createOptions = [
  { id:"campaign",section:"campaigns",label:"Campaign",description:"Bring people together and raise funds for a cause." },
  { id:"project",section:"projects",label:"Project",description:"Plan a community outcome, milestones and the help you need." },
  { id:"celebration",section:"celebrations",label:"Celebration",description:"Celebrate a birthday or wedding with invitations and wishes." },
  { id:"petition",section:"petitions",label:"Petition",description:"Make a clear request and invite people to support it." },
  { id:"group",section:"groups",label:"Group",description:"Give people a place to meet around a shared interest." },
  { id:"circle",section:"circles",label:"Circle",description:"Rehearse setting up an invitation-only savings group." },
] as const;
export type CreateKind = (typeof createOptions)[number]["id"];
