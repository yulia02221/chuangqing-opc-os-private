import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  agents,
  authUsers,
  heartbeatRuns,
  createDb,
  issues,
  opcVentures,
  type Db,
} from "@paperclipai/db";
import { eq } from "drizzle-orm";
import { startEmbeddedPostgresTestDatabase } from "../__tests__/helpers/embedded-postgres.js";
import { ventureOnboardSchema } from "@paperclipai/shared";
import { approvalService } from "./approvals.js";
import { documentService } from "./documents.js";
import { opcVentureService } from "./opc-venture.js";
import { founderStages } from "./opc-founder-program.js";
import { materializeIsolatedTaskDirectory } from "./isolated-task-directory.js";
import { readRunWorkspaceResult } from "./opc-run-draft.js";
import { companies } from "@paperclipai/db";

// Exercise real installation, persistence and approvals without spending an operator's model budget.
const wakeRequests: string[] = [];
vi.mock("./heartbeat.js", () => ({
  heartbeatService: () => ({ wakeup: async () => null }),
}));

describe("OPC 创业工作区", () => {
  let pg: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
  let db: Db;
  let service: ReturnType<typeof opcVentureService>;
  let venture: Awaited<
    ReturnType<ReturnType<typeof opcVentureService>["onboard"]>
  >;
  const owner = { userId: "opc-foundertest", admin: false };
  const input = ventureOnboardSchema.parse({
    companyName: "高校摄影演示公司",
    projectName: "校园摄影预约",
    profile: {
      nickname: "演示学生",
      skills: "摄影、修图、剪辑",
      budget: 2000,
      situation: "idea",
      idea: "校园摄影服务",
    },
  });
  beforeAll(async () => {
    pg = await startEmbeddedPostgresTestDatabase("opc-venture-");
    db = createDb(pg.connectionString);
    service = opcVentureService(db, () => ({
      wakeup: async (agentId) => {
        wakeRequests.push(agentId);
      },
    }));
    await db.insert(authUsers).values({
      id: owner.userId,
      name: "Founder",
      email: "founder@example.test",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    venture = await service.onboard(owner, input);
  }, 240_000);
  afterAll(async () => {
    await db?.$client.end();
    await pg?.cleanup();
  }, 60_000);

  it("imports six distinct employees, seven stages and wakes only the first assignee", async () => {
    expect(new Set(Object.values(venture.agents)).size).toBe(6);
    expect(venture.stages).toHaveLength(7);
    expect(wakeRequests).toEqual([venture.agents.research]);
    const companyAgents = await db
      .select()
      .from(agents)
      .where(eq(agents.companyId, venture.companyId));
    expect(
      companyAgents.filter((agent) =>
        Object.values(venture.agents).includes(agent.id),
      ),
    ).toHaveLength(6);
    const tasks = await db
      .select()
      .from(issues)
      .where(eq(issues.projectId, venture.projectId));
    expect(tasks.filter((task) => task.status === "backlog")).toHaveLength(6);
    expect(tasks.filter((task) => task.assigneeAgentId)).toHaveLength(1);
  });
  it("rejects simultaneous duplicate initialization and preserves a single workspace", async () => {
    const attempt = () =>
      service.onboard(owner, {
        ...input,
        companyName: " " + input.companyName + " ",
      });
    for (const result of await Promise.allSettled([attempt(), attempt()])) {
      expect(result).toMatchObject({
        status: "rejected",
        reason: { status: 409, details: { companyId: venture.companyId } },
      });
    }
    expect(
      await db
        .select()
        .from(opcVentures)
        .where(eq(opcVentures.founderId, owner.userId)),
    ).toHaveLength(1);
  });
  it("denies other founders access to the workspace and keeps absent companies empty", async () => {
    const other = { userId: "another-founder", admin: false };
    await expect(service.view(venture.companyId, other)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.profile(venture.companyId, other, {
        skills: "cross-tenant overwrite",
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await service.view(randomUUID(), other)).toEqual({
      initialized: false,
    });
  });
  it("keeps a real assigned issue retryable when dispatch fails", async () => {
    const failing = opcVentureService(db, () => ({
      wakeup: async () => {
        throw new Error("offline test adapter");
      },
    }));
    const task = await failing.task(
      venture.companyId,
      owner,
      "opportunity",
      "失败重试测试",
    );
    const [saved] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, task.id));
    expect(saved).toMatchObject({
      status: "todo",
      assigneeAgentId: venture.agents.research,
    });
    await expect(
      failing.advance(venture.companyId, owner, "diagnosis"),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("saves only verified successful run outputs without changing task state or overwriting an existing document", async () => {
    const { companyId } = venture;
    const task = await service.task(
      companyId,
      owner,
      "opportunity",
      "草稿测试任务",
    );
    const cwd = await materializeIsolatedTaskDirectory({
      companyId,
      issueId: task.id,
    });
    const source = {
      issueId: task.id,
      companyId,
      agentId: venture.agents.research!,
      scopeKind: "issue" as const,
      responsibleUserId: owner.userId,
      contextSnapshot: { paperclipWorkspace: { cwd } },
      startedAt: new Date(Date.now() - 5000),
    };
    const body = "仅供隔离测试的真实文件字节与中文。";
    await writeFile(path.join(cwd, "result.md"), body);
    const location = {
      companyId,
      issueId: task.id,
      workspace: { cwd },
      startedAt: source.startedAt,
      finishedAt: new Date(),
    };
    await expect(
      readRunWorkspaceResult({
        ...location,
        issueId: venture.stages[0]!.issueId,
      }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      readRunWorkspaceResult({ ...location, finishedAt: new Date(0) }),
    ).rejects.toMatchObject({ status: 422 });
    const [run] = await db
      .insert(heartbeatRuns)
      .values({
        ...source,
        finishedAt: new Date(),
        status: "succeeded",
        resultJson: { summary: "合成工作记录：完成待核实资料的归纳。" },
      })
      .returning();
    const input = {
      issueId: task.id,
      runId: run!.id,
      source: "workspace_result" as const,
    };
    expect(await service.runDraft(companyId, owner, input)).toMatchObject({
      body,
      key: "result",
    });
    await expect(
      service.runDraft(companyId, owner, input),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.runDraft(companyId, owner, {
        ...input,
        issueId: venture.stages[0]!.issueId,
      }),
    ).rejects.toMatchObject({ status: 404 });
    const saved = await service.runDraft(companyId, owner, {
      ...input,
      source: "summary",
    });
    expect(saved.body).toContain("合成工作记录");
    const [unchanged] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, task.id));
    expect(unchanged!.status).toBe("todo");
    const view = await service.view(companyId, owner);
    expect(view).toMatchObject({
      completedRuns: [
        { id: run!.id, issueId: task.id, agentId: venture.agents.research },
      ],
    });
    const [failed] = await db
      .insert(heartbeatRuns)
      .values({ ...source, status: "failed" })
      .returning();
    await expect(
      service.runDraft(companyId, owner, {
        ...input,
        runId: failed!.id,
        source: "summary",
      }),
    ).rejects.toMatchObject({ status: 409 });
    const [empty] = await db
      .insert(heartbeatRuns)
      .values({ ...source, status: "succeeded", resultJson: { summary: "ok" } })
      .returning();
    await expect(
      service.runDraft(companyId, owner, {
        ...input,
        runId: empty!.id,
        source: "summary",
      }),
    ).rejects.toMatchObject({ status: 422 });
  });
  it("requires a human approval of the current document revision before downstream tasks can run", async () => {
    const [stage, next] = venture.stages;
    const { companyId } = venture;
    await expect(
      service.advance(companyId, owner, stage!.key),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.task(companyId, owner, "product", ""),
    ).rejects.toMatchObject({ status: 409 });
    await db
      .update(issues)
      .set({ status: "done" })
      .where(eq(issues.id, stage!.issueId));
    const docs = documentService(db);
    const fixture = {
      issueId: stage!.issueId,
      key: "result",
      format: "markdown",
      body: "测试资料 v1",
      createdByUserId: owner.userId,
    };
    const { document } = await docs.upsertIssueDocument(fixture);
    const gate = await service.review(
      companyId,
      owner,
      stage!.key,
      "测试提交",
      document.id,
    );
    await approvalService(db).requestRevision(
      gate.id,
      owner.userId,
      "补充证据",
    );
    await expect(
      service.advance(companyId, owner, stage!.key),
    ).rejects.toMatchObject({ status: 409 });
    const resubmitted = await service.review(
      companyId,
      owner,
      stage!.key,
      "再次提交",
      document.id,
    );
    expect(resubmitted.id).toBe(gate.id);
    await approvalService(db).approve(gate.id, owner.userId);
    await docs.upsertIssueDocument({
      ...fixture,
      body: "测试资料 v2",
      baseRevisionId: document.latestRevisionId,
    });
    await expect(service.advance(companyId, owner, stage!.key)).rejects.toThrow(
      "版本",
    );
    const newGate = await service.review(
      companyId,
      owner,
      stage!.key,
      "审核新版",
      document.id,
    );
    await approvalService(db).approve(newGate.id, owner.userId);
    expect(await service.advance(companyId, owner, stage!.key)).toMatchObject({
      nextStage: next!.key,
    });
    const [downstream] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, next!.issueId));
    expect(downstream).toMatchObject({
      status: "backlog",
      assigneeAgentId: null,
    });
    expect(downstream!.description).toContain("测试资料 v2");
    expect(downstream!.description).not.toContain("测试资料 v1");
    const research = await service.direction(companyId, owner, "校园摄影服务");
    expect(
      await service.direction(companyId, owner, "校园摄影服务"),
    ).toMatchObject({ id: research.id });
    const [dependent] = await db
      .select()
      .from(issues)
      .where(eq(issues.id, next!.issueId));
    expect(dependent).toMatchObject({
      status: "blocked",
      assigneeAgentId: venture.agents.research,
    });
    await db
      .update(issues)
      .set({ status: "done" })
      .where(eq(issues.id, next!.issueId));
    await expect(
      service.review(companyId, owner, next!.key, "申请验证审核"),
    ).rejects.toThrow("真实客户反馈");
  });
  it("carries approved results across all seven stages in an isolated synthetic venture", async () => {
    const full = await service.onboard(owner, {
      ...input,
      companyName: "合成验收专用工作室",
    });
    const companyId = full.companyId;
    // Two all-Chinese company names both derive the native CMP prefix.
    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, companyId));
    expect(company!.issuePrefix).not.toEqual("CMP");
    for (const [index, stage] of full.stages.entries()) {
      if (stage.key === "growth") {
        await expect(
          service.task(companyId, owner, "content", "质量门槛测试"),
        ).rejects.toMatchObject({ status: 409 });
        const productJobs = await db
          .select()
          .from(issues)
          .where(eq(issues.parentId, full.stages[index - 1]!.issueId));
        expect(productJobs).toHaveLength(4);
        expect(productJobs.filter((job) => job.status === "todo")).toHaveLength(
          1,
        );
        for (const job of productJobs) {
          await documentService(db).upsertIssueDocument({
            issueId: job.id,
            key: "result",
            format: "markdown",
            body: "合成测试报告与产物：" + job.title,
            createdByUserId: owner.userId,
          });
          await db
            .update(issues)
            .set({ status: "done" })
            .where(eq(issues.id, job.id));
        }
      }
      if (stage.key === "validation") {
        const research = await service.direction(
          companyId,
          owner,
          "合成方向：校园摄影",
        );
        await documentService(db).upsertIssueDocument({
          issueId: research.id,
          key: "result",
          format: "markdown",
          body: "合成市场证据，仅供自动化测试",
          createdByUserId: owner.userId,
        });
        await db
          .update(issues)
          .set({ status: "done" })
          .where(eq(issues.id, research.id));
        await service.feedback(companyId, owner, {
          source: "隔离测试夹具",
          text: "合成访谈，未联系真人",
        });
      }
      const [assigned] = await db
        .select()
        .from(issues)
        .where(eq(issues.id, stage.issueId));
      expect(assigned!.assigneeAgentId).toEqual(
        full.agents[founderStages[index]!.role],
      );
      for (const previous of full.stages.slice(0, index))
        expect(assigned!.description).toContain("合成批准成果/" + previous.key);
      if (["operations", "retrospective"].includes(stage.key)) {
        expect(assigned!.description).toContain('"entryCount":0');
        expect(assigned!.description).toContain('"cashCents":0');
      }
      await documentService(db).upsertIssueDocument({
        issueId: stage.issueId,
        key: "result",
        format: "markdown",
        body: "合成批准成果/" + stage.key,
        createdByUserId: owner.userId,
      });
      await db
        .update(issues)
        .set({ status: "done" })
        .where(eq(issues.id, stage.issueId));
      const gate = await service.review(
        companyId,
        owner,
        stage.key,
        "隔离测试审核",
      );
      await approvalService(db).approve(gate.id, owner.userId);
      const advanced = await service.advance(companyId, owner, stage.key);
      expect(advanced.nextStage).toEqual(full.stages[index + 1]?.key ?? null);
    }
    const [stored] = await db
      .select()
      .from(opcVentures)
      .where(eq(opcVentures.companyId, companyId));
    expect(
      stored!.stages.every(
        (stage) => !!stage.acceptedAt && !!stage.approvedDocumentId,
      ),
    ).toBe(true);
    const [oldRun] = await db
      .insert(heartbeatRuns)
      .values({
        companyId,
        agentId: full.agents.research!,
        scopeKind: "issue",
        issueId: full.stages[0]!.issueId,
        status: "succeeded",
        responsibleUserId: owner.userId,
        resultJson: { summary: "合成旧阶段摘要测试" },
      })
      .returning();
    await expect(
      service.runDraft(companyId, owner, {
        issueId: full.stages[0]!.issueId,
        runId: oldRun!.id,
        source: "summary",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.advance(companyId, owner, "retrospective"),
    ).rejects.toMatchObject({ status: 409 });
  }, 90_000);
});
