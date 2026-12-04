import {
  LayoutDashboard,
  Radar,
  Megaphone,
  Wallet,
  UsersRound,
} from "lucide-react";
import { api } from "@/api/client";
import { teamTabHref } from "./team-routes";

export const sections = [
  {
    id: "overview",
    label: "创业总览",
    icon: LayoutDashboard,
    tabs: ["创业进度", "今日任务", "经营概况", "成果档案"],
    description: "掌握项目进度、团队任务和经营动态。",
  },
  {
    id: "radar",
    label: "热点雷达",
    icon: Radar,
    tabs: ["中国热点", "AI精选", "GitHub排行"],
    description: "从中国主流媒体跟进国内要闻。",
  },
  {
    id: "growth",
    label: "营销增长",
    icon: Megaphone,
    tabs: ["商机发现", "智能获客", "内容创作", "全网发布", "增长分析"],
    description: "发现市场机会，创作和发布内容，跟进客户与增长。",
  },
  {
    id: "business",
    label: "经营管理",
    icon: Wallet,
    tabs: ["客户管理", "订单管理", "财务收支", "成本分析", "经营复盘"],
    description: "管理客户与订单，记录每一笔真实收支。",
  },
  {
    id: "team",
    label: "产品工坊",
    icon: UsersRound,
    tabs: [
      "组织架构",
      "员工管理",
      "任务看板",
      "审批中心",
      "技能管理",
      "执行日志",
      "协作消息",
      "团队画布",
    ],
    description: "用数字员工开发产品、执行任务和交付成果。",
  },
] as const;
export type SectionId = (typeof sections)[number]["id"];
export const linkTo = (id: SectionId, tab?: number) =>
  id === "team" ? teamTabHref(tab ?? 6) : "/workbench/" + id + (tab ? "?tab=" + tab : "");
export const stageNames = [
  "创业诊断",
  "市场验证",
  "商业策划",
  "产品开发",
  "营销获客",
  "订单经营",
  "复盘增长",
];
export const profiles = [
  ["nickname", "创业者称呼"],
  ["city", "所在城市"],
  ["skills", "技能"],
  ["experience", "工作经验"],
  ["interests", "兴趣爱好"],
  ["budget", "启动资金（元）"],
  ["hoursPerWeek", "每周投入（小时）"],
  ["resources", "现有资源"],
  ["incomeGoal", "目标收入（元）"],
  ["risk", "风险承受能力"],
  ["idea", "创业想法或现有业务"],
] as const;
export const roles = [
  "创业参谋长",
  "战略研究员",
  "产品工程师",
  "营销增长官",
  "经营分析师",
  "质量审核员",
];
export type Profile = Record<string, string | number>;
export type Stage = {
  key: string;
  title: string;
  goalId: string;
  issueId: string;
  status: string;
  acceptedAt?: string;
  approvalId?: string | null;
  approvalStatus?: string | null;
};
export type Task = {
  id: string;
  identifier?: string | null;
  title: string;
  status: string;
  assigneeAgentId?: string | null;
  goalId?: string | null;
  projectId?: string | null;
  updatedAt?: string;
  priority?: string;
};
export type CompletedRun = {
  id: string;
  issueId: string;
  agentId: string;
  finishedAt: string | null;
};
export type RunDraftSource = "workspace_result" | "summary";
export type Venture = {
  initialized: boolean;
  projectId?: string;
  direction?: string | null;
  profile?: Profile;
  stages?: Stage[];
  tasks?: Task[];
  completedRuns?: CompletedRun[];
  feedback?: { text: string; source: string }[];
};
export type Customer = {
  id: string;
  name: string;
  contact: string;
  source: string;
  needs: string;
  product: string;
  status: string;
  notes: string;
  owner?: string;
  lastContact?: string;
  createdAt?: string;
  followups?: { at: string; text: string }[];
};
export type Order = {
  id: string;
  orderNumber?: string;
  number?: string;
  customerId: string;
  product: string;
  quantity: number;
  amountCents: number;
  paidCents?: number;
  status: string;
  deliveryDate?: string;
  paymentStatus?: string;
  issueId?: string;
  createdAt?: string;
};
export type Entry = {
  id: string;
  type: string;
  amountCents: number;
  category: string;
  date: string;
  orderId?: string;
  projectId?: string | null;
  notes?: string;
};
export type Business = {
  customers: Customer[];
  orders: Order[];
  entries: Entry[];
  summary: {
    incomeCents: number;
    expenseCents: number;
    cashCents: number;
    confirmedOrderCents: number;
    receivableCents: number;
    confirmedOrders: number;
    leads: number;
  };
};
export const opcPath = (id: string) =>
  "/companies/" + encodeURIComponent(id) + "/opc";
export const ventureApi = {
  get: (id: string) => api.get<Venture>(opcPath(id) + "/venture"),
  business: (id: string) => api.get<Business>(opcPath(id) + "/business"),
  onboard: (companyName: string, projectName: string, profile: Profile) =>
    api.post<{ companyId: string; projectId: string }>("/opc/onboard", {
      companyName,
      projectName,
      profile,
    }),
  profile: (id: string, profile: Profile) =>
    api.patch(opcPath(id) + "/venture/profile", profile),
  task: (id: string, kind: string, brief: string) =>
    api.post<{ id?: string; issueId?: string }>(
      opcPath(id) + "/venture/tasks",
      { kind, brief },
    ),
  feedback: (id: string, text: string, source: string) =>
    api.post(opcPath(id) + "/venture/feedback", { text, source }),
  direction: (id: string, direction: string) =>
    api.post(opcPath(id) + "/venture/direction", { direction }),
  saveRunDraft: (
    id: string,
    issueId: string,
    runId: string,
    source: RunDraftSource,
  ) =>
    api.post<{
      id: string;
      key: string;
      title: string | null;
      latestRevisionNumber: number;
    }>(opcPath(id) + "/venture/run-draft", { issueId, runId, source }),
  gate: (
    id: string,
    stageKey: string,
    action: "advance" | "review",
    summary: string,
  ) =>
    api.post(
      opcPath(id) + "/venture/" + action,
      action === "advance" ? { stageKey } : { stageKey, summary },
    ),
};
export { displayStatus, statusNames } from "@/lib/board-labels";
export const money = (cents: number) =>
  new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 2,
  }).format(cents / 100);
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "请求失败，请重试";
