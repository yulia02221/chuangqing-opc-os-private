import { createHash } from "node:crypto";
import type { Request } from "express";
import { and, desc, eq, inArray, like, sql } from "drizzle-orm";
import { afterTransactionCommit, agents, companies, issues, routineRuns, routines, routineTriggers, type Db } from "@paperclipai/db";
import { createRoutineSchema, aiConnectionBindingSchema } from "@paperclipai/shared";
import { OPC_DAILY_ROUTINE_ORIGIN, type OpcDailyDelegation, type OpcDailyPlan } from "@paperclipai/shared/opc-daily";
import { forbidden, unprocessable } from "../errors.js";
import { accessService } from "./access.js";
import { requestAgentHireInTransaction } from "./agent-lifecycle.js";
import { logActivity, publishActivity, type ActivityPublication } from "./activity-log.js";
import { issueReadSqlCondition } from "./authorization.js";
import { classifyDailyPlan, dailySkills, type DailySkillId } from "./opc-daily-policy.js";
import { routineService } from "./routines.js";

type Actor = Request["actor"];
type Agent = typeof agents.$inferSelect;
type Delegation = OpcDailyDelegation & { title: string; time: string | null };
const roleMatch: Partial<Record<DailySkillId, string>> = { analysis: "cfo", writing: "cmo", research: "researcher", editing: "qa" };

const principalPrefix = (actor: Actor) => createHash("sha256").update(actor.userId ?? "local-board").digest("hex") + ":";

function matchesSkill(agent: Agent, skill: DailySkillId) {
  return agent.metadata?.opcDailySkill === skill || agent.role === roleMatch[skill]
    || dailySkills[skill].specialist.test([agent.name, agent.title, agent.capabilities].join(" "));
}

function runnable(agent: Agent, localTrusted: boolean) {
  if (!["idle", "active", "running"].includes(agent.status) || agent.lifecycleState !== "ready") return false;
  if (!["codex_local", "opencode_local"].includes(agent.adapterType)
      || agent.adapterConfig.dangerouslyBypassApprovalsAndSandbox || agent.adapterConfig.dangerouslyBypassSandbox) return false;
  if (localTrusted && agent.adapterType === "codex_local") {
    return Boolean(agent.lastHeartbeatAt || agent.harnessVerifiedAt || agent.runtimeConfig.aiConnection || agent.metadata?.opcDailySkill);
  }
  return Boolean(agent.defaultEnvironmentId && agent.harnessVerifiedAt);
}

function localTime(timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const value = (type: string) => parts.find(part => part.type === type)?.value;
    return { date: [value("year"), value("month"), value("day")].join("-"), time: value("hour") + ":" + value("minute") };
  } catch {
    throw unprocessable("请选择有效的时区。");
  }
}

export function opcDailyService(db: Db, options: { localTrusted: boolean }) {
  async function list(companyId: string, actor: Actor): Promise<Delegation[]> {
    const prefix = principalPrefix(actor);
    const rows = await db.select({ routine: routines, agentName: agents.name, nextRunAt: routineTriggers.nextRunAt,
      cron: routineTriggers.cronExpression }).from(routines)
      .leftJoin(agents, and(eq(agents.id, routines.assigneeAgentId), eq(agents.companyId, companyId)))
      .leftJoin(routineTriggers, and(eq(routineTriggers.routineId, routines.id), eq(routineTriggers.kind, "schedule"),
        eq(routineTriggers.enabled, true), eq(routineTriggers.archived, false)))
      .where(and(eq(routines.companyId, companyId), eq(routines.originKind, OPC_DAILY_ROUTINE_ORIGIN),
        like(routines.originId, prefix + "%")))
      .orderBy(desc(routines.updatedAt), desc(routines.id));
    const visible = await issueReadSqlCondition(db, actor);
    const latestRows = rows.length ? await db.selectDistinctOn([routineRuns.routineId], {
      routineId: routineRuns.routineId, runStatus: routineRuns.status, triggeredAt: routineRuns.triggeredAt,
      issueId: issues.id, issueStatus: issues.status, issueIdentifier: issues.identifier,
    }).from(routineRuns).leftJoin(issues, and(eq(issues.id, routineRuns.linkedIssueId), eq(issues.companyId, companyId), visible))
      .where(and(eq(routineRuns.companyId, companyId), inArray(routineRuns.routineId, rows.map(row => row.routine.id))))
      .orderBy(routineRuns.routineId, desc(routineRuns.triggeredAt), desc(routineRuns.id)) : [];
    const byRoutine = new Map(latestRows.map(row => [row.routineId, row]));
    const result = new Map<string, Delegation>();
    for (const row of rows) {
      const taskId = row.routine.originId!.slice(prefix.length);
      if (result.has(taskId)) continue;
      const latest = byRoutine.get(row.routine.id);
      const [minute, hour] = row.cron?.split(" ") ?? [];
      result.set(taskId, { taskId, routineId: row.routine.id, title: row.routine.title, agentId: row.routine.assigneeAgentId,
        agentName: row.agentName, nextRunAt: row.routine.status === "active" ? row.nextRunAt?.toISOString() ?? null : null,
        issueId: latest?.issueId ?? null, issueStatus: latest?.issueStatus ?? null, issueIdentifier: latest?.issueIdentifier ?? null,
        runStatus: latest?.runStatus ?? null, lastRunAt: latest?.triggeredAt.toISOString() ?? null, scheduleState: row.routine.status,
        time: hour && minute ? hour.padStart(2, "0") + ":" + minute.padStart(2, "0") : null });
    }
    return [...result.values()];
  }

  async function apply(companyId: string, taskId: string, plan: OpcDailyPlan | null, actor: Actor) {
    const userId = actor.userId ?? "local-board";
    const originId = principalPrefix(actor) + taskId;
    const clock = plan ? localTime(plan.timeZone) : null;
    const decision = plan ? classifyDailyPlan(plan.title, plan.note) : null;
    const write = await db.transaction(async tx => {
      const store = tx as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"opc-daily:" + companyId}, 0))`);
      const access = accessService(store);
      const assignment = await access.decide({ actor, action: "tasks:assign", resource: { type: "company", companyId } });
      if (!assignment.allowed) throw forbidden(assignment.explanation);
      const [prior] = await tx.select().from(routines).where(and(eq(routines.companyId, companyId),
        eq(routines.originKind, OPC_DAILY_ROUTINE_ORIGIN), eq(routines.originId, originId)))
        .orderBy(desc(routines.updatedAt), desc(routines.id)).limit(1);
      const service = routineService(store, { heartbeat: { wakeup: async () => undefined } });
      const audit = (action: string, entityId: string) => logActivity(store, {
        companyId, actorType: "user", actorId: userId, action, entityId, entityType: "routine",
      });
      async function manual(reason: string) {
        if (prior && prior.status !== "archived") {
          await service.update(prior.id, { status: "archived", schedule: null }, { userId });
          await audit("opc.daily.stopped", prior.id);
        }
        return { routineId: null, manual: reason };
      }
      if (!plan || !decision || "manual" in decision) return manual(decision && "manual" in decision ? decision.manual : "已停止自动执行");
      const skill = decision.skill;
      const companyAgents = await tx.select().from(agents).where(eq(agents.companyId, companyId)).orderBy(agents.createdAt, agents.id);
      const roster = companyAgents.filter(agent => runnable(agent, options.localTrusted));
      let employee = roster.find(agent => agent.id === prior?.assigneeAgentId && matchesSkill(agent, skill))
        ?? roster.find(agent => matchesSkill(agent, skill))
        ?? companyAgents.find(agent => agent.metadata?.opcDailySkill === skill && agent.lifecycleState === "preparing");
      if (!employee) {
        const [company] = await tx.select({ approval: companies.requireBoardApprovalForNewAgents }).from(companies)
          .where(eq(companies.id, companyId)).for("no key update");
        const hire = await access.decide({ actor, action: "agents:create", resource: { type: "company", companyId } });
        if (!hire.allowed || company?.approval) return manual("缺少合适员工，新建岗位需要你的权限或审批。");
        const template = roster.find(agent => {
          const binding = aiConnectionBindingSchema.safeParse(agent.runtimeConfig.aiConnection);
          return binding.success ? binding.data.mode === "responsible_user" :
            options.localTrusted && !agent.runtimeConfig.aiConnection && agent.adapterType === "codex_local";
        });
        if (!template) return manual("缺少可复用的模型或运行环境，请在员工管理完成配置。");
        const skillConfig = dailySkills[skill];
        const publications: ActivityPublication[] = [];
        const binding = aiConnectionBindingSchema.safeParse(template.runtimeConfig.aiConnection);
        const { model, provider } = template.adapterConfig;
        employee = await requestAgentHireInTransaction(store, publications, companyId, {
          name: skillConfig.title, role: roleMatch[skill] ?? "general", title: skillConfig.title, capabilities: skillConfig.instructions,
          metadata: { opcDailySkill: skill }, status: "idle", adapterType: template.adapterType,
          adapterConfig: { ...(typeof model === "string" ? { model } : {}), ...(typeof provider === "string" ? { provider } : {}), timeoutSec: 600 },
          runtimeConfig: binding.success ? { aiConnection: binding.data } : {},
          defaultEnvironmentId: template.defaultEnvironmentId, budgetMonthlyCents: template.budgetMonthlyCents,
        }, { createdByUserId: userId, initialBudgetPolicyUserId: userId });
        afterTransactionCommit(() => publications.forEach(publishActivity));
        await logActivity(store, { companyId, actorType: "user", actorId: userId, action: "opc.daily.employee_created",
          entityType: "agent", entityId: employee.id });
      }
      const description = [
        "每日任务。仅使用授权、可读的资料，交付结果到这个任务。遇到权限、资料或工作量超出范围，说明原因并停止。禁止对外发送、实际发布、交易、删除或修改线上服务。",
        dailySkills[skill].instructions, "用户要求", plan.title, plan.note,
      ].filter(Boolean).join("\n\n");
      const [hour, minute] = plan.time.split(":").map(Number);
      const cronExpression = minute + " " + hour + " * * *";
      const created = !prior || prior.status === "archived";
      const routine = created ? await service.create(companyId, createRoutineSchema.parse({
        title: plan.title, description, assigneeAgentId: employee.id, priority: plan.priority, status: "active",
        concurrencyPolicy: "skip_if_active", catchUpPolicy: "skip_missed",
      }), { userId }, { origin: { kind: OPC_DAILY_ROUTINE_ORIGIN, id: originId } }) : prior;
      const [trigger] = await tx.select().from(routineTriggers).where(and(eq(routineTriggers.routineId, routine.id),
        eq(routineTriggers.kind, "schedule"), eq(routineTriggers.enabled, true), eq(routineTriggers.archived, false))).limit(1);
      if (created || routine.description !== description || routine.assigneeAgentId !== employee.id || routine.priority !== plan.priority
        || routine.status !== "active" || trigger?.cronExpression !== cronExpression || trigger.timezone !== plan.timeZone) {
        await service.update(routine.id, { title: plan.title, description, priority: plan.priority,
          assigneeAgentId: employee.id, status: "active", schedule: { cronExpression, timezone: plan.timeZone } }, { userId });
        await audit(created ? "opc.daily.created" : "opc.daily.updated", routine.id);
      }
      return { routineId: routine.id, manual: null };
    });
    if (write.routineId && plan?.runToday && clock && clock.time > plan.time) {
      const [prior] = await db.select({ at: routineRuns.triggeredAt }).from(routineRuns)
        .where(eq(routineRuns.routineId, write.routineId)).limit(1);
      if (!prior) {
        await routineService(db).runRoutine(write.routineId, { source: "manual", idempotencyKey: "opc-daily:" + clock.date }, { userId });
      }
    }
    return { manual: write.manual, delegation: (await list(companyId, actor)).find(row => row.taskId === taskId) ?? null };
  }
  return { list, apply };
}
