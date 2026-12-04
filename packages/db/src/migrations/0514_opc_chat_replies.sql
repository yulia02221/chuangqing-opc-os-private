CREATE TABLE "opc_chat_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"group_message_id" uuid,
	"direct_comment_id" uuid,
	"agent_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"claim_id" uuid,
	"body" text,
	"failure" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "opc_chat_reply_has_one_message" CHECK (num_nonnulls("opc_chat_replies"."group_message_id", "opc_chat_replies"."direct_comment_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "opc_chat_replies" ADD CONSTRAINT "opc_chat_replies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_chat_replies" ADD CONSTRAINT "opc_chat_replies_group_message_id_opc_team_messages_id_fk" FOREIGN KEY ("group_message_id") REFERENCES "public"."opc_team_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_chat_replies" ADD CONSTRAINT "opc_chat_replies_direct_comment_id_issue_comments_id_fk" FOREIGN KEY ("direct_comment_id") REFERENCES "public"."issue_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opc_chat_replies" ADD CONSTRAINT "opc_chat_replies_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "opc_group_chat_reply_recipient" ON "opc_chat_replies" USING btree ("group_message_id","agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opc_direct_chat_reply_recipient" ON "opc_chat_replies" USING btree ("direct_comment_id","agent_id");