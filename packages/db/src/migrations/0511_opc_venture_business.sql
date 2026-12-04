CREATE TABLE "opc_ventures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"founder_id" text NOT NULL,
	"request_key" text NOT NULL,
	"profile" jsonb NOT NULL,
	"direction" text,
	"agents" jsonb NOT NULL,
	"stages" jsonb NOT NULL,
	"feedback" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opc_customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"contact" text,
	"source" text,
	"needs" text,
	"product" text,
	"status" text DEFAULT 'new' NOT NULL,
	"owner" text,
	"last_contact" date,
	"notes" text,
	"followups" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opc_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_id" uuid,
	"type" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" text DEFAULT 'CNY' NOT NULL,
	"category" text NOT NULL,
	"date" date NOT NULL,
	"notes" text,
	"receipt" text
);
--> statement-breakpoint
CREATE TABLE "opc_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"customer_id" uuid NOT NULL,
	"product" text NOT NULL,
	"quantity" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"delivery_date" date,
	"notes" text,
	"issue_id" uuid
);
--> statement-breakpoint
ALTER TABLE "opc_ventures" ADD CONSTRAINT "opc_ventures_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_ventures" ADD CONSTRAINT "opc_ventures_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_customers" ADD CONSTRAINT "opc_customers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_entries" ADD CONSTRAINT "opc_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_entries" ADD CONSTRAINT "opc_entries_order_id_opc_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."opc_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD CONSTRAINT "opc_orders_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD CONSTRAINT "opc_orders_customer_id_opc_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."opc_customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_orders" ADD CONSTRAINT "opc_orders_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opc_ventures_company_idx" ON "opc_ventures" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opc_ventures_founder_request_idx" ON "opc_ventures" USING btree ("founder_id","request_key");--> statement-breakpoint
CREATE INDEX "opc_customers_company" ON "opc_customers" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "opc_entries_company_date" ON "opc_entries" USING btree ("company_id","date");--> statement-breakpoint
CREATE INDEX "opc_orders_company" ON "opc_orders" USING btree ("company_id");