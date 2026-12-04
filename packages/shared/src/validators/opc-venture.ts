import { z } from "zod";

const label = z.string().trim().min(1).max(120);
const details = z.string().trim().max(4000);
const situation = z.enum(["explore", "idea", "operating"]);
const numericText = (max: number) =>
  z.union([
    z.literal(""),
    z
      .union([
        z.number(),
        z
          .string()
          .trim()
          .regex(/^\d+(?:\.\d+)?$/)
          .transform(Number),
      ])
      .pipe(z.number().finite().min(0).max(max))
      .transform(String),
  ]);
export const ventureProfileSchema = z
  .object({
    nickname: label,
    city: details.optional(),
    skills: details.optional(),
    experience: details.optional(),
    interests: details.optional(),
    resources: details.optional(),
    budget: numericText(1e12).optional(),
    hoursPerWeek: numericText(168).optional(),
    incomeGoal: numericText(1e12).optional(),
    risk: details.optional(),
    idea: details.optional(),
    businessType: label.optional(),
    situation: situation.default("explore"),
  })
  .strict();
export const ventureProfilePatchSchema = ventureProfileSchema
  .partial()
  .extend({ situation: situation.optional() });
export const ventureOnboardSchema = z
  .object({
    companyName: label,
    projectName: label,
    profile: ventureProfileSchema,
  })
  .strict();
export const ventureTaskKinds = [
  "opportunity",
  "research",
  "competitors",
  "validation",
  "plan",
  "product",
  "brand",
  "prototype",
  "develop",
  "test",
  "release",
  "strategy",
  "content",
  "channel",
  "leads",
  "analysis",
  "retrospective",
] as const;
export const ventureTaskSchema = z
  .object({
    kind: z.enum(ventureTaskKinds),
    brief: z.string().trim().max(10000).default(""),
  })
  .strict();
export const ventureFeedbackSchema = z
  .object({
    source: label,
    text: z.string().trim().min(1).max(10000),
  })
  .strict();
export const ventureReviewSchema = z
  .object({
    stageKey: label,
    summary: z.string().trim().min(1).max(4000),
    documentId: z.string().uuid().optional(),
  })
  .strict();
export const ventureAdvanceSchema = z.object({ stageKey: label }).strict();
export const ventureRunDraftSchema = z
  .object({
    issueId: z.string().uuid(),
    runId: z.string().uuid(),
    source: z.enum(["workspace_result", "summary"]),
  })
  .strict();
export const ventureDirectionSchema = z
  .object({ direction: z.string().trim().min(2).max(2000) })
  .strict();
export type VentureOnboard = z.output<typeof ventureOnboardSchema>;
export type VentureTaskKind = (typeof ventureTaskKinds)[number];
