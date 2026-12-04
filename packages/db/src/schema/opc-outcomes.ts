import { foreignKey, pgTable, uuid, text, boolean, date, timestamp, integer, index } from "drizzle-orm/pg-core";
import type { OutcomeCategory } from "@paperclipai/shared/opc-outcomes";
import { projects } from "./projects.js";

export const opcProjectOutcomes = pgTable("opc_project_outcomes", {
  id: uuid("id").primaryKey(),
  companyId: uuid("company_id").notNull(),
  projectId: uuid("project_id").notNull(),
  title: text("title").notNull(),
  category: text("category").$type<OutcomeCategory>().notNull(),
  achievedOn: date("achieved_on").notNull(),
  owner: text("owner").notNull().default(""),
  summary: text("summary").notNull().default(""),
  impact: text("impact").notNull().default(""),
  evidenceUrl: text("evidence_url").notNull().default(""),
  verified: boolean("verified").notNull().default(false),
  featured: boolean("featured").notNull().default(false),
  revision: integer("revision").notNull().default(1),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "opc_project_outcomes_project_fk",
    columns: [t.companyId, t.projectId],
    foreignColumns: [projects.companyId, projects.id],
  }).onDelete("cascade"),
  index("opc_project_outcomes_company_project_date").on(t.companyId, t.projectId, t.achievedOn),
]);
