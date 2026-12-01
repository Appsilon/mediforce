-- ADR-0033: outbound event webhooks. A workspace subscribes a URL to events
-- (task.created, run.completed, …); the platform POSTs a signed payload of ids
-- and links when one happens.
--
-- The signing secret is stored encrypted (AES-256-GCM, SECRETS_ENCRYPTION_KEY),
-- not hashed: every delivery is signed with the plaintext.
CREATE TABLE "webhook_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"namespace" text NOT NULL,
	"url" text NOT NULL,
	"events" text[] NOT NULL,
	"workflow_name" text,
	"encrypted_signing_secret" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

ALTER TABLE "webhook_subscriptions" ADD CONSTRAINT "webhook_subscriptions_namespace_workspaces_handle_fk" FOREIGN KEY ("namespace") REFERENCES "workspaces"("handle") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE INDEX "webhook_subscriptions_namespace_idx" ON "webhook_subscriptions" ("namespace");--> statement-breakpoint

-- The outbox: one row per (event, subscription), retried until delivered or
-- dead. Deleting a subscription deletes its deliveries.
CREATE TABLE "webhook_deliveries" (
	"id" text PRIMARY KEY NOT NULL,
	"subscription_id" text NOT NULL,
	"namespace" text NOT NULL,
	"run_id" text NOT NULL,
	"event" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"last_response_status" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone
);--> statement-breakpoint

ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_subscription_id_webhook_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "webhook_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- The drain reads pending rows whose next attempt is due.
CREATE INDEX "webhook_deliveries_due_idx" ON "webhook_deliveries" ("status", "next_attempt_at");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_namespace_idx" ON "webhook_deliveries" ("namespace", "created_at");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_run_idx" ON "webhook_deliveries" ("run_id");
