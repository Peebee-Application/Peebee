import { resolveProviderAccount, type ProviderAccount, type ProviderType } from "@peebee/shared/provider-workspaces";

export type WorkspaceChoice = Pick<ProviderAccount, "id" | "membership">;

export function readWorkspaceChoice(query: URLSearchParams): WorkspaceChoice | undefined {
  const id = query.get("providerAccount");
  const membership = query.get("providerMembership");
  return id && membership ? { id, membership } : undefined;
}

export function writeWorkspaceChoice(query: URLSearchParams, choice?: WorkspaceChoice) {
  if (choice) {
    query.set("providerAccount", choice.id);
    query.set("providerMembership", choice.membership);
  } else {
    query.delete("providerAccount");
    query.delete("providerMembership");
  }
}

export function chooseWorkspace(accounts: ProviderAccount[], service: ProviderType, choice?: WorkspaceChoice) {
  return resolveProviderAccount(accounts, service, null, choice?.id ?? null, choice?.membership ?? null);
}
