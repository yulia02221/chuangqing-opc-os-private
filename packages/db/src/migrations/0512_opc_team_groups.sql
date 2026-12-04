CREATE TABLE "opc_team_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"author_user_id" text NOT NULL,
	"author_name" text NOT NULL,
	"recipient_agent_id" uuid NOT NULL,
	"reply_to_id" uuid,
	"issue_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opc_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"creator_id" text NOT NULL,
	"request_hash" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"members" jsonb NOT NULL,
	"center" jsonb NOT NULL,
	"viewport" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "opc_team_messages" ADD CONSTRAINT "opc_team_messages_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_team_messages" ADD CONSTRAINT "opc_team_messages_team_id_opc_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."opc_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_team_messages" ADD CONSTRAINT "opc_team_messages_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_teams" ADD CONSTRAINT "opc_teams_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opc_team_messages_time" ON "opc_team_messages" USING btree ("team_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "opc_team_messages_sender_request" ON "opc_team_messages" USING btree ("team_id","author_user_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opc_team_messages_issue" ON "opc_team_messages" USING btree ("issue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opc_teams_creator_request" ON "opc_teams" USING btree ("company_id","creator_id","request_id");