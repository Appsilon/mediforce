-- Issue #1389 / ADR-0036: the deployment-admin flag. The shared Docker daemon
-- and the email provider status used to open to the owner or admin of any
-- workspace — which, through their personal workspace, is every user. Default
-- false: after this migration nobody is a deployment admin until the operator
-- runs `mediforce system deployment-admin grant <email>`. Constant default, so
-- adding the column rewrites no rows.
ALTER TABLE "user_profiles" ADD COLUMN "deployment_admin" boolean DEFAULT false NOT NULL;
