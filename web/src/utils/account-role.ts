/** 本地用户存储支持的账户角色。仅 admin 角色可获得提权。 */
export type AccountRole = "admin" | "teacher" | "student" | "user";

const LABEL_KEYS: Record<AccountRole, "Admin" | "Teacher" | "Student" | "User"> = {
  admin: "Admin",
  teacher: "Teacher",
  student: "Student",
  user: "User",
};

export function accountRoleLabelKey(role: AccountRole): string {
  return LABEL_KEYS[role];
}
