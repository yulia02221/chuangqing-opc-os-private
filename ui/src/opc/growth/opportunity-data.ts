import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  opportunityLegacySchema, type OpportunityCard, type OpportunityFeed,
  type Issue, type OpportunityManual, type OpportunityPreferences, type OpportunitySource, type OpportunityTopicDraft,
} from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { api, ApiError } from "@/api/client";
import { issuesApi } from "@/api/issues";
import { queryKeys } from "@/lib/queryKeys";
import { errorText, opcPath } from "../model";
import { readLocal } from "./storage";

export type {
  OpportunityCard, OpportunityChannel, OpportunityManual,
  OpportunitySource, OpportunityTopic, OpportunityTopicDraft,
} from "@paperclipai/shared";

const opportunityBase = (id: string) => opcPath(id) + "/growth/opportunities";
const topicFeedKey = (id: string, topicId: string) => ["opc", id, "opportunities", "feed", topicId] as const;
const preferencesKey = (id: string) => ["opc", id, "opportunities", "preferences"] as const;
const sameBookmark = (left: OpportunityCard, right: OpportunityCard) => left.id === right.id ||
  Boolean(left.url && right.url && left.url.split("#")[0] === right.url.split("#")[0]);

export function opportunityUrl(value: string | undefined | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function useOpportunityResearch(companyId: string, projectId: string | undefined, card: OpportunityCard) {
  const client = useQueryClient();
  const url = opportunityUrl(card.url)?.split("#")[0];
  const title = "商机调研 · " + card.title.replace(/[\r\n]/g, " ").slice(0, 210);
  const marker = `<!-- opc-opportunity:${encodeURIComponent(url ?? card.id)} -->`;
  const queryKey = ["opc", companyId, "opportunity-research", projectId ?? null, url ?? card.id];
  const task = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const filters = { projectId, limit: 20, q: url ?? card.id };
      const findMatch = (issues: Issue[]) => issues.find((issue) =>
        (issue.projectId ?? null) === (projectId ?? null) &&
        (issue.description?.includes(marker) || (issue.title.startsWith("商机调研 · ") &&
          (url ? issue.description?.split("\n").some((line) => opportunityUrl(line.trim())?.split("#")[0] === url) : issue.title === title))));
      const known = client.getQueryData<Issue | null>(queryKey);
      if (known) {
        try {
          return await issuesApi.getCore(known.id, { signal });
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
        }
      }
      const found = findMatch(await issuesApi.list(companyId, filters, { signal }));
      if (found || url) return found ?? null;
      return findMatch(await issuesApi.list(companyId, { ...filters, q: title }, { signal })) ?? null;
    },
    staleTime: 10_000,
    retry: false,
    refetchInterval: ({ state }) => state.data && ["todo", "in_progress", "in_review"].includes(state.data.status) ? 12_000 : false,
  });
  const dispatch = useMutation({
    mutationFn: async (agentId: string) => {
      const identity = JSON.stringify([projectId ?? null, url ?? card.id]);
      const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
      const key = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const evidence = card.evidence.filter((item) => item.quote.trim()).slice(0, 6)
        .map((item) => "> " + item.quote.trim().slice(0, 700).replace(/\r?\n/g, "\n> "));
      return issuesApi.create(companyId, {
        title,
        description: [
          "**商机调研要求**",
          "根据下方已收集的材料整理一份调研结果，说明参与条件、当下是否值得跟进，并给出三条可执行的下一步建议。",
          "可访问原文时核对截止时间、交付规格和授权。无法访问的内容列入待核验，使用已有证据完成其余部分。分别标明原文事实、分析和待确认问题。",
          ...(card.researchPrompt ? ["本条线索的调研重点｜" + card.researchPrompt] : []),
          "",
          "**已收集的来源与证据**",
          card.source.replace(/[\r\n]/g, " ").slice(0, 120) + (card.publishedAt ? " · " + card.publishedAt.slice(0, 10) : ""),
          ...(url ? [url] : []),
          ...(card.deadline ? ["线索标注截止时间：" + card.deadline] : []),
          ...(card.summary ? ["来源摘要：" + card.summary.slice(0, 1600)] : []),
          ...evidence,
          "",
          "**交付与验收**",
          "先确认能读取哪些来源、能否写入当前任务。将实际查阅的来源、已核实结论和待核验项分别写入当前任务的 result 文档，并读回核对；只有摘要时，注明依据是摘要。",
          "文档保存后，用 request_confirmation 发起人工验收（human_only，wake_assignee），绑定 result 的当前修订，同一修订复用同一验收请求。确认请求已保存后，携带 reviewInteractionId 将任务转为待验收（in_review）。",
          "若保存文档或发起验收失败，保留已有进度，说明已完成哪一步、缺少的权限或材料及下一步。收到通过或退回意见后按实际结果处理。对外联络、报价和发布由发起人决定。",
          marker,
        ].join("\n"),
        status: "todo",
        assigneeAgentId: agentId,
        ...(projectId ? { projectId } : {}),
        idempotencyKey: "opc-opportunity-research:" + key,
        allowDuplicate: true,
      });
    },
    async onSuccess(issue) {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData(queryKey, issue);
      void client.invalidateQueries({ queryKey: queryKeys.issues.list(companyId) });
    },
  });
  return { task, dispatch };
}

export function useOpportunities(id: string, notify: (message: string) => void) {
  const client = useQueryClient();
  const [chosenTopic, setSelectedTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const base = opportunityBase(id);
  const prefKey = preferencesKey(id);
  const prefs = useQuery({
    queryKey: prefKey,
    queryFn: () => api.get<OpportunityPreferences>(base + "/preferences"),
    staleTime: 30_000,
  });
  const topics = prefs.data?.topics ?? [];
  const catalog = useQuery({
    queryKey: ["opc", id, "opportunities", "sources"],
    queryFn: () => api.get<OpportunitySource[]>(base + "/sources"),
    staleTime: 30 * 60_000,
  });
  const selectedTopic = topics.some((topic) => topic.id === chosenTopic) ? chosenTopic : topics.length ? "all" : "";
  const bookmarks = prefs.data?.bookmarks ?? [];
  const feed = useQuery({
    queryKey: topicFeedKey(id, selectedTopic),
    queryFn: () => api.get<OpportunityFeed>(base + "/feed/" + selectedTopic),
    enabled: Boolean(selectedTopic),
    retry: false,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
  const employees = useQuery({ queryKey: queryKeys.agents.list(id), queryFn: () => agentsApi.list(id) });
  const agents = (employees.data ?? [])
    .filter((agent) => !["paused", "pending_approval", "terminated"].includes(agent.status))
    .sort((a, b) =>
      Number(/研究|research/i.test(b.name + b.title)) - Number(/研究|research/i.test(a.name + a.title)));

  useEffect(() => {
    if (!prefs.isSuccess) return;
    const key = "opc.growth.trends." + id;
    const previous = readLocal<unknown[]>(key, []);
    if (!Array.isArray(previous) || !previous.length) return;
    const valid = previous.flatMap((entry) => {
      const parsed = opportunityLegacySchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    }).slice(0, 150);
    if (!valid.length) return;
    let active = true;
    void api.post<OpportunityPreferences>(base + "/import", valid).then(() => {
      if (!active) return;
      void client.invalidateQueries({ queryKey: preferencesKey(id) });
      try { localStorage.removeItem(key); } catch { /* Import is safe to retry. */ }
    }).catch(() => {
      if (active) notify("旧关注列表暂未同步，原记录仍保存在此浏览器。");
    });
    return () => { active = false; };
  }, [base, client, id, notify, prefs.isSuccess]);

  async function mutate<T>(operation: () => Promise<T>) {
    setBusy(true);
    try { return await operation(); } finally { setBusy(false); }
  }
  async function updatePreferences(operation: () => Promise<OpportunityPreferences>) {
    const saved = await mutate(operation);
    client.setQueryData(prefKey, saved);
  }

  return {
    topics, selectedTopic, setSelectedTopic, bookmarks, agents,
    cards: feed.data?.cards ?? [],
    relatedCards: feed.data?.relatedCards ?? [],
    screenedCount: feed.data?.coverage?.screenedCount,
    sourceCount: feed.data?.coverage?.sourceCount,
    channels: feed.data?.channels ?? [],
    sources: catalog.data ?? feed.data?.sources,
    fetchedAt: feed.data?.fetchedAt,
    loading: prefs.isPending || !!selectedTopic && feed.isPending,
    refreshing: feed.isFetching && !feed.isPending,
    error: feed.isError ? errorText(feed.error) : null,
    preferencesError: prefs.isError ? errorText(prefs.error) : null,
    busy,
    refresh: () => selectedTopic ? feed.refetch() : prefs.refetch(),
    isBookmarked: (card: OpportunityCard) => bookmarks.some((saved) => sameBookmark(saved, card)),
    createTopic: async (draft: OpportunityTopicDraft) => {
      const created = await mutate(() => api.post<{ preferences: OpportunityPreferences; selectedTopic: string }>(base + "/topics", draft));
      client.setQueryData(prefKey, created.preferences);
      setSelectedTopic(created.selectedTopic);
      void client.invalidateQueries({ queryKey: topicFeedKey(id, "all") });
    },
    updateTopic: async (topicId: string, draft: OpportunityTopicDraft) => {
      await updatePreferences(() => api.put<OpportunityPreferences>(base + "/topics/" + topicId, draft));
      void client.invalidateQueries({ queryKey: topicFeedKey(id, topicId) });
      void client.invalidateQueries({ queryKey: topicFeedKey(id, "all") });
    },
    removeTopic: async (topicId: string) => {
      await updatePreferences(() => api.delete<OpportunityPreferences>(base + "/topics/" + topicId));
      void client.invalidateQueries({ queryKey: topicFeedKey(id, "all") });
    },
    toggleBookmark: async (card: OpportunityCard) => {
      const saved = bookmarks.find((entry) => sameBookmark(entry, card));
      await updatePreferences(() => saved
        ? api.delete<OpportunityPreferences>(base + "/bookmarks/" + encodeURIComponent(saved.id))
        : api.put<OpportunityPreferences>(base + "/bookmarks", card));
      notify(saved ? "已取消关注" : "已收藏商机");
    },
    recordOpportunity: (draft: OpportunityManual) =>
      updatePreferences(() => api.post<OpportunityPreferences>(base + "/record", draft)),
  };
}

