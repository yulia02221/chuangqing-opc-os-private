import type { HumanCompanyMembershipRole } from "@paperclipai/shared";

export const memberRoleLabels: Record<HumanCompanyMembershipRole, string> = {
  owner: "所有者",
  admin: "管理员",
  operator: "运营人员",
  viewer: "观察者",
};

export function memberName(user: { id: string; name?: string | null; email?: string | null }) {
  if (user.id === "local-board" && (user.name === "Board" || user.name === "Local Board")) return "本地董事会";
  return user.name || user.email || user.id;
}

export function memberRoleLabel(role?: string | null) {
  return role && Object.hasOwn(memberRoleLabels, role)
    ? memberRoleLabels[role as HumanCompanyMembershipRole]
    : role || "未设置";
}

export function membershipStatusLabel(status: string) {
  switch (status) {
    case "active": return "有效";
    case "pending": return "待批准";
    case "suspended": return "已暂停";
    case "archived": return "已归档";
    default: return status;
  }
}
