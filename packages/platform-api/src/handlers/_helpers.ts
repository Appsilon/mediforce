import type { WorkflowDefinition } from '@mediforce/platform-core';
import type { StepActor } from '@mediforce/workflow-engine';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors';
import type { CallerScope } from '../repositories/index';
import { personActorFrom } from '../audit-helpers';

export async function loadOr404<T>(
  lookup: Promise<T | null>,
  notFoundMessage: string,
): Promise<T> {
  const entity = await lookup;
  if (entity === null) throw new NotFoundError(notFoundMessage);
  return entity;
}

export interface Actor {
  readonly actorId: string;
  readonly actorType: 'user' | 'pat' | 'system';
  readonly actorRole: string;
  /** The personal access token a `pat` actor used (ADR-0032). */
  readonly tokenId?: string;
}

// Derive the audit-event actor fields from the caller. Default role is
// 'operator'; cron-style handlers override. `systemActorId` names a system
// caller — 'api-user' unless a handler's records have always said otherwise.
export function actorFromCaller(
  scope: CallerScope,
  role = 'operator',
  systemActorId = 'api-user',
): Actor {
  return personActorFrom(scope.caller, role) ?? { actorId: systemActorId, actorType: 'system', actorRole: role };
}

// The token half of the engine's actor descriptor: a `pat` actor hands the
// engine its token so the records the engine writes name it too (ADR-0032).
// Every other actor leaves it out, and the engine records them as before.
export function engineTokenFields(actor: Actor): Pick<StepActor, 'type' | 'tokenId'> {
  return actor.actorType === 'pat' && actor.tokenId !== undefined
    ? { type: 'pat', tokenId: actor.tokenId }
    : {};
}

/**
 * Resolve the FK-valid `workspace` handle an audit event should belong to when
 * the action is not scoped to a specific entity namespace (e.g. acknowledging a
 * forced password change, or editing a platform-global agent). The acting
 * user's personal namespace is the natural owner — it always exists (lazily
 * bootstrapped on `GET /api/users/me`) and is FK-valid against `workspaces`.
 *
 * `audit_events.workspace` is NOT NULL with an FK to `workspaces.handle`
 * (ADR-0001), so handlers MUST supply a real handle; omitting it makes the
 * Postgres audit write throw. Returns `null` only when no namespace is
 * resolvable (apiKey caller with no personal namespace) so the caller can
 * decide how to proceed.
 */
export async function resolvePersonalNamespace(
  scope: CallerScope,
  uid: string,
): Promise<string | null> {
  const namespaces = await scope.workspaces.getNamespacesByUser(uid);
  const personal = namespaces.find(
    (n) => n.type === 'personal' && n.linkedUserId === uid,
  );
  return personal?.handle ?? namespaces[0]?.handle ?? null;
}

/**
 * The Workflow Definition version a run is pinned to, or `null` when it cannot
 * be read — the version was deleted, or the workflow was transferred to another
 * workspace and left the run's `namespace` pointing at the source.
 *
 * `parseInt` rather than `Number`: legacy runs carry versions like `'1.0.0'`,
 * and truncating to the major is how they have always resolved. Callers decide
 * what `null` means — a 404 for a read, a refusal for an authorization gate.
 */
export async function loadPinnedDefinition(
  scope: CallerScope,
  run: {
    readonly namespace?: string;
    readonly definitionName: string;
    readonly definitionVersion: string;
  },
): Promise<WorkflowDefinition | null> {
  const version = Number.parseInt(run.definitionVersion, 10);
  if (!Number.isFinite(version)) return null;
  return scope.workflowDefinitions.get(run.namespace ?? '', run.definitionName, version);
}

/**
 * Which user a call about per-user data is for.
 *
 * A session caller is always itself and may not name anyone else. A system
 * actor has no implicit identity, so it must say who it is acting for — that
 * is what lets an apiKey CLI read or write a named person's row.
 *
 * `subject` names the thing being asked for, so the refusal reads as its own
 * sentence rather than a generic one ("another user's `me` view", "another
 * user's assistant instructions").
 */
export function resolveTargetUid(
  input: { readonly uid?: string },
  scope: CallerScope,
  subject: string,
  apiKeyOperation = `read or write ${subject}`,
): string {
  if (scope.caller.kind === 'user') {
    if (input.uid !== undefined && input.uid !== scope.caller.uid) {
      throw new ForbiddenError(`Cannot request another user’s ${subject}`);
    }
    return scope.caller.uid;
  }
  if (input.uid === undefined) {
    throw new ValidationError(
      `apiKey caller must pass \`uid\` to ${apiKeyOperation} — there is no implicit identity for system actors`,
    );
  }
  return input.uid;
}
