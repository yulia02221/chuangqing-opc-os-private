import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { OpcChatSearchProgress, OpcChatWorkRecord, OpcTeamMember } from "@paperclipai/shared";
import { companies } from "./companies.js";
import { issues } from "./issues.js";
import { issueComments } from "./issue_comments.js";
import { agents } from "./agents.js";

type Point = { x: number; y: number };
export const opcTeams = pgTable("opc_teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  requestId: uuid("request_id").notNull(), creatorId: text("creator_id").notNull(),
  requestHash: text("request_hash").notNull(),
  name: text("name").notNull(), description: text("description").notNull().default(""),
  members: jsonb("members").$type<OpcTeamMember[]>().notNull(),
  center: jsonb("center").$type<Point>().notNull(),
  viewport: jsonb("viewport").$type<Point & { zoom: number }>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}, (t) => [uniqueIndex("opc_teams_creator_request").on(t.companyId, t.creatorId, t.requestId)]);
export const opcTeamMessages = pgTable("opc_team_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  teamId: uuid("team_id").notNull().references(() => opcTeams.id, { onDelete: "cascade" }),
  requestId: uuid("request_id").notNull(), requestHash: text("request_hash").notNull(),
  kind: text("kind").$type<"text" | "task">().notNull(), body: text("body").notNull(),
  authorUserId: text("author_user_id").notNull(), authorName: text("author_name").notNull(),
  recipientAgentId: uuid("recipient_agent_id").notNull(),
  replyToId: uuid("reply_to_id"),
  issueId: uuid("issue_id").references(() => issues.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("opc_team_messages_time").on(t.teamId, t.createdAt, t.id),
  uniqueIndex("opc_team_messages_sender_request").on(t.teamId, t.authorUserId, t.requestId),
  uniqueIndex("opc_team_messages_issue").on(t.issueId),
]);

export const opcChatReplies = pgTable("opc_chat_replies", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  groupMessageId: uuid("group_message_id").references(() => opcTeamMessages.id, { onDelete: "cascade" }),
  directCommentId: uuid("direct_comment_id").references(() => issueComments.id, { onDelete: "cascade" }),
  agentId: uuid("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
  status: text("status").$type<"pending" | "running" | "answered" | "failed">().notNull().default("pending"),
  claimId: uuid("claim_id"),
  body: text("body"),
  failure: text("failure"),
  search: jsonb("search_progress").$type<OpcChatSearchProgress | OpcChatWorkRecord>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [
  check("opc_chat_reply_has_one_message", sql`num_nonnulls(${t.groupMessageId}, ${t.directCommentId}) = 1`),
  uniqueIndex("opc_group_chat_reply_recipient").on(t.groupMessageId, t.agentId),
  uniqueIndex("opc_direct_chat_reply_recipient").on(t.directCommentId, t.agentId),
]);

