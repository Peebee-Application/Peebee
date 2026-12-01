/**
 * How many people hold a Peebee role, matching peebeeRolePredicate:
 * a user_roles row for that role, or, when the account has no user_roles
 * rows at all, the legacy users.role value. Counting from user_roles by role
 * avoids reading every user to answer the overview.
 */
export function roleCountSelect(role: "customer" | "rider", demoSql: string, hasUserRoles: boolean): string {
  if (!hasUserRoles) {
    return `SELECT '${role}' AS role, COUNT(*) AS n FROM users u WHERE u.role = '${role}' AND ${demoSql}`;
  }
  return `SELECT '${role}' AS role, (
      SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id = ur.user_id
      WHERE ur.role = '${role}' AND ${demoSql}
    ) + (
      SELECT COUNT(*) FROM users u
      WHERE u.role = '${role}'
        AND NOT EXISTS (SELECT 1 FROM user_roles any_role WHERE any_role.user_id = u.id)
        AND ${demoSql}
    ) AS n`;
}
