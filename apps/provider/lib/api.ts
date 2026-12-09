import { createApiClient } from "@peebee/shared";
export { ApiError } from "@peebee/shared";
import { ApiError } from "@peebee/shared";
const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";
export const TOKEN_KEY = "peebee_provider_token";
export const api = createApiClient({baseUrl: BASE, getToken: () => typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)});

export async function request<T>(path: string, token: string | null, body?: unknown): Promise<T> {
  const response = await fetch(`${BASE}/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.error, result.message ?? "Could not complete your request. Please try again.");
  return result as T;
}
