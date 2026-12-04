// @vitest-environment jsdom
import { act, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { TeamMessenger } from "./TeamMessenger";
import { teamMessageIntent } from "./message-intent";
import { teamApi, type TeamMessage } from "./api";
import { agentChatsApi } from "@/api/agentChats";
import { issuesApi } from "@/api/issues";
import { queryKeys } from "@/lib/queryKeys";
import { activityApi, type RunForIssue } from "@/api/activity";
import { approvalsApi } from "@/api/approvals";
import { BreadcrumbProvider } from "@/context/BreadcrumbContext";
import type { TranscriptEntry } from "@/adapters";
import type { Agent, Approval, Issue, IssueComment, IssueDocument, RequestConfirmationInteraction } from "@paperclipai/shared";

it("routes a requested file to execution and keeps an ordinary attachment question in chat", () => {
  const employees = [{ id: "staff", name: "经营分析师" }];
  expect(teamMessageIntent("请核对附件，生成一个可下载的 CSV 文件", employees, false, null, true)).toMatchObject({
    kind: "task", memberId: "staff",
  });
  expect(teamMessageIntent("请问附件里的 CSV 是什么？", employees, false, null, true)).toMatchObject({ kind: "text" });
});

const model = vi.hoisted(() => {
  const fixtures: Array<Pick<Agent, "id" | "name" | "title" | "role" | "status">> = [
    { id: "a", name: "研究员", title: "研究员", role: "researcher", status: "active" },
    { id: "b", name: "产品员工", title: "产品", role: "engineer", status: "idle" },
    { id: "c", name: "停用员工", title: "测试", role: "engineer", status: "paused" },
  ];
  const members: Agent[] = fixtures.map((agent) => ({
    ...agent, companyId: "co", urlKey: agent.id, icon: null, reportsTo: null, capabilities: null,
    adapterType: "codex_local", adapterConfig: {}, runtimeConfig: {}, budgetMonthlyCents: 0,
    spentMonthlyCents: 0, pauseReason: null, pausedAt: null, permissions: { canCreateAgents: false },
    lastHeartbeatAt: null, metadata: null, createdAt: new Date(0), updatedAt: new Date(0),
  }));
  return { members, channel: { id: "team", name: "摄影团队", members: members.map(a => ({ agentId: a.id, role: "" })) },
    listeners: new Set<(e: unknown) => void>(), transcripts: new Map<string, TranscriptEntry[]>() };
});
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ selectedCompanyId: "co", selectedCompany: { id: "co", issuePrefix: "CMP" } }) }));
vi.mock("@/context/LiveUpdatesProvider", () => ({
  useCompanyLiveEvent: (handler: (e: unknown) => void) => { const latest = useRef(handler); latest.current = handler; useEffect(() => { const listener = (e: unknown) => latest.current(e); model.listeners.add(listener); return () => { model.listeners.delete(listener); }; }, []); },
  useHasCompanyLiveConnection: () => true,
}));
vi.mock("@/api/auth", () => ({ authApi: { getSession: async () => ({ user: { id: "human" } }) } }));
vi.mock("@/api/agents", () => ({ agentsApi: { list: async () => model.members } }));
vi.mock("@/api/agentChats", () => ({ agentChatsApi: { get: vi.fn(), ensure: vi.fn(), list: vi.fn() } }));
vi.mock("@/api/issues", () => ({ issuesApi: {
  listComments: vi.fn(), addComment: vi.fn(), listAttachments: vi.fn(), listDocuments: vi.fn(), listInteractions: vi.fn(),
  getDocument: vi.fn(), getCore: vi.fn(), acceptInteraction: vi.fn(), rejectInteraction: vi.fn(),
} }));
vi.mock("@/api/activity", () => ({ activityApi: { runsForIssue: vi.fn(), recentRunsForIssue: vi.fn() } }));
vi.mock("@/api/approvals", () => ({ approvalsApi: { get: vi.fn(), listComments: vi.fn(), listIssues: vi.fn(), approve: vi.fn() } }));
vi.mock("@/components/AgentAvatar", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/AgentAvatar")>(),
  AgentAvatar: () => null,
}));
vi.mock("@/pages/AgentChat", () => ({
  AgentChat: ({ embeddedAgentRef }: { embeddedAgentRef: string }) =>
    <div data-agent-session={embeddedAgentRef} />,
}));
vi.mock("@/components/MarkdownBody", () => ({ MarkdownBody: ({ children }: { children: string }) => <span>{children}</span> }));
vi.mock("@/components/transcript/useLiveRunTranscripts", () => ({ useLiveRunTranscripts: () => ({ transcriptByRun: model.transcripts }) }));
vi.mock("@/components/transcript/useNativeRunTranscripts", () => ({ useNativeRunTranscripts: () => ({ transcriptByRun: new Map() }) }));
vi.mock("./api", async importOriginal => {
  const original = await importOriginal<typeof import("./api")>();
  return { ...original, teamApi: { list: async () => [model.channel], messages: vi.fn(), send: vi.fn(),
    directTask: vi.fn(), directMessage: vi.fn(), directReplies: vi.fn(), retryReply: vi.fn() } };
});

let box: HTMLDivElement;
let root: Root;
let client: QueryClient;
const wait = (check: () => void) => vi.waitFor(check);
function click(node?: Element | null) { expect(node).toBeTruthy(); act(() => (node as HTMLElement).click()); }
function button(text: string) { return [...box.querySelectorAll<HTMLButtonElement>("button")].find(n => n.textContent === text); }
function fireEvent(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
  setter!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
function input(label: string, value: string) {
  const el = box.querySelector<HTMLInputElement | HTMLTextAreaElement>('input[aria-label="' + label + '"], textarea[aria-label="' + label + '"]');
  expect(el).toBeTruthy();
  act(() => fireEvent(el!, value));
}
function render(path: string) {
  act(() => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><BreadcrumbProvider><TeamMessenger /></BreadcrumbProvider></MemoryRouter></QueryClientProvider>));
}
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [], hasMore: false });
  vi.mocked(issuesApi.listComments).mockResolvedValue([]);
  vi.mocked(issuesApi.listInteractions).mockResolvedValue([]);
  vi.mocked(agentChatsApi.get).mockResolvedValue(null);
  vi.mocked(agentChatsApi.list).mockResolvedValue([]);
  vi.mocked(activityApi.runsForIssue).mockResolvedValue([]);
  vi.mocked(activityApi.recentRunsForIssue).mockResolvedValue([]);
  vi.mocked(teamApi.directReplies).mockResolvedValue([]);
  model.transcripts.clear();
});
afterEach(() => { act(() => root.unmount()); client.clear(); box.remove(); });

it("dispatches to the selected active team member and shows a linked card and real incoming reply", async () => {
  const card = { id: "m", kind: "task" as const, companyId: "co", teamId: "team", body: "明天交付", issueId: "task1", issueIdentifier: "CMP-8", issueTitle: "需求调研", issueStatus: "todo", authorUserId: "human", authorName: "管理者", assigneeAgentId: "b", authorAgentId: null, recipientAgentId: null, replyToId: null, requestId: null, createdAt: new Date().toISOString() };
  vi.mocked(teamApi.send).mockImplementation(async () => { vi.mocked(teamApi.messages).mockResolvedValue({ messages: [card], hasMore: false }); return card; });
  render("/workbench/team/messages?group=team");
  await wait(() => expect(button("群成员")).toBeTruthy());
  click(button("群成员"));
  expect(box.textContent).toContain("本组织有工作台访问权限的用户可查看此群。");
  click(box.querySelector('[aria-label="收起群成员"]'));
  expect(button("派发任务")).toBeFalsy();
  click(box.querySelector('button[aria-label="Open prompt input"]'));
  input("Prompt", "@");
  const options = [...box.querySelectorAll('[role="option"]')];
  expect(options.map((option) => option.textContent)).toEqual(["研究员", "产品员工"]);
  click(options[1]);
  expect(box.querySelector<HTMLTextAreaElement>('[aria-label="Prompt"]')?.value).toBe("@产品员工 ");
  input("Prompt", "@产品员工 创建任务：需求调研\n明天交付");
  click(box.querySelector('button[aria-label="Send prompt"]'));
  await wait(() => expect(box.querySelector('a[href="/workbench/team/issues/CMP-8"]')).toBeTruthy());
  expect(teamApi.send).toHaveBeenCalledWith("co", "team", expect.objectContaining({ kind: "task", assigneeAgentId: "b", title: "需求调研" }));
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [card, { ...card, id: "rep", kind: "text", body: "调研已收到", authorUserId: null, authorAgentId: "b", authorName: "产品员工" }], hasMore: false });
  act(() => model.listeners.forEach(fn => fn({ companyId: "co", type: "activity.logged", payload: { action: "issue.comment_added", entityType: "issue", entityId: "task1" } })));
  await wait(() => expect(box.querySelector('[role="log"]')?.textContent).toContain("调研已收到"));
});

it("reuses the dispatch receipt across a reload and renders the server-issued private task link", async () => {
  vi.mocked(agentChatsApi.ensure).mockResolvedValue({ id: "private-chat" } as Awaited<ReturnType<typeof agentChatsApi.ensure>>);
  vi.mocked(teamApi.directTask).mockRejectedValueOnce(new Error("响应中断")).mockImplementation(async () => {
    vi.mocked(issuesApi.listComments).mockResolvedValue([{ id: "note", body: "已派发任务：打样", authorType: "user", authorUserId: "human", createdAt: new Date(), metadata: { version: 1, sections: [{ rows: [{ type: "issue_link", label: "已派发的任务", issueId: "task-p", identifier: "CMP-9" }] }] } }] as IssueComment[]);
    return { issueId: "task-p", issueIdentifier: "CMP-9", issueTitle: "打样", issueStatus: "todo", assigneeAgentId: "a", commentId: "note" };
  });
  render("/workbench/team/messages?agent=a"); await wait(() => expect(box.querySelector('[aria-label="Prompt"]')).toBeTruthy());
  click(box.querySelector('button[aria-label="Open prompt input"]'));
  input("Prompt", "创建任务：打样");
  click(box.querySelector('button[aria-label="Send prompt"]'));
  await wait(() => expect(box.textContent).toContain("响应中断"));
  const request = vi.mocked(teamApi.directTask).mock.calls[0]![2].requestId;
  act(() => root.unmount()); root = createRoot(box); vi.mocked(agentChatsApi.get).mockResolvedValue({ id: "private-chat" } as Awaited<ReturnType<typeof agentChatsApi.ensure>>);
  render("/workbench/team/messages?agent=a"); await wait(() => expect(box.querySelector<HTMLTextAreaElement>('[aria-label="Prompt"]')?.value).toBe("创建任务：打样"));
  click(box.querySelector('button[aria-label="Send prompt"]'));
  await wait(() => expect(box.querySelector('a[href="/workbench/team/issues/CMP-9"]')).toBeTruthy());
  expect(vi.mocked(teamApi.directTask).mock.calls[1]![2]).toMatchObject({ conversationId: "private-chat", requestId: request, title: "打样" });
  expect(issuesApi.addComment).not.toHaveBeenCalled();
});

it("routes a question to the mentioned employee without creating a task or falling back for a paused employee", async () => {
  vi.mocked(teamApi.send).mockResolvedValue({} as TeamMessage);
  render("/workbench/team/messages?group=team");
  await wait(() => expect(box.querySelector('[aria-label="Prompt"]')).toBeTruthy());
  click(box.querySelector('button[aria-label="Open prompt input"]'));
  input("Prompt", "@停用员工 请整理报价");
  click(box.querySelector('button[aria-label="Send prompt"]'));
  expect(box.querySelector('[role="alert"]')?.textContent).toContain("请选择一位可接收消息的群成员");
  expect(teamApi.send).not.toHaveBeenCalled();
  input("Prompt", "@产品员工 报价准备得怎么样？");
  click(box.querySelector('button[aria-label="Send prompt"]'));
  await wait(() => expect(teamApi.send).toHaveBeenCalledWith("co", "team", expect.objectContaining({
    kind: "text", recipientAgentId: "b", body: "@产品员工 报价准备得怎么样？",
  })));
});

it("opens a delivered task document in chat even when the task has no attachments", async () => {
  const task: TeamMessage = {
    id: "m", kind: "task", companyId: "co", teamId: "team", issueId: "task", issueIdentifier: "CMP-22",
    issueTitle: "调研", issueStatus: "in_review", authorUserId: "human", authorName: "管理者", authorAgentId: null,
    body: "调研", requestId: null, replyToId: null, assigneeAgentId: "a", recipientAgentId: null, createdAt: new Date().toISOString(),
  };
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task], hasMore: false });
  vi.mocked(issuesApi.listAttachments).mockResolvedValue([]);
  vi.mocked(issuesApi.listDocuments).mockResolvedValue([{ key: "result", title: "调研发现", body: "访谈中有三人需要预约。" }] as Awaited<ReturnType<typeof issuesApi.listDocuments>>);
  render("/workbench/team/messages?group=team");
  await wait(() => expect(box.querySelector(".tm-task-files")).toBeTruthy());
  expect(issuesApi.listDocuments).not.toHaveBeenCalled();
  click(box.querySelector(".tm-task-files summary"));
  await wait(() => expect(box.querySelector(".tm-document-preview")?.textContent).toContain("调研发现"));
  expect(box.textContent).not.toContain("暂无附件或文档");
  expect(issuesApi.listDocuments).toHaveBeenCalledWith("task");
  click(box.querySelector(".tm-document-preview"));
  await wait(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain("访谈中有三人需要预约。"));
});

it.each(["accept", "reject", "comment", "stale", "restricted", "otherRevision", "unrelated"] as const)("processes the displayed delivery in its original task (%s)", async mode => {
  const task = {
    id: "msg", issueId: "original-task", companyId: "co", teamId: "team", issueIdentifier: "CMP-23", kind: "task",
    body: "备货预算", issueTitle: "备货预算", authorName: "用户", authorUserId: "human", createdAt: new Date().toISOString(),
  } as TeamMessage;
  const doc = { id: "report", key: "result", title: "备货预算", body: "金额合计", latestRevisionId: "rev1", latestRevisionNumber: 1 } as IssueDocument;
  const review = { id: "review", issueId: task.issueId, kind: "request_confirmation", status: "pending",
    addresseeUserId: mode === "restricted" ? "other-user" : null,
    payload: { version: 1, target: { type: "issue_document", issueId: task.issueId, key: mode === "unrelated" ? "other" : doc.key, revisionId: mode === "otherRevision" ? "rev0" : "rev1" } } } as RequestConfirmationInteraction;
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task], hasMore: false });
  vi.mocked(issuesApi.listAttachments).mockResolvedValue([]);
  vi.mocked(issuesApi.listDocuments).mockResolvedValue([doc]);
  vi.mocked(issuesApi.getDocument).mockResolvedValue(mode === "stale" ? { ...doc, latestRevisionId: "rev2" } : doc);
  vi.mocked(issuesApi.listInteractions).mockResolvedValue(mode === "comment" ? [] : [review]);
  vi.mocked(issuesApi.getCore).mockResolvedValue({ id: task.issueId, assigneeAgentId: "a", status: "done" } as Issue);
  vi.mocked(issuesApi.acceptInteraction).mockResolvedValue({ ...review, status: "accepted" });
  vi.mocked(issuesApi.rejectInteraction).mockResolvedValue({ ...review, status: "rejected" });
  render("/workbench/team/messages?group=team");
  await wait(() => expect(box.querySelector(".tm-task-files")).toBeTruthy());
  click(box.querySelector(".tm-task-files summary"));
  await wait(() => expect(box.querySelector(".tm-document-preview")).toBeTruthy());
  click(box.querySelector(".tm-document-preview"));
  const dlg = () => document.querySelector('[role="dialog"]')!;
  const action = (name: string) => [...(dlg()?.querySelectorAll("button") ?? [])].find(el => el.textContent === name);
  if (mode === "restricted" || mode === "otherRevision") {
    await wait(() => expect(dlg()?.textContent).toContain("请到原任务处理待办事项"));
    expect(action("验收通过")).toBeUndefined();
    expect(action("提出修改")).toBeUndefined();
    return;
  }
  const first = mode === "accept" ? "验收通过" : "提出修改";
  await wait(() => expect(action(first)).toBeTruthy());
  click(action(first));
  if (mode !== "accept") {
    act(() => fireEvent(dlg().querySelector("textarea")!, "补充税费并更新合计"));
    click(action("提交修改要求"));
  }
  if (mode === "stale") {
    await wait(() => expect(dlg().querySelector('[role="alert"]')?.textContent).toContain("成果已更新"));
    expect(issuesApi.rejectInteraction).not.toHaveBeenCalled();
  } else if (mode === "comment" || mode === "unrelated") {
    await wait(() => expect(issuesApi.addComment).toHaveBeenCalledWith("original-task", expect.stringContaining("修订 rev1"), true, undefined, undefined, expect.any(String)));
    expect(vi.mocked(issuesApi.addComment).mock.calls[0][1]).toContain("补充税费并更新合计");
  } else if (mode === "accept") {
    await wait(() => expect(issuesApi.acceptInteraction).toHaveBeenCalledExactlyOnceWith("original-task", "review"));
  } else {
    await wait(() => expect(issuesApi.rejectInteraction).toHaveBeenCalledExactlyOnceWith("original-task", "review", "补充税费并更新合计"));
  }
  if (mode !== "comment" && mode !== "unrelated") expect(issuesApi.addComment).not.toHaveBeenCalled();
  expect(teamApi.send).not.toHaveBeenCalled();
});

it("opens the linked task and processes an approval inside the conversation", async () => {
  const task: TeamMessage = {
    id: "message", kind: "task", companyId: "co", teamId: "team", body: "样品采购", issueId: "task", issueIdentifier: "CMP-22",
    issueTitle: "样品采购", issueStatus: "in_review", authorUserId: "human", authorName: "管理者", authorAgentId: null,
    requestId: null, replyToId: null, assigneeAgentId: "a", recipientAgentId: null, createdAt: new Date().toISOString(),
  };
  const card: TeamMessage = { ...task, kind: "approval", id: "approval", body: "", authorUserId: null, authorName: "审批",
    approval: { type: "request_board_approval", status: "pending" } };
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task], hasMore: false });
  render("/workbench/team/messages?group=team");
  const activity = (companyId: string, action: string, entityId: string, details = {}) => act(() =>
    model.listeners.forEach(fn => fn({ companyId, type: "activity.logged", payload: { action, entityId, entityType: "approval", details } })));
  const findCard = () => box.querySelector(".tm-approval-card");
  await wait(() => expect(box.querySelector(".tm-task-card strong")?.textContent).toBe("样品采购"));
  const calls = vi.mocked(teamApi.messages).mock.calls.length;
  activity("other-company", "approval.created", "approval", { issueIds: ["task"] });
  activity("co", "approval.created", "foreign", { issueIds: ["other-task"] });
  expect(vi.mocked(teamApi.messages).mock.calls).toHaveLength(calls);
  expect(findCard()).toBeNull();
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task, card], hasMore: false });
  activity("co", "approval.created", "approval", { issueIds: ["task"] });
  await wait(() => expect(findCard()?.textContent).toContain("待审批"));
  expect(findCard()?.querySelector('a[href="/workbench/team/issues/CMP-22"]')).toBeTruthy();
  for (const [status, label] of [["revision_requested", "待修改"], ["pending", "待审批"]] as const) {
    vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task, { ...card, approval: { type: "request_board_approval", status } }], hasMore: false });
    activity("co", status === "pending" ? "approval.resubmitted" : "approval.revision_requested", "approval");
    await wait(() => expect(findCard()?.textContent).toContain(label));
    expect(box.querySelectorAll(".tm-approval-card")).toHaveLength(1);
  }
  const now = new Date();
  const approval: Approval = {
    id: "approval", companyId: "co", type: "request_board_approval", status: "pending", payload: { title: "样品采购" },
    requestedByAgentId: null, requestedByUserId: "human", decisionNote: null, decidedByUserId: null,
    decidedAt: null, createdAt: now, updatedAt: now,
  };
  vi.mocked(approvalsApi.get).mockResolvedValue(approval);
  vi.mocked(approvalsApi.listComments).mockResolvedValue([]);
  vi.mocked(approvalsApi.listIssues).mockResolvedValue([]);
  vi.mocked(approvalsApi.approve).mockImplementation(async () => {
    const saved: Approval = { ...approval, status: "approved", decidedByUserId: "human", decidedAt: now };
    vi.mocked(approvalsApi.get).mockResolvedValue(saved);
    vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task, { ...card, approval: { type: saved.type, status: saved.status } }], hasMore: false });
    return saved;
  });
  click(button("查看并处理审批"));
  const approve = () => [...document.querySelectorAll('[role="dialog"] button')].find(element => element.textContent === "批准");
  await vi.waitFor(() => expect(approve()).toBeTruthy(), { timeout: 5000 });
  click(approve());
  await wait(() => expect(findCard()?.textContent).toContain("已批准"));
  expect(approvalsApi.approve).toHaveBeenCalledExactlyOnceWith("approval");
  expect(box.querySelector('[role="log"]')).toBeTruthy();
  vi.mocked(teamApi.messages).mockResolvedValue({ messages: [task], hasMore: false });
  activity("co", "issue.approval_unlinked", "task", { approvalId: "approval" });
  await wait(() => expect(findCard()).toBeNull());
});

it("uses the native private conversation for ordinary messages and preserves the employee's reply", async () => {
  const chat = { id: "private-chat" } as Awaited<ReturnType<typeof agentChatsApi.ensure>>;
  vi.mocked(agentChatsApi.get).mockResolvedValue(chat);
  const note = (id: string, body: string, authorType: "agent" | "user") => ({
    id, body, authorType, authorAgentId: authorType === "agent" ? "a" : null, authorUserId: authorType === "user" ? "human" : null, createdAt: new Date(),
  }) as IssueComment;
  const human = note("first", "请确认需求", "user");
  vi.mocked(teamApi.directMessage).mockImplementation(async () => { vi.mocked(issuesApi.listComments).mockResolvedValue([human]); return { messageId: human.id }; });
  render("/workbench/team/messages?agent=a");
  await wait(() => expect(box.querySelector('[aria-label="Prompt"]')).toBeTruthy());
  click(box.querySelector('button[aria-label="Open prompt input"]'));
  input("Prompt", "请确认需求"); click(box.querySelector('button[aria-label="Send prompt"]'));
  await wait(() => expect(box.querySelector('[role="log"]')?.textContent).toContain("请确认需求"));
  expect(teamApi.directMessage).toHaveBeenCalledWith("co", "a", { conversationId: "private-chat", body: "请确认需求", requestId: expect.any(String) });
  expect(issuesApi.addComment).not.toHaveBeenCalled();
  vi.mocked(issuesApi.listComments).mockResolvedValue([note("second", "反馈已记录", "agent"), human]);
  const count = vi.mocked(issuesApi.listComments).mock.calls.length;
  act(() => model.listeners.forEach(fn => fn({companyId:"other",type:"activity.logged",payload:{entityId:"private-chat"}})));
  expect(vi.mocked(issuesApi.listComments).mock.calls).toHaveLength(count);
  act(() => model.listeners.forEach(fn => fn({companyId:"co",type:"activity.logged",payload:{action:"issue.comment_added",entityId:"private-chat"}})));
  await wait(() => expect(box.querySelector('[role="log"]')?.textContent).toContain("反馈已记录"));
  expect(teamApi.send).not.toHaveBeenCalled();
});

it("returns from an unavailable deep link to the conversation list, then opens a selected contact", async () => {
  render("/workbench/team/messages?group=unavailable");
  await wait(() => expect(box.textContent).toContain("找不到此会话"));
  click(button("返回会话列表"));
  await wait(() => expect(box.querySelector(".tm")?.getAttribute("data-mobile-pane")).toBe("list"));
  click([...box.querySelectorAll(".tm-contact")].find(el => el.textContent?.includes("研究员")));
  await wait(() => expect(box.querySelector(".tm")?.getAttribute("data-mobile-pane")).toBe("chat"));
  click(box.querySelector('[aria-label="返回会话列表"]'));
  await wait(() => expect(box.querySelector(".tm")?.getAttribute("data-mobile-pane")).toBe("list"));
});

it("reopens saved private history and shows actual activity without displaying raw tool data", async () => {
  const issue = { id: "saved-chat", conversationAgentId: "a" } as Awaited<ReturnType<typeof agentChatsApi.ensure>>;
  const started = "2026-11-29T08:00:01Z";
  const finished = "2026-11-29T08:00:06Z";
  const run: RunForIssue = { runId: "review-run", status: "running", agentId: "a", adapterType: "codex_local", runtimeMode: "legacy", createdAt: started,
    startedAt: started, finishedAt: null, invocationSource: "assignment", usageJson: null, resultJson: null };
  const question = { id: "q", body: "请查一下", authorType: "user", authorUserId: "human", createdAt: new Date("2026-11-29T08:00:00Z") } as IssueComment;
  const answer = { id: "a", body: "已经查好", authorType: "agent", authorAgentId: "a", createdByRunId: run.runId, createdAt: new Date(finished) } as IssueComment;
  const call = { kind: "tool_call", ts: started, name: "command_execution", toolUseId: "tool", input: { command: "RAW_COMMAND" } } as const;
  const hidden = { kind: "thinking", ts: started, channel: "detail", text: "RAW_THINKING" } as const;
  model.transcripts.set(run.runId, [hidden, call]);
  vi.mocked(agentChatsApi.list).mockResolvedValue([issue]);
  vi.mocked(agentChatsApi.get).mockResolvedValue(issue);
  vi.mocked(issuesApi.listComments).mockResolvedValue([question]);
  vi.mocked(activityApi.runsForIssue).mockResolvedValue([run]);
  render("/workbench/team/messages?agent=a");
  await wait(() => expect(box.querySelector(".tm-activity-label")?.textContent).toContain("正在运行命令"));
  expect(box.textContent).toContain("最近私聊");
  expect(box.textContent).toContain("请查一下");
  expect(box.textContent).not.toMatch(/RAW_COMMAND|RAW_THINKING/);

  vi.mocked(activityApi.runsForIssue).mockResolvedValue([{ ...run, errorCode: "process_detached" }]);
  act(() => model.listeners.forEach(fn => fn({ companyId: "co", type: "heartbeat.run.status", payload: { issueId: issue.id, agentId: "a" } })));
  await wait(() => expect(box.querySelector(".tm-activity-label")?.textContent).toContain("执行中断"));
  expect(box.querySelector(".tm-activity-label .tm-spin")).toBeNull();
  expect(box.textContent).toContain("可以在任务详情里停止这次运行后重试");

  model.transcripts.set(run.runId, [hidden, call, { kind: "tool_result", ts: finished, toolUseId: "tool", content: "RAW_OUTPUT", isError: false }]);
  vi.mocked(issuesApi.listComments).mockResolvedValue([answer, question]);
  vi.mocked(activityApi.runsForIssue).mockResolvedValue([{ ...run, status: "succeeded", finishedAt: finished }]);
  act(() => model.listeners.forEach(fn => fn({ companyId: "co", type: "heartbeat.run.status", payload: { issueId: issue.id, agentId: "a" } })));
  await wait(() => expect(box.querySelector(".tm-activity-label")?.textContent).toContain("本轮运行结束"));
  expect(box.textContent).not.toContain("RAW_OUTPUT");

  act(() => root.unmount());
  client.clear();
  root = createRoot(box);
  render("/workbench/team/messages?agent=a");
  await wait(() => expect(box.querySelector('[role="log"]')?.textContent).toContain("已经查好"));
  expect(box.textContent).toContain("请查一下");
  expect(box.querySelector(".tm-activity-label")?.textContent).toContain("5 秒");
});

it("expands a private news lookup while it runs and retains the actual source count after completion", async () => {
  const chat = { id: "news-chat", conversationAgentId: "a" } as Awaited<ReturnType<typeof agentChatsApi.ensure>>;
  const message = { id: "q", body: "帮我查一下最近的新闻", authorType: "user", authorUserId: "human", createdAt: new Date() } as IssueComment;
  const reply = { id: "news-progress", messageId: "q", agentId: "a", startedAt: new Date().toISOString(), finishedAt: null, failure: null };
  vi.mocked(agentChatsApi.get).mockResolvedValue(chat);
  vi.mocked(issuesApi.listComments).mockResolvedValue([message]);
  vi.mocked(teamApi.directReplies).mockResolvedValue([{ ...reply, status: "running", search: { kind: "news", status: "searching", sources: [], count: 0 } }]);
  render("/workbench/team/messages?agent=a");
  const activity = () => box.querySelector<HTMLDetailsElement>(".tm-reply-activity details");
  await wait(() => expect(activity()?.open).toBe(true));
  expect(activity()?.textContent).toContain("正在查新闻");
  vi.mocked(teamApi.directReplies).mockResolvedValue([{ ...reply, status: "answered", search: { kind: "news", status: "done", sources: ["中国新闻网"], count: 5 } }]);
  act(() => model.listeners.forEach(fn => fn({ companyId: "co", type: "activity.logged", payload: { action: "opc.chat.reply_updated", issueId: chat.id } })));
  await wait(() => expect(activity()?.open).toBe(false));
  expect(activity()?.querySelector('summary')?.textContent).toContain("找到 5 条结果");
  click(activity()?.querySelector("summary"));
  expect(activity()?.open).toBe(true);
  expect(activity()?.textContent).toContain("中国新闻网");
});

it("opens the OpenCode employee's execution session in the same workspace", async () => {
  const roster = model.members.map<Agent>(agent => agent.id === "b"
    ? { ...agent, adapterType: "paperclip_runner", adapterConfig: { provider: "opencode", model: "deepseek/deepseek-flash" } }
    : agent);
  client.setQueryDefaults(queryKeys.agents.list("co"), { staleTime: Infinity });
  client.setQueryData(queryKeys.agents.list("co"), roster);
  render("/workbench/team/messages?agent=b");
  await wait(() => expect(box.querySelector('.tm-runtime-chat [data-agent-session="b"]')).toBeTruthy());
  expect(box.querySelector('.tm-chat-head a[href="/workbench/team/agents/b/runtime"]')?.textContent).toContain("模型与运行时");
  expect(teamApi.directMessage).not.toHaveBeenCalled();
});
