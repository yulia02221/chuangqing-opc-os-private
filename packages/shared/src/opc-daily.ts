import { z } from "zod";

export const OPC_DAILY_ROUTINE_ORIGIN = "opc_daily_plan";
export const opcDailyId = z.string().regex(/^[a-z\d_-]{1,100}$/i);
export const opcDailyPlan = z.object({
  title: z.string().trim().min(1).max(120),
  note: z.string().trim().max(4000),
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  timeZone: z.string().trim().min(1).max(100),
  priority: z.enum(["low", "medium", "high"]),
  runToday: z.boolean().optional(),
}).strict();
export type OpcDailyPlan = z.infer<typeof opcDailyPlan>;

export type OpcDailyDelegation = {
  taskId: string;
  routineId: string;
  agentId: string | null;
  agentName: string | null;
  nextRunAt: string | null;
  issueId: string | null;
  issueStatus: string | null;
  issueIdentifier: string | null;
  runStatus: string | null;
  lastRunAt: string | null;
  scheduleState: string;
};
