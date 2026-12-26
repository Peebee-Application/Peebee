// Immutable account namespace. An older deployment sees a null admin_role and
// rejects these identities; newer deployments give them only the test desk.
export type SandboxDuty = "finance" | "accounting";
export function sandboxDuty(id: string): SandboxDuty | null {
  if (id.startsWith("sacco_test_finance_")) return "finance";
  if (id.startsWith("sacco_test_accounting_")) return "accounting";
  return null;
}
export function sandboxMayCall(id: string, role: string, method: string, path: string): boolean {
  if (!sandboxDuty(id)) return true;
  if (role !== "admin") return false;
  return (method === "GET" && (path === "/v1/auth/me" || path === "/v1/security/status" || path === "/v1/admin/sacco-sandbox/records")) ||
    (method === "POST" && (["/v1/auth/logout", "/v1/auth/password/change", "/v1/security/mfa/enroll", "/v1/security/mfa/confirm", "/v1/security/mfa/recovery-codes", "/v1/security/mfa/disable", "/v1/admin/sacco-sandbox/records"].includes(path) ||
      /^\/v1\/security\/challenges\/[^/]+\/verify$/.test(path) ||
      /^\/v1\/admin\/sacco-sandbox\/records\/[^/]+\/approve$/.test(path)));
}
