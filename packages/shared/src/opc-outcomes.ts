import { z } from "zod";

export const outcomeCategories = {
  delivery: "产品交付",
  growth: "市场增长",
  customer: "客户合作",
  finance: "经营财务",
  team: "团队流程",
  research: "研究验证",
  other: "其他",
} as const;

const category = z.enum(["delivery", "growth", "customer", "finance", "team", "research", "other"]);
const evidence = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.host) && !url.username && !url.password && !/[\u0000-\u0020\\]/u.test(value) && /^https?:\/\//i.test(value);
  } catch {
    return false;
  }
}, "请输入有效的 HTTP 或 HTTPS 证据链接。");
const outcomeFields = z.object({
  title: z.string().trim().min(1, "请输入成果名称。").max(120),
  category,
  achievedOn: z.iso.date(),
  owner: z.string().trim().max(80),
  summary: z.string().trim().max(4000),
  impact: z.string().trim().max(240),
  evidenceUrl: evidence,
  verified: z.boolean(),
  featured: z.boolean(),
}).strict();

export const createOutcomeSchema = outcomeFields.extend({ id: z.uuid() });
export const updateOutcomeSchema = outcomeFields.partial().extend({
  revision: z.number().int().positive(),
  archived: z.boolean().optional(),
}).refine(({ revision: _revision, ...fields }) => Object.keys(fields).length > 0);
export type OutcomeFields = z.infer<typeof outcomeFields>;
export type OutcomeCategory = keyof typeof outcomeCategories;
export type CreateOutcome = z.infer<typeof createOutcomeSchema>;
export type UpdateOutcome = z.infer<typeof updateOutcomeSchema>;
export type ProjectOutcome = OutcomeFields & {
  id: string;
  projectId: string;
  revision: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
