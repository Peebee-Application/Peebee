import type { ProviderDirectory } from "@peebee/shared/provider-workspaces";
import type { ProviderProfile } from "@peebee/shared/provider-profile";

export function businessSections(profile: ProviderProfile, directory: ProviderDirectory) {
  // Use the existing authenticated directory for workspaces whose details live in their own console.
  const sections = profile.sections.filter(section => directory.enabled[section.type]);
  for (const type of ["rider", "gas", "pharmacy", "studio"] as const) {
    if (sections.some(section => section.type === type) || !directory.enabled[type]) continue;
    const accounts = directory.accounts.filter(item => item.type === type).map(item => ({
      name: item.name, id: item.id, status: item.status, membership: item.membership,
      fields: type === "gas" && item.membership === "attendant" && ["on_duty", "off_duty"].includes(item.status)
        ? [{key:"availability", label:"Shift", value:item.status === "on_duty" ? "On duty" : "Off duty"}] : [],
    }));
    if (accounts.length) sections.push({type, accounts});
  }
  return sections;
}
