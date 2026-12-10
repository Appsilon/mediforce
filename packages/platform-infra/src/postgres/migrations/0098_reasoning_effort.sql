-- Issue #1875: how hard the model thinks before it answers on a platform
-- assistant call, sent as OpenRouter's `reasoning.effort`. The workspace sets
-- one; a member may override it for the calls they start in that workspace.
--
-- Additive and nullable: no value means `default`, which sends no `reasoning`
-- field, so existing workspaces behave as before.
ALTER TABLE "workspaces" ADD COLUMN "reasoning_effort" text;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD COLUMN "reasoning_effort" text;
