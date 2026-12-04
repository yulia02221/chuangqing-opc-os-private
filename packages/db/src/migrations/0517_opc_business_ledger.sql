ALTER TABLE "opc_orders" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "opc_customers" ADD COLUMN "ledger_details" jsonb;--> statement-breakpoint
ALTER TABLE "opc_entries" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "opc_entries" ADD COLUMN "ledger_details" jsonb;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD COLUMN "ledger_details" jsonb;--> statement-breakpoint
ALTER TABLE "opc_entries" ADD CONSTRAINT "opc_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD CONSTRAINT "opc_orders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;