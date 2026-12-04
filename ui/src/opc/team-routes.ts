import type { To } from "react-router-dom";
import { extractCompanyPrefixFromPath, toCompanyRelativePath } from "@/lib/company-routes";

export const TEAM_WORKBENCH_PATH = "/workbench/team";
const tabPaths = ["/org", "/agents/all", "/issues", "/approvals/pending", "/skills", "/activity/runs", "/messages", "/canvas"];
const tabRoots = ["org", "agents", "issues", "approvals", "skills", "activity", "messages", "canvas"];
// Navigation order is independent of the indices used by existing deep links.
export const teamTabOrder = [6, 7, 1, 4] as const;
export const teamMessagesPath = TEAM_WORKBENCH_PATH + "/messages";
export const teamCanvasPath = TEAM_WORKBENCH_PATH + "/canvas";
export const teamTaskHref = (issueRef: string) => TEAM_WORKBENCH_PATH + "/issues/" + encodeURIComponent(issueRef);

export function teamTabHref(tab: number) {
  return TEAM_WORKBENCH_PATH + (tabPaths[tab] ?? tabPaths[0]);
}

export function teamTabIndex(pathname: string, legacyTab: number) {
  const root = pathname.slice(TEAM_WORKBENCH_PATH.length + 1).split("/")[0] ?? "";
  const tab = tabRoots.indexOf(root.toLowerCase());
  return tab < 0 ? legacyTab : tab;
}

export function scopeTeamDestination(to: To, companyPrefix: string, tab: number): To {
  const path = typeof to === "string" ? to : to.pathname;
  if (!path?.startsWith("/") || path.startsWith("//")) return to;

  const prefix = extractCompanyPrefixFromPath(path.split(/[?#]/, 1)[0] ?? "");
  if (prefix && prefix !== companyPrefix.toUpperCase()) return to;

  const relativePath = prefix ? toCompanyRelativePath(path) : path;
  const [pathname] = relativePath.split(/[?#]/, 1);
  if (!pathname) return to;

  let destination = relativePath;
  if (/^\/company\/(import|export)(?:\/|$)/.test(pathname)) {
    destination = relativePath.replace(/^\/company\//, "/org/");
  } else if (tab === 5 && /^\/agents\/[^/]+\/runs(?:\/|$)/.test(pathname)) {
    destination = "/activity" + relativePath;
  } else if (!tabRoots.includes(pathname.split("/")[1] ?? "")) {
    return to;
  }

  const scoped = TEAM_WORKBENCH_PATH + destination;
  return typeof to === "string" ? scoped : { ...to, pathname: scoped };
}
