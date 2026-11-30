/** Pure URL boundary. No persisted flag or account is required for practice. */
export function isCustomerPracticePath(pathname: string): boolean {
  return pathname === "/practice" || pathname.startsWith("/practice/") || pathname === "/services/hire/practice";
}
