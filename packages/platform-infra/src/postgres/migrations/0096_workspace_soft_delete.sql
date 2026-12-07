-- Issue #1313: deleting a workspace stamps `deleted_at` instead of dropping the
-- row, so the audit trail and run history that cascade from `handle` survive
-- and the handle is never re-issued. Nullable, no default: every existing row
-- is a live workspace, and adding a nullable column rewrites nothing.
ALTER TABLE "workspaces" ADD COLUMN "deleted_at" timestamp with time zone;
