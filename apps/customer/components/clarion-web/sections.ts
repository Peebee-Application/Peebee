export const sections = [
  { id: "projects", title: "Projects", description: "Follow what is being built and find a way to help." },
  { id: "campaigns", title: "Campaigns", description: "Rally people around a cause or support a fundraiser." },
  { id: "celebrations", title: "Celebrations", description: "Celebrate people with wishes, invitations and optional gifts." },
  { id: "petitions", title: "Petitions", description: "Add your voice to a cause you believe in." },
  { id: "groups", title: "Groups", description: "Find people who share your interests and goals." },
  { id: "circles", title: "Circles", description: "Explore private, invitation-based Circles in Practice." },
] as const;

export type WebSection = (typeof sections)[number]["id"];
export const isClarionWeb = (path: string) => path === "/clarion-web" || path.startsWith("/clarion-web/");
