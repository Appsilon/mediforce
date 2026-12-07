CREATE TABLE "resource_shares" (
	"resource_kind" text NOT NULL,
	"owner_workspace" text NOT NULL,
	"resource_id" text NOT NULL,
	"target_workspace" text NOT NULL,
	"granted_by" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_shares_resource_kind_owner_workspace_resource_id_target_workspace_pk" PRIMARY KEY("resource_kind","owner_workspace","resource_id","target_workspace"),
	CONSTRAINT "resource_shares_resource_kind_check" CHECK ("resource_kind" IN ('skill', 'agent'))
);
--> statement-breakpoint
ALTER TABLE "resource_shares" ADD CONSTRAINT "resource_shares_owner_workspace_workspaces_handle_fk" FOREIGN KEY ("owner_workspace") REFERENCES "workspaces"("handle") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "resource_shares" ADD CONSTRAINT "resource_shares_target_workspace_workspaces_handle_fk" FOREIGN KEY ("target_workspace") REFERENCES "workspaces"("handle") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "resource_shares_target_workspace_idx" ON "resource_shares" ("target_workspace");
