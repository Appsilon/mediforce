-- ADR-0032: personal access tokens. A token acts as the user who minted it and
-- resolves to the same caller as that user's session, so every existing gate
-- (namespace, allowedRoles, the workflow-manager floor, assignee) applies to it
-- unchanged.
--
-- Only the SHA-256 of the token is stored (base64url, no padding — Better Auth's
-- `apikey.key` encoding, so a move onto `@better-auth/api-key` copies rows).
-- `namespace` NULL means "every workspace the user belongs to"; set, it is the
-- one workspace the token may reach. It cascades on workspace delete instead of
-- nulling, because nulling would widen the token.
--
-- `scopes` is reserved: v1 has no read/act scopes and writes nothing to it.
CREATE TABLE "personal_access_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"name" text NOT NULL,
	"token_prefix" text NOT NULL,
	"sha256_hash" text NOT NULL,
	"namespace" text,
	"scopes" text[],
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_access_tokens_sha256_hash_unique" UNIQUE("sha256_hash")
);--> statement-breakpoint

ALTER TABLE "personal_access_tokens" ADD CONSTRAINT "personal_access_tokens_uid_auth_users_id_fk" FOREIGN KEY ("uid") REFERENCES "auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_access_tokens" ADD CONSTRAINT "personal_access_tokens_namespace_workspaces_handle_fk" FOREIGN KEY ("namespace") REFERENCES "workspaces"("handle") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- The settings list reads every token of one user, newest first.
CREATE INDEX "personal_access_tokens_uid_idx" ON "personal_access_tokens" ("uid");
