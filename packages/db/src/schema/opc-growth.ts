import { jsonb, pgTable, uuid } from "drizzle-orm/pg-core";
import type { OpportunityCard, OpportunityTopic } from "@paperclipai/shared";
import { companies } from "./companies.js";

export const opcOpportunityPreferences = pgTable("opc_opportunity_preferences", {
  companyId: uuid("company_id").primaryKey().references(() => companies.id, { onDelete: "cascade" }),
  topics: jsonb("topics").$type<OpportunityTopic[]>().notNull().default([]),
  bookmarks: jsonb("bookmarks").$type<OpportunityCard[]>().notNull().default([]),
});
