-- Issue #1940: one row per saved assistant conversation, per user and
-- workspace. Each successful ask on one of the four assistants writes the whole
-- thread into `messages`; `title` is its first user message, set once.
-- `workflow_name` / `step_id` / `agent_id` link it to what it was about and are
-- null when the assistant had none.
--
-- FKs cascade on a hard user or workspace delete. A workspace delete is soft
-- (ADR-0035), so `deleteNamespaceCascade` deletes these rows explicitly.
CREATE TABLE "assistant_conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace" text NOT NULL,
	"uid" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"workflow_name" text,
	"step_id" text,
	"agent_id" text,
	"messages" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_workspace_workspaces_handle_fk" FOREIGN KEY ("workspace") REFERENCES "workspaces"("handle") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assistant_conversations" ADD CONSTRAINT "assistant_conversations_uid_auth_users_id_fk" FOREIGN KEY ("uid") REFERENCES "auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Whole threads compress well; lz4 is cheaper than the default pglz (PG14+).
ALTER TABLE "assistant_conversations" ALTER COLUMN "messages" SET COMPRESSION lz4;--> statement-breakpoint

-- The list reads one person's conversations in a workspace, newest first.
CREATE INDEX "assistant_conversations_owner_idx" ON "assistant_conversations" ("workspace", "uid", "updated_at" DESC);
