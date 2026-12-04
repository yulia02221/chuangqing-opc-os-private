import { randomUUID, createHash } from "node:crypto";
import { and, eq, desc, inArray, isNull, sql } from "drizzle-orm";
import {
  afterTransactionCommit,
  approvals,
  companies,
  documents,
  issues,
  issueDocuments,
  heartbeatRuns,
  opcVentures,
  opcCustomers,
  opcOrders,
  opcEntries,
  type Db,
  type VentureStage,
} from "@paperclipai/db";
import type { VentureOnboard, VentureTaskKind } from "@paperclipai/shared";
import { conflict, forbidden, notFound, unprocessable } from "../errors.js";
import { accessService } from "./access.js";
import {
  logActivity,
  publishActivity,
  type ActivityPublication,
} from "./activity-log.js";
import { approvalService } from "./approvals.js";
import { companyService } from "./companies.js";
import { goalService } from "./goals.js";
import { projectService } from "./projects.js";
import { issueService } from "./issues.js";
import { issueApprovalService } from "./issue-approvals.js";
import { businessSummary } from "./opc-accounting.js";
import { documentService } from "./documents.js";
import { readRunWorkspaceResult, requireDraftBody } from "./opc-run-draft.js";
import { teamsCatalogService } from "./teams-catalog.js";
import { heartbeatService } from "./heartbeat.js";
import {
  queueIssueAssignmentWakeup,
  type IssueAssignmentWakeupDeps,
} from "./issue-assignment-wakeup.js";
import {
  currentStageIndex,
  describeFounderTask,
  founderRoles,
  founderStages,
  founderTasks,
  founderTeamRef,
} from "./opc-founder-program.js";

type Venture = typeof opcVentures.$inferSelect;
type Actor = { userId: string; admin: boolean };
type StageIssue = Pick<
  typeof issues.$inferSelect,
  "id" | "status" | "assigneeAgentId"
>;

async function operatingContext(
  store: Db,
  companyId: string,
  kind: VentureTaskKind,
) {
  if (kind !== "analysis" && kind !== "retrospective") return "";
  const [customers, orders, entries] = await Promise.all([
    store
      .select({ status: opcCustomers.status })
      .from(opcCustomers)
      .where(eq(opcCustomers.companyId, companyId)),
    store
      .select({
        id: opcOrders.id,
        amountCents: opcOrders.amountCents,
        status: opcOrders.status,
      })
      .from(opcOrders)
      .where(eq(opcOrders.companyId, companyId)),
    store
      .select({
        orderId: opcEntries.orderId,
        type: opcEntries.type,
        amountCents: opcEntries.amountCents,
      })
      .from(opcEntries)
      .where(
        and(
          eq(opcEntries.companyId, companyId),
          eq(opcEntries.currency, "CNY"),
        ),
      ),
  ]);
  const summary = businessSummary(customers, orders, entries);
  return (
    "本公司累计经营摘要（人民币分），取数时间 " +
    new Date().toISOString() +
    "\n" +
    JSON.stringify({
      ...summary,
      customerCount: customers.length,
      orderCount: orders.length,
      entryCount: entries.length,
    })
  );
}

export function assertVentureOwner(founderId: string, actor: Actor) {
  if (!actor.admin && actor.userId !== founderId)
    throw forbidden("仅创始人或实例管理员可以使用此创业工作区");
}
export function assertStageAdvance(
  stage: VentureStage,
  approvalStatus: string | null,
  issueStatus: string | undefined,
  revision: number | undefined,
) {
  if (approvalStatus !== "approved") throw conflict("此阶段仍需要人工批准");
  if (issueStatus !== "done") throw conflict("请先完成此阶段的主任务");
  if (!stage.approvedDocumentId || revision !== stage.approvedRevision)
    throw conflict("成果版本已更新，请重新提交审核");
}

export function opcVentureService(
  db: Db,
  heartbeat: () => IssueAssignmentWakeupDeps = () => heartbeatService(db),
) {
  const transact = <T>(fn: (store: Db) => Promise<T>) =>
    db.transaction((tx) => fn(tx as unknown as Db));
  const serviceAudit = (
    store: Db,
    companyId: string,
    actor: Actor,
    action: string,
    entityId: string,
  ) =>
    logActivity(store, {
      companyId,
      actorType: "user",
      actorId: actor.userId,
      action: "opc." + action,
      entityType: "project",
      entityId,
    });
  const wake = (companyId: string, actor: Actor, issue: StageIssue) =>
    afterTransactionCommit(() => {
      void queueIssueAssignmentWakeup({
        heartbeat: heartbeat(),
        issue,
        reason: "issue_assigned",
        mutation: "create",
        contextSource: "opc.venture",
        requestedByActorType: "user",
        requestedByActorId: actor.userId,
        responsibleUserId: actor.userId,
        requestedByActorCompanyId: companyId,
      });
    });
  async function getVenture(
    store: Db,
    companyId: string,
    actor: Actor,
    lock = false,
  ) {
    const q = store
      .select()
      .from(opcVentures)
      .where(eq(opcVentures.companyId, companyId));
    const [row] = await (lock ? q.for("update") : q);
    if (row) assertVentureOwner(row.founderId, actor);
    return row;
  }
  async function mutate<T>(
    companyId: string,
    actor: Actor,
    action: string,
    fn: (store: Db, row: Venture) => Promise<T>,
  ) {
    return transact(async (store) => {
      const row = await getVenture(store, companyId, actor, true);
      if (!row) throw notFound("请先完成创业初始化");
      const result = await fn(store, row);
      await serviceAudit(store, companyId, actor, action, row.projectId);
      return result;
    });
  }
  async function save(
    store: Db,
    row: Venture,
    changes: Partial<
      Pick<Venture, "profile" | "stages" | "feedback" | "direction">
    >,
  ) {
    await store
      .update(opcVentures)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(opcVentures.id, row.id));
  }
  async function addTask(
    store: Db,
    row: Venture,
    actor: Actor,
    kind: VentureTaskKind,
    brief: string,
    blockerId?: string,
  ) {
    const def = founderTasks[kind];
    const stage = row.stages[def.stage]!;
    if (row.stages.slice(0, def.stage).some((item) => !item.acceptedAt))
      throw conflict("前置阶段尚未通过审核");
    if (
      ["prototype", "develop", "test", "release"].includes(kind) &&
      !stage.acceptedAt
    )
      throw conflict("请先审批产品设计成果");
    if (
      def.stage === 4 &&
      stage.qualityIssueId &&
      (await issueStatus(store, row, {
        ...stage,
        issueId: stage.qualityIssueId,
      })) !== "done"
    )
      throw conflict("产品质量验收任务尚未完成");
    const projectIssue = await issueService(store).create(row.companyId, {
      title: def.title,
      description: describeFounderTask(
        kind,
        row.profile,
        row.direction,
        row.stages
          .filter((s) => s.acceptedAt)
          .map((s) => s.title + "\n" + s.approvedBody),
        [brief, await operatingContext(store, row.companyId, kind)]
          .filter(Boolean)
          .join("\n"),
        row.feedback,
      ),
      projectId: row.projectId,
      goalId: stage.goalId,
      parentId: stage.issueId,
      assigneeAgentId: row.agents[def.role],
      createdByUserId: actor.userId,
      responsibleUserId: actor.userId,
      priority: "medium",
      blockedByIssueIds: blockerId ? [blockerId] : [],
      status: blockerId ? "blocked" : "todo",
    });
    if (!blockerId) wake(row.companyId, actor, projectIssue);
    return projectIssue;
  }
  function active(row: Venture, key: string) {
    const idx = currentStageIndex(row.stages);
    const stage = row.stages[idx];
    if (!stage || stage.key !== key) throw conflict("请先完成当前阶段");
    return { idx, stage };
  }
  async function stageDocument(
    store: Db,
    row: Venture,
    stage: VentureStage,
    documentId?: string,
  ) {
    const filters = [
      eq(issueDocuments.companyId, row.companyId),
      eq(issueDocuments.issueId, stage.issueId),
      eq(documents.companyId, row.companyId),
    ];
    if (documentId) filters.push(eq(documents.id, documentId));
    else filters.push(eq(issueDocuments.key, "result"));
    const [doc] = await store
      .select({
        id: documents.id,
        body: documents.latestBody,
        revision: documents.latestRevisionNumber,
      })
      .from(issueDocuments)
      .innerJoin(documents, eq(issueDocuments.documentId, documents.id))
      .where(and(...filters))
      .orderBy(desc(documents.updatedAt))
      .limit(1);
    return doc;
  }
  async function issueStatus(store: Db, row: Venture, stage: VentureStage) {
    const [issue] = await store
      .select({ status: issues.status })
      .from(issues)
      .where(
        and(
          eq(issues.companyId, row.companyId),
          eq(issues.projectId, row.projectId),
          eq(issues.id, stage.issueId),
        ),
      );
    return issue?.status;
  }
  async function getApproval(store: Db, row: Venture, id: string | null) {
    if (!id) return null;
    return (
      (
        await store
          .select()
          .from(approvals)
          .where(
            and(eq(approvals.companyId, row.companyId), eq(approvals.id, id)),
          )
      )[0] ?? null
    );
  }
  return {
    onboard: (actor: Actor, input: VentureOnboard) =>
      transact(async (store) => {
        const name = input.companyName.normalize("NFKC").trim();
        const requestKey = createHash("sha256")
          .update(name.toLowerCase())
          .digest("hex");
        await store.execute(
          sql`select pg_advisory_xact_lock(hashtext(${requestKey}))`,
        );
        const [prior] = await store
          .select()
          .from(opcVentures)
          .where(
            and(
              eq(opcVentures.founderId, actor.userId),
              eq(opcVentures.requestKey, requestKey),
            ),
          );
        if (prior)
          throw conflict("这个创业工作区已经创建，请切换到已有公司", {
            companyId: prior.companyId,
            projectId: prior.projectId,
          });
        const [existing] = await store
          .select({ id: companies.id })
          .from(companies)
          .where(sql`lower(${companies.name}) = lower(${name})`);
        if (existing) throw conflict("已有同名公司，请使用其他名称");
        const company = await companyService(store).create({
          name,
          defaultResponsibleUserId: actor.userId,
          defaultDecisionOwnerUserId: actor.userId,
        });
        const access = accessService(store);
        await access.ensureMembership(
          company.id,
          "user",
          actor.userId,
          "owner",
          "active",
        );
        await access.ensureRoleDefaultGrants(
          company.id,
          actor.userId,
          "owner",
          actor.userId,
        );
        const publications: ActivityPublication[] = [];
        const catalog = teamsCatalogService(store, publications);
        const imported = await catalog.installCatalogTeam(
          company.id,
          founderTeamRef,
          {
            collisionStrategy: "skip",
            adapterOverrides: Object.fromEntries(
              founderRoles.map((slug) => [
                slug,
                {
                  adapterType: "codex_local",
                  // 员工必须在非交互模式下能直接调用 MCP 连接工具：codex exec 的
                  // approval policy 固定为 never，沙箱模式下 MCP 工具调用需要审批
                  // 却无人批准，会被全部拒绝（"requires approval, but approval
                  // policy is never"）。只有 bypass 模式能让工具自动放行。
                  adapterConfig: {
                    dangerouslyBypassApprovalsAndSandbox: true,
                    extraArgs: ["--skip-git-repo-check"],
                    timeoutSec: 900,
                  },
                },
              ]),
            ),
            actor: {
              userId: actor.userId,
              actorId: actor.userId,
              actorType: "user",
            },
          },
        );
        const employeeIds: Record<string, string> = {};
        afterTransactionCommit(() => publications.forEach(publishActivity));
        for (const key of founderRoles) {
          const employee = imported.portabilityImport.agents.find(
            (entry) => entry.slug === key,
          );
          if (!employee?.id) throw unprocessable("团队安装未完整：" + key);
          employeeIds[key] = employee.id;
        }
        const profile = Object.fromEntries(
          Object.entries(input.profile).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        );
        const goal = await goalService(store).create(company.id, {
          title: input.projectName,
          level: "company",
          status: "active",
          ownerAgentId: employeeIds.chief,
        });
        const project = await projectService(store).create(company.id, {
          name: input.projectName,
          goalId: goal.id,
          status: "in_progress",
          color: "#184D36",
          leadAgentId: employeeIds.chief,
        });
        const stages: VentureStage[] = [];
        for (const def of founderStages) {
          const first = stages.length === 0;
          const stageGoal = await goalService(store).create(company.id, {
            title: def.title,
            level: "team",
            status: first ? "active" : "planned",
            parentId: goal.id,
            ownerAgentId: employeeIds[def.role],
          });
          const issue = await issueService(store).create(company.id, {
            title: founderTasks[def.kind].title,
            projectId: project.id,
            goalId: stageGoal.id,
            description: describeFounderTask(
              def.kind,
              profile,
              profile.idea || null,
              [],
              "",
              [],
            ),
            assigneeAgentId: first ? employeeIds[def.role] : null,
            createdByUserId: actor.userId,
            responsibleUserId: actor.userId,
            blockedByIssueIds: first
              ? []
              : [stages[stages.length - 1]!.issueId],
            status: first ? "todo" : "backlog",
          });
          stages.push({
            key: def.key,
            title: def.title,
            goalId: stageGoal.id,
            issueId: issue.id,
            approvalId: null,
          });
          if (first) wake(company.id, actor, issue);
        }
        const [row] = await store
          .insert(opcVentures)
          .values({
            companyId: company.id,
            projectId: project.id,
            founderId: actor.userId,
            requestKey,
            profile,
            direction: profile.idea || null,
            agents: employeeIds,
            stages,
          })
          .returning();
        await serviceAudit(store, company.id, actor, "onboarded", project.id);
        return {
          initialized: true,
          companyId: row!.companyId,
          projectId: row!.projectId,
          agents: employeeIds,
          stages,
        };
      }),
    view: async (companyId: string, actor: Actor) => {
      const row = await getVenture(db, companyId, actor);
      if (!row) return { initialized: false };
      const visibleTasks = and(
        eq(issues.companyId, companyId),
        eq(issues.projectId, row.projectId),
        eq(issues.visibility, "open"),
        isNull(issues.privacyRootIssueId),
        isNull(issues.hiddenAt),
      );
      const completedRuns = await db
        .select({
          id: heartbeatRuns.id,
          issueId: heartbeatRuns.issueId,
          agentId: heartbeatRuns.agentId,
          finishedAt: heartbeatRuns.finishedAt,
        })
        .from(heartbeatRuns)
        .innerJoin(issues, eq(issues.id, heartbeatRuns.issueId))
        .where(
          and(
            visibleTasks,
            eq(heartbeatRuns.companyId, companyId),
            eq(heartbeatRuns.status, "succeeded"),
          ),
        )
        .orderBy(desc(heartbeatRuns.finishedAt))
        .limit(100);
      const tasks = await db
        .select({
          id: issues.id,
          title: issues.title,
          status: issues.status,
          identifier: issues.identifier,
          goalId: issues.goalId,
          assigneeAgentId: issues.assigneeAgentId,
          projectId: issues.projectId,
        })
        .from(issues)
        .where(
          and(
            eq(issues.companyId, companyId),
            eq(issues.projectId, row.projectId),
            eq(issues.visibility, "open"),
            isNull(issues.privacyRootIssueId),
            isNull(issues.hiddenAt),
          ),
        )
        .orderBy(desc(issues.createdAt));
      const approvalIds = row.stages.flatMap((s) =>
        s.approvalId ? [s.approvalId] : [],
      );
      const gates = approvalIds.length
        ? await db
            .select({ id: approvals.id, status: approvals.status })
            .from(approvals)
            .where(
              and(
                eq(approvals.companyId, companyId),
                inArray(approvals.id, approvalIds),
              ),
            )
        : [];
      return {
        initialized: true,
        companyId,
        projectId: row.projectId,
        profile: row.profile,
        direction: row.direction,
        agents: row.agents,
        feedback: row.feedback,
        completedRuns,
        tasks,
        stages: row.stages.map(({ approvedBody: _, ...s }) => ({
          ...s,
          status: tasks.find((t) => t.id === s.issueId)?.status ?? "missing",
          approvalStatus:
            gates.find((g) => g.id === s.approvalId)?.status ?? null,
        })),
      };
    },
    runDraft: (
      id: string,
      actor: Actor,
      input: {
        issueId: string;
        runId: string;
        source: "workspace_result" | "summary";
      },
    ) =>
      mutate(id, actor, "draft.saved", async (store, row) => {
        const [run] = await store
          .select({
            startedAt: heartbeatRuns.startedAt,
            finishedAt: heartbeatRuns.finishedAt,
            result: heartbeatRuns.resultJson,
            context: heartbeatRuns.contextSnapshot,
            status: heartbeatRuns.status,
            title: issues.title,
            goalId: issues.goalId,
          })
          .from(heartbeatRuns)
          .innerJoin(issues, eq(issues.id, heartbeatRuns.issueId))
          .where(
            and(
              eq(heartbeatRuns.id, input.runId),
              eq(heartbeatRuns.companyId, id),
              eq(issues.companyId, id),
              eq(issues.projectId, row.projectId),
              eq(issues.id, input.issueId),
              eq(issues.visibility, "open"),
              isNull(issues.privacyRootIssueId),
              isNull(issues.hiddenAt),
            ),
          );
        if (!run) throw notFound("找不到此项目任务的关联运行");
        const current = row.stages[currentStageIndex(row.stages)];
        if (!current || current.goalId !== run.goalId)
          throw conflict("仅可保存当前未验收阶段的任务草稿");
        if (run.status !== "succeeded")
          throw conflict("只有成功运行可导入草稿");
        const docs = documentService(store);
        const key =
          input.source === "workspace_result"
            ? "result"
            : "run-summary-" + input.runId;
        if (await docs.getIssueDocumentByKey(input.issueId, key))
          throw conflict("此草稿已存在，请在原任务中查看或编辑");
        const body =
          input.source === "summary"
            ? requireDraftBody(run.result?.summary)
            : await readRunWorkspaceResult({
                companyId: id,
                issueId: input.issueId,
                workspace: run.context?.paperclipWorkspace,
                startedAt: run.startedAt,
                finishedAt: run.finishedAt,
              });
        const saved = await docs.upsertIssueDocument({
          issueId: input.issueId,
          key,
          format: "markdown",
          body,
          createdByUserId: actor.userId,
          title:
            run.title +
            (input.source === "workspace_result"
              ? " · 工作区成果"
              : " · 运行摘要"),
          changeSummary:
            "由创始人导入，来源 " + input.source + "，原始运行 " + input.runId,
        });
        return saved.document;
      }),
    profile: (id: string, actor: Actor, patch: Record<string, string>) =>
      mutate(id, actor, "profile.updated", async (store, row) => {
        const profile = { ...row.profile, ...patch };
        await save(store, row, { profile });
        return { profile };
      }),
    feedback: (
      id: string,
      actor: Actor,
      data: { text: string; source: string },
    ) =>
      mutate(id, actor, "feedback.added", async (store, row) => {
        if (row.feedback.length >= 1000)
          throw unprocessable("此项目反馈已达上限");
        const record = {
          id: randomUUID(),
          ...data,
          recordedAt: new Date().toISOString(),
        };
        await save(store, row, { feedback: [...row.feedback, record] });
        return record;
      }),
    task: (id: string, actor: Actor, kind: VentureTaskKind, brief: string) =>
      mutate(id, actor, "task.created", (store, row) =>
        addTask(store, row, actor, kind, brief),
      ),
    direction: (id: string, actor: Actor, direction: string) =>
      mutate(id, actor, "direction.confirmed", async (store, row) => {
        if (!row.stages[0]?.acceptedAt)
          throw conflict("请先审批并推进创业诊断阶段");
        if (row.stages[1]?.acceptedAt) throw conflict("市场验证已经结束");
        const validation = row.stages[1]!;
        if (validation.researchIssueId) {
          if (row.direction !== direction)
            throw conflict("此方向已发起调研，请在对应任务中补充调整");
          return { id: validation.researchIssueId };
        }
        const research = await addTask(
          store,
          { ...row, direction },
          actor,
          "research",
          "围绕创始人本次确认的创业方向开展市场调研。",
        );
        validation.researchIssueId = research.id;
        await issueService(store).update(validation.issueId, {
          companyGuard: id,
          actorUserId: actor.userId,
          status: "blocked",
          assigneeAgentId: row.agents.research,
          blockedByIssueIds: [research.id],
          description: describeFounderTask(
            "validation",
            row.profile,
            direction,
            row.stages
              .filter((stage) => stage.acceptedAt)
              .map((stage) => stage.title + "\n" + stage.approvedBody),
            "阅读市场调研任务 " +
              research.identifier +
              " 的成果，并在获得真实访谈后分析。",
            row.feedback,
          ),
        });
        await save(store, row, { direction, stages: row.stages });
        return research;
      }),
    review: (
      id: string,
      actor: Actor,
      key: string,
      summary: string,
      docId?: string,
    ) =>
      mutate(id, actor, "review.requested", async (store, row) => {
        const { stage } = active(row, key);
        if ((await issueStatus(store, row, stage)) !== "done")
          throw conflict("阶段主任务尚未完成");
        if (stage.qualityIssueId) {
          const quality = { ...stage, issueId: stage.qualityIssueId };
          if (
            (await issueStatus(store, row, quality)) !== "done" ||
            !(await stageDocument(store, row, quality))?.body.trim()
          )
            throw conflict("产品质量任务需完成并提交实际验收报告");
        }
        if (key === "validation" && !row.feedback.length)
          throw conflict("请录入真实客户反馈后再申请市场验证审核");
        if (key === "validation") {
          if (!stage.researchIssueId)
            throw conflict("请先确认创业方向并完成市场调研");
          const study = { ...stage, issueId: stage.researchIssueId };
          if (
            (await issueStatus(store, row, study)) !== "done" ||
            !(await stageDocument(store, row, study))?.body.trim()
          )
            throw conflict("请先完成关联市场调研并提交 result 文档");
        }
        const doc = await stageDocument(store, row, stage, docId);
        if (!doc?.body.trim())
          throw conflict("请先在阶段主任务中保存一份成果文档");
        const existing = await getApproval(store, row, stage.approvalId);
        if (existing?.status === "pending") return existing;
        if (
          existing?.status === "approved" &&
          doc.id === stage.approvedDocumentId &&
          doc.revision === stage.approvedRevision
        )
          return existing;
        const payload = {
          title: stage.title + "成果验收",
          summary,
          documentId: doc.id,
          revision: doc.revision,
          issueId: stage.issueId,
          projectId: row.projectId,
          recommendedAction: "在任务中核对提交版本，然后批准或退回修改。",
        };
        const svc = approvalService(store);
        const approval =
          existing?.status === "revision_requested"
            ? await svc.resubmit(existing.id, payload)
            : await svc.create(id, {
                type: "request_board_approval",
                requestedByUserId: actor.userId,
                payload,
              });
        if (!approval) throw conflict("审批记录已变更，请刷新");
        await issueApprovalService(store).link(stage.issueId, approval.id, {
          userId: actor.userId,
        });
        stage.approvalId = approval.id;
        stage.approvedDocumentId = doc.id;
        stage.approvedRevision = doc.revision;
        await save(store, row, { stages: row.stages });
        return approval;
      }),
    advance: (id: string, actor: Actor, key: string) =>
      mutate(id, actor, "stage.advanced", async (store, row) => {
        const { idx, stage } = active(row, key);
        const gate = await getApproval(store, row, stage.approvalId);
        const doc = stage.approvedDocumentId
          ? await stageDocument(store, row, stage, stage.approvedDocumentId)
          : null;
        assertStageAdvance(
          stage,
          gate?.status ?? null,
          await issueStatus(store, row, stage),
          doc?.revision,
        );
        stage.acceptedAt = new Date().toISOString();
        stage.approvedBody = doc!.body;
        await goalService(store).update(stage.goalId, { status: "achieved" });
        const next = row.stages[idx + 1];
        if (next) {
          const def = founderStages[idx + 1]!;
          if (key === "product") {
            let blocker: string | undefined;
            for (const kind of [
              "prototype",
              "develop",
              "test",
              "release",
            ] as const) {
              const job = await addTask(
                store,
                row,
                actor,
                kind,
                blocker
                  ? "读取依赖任务 " +
                      blocker +
                      " 的真实产物，验收失败应标记阻塞并创建修复任务。"
                  : "基于本阶段已审核的产品设计生成可运行原型。",
                blocker,
              );
              blocker = job.id;
              if (kind === "test") next.qualityIssueId = job.id;
            }
          }
          const nextIssue = await issueService(store).update(next.issueId, {
            status:
              next.key === "validation"
                ? "backlog"
                : next.qualityIssueId
                  ? "blocked"
                  : "todo",
            ...(next.qualityIssueId
              ? { blockedByIssueIds: [next.qualityIssueId] }
              : {}),
            assigneeAgentId:
              next.key === "validation" ? null : row.agents[def.role],
            actorUserId: actor.userId,
            companyGuard: id,
            description: describeFounderTask(
              def.kind,
              row.profile,
              row.direction,
              row.stages
                .filter((s) => s.acceptedAt)
                .map((s) => s.title + "\n" + s.approvedBody),
              await operatingContext(store, id, def.kind),
              row.feedback,
            ),
          });
          if (!nextIssue) throw notFound("下一阶段主任务不存在");
          await goalService(store).update(next.goalId, { status: "active" });
          if (!next.qualityIssueId) wake(id, actor, nextIssue);
        }
        await save(store, row, { stages: row.stages });
        return { advanced: key, nextStage: next?.key ?? null };
      }),
  };
}
