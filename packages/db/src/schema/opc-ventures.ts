import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
import { projects } from "./projects.js";

export interface VentureStage {
  key: string;
  title: string;
  goalId: string;
  issueId: string;
  approvalId: string | null;
  approvedDocumentId?: string;
  researchIssueId?: string;
  qualityIssueId?: string;
  approvedRevision?: number;
  approvedBody?: string;
  acceptedAt?: string;
}
export interface VentureFeedback {
  id: string;
  source: string;
  text: string;
  recordedAt: string;
}
export const opcVentures = pgTable(
  "opc_ventures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    founderId: text("founder_id").notNull(),
    requestKey: text("request_key").notNull(),
    profile: jsonb("profile").$type<Record<string, string>>().notNull(),
    direction: text("direction"),
    agents: jsonb("agents").$type<Record<string, string>>().notNull(),
    stages: jsonb("stages").$type<VentureStage[]>().notNull(),
    feedback: jsonb("feedback")
      .$type<VentureFeedback[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    companyUnique: uniqueIndex("opc_ventures_company_idx").on(t.companyId),
    requestUnique: uniqueIndex("opc_ventures_founder_request_idx").on(
      t.founderId,
      t.requestKey,
    ),
  }),
);
