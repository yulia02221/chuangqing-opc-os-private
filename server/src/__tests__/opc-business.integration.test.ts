import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import express from "express";
import request from "supertest";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import {
  companies,
  agents,
  projects,
  issueComments,
  issueThreadInteractions,
  heartbeatRuns,
  approvals,
  issueApprovals,
  authUsers,
  companyMemberships,
  createDb,
  issues,
  opcTeamMessages,
  startEmbeddedPostgresTestDatabase,
} from "@paperclipai/db";
import { eq } from "drizzle-orm";
import { opcBusinessRoutes } from "../routes/opc-business.js";
import { opcTeamRoutes } from "../routes/opc-teams.js";
import { issueService } from "../services/issues.js";
import { documentService } from "../services/documents.js";
import { opcChatService } from "../services/opc-chat.js";
import type { lookupChatSources } from "../services/opc-chat-search.js";
import { aiConnectionService } from "../services/ai-connections.js";
import { fastResponseReceipt, type runTextGenerationProvider } from "../services/fast-response-provider.js";
import { errorHandler } from "../middleware/error-handler.js";
import { createLocalDiskStorageProvider } from "../storage/local-disk-provider.js";
import { createStorageService } from "../storage/service.js";
import { materializeIsolatedTaskDirectory } from "../services/isolated-task-directory.js";
import { prepareOpcFileHandoff } from "../services/heartbeat/opc-file-handoff.js";
import { issueThreadInteractionService } from "../services/issue-thread-interactions.js";
import { makeOpcWordDocument, WORD_CONTENT_TYPE } from "../services/opc-word-output.js";

let database: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>>;
let db: ReturnType<typeof createDb>;
let first: string;
let second: string;
let fileDirectory: string;
let storage: ReturnType<typeof createStorageService>;
const app = express();
const wakeup = vi.fn<import("../services/issue-assignment-wakeup.js").IssueAssignmentWakeupDeps["wakeup"]>(async () => ({}));
const generateReply = vi.fn<typeof runTextGenerationProvider>(async input => {
  const prompt = JSON.parse(input.prompt);
  const text = `你好，我是${prompt.员工}。`;
  return { text, noProviderWork: true, receipt: fastResponseReceipt() };
});
const lookupSources = vi.fn<typeof lookupChatSources>();
const base = (id: string) => "/api/companies/" + id + "/opc/business";
beforeAll(async () => {
  database = await startEmbeddedPostgresTestDatabase("opc-business-test-");
  db = createDb(database.connectionString);
  fileDirectory = await mkdtemp(join(tmpdir(), "opc-attachments-"));
  storage = createStorageService(createLocalDiskStorageProvider(fileDirectory));
  const fixtures = await db
    .insert(companies)
    .values(
      ["一", "二"].map((name) => ({
        name: "自动验收公司" + name,
        issuePrefix: randomUUID().slice(0, 8),
      })),
    )
    .returning();
  first = fixtures[0]!.id;
  second = fixtures[1]!.id;
  await db.insert(authUsers).values({ id: "opc-acceptance-user", name: "测试创始人", email: "opc-team@example.test", createdAt: new Date(), updatedAt: new Date() });
  await db.insert(companyMemberships).values(
    fixtures.map(({ id }) => ({
      companyId: id,
      principalType: "user",
      principalId: "opc-acceptance-user",
      membershipRole: "owner",
      status: "active",
    })),
  );
  app.use(express.json(), (req, _res, next) => {
    const companyId =
      req.get("x-fixture-company") === "second" ? second : first;
    req.actor = {
      type: "board",
      userId: req.get("x-fixture-user") ?? "opc-acceptance-user",
      source: "session",
      companyIds: [companyId],
      memberships: [{ companyId, membershipRole: req.get("x-fixture-role") === "viewer" ? "viewer" : "owner", status: "active" }],
    };
    next();
  });
  app.use("/api", opcBusinessRoutes(db));
  app.use("/api", opcTeamRoutes(db, { heartbeat: () => ({ wakeup }), chat: opcChatService(db, generateReply, lookupSources, storage), storage }));
  app.use(errorHandler);
}, 180_000);
afterAll(async () => {
  await db?.$client.end({ timeout: 1 });
  await database?.cleanup();
  if (fileDirectory) await rm(fileDirectory, { recursive: true, force: true });
}, 60_000);
it("keeps team rosters, edits, assignments and replies scoped, durable and safe to retry", async () => {
  const [employee, other, outsider] = await db.insert(agents).values([
    { companyId: first, name: "研究员" }, { companyId: first, name: "设计师" }, { companyId: second, name: "其他组织员工" },
  ]).returning();
  const base = `/api/companies/${first}/opc/teams`;
  const member = { agentId: employee!.id, role: "行业研究", position: { x: 300, y: 120 } };
  const create = { name: "研究组", description: "", requestId: randomUUID(), members: [member] };
  await request(app).post(base).set("x-fixture-role", "viewer").send(create).expect(403);
  await request(app).post(base).send({ ...create, members: [{ ...member, agentId: outsider!.id }] }).expect(422);
  const results = await Promise.all([request(app).post(base).send(create), request(app).post(base).send(create)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  const team = results[0]!.body;
  expect(results[1]!.body.id).toBe(team.id);
  const url = `${base}/${team.id}`;
  const chat = url + "/messages";
  await request(app).get(chat).set("x-fixture-company", "second").expect(403);
  await request(app).get(`/api/companies/${second}/opc/teams/${team.id}/messages`).set("x-fixture-company", "second").expect(404);
  expect((await request(app).get(chat).expect(200)).body).toEqual({ messages: [], hasMore: false });
  const edit = { name: "项目组", description: "团队职能示例", members: [member], center: { x: 23, y: 88 }, expectedUpdatedAt: team.updatedAt };
  const edits = await Promise.all([request(app).patch(url).send(edit), request(app).patch(url).send({ ...edit, name: "新研究组" })]);
  expect(edits.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await request(app).get(base).expect(200)).body[0].members[0]).toEqual(member);
  const task = { requestId: randomUUID(), kind: "task", title: "原标题", body: "整理周报", assigneeAgentId: employee!.id };
  await request(app).post(chat).send({ ...task, assigneeAgentId: other!.id }).expect(422);
  const sent = await Promise.all([request(app).post(chat).send(task), request(app).post(chat).send(task)]);
  expect(sent.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(sent[0]!.body.issueId).toBe(sent[1]!.body.issueId);
  expect(sent[0]!.body).toMatchObject({ issueTitle: "原标题", authorName: "测试创始人", assigneeAgentId: employee!.id, issueStatus: "todo" });
  await request(app).post(chat).send({ ...task, body: "另一项任务" }).expect(409);
  expect(wakeup).toHaveBeenCalledTimes(1);
  const legacy = await issueService(db).create(first, { title: "旧版群聊", description: "历史", assigneeAgentId: employee!.id,
    originKind: "opc_team_chat", originId: team.id, status: "todo", allowDuplicate: true });
  const [legacyMessage] = await db.insert(opcTeamMessages).values({
    companyId: first, teamId: team.id, requestId: randomUUID(), requestHash: "fixture", kind: "text", body: "有哪些客户反馈？",
    authorUserId: "opc-acceptance-user", authorName: "测试创始人", recipientAgentId: employee!.id, issueId: legacy.id,
  }).returning();
  expect(wakeup).toHaveBeenCalledTimes(1);
  const normalTasks = await issueService(db).list(first);
  expect(normalTasks.map((t) => t.id)).toContain(sent[0]!.body.issueId);
  expect(normalTasks.map((t) => t.id)).not.toContain(legacy.id);
  const assigned = await issueService(db).getById(sent[0]!.body.issueId);
  for (const part of ["整理周报", "团队职能示例", "研究员：行业研究"]) expect(assigned?.description).toContain(part);
  const [response,,progress] = await db.insert(issueComments).values([
    { companyId: first, issueId: legacy.id, authorAgentId: employee!.id, body: "两位客户希望支持导出", createdAt: new Date(Date.now() + 100) },
    { companyId: first, issueId: legacy.id, authorAgentId: other!.id, body: "不属于这位接收者" },
    { companyId: first, issueId: sent[0]!.body.issueId, authorAgentId: employee!.id, body: "任务进度已更新" },
  ]).returning();
  const latest = (await request(app).get(chat + "?limit=1").expect(200)).body;
  expect(latest.hasMore).toBe(true);
  expect(latest.messages).toEqual([expect.objectContaining({ id: response!.id, authorAgentId: employee!.id, body: "两位客户希望支持导出", replyToId: legacyMessage!.id, legacyTaskReply: true })]);
  const previous = (await request(app).get(chat + "?before=" + response!.id).expect(200)).body;
  expect(previous.messages.map((m: { id: string }) => m.id)).toEqual([sent[0]!.body.id, legacyMessage!.id, progress!.id]);
  expect(previous.messages[2].replyToId).toBe(sent[0]!.body.id);
  await db.update(issues).set({ visibility: "private" }).where(eq(issues.id, legacy.id));
  const hidden = (await request(app).get(chat).expect(200)).body;
  expect(hidden.messages).toHaveLength(3);
  expect(hidden.messages[1].issueId).toBeNull();
  await request(app).get(chat + "?before=" + response!.id).expect(404);
  const [privateProject] = await db.insert(projects).values({ companyId: first, name: "私有项目", visibility: "private" }).returning();
  await db.update(issues).set({ projectId: privateProject!.id }).where(eq(issues.id, sent[0]!.body.issueId));
  const privateHistory = (await request(app).get(chat).expect(200)).body.messages;
  expect(privateHistory).toHaveLength(2);
  expect(privateHistory.every((m: { issueId: string | null }) => !m.issueId)).toBe(true);
}, 90_000);
it("saves standalone group and direct chat replies without waking tasks, and retries only the failed recipient", async () => {
  const userId = "opc-acceptance-user";
  const [analyst, designer, paused] = await db.insert(agents).values([
    { companyId: first, name: "财务分析师", adapterType: "codex_local", adapterConfig: { model: "deepseek-flash" } },
    { companyId: first, name: "界面设计师", adapterType: "codex_local", adapterConfig: { model: "deepseek-flash" } },
    { companyId: first, name: "暂停员工", status: "paused" },
  ]).returning();
  const active = [analyst!, designer!];
  const connection = await aiConnectionService(db).save(first, userId, {
    name: "测试连接", provider: "openai", method: "api_key", ownership: "shared", apiKey: "fixture-account",
    routing: { kind: "gateway", protocol: "responses", auth: "bearer", baseUrl: "https://provider.example.test", models: [] },
    agentIds: active.map(agent => agent.id), allAgents: false,
  }, "fixture-account");
  for (const agent of active) await db.update(agents).set({ runtimeConfig: { aiConnection: { ...connection, mode: "shared", provider: "openai", method: "api_key" } } }).where(eq(agents.id, agent.id));
  const before = wakeup.mock.calls.length;
  const base = `/api/companies/${first}/opc/teams`;
  const team = await request(app).post(base).send({
    name: "聊天验收", members: [...active, paused!].map(({ id }) => ({ agentId: id })), requestId: randomUUID(),
  }).expect(201);
  const room = base + "/" + team.body.id + "/messages";
  const audience = { requestId: randomUUID(), kind: "text", body: "分别介绍一下你们" };
  const sent = await request(app).post(room).send(audience).expect(201);
  expect(sent.body.issueId).toBeNull();
  expect(sent.body.replies.map((r: { agentId: string }) => r.agentId).sort()).toEqual(active.map(agent => agent.id).sort());
  expect((await request(app).post(room).send(audience).expect(200)).body.id).toBe(sent.body.id);
  await vi.waitFor(async () => {
    const feed = (await request(app).get(room).expect(200)).body.messages;
    expect(feed.filter((m: { replyToId: string }) => m.replyToId === sent.body.id)).toHaveLength(2);
  }, { timeout: 10000 });

  generateReply.mockRejectedValueOnce(new Error("fixture timeout"));
  const target = await request(app).post(room).send({ kind: "text", requestId: randomUUID(), body: "＠财务分析师介绍一下自己" }).expect(201);
  expect(target.body.replies).toEqual([expect.objectContaining({ agentId: analyst!.id })]);
  const jobId = target.body.replies[0].id;
  await vi.waitFor(async () => {
    const feed = (await request(app).get(room).expect(200)).body.messages;
    expect(feed.find((m: { id: string }) => m.id === target.body.id).replies[0].status).toBe("failed");
  }, { timeout: 10000 });
  await request(app).post(base + "/replies/" + jobId + "/retry").send({}).expect(202);
  await vi.waitFor(async () => {
    const feed = (await request(app).get(room).expect(200)).body.messages;
    expect(feed.filter((m: { replyToId: string }) => m.replyToId === target.body.id)).toEqual([
      expect.objectContaining({ authorAgentId: analyst!.id, body: "你好，我是财务分析师。" }),
    ]);
  }, { timeout: 10000 });
  await request(app).post(room).send({ kind: "text", requestId: randomUUID(), body: "@暂停员工 请介绍一下自己" }).expect(422);

  const chat = await issueService(db).create(first, {
    title: "Chat with 财务分析师", status: "in_review", assigneeAgentId: analyst!.id,
    conversationAgentId: analyst!.id, conversationUserId: userId, conversationState: "waiting", createdByUserId: userId,
  });
  const direct = base + "/direct/" + analyst!.id;
  const message = { conversationId: chat.id, requestId: randomUUID(), body: "你是谁？" };
  const accepted = await request(app).post(direct + "/messages").send(message).expect(201);
  expect((await request(app).post(direct + "/messages").send(message).expect(200)).body.messageId).toBe(accepted.body.messageId);
  await vi.waitFor(async () => {
    const replies = (await request(app).get(direct + "/replies/" + chat.id).expect(200)).body;
    expect(replies).toEqual([expect.objectContaining({ status: "answered", messageId: accepted.body.messageId })]);
    expect((await issueService(db).listComments(chat.id)).map(c => c.body)).toEqual(expect.arrayContaining(["你是谁？", "你好，我是财务分析师。"]));
  }, { timeout: 10000 });
  await request(app).get(direct + "/replies/" + chat.id).set("x-fixture-user", "other-user").expect(404);
  expect(wakeup.mock.calls.length).toBe(before);
}, 35000);
it("stores scoped private and team chat search progress alongside the sourced replies", async () => {
  const userId = "opc-acceptance-user";
  const [employee] = await db.insert(agents).values({ companyId: first, name: "新闻验收员工" }).returning();
  const base = `/api/companies/${first}/opc/teams`;
  const direct = base + "/direct/" + employee!.id;
  const chat = await issueService(db).create(first, {
    title: "Chat with 新闻验收员工", status: "in_review", assigneeAgentId: employee!.id,
    conversationAgentId: employee!.id, conversationUserId: userId, conversationState: "waiting", createdByUserId: userId,
  });
  const sourceReply = { search: { kind: "news", status: "done", sources: ["中国新闻网"], count: 1 },
    body: "1. [新闻标题](https://www.chinanews.com.cn/article.shtml)" } as const;
  const done = { ...sourceReply, search: { ...sourceReply.search, sources: [...sourceReply.search.sources] } };
  const waiting = Promise.withResolvers<typeof done>();
  lookupSources.mockImplementationOnce(() => waiting.promise).mockResolvedValueOnce(done);
  const beforeTextCalls = generateReply.mock.calls.length;
  try {
    const message = { conversationId: chat.id, requestId: randomUUID(), body: "帮我查一下最近的新闻" };
    const sent = await request(app).post(direct + "/messages").send(message).expect(201);
    await vi.waitFor(async () => {
      const { body } = await request(app).get(direct + "/replies/" + chat.id).expect(200);
      expect(body[0]).toMatchObject({ status: "running", messageId: sent.body.messageId, search: { kind: "news", status: "searching" } });
    });
    waiting.resolve(done);
    await vi.waitFor(async () => {
      const { body } = await request(app).get(direct + "/replies/" + chat.id).expect(200);
      expect(body[0]).toMatchObject({ status: "answered", messageId: sent.body.messageId, search: done.search });
    });
    expect((await issueService(db).listComments(chat.id)).map(c => c.body)).toContain(done.body);
    const team = await request(app).post(base).send({ name: "新闻验收组", members: [{ agentId: employee!.id }], requestId: randomUUID() }).expect(201);
    const room = base + "/" + team.body.id + "/messages";
    const sentGroup = await request(app).post(room).send({ kind: "text", body: "@新闻验收员工 查今天国际新闻", requestId: randomUUID() }).expect(201);
    await vi.waitFor(async () => {
      const feed = (await request(app).get(room).expect(200)).body.messages;
      expect(feed.find((m: { id: string }) => m.id === sentGroup.body.id)?.replies[0]).toMatchObject({ status: "answered", search: done.search });
      expect(feed.find((m: { replyToId: string }) => m.replyToId === sentGroup.body.id)?.body).toBe(done.body);
    });
    expect(lookupSources).toHaveBeenCalledWith({ kind: "news", query: "", days: 7 });
    expect(lookupSources).toHaveBeenCalledWith({ kind: "news", query: "国际", days: 1 });
    expect(generateReply.mock.calls.length).toBe(beforeTextCalls);
  } finally { waiting.resolve(done); }
}, 15000);

it("runs native tools on the selected employee's uploaded data and publishes a real scoped download", async () => {
  const userId = "opc-acceptance-user";
  const [agent] = await db.insert(agents).values({
    companyId: first, name: "附件分析员工", adapterType: "codex_local", adapterConfig: { model: "deepseek-flash" },
  }).returning();
  const connection = await aiConnectionService(db).save(first, userId, {
    name: "附件验收连接", provider: "openai", method: "api_key", ownership: "shared", apiKey: "fixture-attachment",
    routing: { kind: "gateway", protocol: "responses", auth: "bearer", baseUrl: "https://provider.example.test", models: [] },
    agentIds: [agent!.id], allAgents: false,
  }, "fixture-attachment");
  await db.update(agents).set({ runtimeConfig: { aiConnection: { ...connection, mode: "shared", provider: "openai", method: "api_key" } } }).where(eq(agents.id, agent!.id));
  const conversation = await issueService(db).create(first, {
    title: "附件验证私聊", status: "in_review", assigneeAgentId: agent!.id,
    conversationAgentId: agent!.id, conversationUserId: userId, conversationState: "waiting", createdByUserId: userId,
  });
  const base = `/api/companies/${first}/opc/teams`;
  const direct = base + "/direct/" + agent!.id;
  const data = { conversationId: conversation.id, requestId: randomUUID(), body: "读取附件，核算金额并生成文本成果。" };
  const source = "金额\n120.10\n80.20\n50.30\n";
  generateReply.mockImplementationOnce(async input => {
    const { tools } = input.execution!;
    const [file] = JSON.parse(input.prompt).本条附件;
    const call = (name: string, args: unknown) => tools[name]!.execute!(args as never, { toolCallId: "fixture-" + name, messages: [] } as never);
    const read = await call("read_attachment", { fileId: file.id }) as { content: string };
    expect(read.content).toBe(source);
    const result = await call("calculate_sum", { values: read.content.trim().split("\n").slice(1) }) as { total: string };
    await call("create_document", { filename: "native-agent-result", format: "txt", content: `合计 ${result.total} 元` });
    return { text: `已核算。 [无效链接](/api/companies/${first}/opc/teams/replies/fabricated/files/result.txt)`, receipt: fastResponseReceipt(), noProviderWork: true };
  });
  const send = (text: string) => request(app).post(direct + "/messages")
    .field("payload", JSON.stringify(data)).attach("files", Buffer.from(text), { filename: "orders.csv", contentType: "text/csv" });
  await send(source).expect(201);
  await send(source).expect(200);
  await send("金额\n1").expect(409);
  const repliesUrl = direct + "/replies/" + conversation.id;
  const reply = await vi.waitFor(async () => {
    const { body } = await request(app).get(repliesUrl).expect(200);
    expect(body[0]).toMatchObject({ status: "answered", execution: { steps: [
      { tool: "read", status: "done" }, { tool: "calculate", status: "done" }, { tool: "create", status: "done" },
    ] } });
    return body[0];
  }, { timeout: 10000 });
  expect(JSON.stringify(reply)).not.toContain("objectKey");
  const url = base + "/replies/" + reply.id + "/files/" + reply.execution.outputs[0].id;
  const comments = await issueService(db).listComments(conversation.id);
  expect(comments.find(comment => comment.authorAgentId === agent!.id)?.body).toBe(`已核算。\n\n[下载 native-agent-result.txt](${url})`);
  const file = await request(app).get(url).expect(200);
  expect(file.text).toBe("合计 250.6 元");
  const preview = await request(app).get(url + "?preview=1").expect(200);
  expect(preview.text).toBe("合计 250.6 元");
  expect(String(preview.headers["content-disposition"])).toContain("inline");
  await request(app).get(url).set("x-fixture-user", "other-user").expect(404);
  await request(app).get(url.replace(first, second)).set("x-fixture-company", "second").expect(404);
}, 18000);
it("projects current approvals only from this group's readable, explicitly linked work", async () => {
  const [employee] = await db.insert(agents).values({ companyId: first, name: "审批验收员工" }).returning();
  const base = `/api/companies/${first}/opc/teams`;
  async function makeGroup(name: string) {
    const group = await request(app).post(base).send({ name, members: [{ agentId: employee!.id }], requestId: randomUUID() }).expect(201);
    return base + "/" + group.body.id + "/messages";
  }
  function assign(url: string, title: string) {
    return request(app).post(url).send({ kind: "task", body: "", title, assigneeAgentId: employee!.id, requestId: randomUUID() }).expect(201);
  }
  const group = await makeGroup("审批测试组");
  const unrelated = await makeGroup("同一员工的其他组");
  const task = (await assign(group, "样品采购")).body;
  const task2 = (await assign(group, "样品验收")).body;
  const other = (await assign(unrelated, "其他项目采购")).body;
  const [approval, foreign, claimed, unreadable] = await db.insert(approvals).values([
    { companyId: first, type: "request_board_approval", payload: { title: "审批表原文仅在详情展示" } },
    { companyId: first, type: "request_board_approval", payload: {} },
    { companyId: first, type: "request_board_approval", payload: { issueId: task.issueId } },
    { companyId: first, type: "request_board_approval", payload: { sourceIssueId: randomUUID() } },
  ]).returning();
  const link = (issueId: string, approvalId: string) => ({ companyId: first, issueId, approvalId });
  await db.insert(issueApprovals).values([
    link(task.issueId, approval!.id), link(task2.issueId, approval!.id), link(other.issueId, foreign!.id), link(task.issueId, unreadable!.id),
  ]);
  const cards = async (url: string) => {
    const result = (await request(app).get(url).expect(200)).body.messages as Array<{ id: string; kind: string; issueId: string; approval?: { status: string } }>;
    return result.filter(m => m.kind === "approval");
  };
  const initial = await cards(group);
  expect(initial.map(m => m.id)).toEqual([approval!.id]);
  expect([task.issueId, task2.issueId]).toContain(initial[0]!.issueId);
  expect(initial[0]!.approval).toEqual({ type: "request_board_approval", status: "pending" });
  expect(JSON.stringify(initial)).not.toContain("审批表原文");
  expect(initial.map(m => m.id)).not.toContain(claimed!.id);
  expect((await cards(unrelated)).map(m => m.id)).toEqual([foreign!.id]);
  await request(app).get(unrelated + "?before=" + approval!.id).expect(404);
  await db.update(approvals).set({ status: "revision_requested", updatedAt: new Date() }).where(eq(approvals.id, approval!.id));
  expect((await cards(group + "?limit=1"))[0]).toMatchObject({ id: approval!.id, approval: { status: "revision_requested" } });
  const previous = (await request(app).get(group + "?before=" + approval!.id).expect(200)).body.messages;
  expect(previous.map((m: { id: string }) => m.id)).toEqual([task.id, task2.id]);
  await db.delete(issueApprovals).where(eq(issueApprovals.approvalId, approval!.id));
  expect(await cards(group)).toEqual([]);
  await db.update(issues).set({ visibility: "private" }).where(eq(issues.id, other.issueId));
  expect(await cards(unrelated)).toEqual([]);
}, 90_000);
it("creates a single private assignment and a native task card only in the participant's conversation", async () => {
  const [agent] = await db.insert(agents).values({ companyId: first, name: "私聊负责人" }).returning();
  const chat = await issueService(db).create(first, { title: "私聊", assigneeAgentId: agent!.id,
    conversationAgentId: agent!.id, conversationUserId: "opc-acceptance-user", createdByUserId: "opc-acceptance-user",
    status: "in_review", conversationState: "waiting" });
  const url = `/api/companies/${first}/opc/teams/direct/${agent!.id}/tasks`;
  const data = { conversationId: chat.id, requestId: randomUUID(), title: "私有任务", body: "私聊任务原文" };
  await request(app).post(url).set("x-fixture-user", "other-member").send(data).expect(404);
  const results = await Promise.all([request(app).post(url).send(data), request(app).post(url).send(data)]);
  expect(results.map((r) => r.status).sort(), JSON.stringify(results.map((r) => r.body))).toEqual([200, 201]);
  const receipt = results[0]!.body;
  expect(results[1]!.body).toEqual(receipt);
  const [comment] = await db.select().from(issueComments).where(eq(issueComments.id, receipt.commentId));
  expect(comment?.issueId).toBe(chat.id);
  expect(comment?.metadata?.sections[0]?.rows[0]).toMatchObject({ type: "issue_link", issueId: receipt.issueId });
  expect(await issueService(db).getById(receipt.issueId)).toMatchObject({ visibility: "private", description: data.body, assigneeAgentId: agent!.id });
  await request(app).post(url).send({ ...data, title: "修改请求" }).expect(409);
}, 60_000);
it("returns real Word links only from the current visible group or private conversation", async () => {
  const [employee] = await db.insert(agents).values({ companyId: first, name: "文件验收员" }).returning();
  const agentId = employee!.id;
  const userId = "opc-acceptance-user";
  const teams = `/api/companies/${first}/opc/teams`;
  const team = (await request(app).post(teams).send({
    name: "文件交付群", members: [{ agentId }], requestId: randomUUID(),
  }).expect(201)).body;
  const messages = `${teams}/${team.id}/messages`;
  const sendTask = async (title: string) => (await request(app).post(messages).send({
    kind: "task", body: title, title, assigneeAgentId: agentId, requestId: randomUUID(),
  }).expect(201)).body;
  const sharedTask = await sendTask("群内报告");
  const hiddenTask = await sendTask("已私密的报告");
  await db.update(issues).set({ visibility: "private" }).where(eq(issues.id, hiddenTask.issueId));

  async function attachWord(taskId: string, name: string) {
    const data = await storage.putFile({ companyId: first, namespace: `issues/${taskId}`, originalFilename: name,
      contentType: WORD_CONTENT_TYPE, body: makeOpcWordDocument("验收报告") });
    return issueService(db).createAttachment({ ...data, issueId: taskId, createdByAgentId: agentId });
  }
  const visible = await attachWord(sharedTask.issueId, "群内[报告].docx");
  const hidden = await attachWord(hiddenTask.issueId, "私密报告.docx");
  const chat = await issueService(db).create(first, { title: "验收私聊", assigneeAgentId: agentId,
    conversationAgentId: agentId, conversationUserId: userId, createdByUserId: userId, status: "in_review", conversationState: "waiting",
  });
  const privateUrl = `${teams}/direct/${agentId}`;
  const privateTask = (await request(app).post(privateUrl + "/tasks").send({
    conversationId: chat.id, title: "私聊报告", body: "保存报告", requestId: randomUUID(),
  }).expect(201)).body;
  const privateFile = await attachWord(privateTask.issueId, "私聊报告.docx");
  const docs = documentService(db);
  for (const [taskId, key] of [[sharedTask.issueId, "research"], [hiddenTask.issueId, "private-result"], [privateTask.issueId, "dm-result"]]) {
    await docs.upsertIssueDocument({ issueId: taskId, key, title: key, format: "markdown", body: "验收样例", createdByAgentId: agentId });
  }
  const generatedBefore = generateReply.mock.calls.length;

  const groupReply = async (body: string) => {
    const sent = (await request(app).post(messages).send({ kind: "text", body, requestId: randomUUID() }).expect(201)).body;
    let text = "";
    await vi.waitFor(async () => {
      const current = (await request(app).get(messages).expect(200)).body;
      text = current.messages.find((message: { replyToId: string }) => message.replyToId === sent.id)?.body ?? "";
      expect(text).toBeTruthy();
    });
    return text;
  };
  const listing = await groupReply("附件与成果在哪");
  expect(listing).toContain(visible.id);
  expect(listing).toContain("群内\\[报告\\].docx");
  expect(listing).not.toContain(hidden.id);
  expect(listing).not.toContain(privateFile.id);
  expect(listing).toContain(`/workbench/team/issues/${sharedTask.issueIdentifier}#document-research`);
  expect(listing).not.toMatch(/#document-(private-result|dm-result)/u);
  const word = await groupReply("你把word文档发我");
  expect(word).toContain(`/api/attachments/${visible.id}/content?download=1`);
  expect(word).not.toContain("#document-research");
  expect(await groupReply(`把 ${hiddenTask.issueIdentifier} 的 Word 文档发我`)).toContain("还没有可下载的 Word 文档");
  await request(app).post(privateUrl + "/messages").send({
    conversationId: chat.id, body: "你把word文档发我", requestId: randomUUID(),
  }).expect(201);
  await vi.waitFor(async () => {
    const comments = await db.select().from(issueComments).where(eq(issueComments.issueId, chat.id));
    const answer = comments.find(comment => comment.authorAgentId === agentId);
    expect(answer?.body).toContain(privateFile.id);
    expect(answer?.body).not.toContain(visible.id);
  });
  expect(generateReply.mock.calls.length).toBe(generatedBefore);
}, 60_000);
it("persists the uploaded bytes before waking the task owner and safely replays an upload", async () => {
  const [employee] = await db.insert(agents).values({ companyId: first, name: "附件验收员" }).returning();
  const teams = `/api/companies/${first}/opc/teams`;
  const team = await request(app).post(teams).send({
    name: "附件验收群", members: [{ agentId: employee!.id }], requestId: randomUUID(),
  }).expect(201);
  const chat = teams + "/" + team.body.id + "/messages";
  const payload = {
    kind: "task", title: "汇总收入", body: "请汇总这份表格。", assigneeAgentId: employee!.id, requestId: randomUUID(),
  };
  const bytes = Buffer.from("item,amount\nA,75\nB,50\n");
  const send = (body = bytes, data: unknown = payload) => request(app).post(chat)
    .field("payload", JSON.stringify(data)).attach("files", body, { filename: "测试收入.csv", contentType: "text/csv" });
  const before = wakeup.mock.calls.length;
  const accepted = (await send().expect(201)).body;
  const [attachment] = await issueService(db).listAttachments(accepted.issueId);
  expect(attachment).toMatchObject({ originalFilename: "测试收入.csv", byteSize: bytes.length });
  expect(await buffer((await storage.getObject(first, attachment!.objectKey)).stream)).toEqual(bytes);
  expect(wakeup.mock.lastCall).toMatchObject([employee!.id, { contextSnapshot: {
    issueId: accepted.issueId, wakeCommentId: attachment!.issueCommentId,
  } }]);
  expect(attachment!.issueCommentId).toBeTruthy();
  expect((await send().expect(200)).body.issueId).toBe(accepted.issueId);
  await send(Buffer.from("different")).expect(409);
  const chatUpload = await send(bytes, { kind: "text", body: "请看一下附件", requestId: randomUUID() }).expect(201);
  expect(chatUpload.body).toMatchObject({ kind: "text", issueId: null, replies: [
    expect.objectContaining({ execution: expect.objectContaining({ inputs: [
      expect.objectContaining({ name: "测试收入.csv", byteSize: bytes.length }),
    ] }) }),
  ] });
  const page = "<p>验收页面</p>";
  const webUpload = await request(app).post(chat)
    .field("payload", JSON.stringify({ kind: "text", body: "预览样例", requestId: randomUUID() }))
    .attach("files", Buffer.from(page), { filename: "sample.html", contentType: "text/html" }).expect(201);
  const [reply] = webUpload.body.replies;
  const preview = await request(app).get(`${teams}/replies/${reply.id}/files/${reply.execution.inputs[0].id}?preview=1`).expect(200);
  expect(preview.headers["content-security-policy"]).toContain("sandbox; default-src 'none'");
  expect(preview.text).toBe(page);
  expect(await issueService(db).listAttachments(accepted.issueId)).toHaveLength(1);
  expect(wakeup).toHaveBeenCalledTimes(before + 1);

  const startedAt = new Date();
  const [run] = await db.insert(heartbeatRuns).values({ companyId: first, issueId: accepted.issueId, scopeKind: "issue",
    agentId: employee!.id, status: "running", startedAt }).returning();
  await db.update(issues).set({ status: "in_progress", executionRunId: run!.id }).where(eq(issues.id, accepted.issueId));
  const previousHome = process.env.PAPERCLIP_HOME;
  process.env.PAPERCLIP_HOME = fileDirectory;
  try {
    const cwd = await materializeIsolatedTaskDirectory({ companyId: first, issueId: accepted.issueId });
    const binding = { db, companyId: first, issueId: accepted.issueId, agentId: employee!.id, runId: run!.id,
      cwd, startedAt, storage, signal: new AbortController().signal };
    expect(await prepareOpcFileHandoff({ ...binding, companyId: second })).toBeNull();
    const handoff = await prepareOpcFileHandoff(binding);
    expect(handoff?.count).toBe(1);
    const staged = handoff!.prompt.match(/"(opc-input-[^"]+\/input-1\.csv)"/)![1]!;
    expect(await readFile(join(cwd, staged))).toEqual(bytes);
    const output = handoff!.prompt.match(/opc-result-[0-9a-f]+\.md/)![0];
    await expect(handoff!.submit(text => text)).rejects.toThrow();
    await writeFile(join(cwd, output), "汇总 2 条记录，总额 125。", "utf8");
    expect(await handoff!.submit(text => text)).toBe(true);
    expect(await handoff!.submit(text => text)).toBe(false);
    await handoff!.cleanup();
    await expect(readFile(join(cwd, staged))).rejects.toMatchObject({ code: "ENOENT" });
    const delivered = (await issueService(db).listAttachments(accepted.issueId)).filter(file => file.createdByAgentId === employee!.id);
    expect(delivered).toHaveLength(1);
    const [review] = await db.select().from(issueThreadInteractions).where(eq(issueThreadInteractions.issueId, accepted.issueId));
    expect(review).toMatchObject({ status: "pending", effectiveResolverPolicy: "human_only",
      payload: { target: { attachmentId: delivered[0]!.id } } });
    expect((await buffer((await storage.getObject(first, delivered[0]!.objectKey)).stream)).toString("utf8")).toBe("汇总 2 条记录，总额 125。");
    expect((await issueService(db).getById(accepted.issueId))?.status).toBe("in_review");
    // Keep both the original CSV and the previous deliverable when the owner
    // asks for a different format, even with a shared/read-only working dir.
    const issueRef = { id: accepted.issueId, companyId: first, goalId: null, projectId: null };
    const reviewer = { userId: "opc-acceptance-user" };
    await issueThreadInteractionService(db).rejectInteraction(issueRef, review!.id,
      { reason: "保留总额，导出 Excel，增加一列笔数" }, reviewer);
    const claim = async (status: "in_review" | "in_progress" = "in_progress") => {
      const [next] = await db.insert(heartbeatRuns).values({ companyId: first, issueId: issueRef.id,
        scopeKind: "issue", agentId: employee!.id, status: "running", startedAt: new Date() }).returning();
      await db.update(issues).set({ status, executionRunId: next!.id, checkoutRunId: null }).where(eq(issues.id, issueRef.id));
      return { ...binding, cwd: fileDirectory, acceptsInlineText: true, runId: next!.id };
    };
    const secondClaim = await claim("in_review");
    const revision = await prepareOpcFileHandoff({ ...secondClaim, interactionId: review!.id });
    expect(revision?.inlineData).toContain("item,amount");
    expect(revision?.inlineData).toContain("汇总 2 条记录，总额 125");
    expect(revision?.prompt).toContain("增加一列笔数");
    expect((await issueService(db).getById(issueRef.id))?.status).toBe("in_progress");
    const marker = revision!.prompt.match(/OPC_RESULT_[0-9a-f]{32}/)![0];
    expect(await revision!.submit(text => text, marker + '\n{"rows":[["金额","笔数"],[125,2]]}\nEND_' + marker)).toBe(true);
    await revision!.cleanup();
    const [excel] = (await issueService(db).listAttachments(issueRef.id)).filter(file => file.originalFilename === "成果.xlsx");
    expect(excel).toBeDefined();
    const secondReview = (await db.select().from(issueThreadInteractions).where(eq(issueThreadInteractions.issueId, issueRef.id)))
      .find(item => item.sourceRunId === secondClaim.runId)!;
    expect(secondReview.payload).toMatchObject({ target: { attachmentId: excel!.id } });
    await issueThreadInteractionService(db).acceptInteraction(issueRef, secondReview.id, {}, reviewer);
    expect((await issueService(db).getById(issueRef.id))?.status).toBe("done");
    const thirdClaim = await claim();
    expect(await prepareOpcFileHandoff({ ...thirdClaim, interactionId: secondReview.id })).toBeNull();
    const change = await issueService(db).addComment(issueRef.id, "沿用刚才的表格，请加税费列。", reviewer);
    const nextRevision = await prepareOpcFileHandoff({ ...thirdClaim, wakeCommentId: change.id });
    expect(nextRevision?.prompt).toContain("请加税费列");
    expect(nextRevision?.inlineData).toContain("成果.xlsx");
    expect(nextRevision?.inlineData).toContain("<v>125</v>");
    expect(nextRevision?.inlineData).toContain("item,amount");
    const thirdMarker = nextRevision!.prompt.match(/OPC_RESULT_[0-9a-f]{32}/)![0];
    expect(await nextRevision!.submit(text => text, thirdMarker + '\n{"rows":[["金额","笔数","税费"],[125,2,1]]}\nEND_' + thirdMarker)).toBe(true);
    await nextRevision!.cleanup();
    const thirdReview = (await db.select().from(issueThreadInteractions).where(eq(issueThreadInteractions.issueId, issueRef.id)))
      .find(item => item.sourceRunId === thirdClaim.runId)!;
    const anotherChange = await issueService(db).addComment(issueRef.id, "再把税费列改成税额，其他不变。", reviewer);
    const fourthClaim = await claim("in_review");
    const latest = await prepareOpcFileHandoff({ ...fourthClaim, wakeCommentId: anotherChange.id });
    expect((await issueService(db).getById(issueRef.id))?.status).toBe("in_progress");
    const fourthMarker = latest!.prompt.match(/OPC_RESULT_[0-9a-f]{32}/)![0];
    await latest!.submit(text => text, fourthMarker + '\n{"rows":[["金额","笔数","税额"],[125,2,1]]}\nEND_' + fourthMarker);
    await latest!.cleanup();
    await expect(issueThreadInteractionService(db).acceptInteraction(issueRef, thirdReview.id, {}, reviewer)).rejects.toThrow();
    expect((await issueService(db).getById(issueRef.id))?.status).toBe("in_review");
  } finally {
    if (previousHome === undefined) delete process.env.PAPERCLIP_HOME;
    else process.env.PAPERCLIP_HOME = previousHome;
  }
}, 60_000);
it("scopes both the route and linked business records to the current company", async () => {
  const client = await request(app)
    .post(base(first) + "/customers")
    .send({ name: "合成验收资料" })
    .expect(201);
  await request(app)
    .get(base(first))
    .set("x-fixture-company", "second")
    .expect(403);
  await request(app)
    .post(base(second) + "/orders")
    .set("x-fixture-company", "second")
    .send({
      customerId: client.body.id,
      product: "跨公司测试",
      quantity: 1,
      amountCents: 100,
    })
    .expect(404);
  const empty = await request(app)
    .get(base(second))
    .set("x-fixture-company", "second")
    .expect(200);
  expect(empty.body.customers).toEqual([]);
});
it("records confirmed sales and cash independently, prevents excess receipts, and retains delivery history", async () => {
  const url = base(first);
  const client = await request(app)
    .post(url + "/customers")
    .send({ name: "合成订单验收" })
    .expect(201);
  const order = await request(app)
    .post(url + "/orders")
    .send({
      customerId: client.body.id,
      product: "测试服务",
      quantity: 2,
      amountCents: 20000,
      status: "pending",
    })
    .expect(201);
  const receipt = {
    orderId: order.body.id,
    type: "income",
    amountCents: 12000,
    category: "服务收入",
    date: "2026-01-03",
  };
  await request(app)
    .post(url + "/entries")
    .send(receipt)
    .expect(409);
  const confirmed = await request(app)
    .patch(url + "/orders/" + order.body.id)
    .send({ status: "confirmed" })
    .expect(200);
  expect(confirmed.body.issueId).toBeTruthy();
  const [issue] = await db
    .select()
    .from(issues)
    .where(eq(issues.id, confirmed.body.issueId));
  expect(issue?.companyId).toBe(first);
  const parallel = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .post(url + "/entries")
        .send(receipt),
    ),
  );
  expect(parallel.map((x) => x.status).sort()).toEqual([201, 409]);
  const expense = {
    requestId: randomUUID(),
    type: "expense",
    category: "材料",
    amountCents: 1500,
    date: "2026-01-04",
  };
  const repeated = await Promise.all(
    [1, 2].map(() =>
      request(app)
        .post(url + "/entries")
        .send(expense),
    ),
  );
  expect(repeated.map((result) => result.status).sort()).toEqual([200, 201]);
  expect(repeated[0]!.body.id).toBe(repeated[1]!.body.id);
  await request(app)
    .post(url + "/entries")
    .send({ ...expense, amountCents: 900 })
    .expect(409);
  await request(app)
    .patch(url + "/orders/" + order.body.id)
    .send({ status: "pending" })
    .expect(409);
  await request(app)
    .delete(url + "/customers/" + client.body.id)
    .expect(409);
  const board = await request(app).get(url).expect(200);
  expect(board.body.summary).toMatchObject({
    confirmedOrderCents: 20000,
    incomeCents: 12000,
    expenseCents: 1500,
    cashCents: 10500,
    receivableCents: 8000,
  });
});
