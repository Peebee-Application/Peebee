export const USERNAME_PATTERN = /^[a-z0-9_]+$/;

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

export interface UsernamePolicy {
  enabled: boolean;
  minLength: number;
  maxLength: number;
  reserved: string[];
}

export interface AccountUsername {
  username: string | null;
  canEdit: boolean;
  minLength: number;
  maxLength: number;
}
