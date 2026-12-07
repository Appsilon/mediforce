import type { AuditEvent, AuditRepository } from '@mediforce/platform-core';
import type { CallerIdentity } from './auth';

export type AuditActor = Pick<AuditEvent, 'actorId' | 'actorType' | 'actorRole' | 'tokenId'>;

export interface PersonActor {
  readonly actorId: string;
  readonly actorType: 'user' | 'pat';
  readonly actorRole: string;
  /** The personal access token a `pat` actor used. */
  readonly tokenId?: string;
}

/**
 * The actor fields of the person behind a call, or `null` for a system caller.
 * A personal access token is still its user acting (ADR-0032) — `actorId`
 * stays the uid — so only `actorType: 'pat'` and the token id tell the record
 * apart from a click in the UI. The one place that decision is made: both
 * actor helpers build on it, so a token cannot be attributed one way here and
 * another way there.
 */
export function personActorFrom(caller: CallerIdentity, actorRole: string): PersonActor | null {
  if (caller.kind !== 'user') return null;
  if (caller.tokenId !== undefined) {
    return { actorId: caller.uid, actorType: 'pat', actorRole, tokenId: caller.tokenId };
  }
  return { actorId: caller.uid, actorType: 'user', actorRole };
}

/**
 * Derive the actor fields from a caller. User callers are operators acting on
 * their own behalf; apiKey callers (CLI, agent runtime) are attributed as the
 * `system` actor with no uid.
 */
export function auditActorFrom(caller: CallerIdentity): AuditActor {
  return personActorFrom(caller, 'operator') ?? { actorId: 'system', actorType: 'system', actorRole: 'system' };
}

/**
 * Append an audit event with sensible defaults: `timestamp` set to `now`,
 * actor triple derived from `caller`. The handler still supplies the
 * domain-specific fields (`action`, `description`, snapshots, `basis`,
 * `entityType`, `entityId`).
 *
 * Returns the resolved ISO timestamp so handlers can reuse it if they need
 * to surface it in their own response (rare).
 */
export async function emitAudit(
  audit: AuditRepository,
  caller: CallerIdentity,
  event: Omit<AuditEvent, 'actorId' | 'actorType' | 'actorRole' | 'tokenId' | 'timestamp'> & { timestamp?: string },
): Promise<string> {
  const timestamp = event.timestamp ?? new Date().toISOString();
  await audit.append({ ...auditActorFrom(caller), ...event, timestamp });
  return timestamp;
}
