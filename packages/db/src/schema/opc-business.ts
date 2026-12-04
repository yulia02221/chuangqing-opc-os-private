import {
  pgTable,
  uuid,
  text,
  integer,
  date,
  index,
  timestamp,
  jsonb,
} from "drizzle-orm/pg-core";
import { companies } from "./companies.js";
import { issues } from "./issues.js";
import { projects } from "./projects.js";

const common = () => ({
  id: uuid("id").defaultRandom().primaryKey(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
export const opcCustomers = pgTable(
  "opc_customers",
  {
    ...common(),
    name: text("name").notNull(),
    contact: text("contact"),
    source: text("source"),
    needs: text("needs"),
    product: text("product"),
    status: text("status").notNull().default("new"),
    owner: text("owner"),
    lastContact: date("last_contact"),
    notes: text("notes"),
    ledgerDetails: jsonb("ledger_details").$type<Record<string, unknown>>(),
    followups: jsonb("followups")
      .$type<{ text: string; at: string }[]>()
      .notNull()
      .default([]),
  },
  (t) => [index("opc_customers_company").on(t.companyId)],
);
export const opcOrders = pgTable(
  "opc_orders",
  {
    ...common(),
    customerId: uuid("customer_id")
      .references(() => opcCustomers.id),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    product: text("product").notNull(),
    quantity: integer("quantity").notNull(),
    amountCents: integer("amount_cents").notNull(),
    status: text("status").default("pending").notNull(),
    deliveryDate: date("delivery_date"),
    notes: text("notes"),
    ledgerDetails: jsonb("ledger_details").$type<Record<string, unknown>>(),
    issueId: uuid("issue_id").references(() => issues.id, {
      onDelete: "set null",
    }),
  },
  (t) => [index("opc_orders_company").on(t.companyId)],
);
export const opcEntries = pgTable(
  "opc_entries",
  {
    ...common(),
    orderId: uuid("order_id").references(() => opcOrders.id),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    type: text("type").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").default("CNY").notNull(),
    category: text("category").notNull(),
    date: date("date").notNull(),
    notes: text("notes"),
    receipt: text("receipt"),
    ledgerDetails: jsonb("ledger_details").$type<Record<string, unknown>>(),
  },
  (t) => [index("opc_entries_company_date").on(t.companyId, t.date)],
);
