import type { ProviderType } from "./provider-workspaces.js";

/**
 * One Provider profile per Peebee identity.
 *
 * - `identity` is the general profile the Provider app owns: name, photo and email. Every zone reads it from here
 *   and links to Provider Account (`/?tab=account`) to change it; no zone keeps its own copy or asks for it again.
 *   Phone numbers are never part of a profile.
 * - `sections` are the service-specific details each zone collected in its own onboarding step (a Merchant's
 *   business name, category and location, for example). They are layered on top of the identity on Provider Account.
 *
 * A zone joins the profile by adding a section builder in apps/api/src/providers/profile.ts.
 */
export type ProviderProfileField = { key: string; label: string; value: string };

export type ProviderProfileAccount = {
  id: string;
  name: string;
  status: string;
  membership: string;
  fields: ProviderProfileField[];
  /** Fields this person may change from Provider Account, with their current values. */
  editable?: Record<string, string>;
};

export type ProviderProfileSection = { type: ProviderType; accounts: ProviderProfileAccount[] };

export type ProviderIdentity = {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  hasPhoto: boolean;
};

export type ProviderProfile = { identity: ProviderIdentity; sections: ProviderProfileSection[] };
