import type {
  OpcTeam, OpcTeamMember, OpcTeamMessage, OpcTeamMessagesPage,
  OpcTeamMessageInput, OpcTeamUpdate, OpcTeamWrite, OpcDirectTaskInput, OpcDirectTaskReceipt, OpcDirectMessageInput, OpcChatReply,
} from "@paperclipai/shared";
import { api } from "@/api/client";
import { opcPath } from "../model";

export type Team = OpcTeam;
export type TeamMember = OpcTeamMember;
export type TeamDraft = Pick<Team, "name" | "description" | "members" | "center" | "viewport">;
export type TeamInput = OpcTeamWrite;
export type TeamMessage = OpcTeamMessage;
export type TeamSend = OpcTeamMessageInput;

const base = (companyId: string) => opcPath(companyId) + "/teams";
const detail = (companyId: string, id: string) => base(companyId) + "/" + encodeURIComponent(id);

function postWithFiles<T>(path: string, input: OpcDirectTaskInput | OpcDirectMessageInput | TeamSend, files: readonly File[] = []) {
  if (!files.length) return api.post<T>(path, input);
  const form = new FormData();
  form.append("payload", JSON.stringify(input));
  for (const file of files) form.append("files", file);
  return api.postForm<T>(path, form);
}

export const teamKeys = {
  list: (companyId: string) => ["opc", companyId, "teams"] as const,
  messages: (companyId: string, id: string) => ["opc", companyId, "team-messages", id] as const,
};

export const teamApi = {
  directMessage: (companyId: string, agentId: string, input: OpcDirectMessageInput, files?: readonly File[]) =>
    postWithFiles<{ messageId: string }>(base(companyId) + "/direct/" + encodeURIComponent(agentId) + "/messages", input, files),
  directReplies: (companyId: string, agentId: string, conversationId: string) =>
    api.get<OpcChatReply[]>(base(companyId) + "/direct/" + encodeURIComponent(agentId) + "/replies/" + encodeURIComponent(conversationId)),
  retryReply: (companyId: string, replyId: string) =>
    api.post<{ accepted: boolean }>(base(companyId) + "/replies/" + encodeURIComponent(replyId) + "/retry", {}),
  directTask: (companyId: string, agentId: string, input: OpcDirectTaskInput, files?: readonly File[]) =>
    postWithFiles<OpcDirectTaskReceipt>(
      base(companyId) + "/direct/" + encodeURIComponent(agentId) + "/tasks", input, files,
    ),
  list: (companyId: string) => api.get<Team[]>(base(companyId)),
  create: (companyId: string, input: TeamInput) => api.post<Team>(base(companyId), input),
  update: (companyId: string, id: string, input: OpcTeamUpdate) => api.patch<Team>(detail(companyId, id), input),
  messages: (companyId: string, id: string, before?: string) =>
    api.get<OpcTeamMessagesPage>(detail(companyId, id) + "/messages" + (before ? "?before=" + encodeURIComponent(before) : "")),
  send: (companyId: string, id: string, input: TeamSend, files?: readonly File[]) =>
    postWithFiles<TeamMessage>(detail(companyId, id) + "/messages", input, files),
};
