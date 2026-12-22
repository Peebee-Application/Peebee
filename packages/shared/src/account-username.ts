export const USERNAME_PATTERN = /^[a-z0-9_]+$/;

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

export interface UsernamePolicy {
  enabled: boolean;
  minLength: number;
  maxLength: number;
  reserved: string[];
  discovery: UsernameDiscoveryPolicy;
}

export interface UsernameDiscoveryPolicy {
  enabled: boolean;
  minPrefixLength: number;
  resultLimit: number;
  requestsPerMinute: number;
}

export interface DiscoverableProfile {
  username: string;
  displayName: string | null;
}

export interface AccountUsername {
  username: string | null;
  canEdit: boolean;
  minLength: number;
  maxLength: number;
}
