import { InMemoryAuditRepository, InMemoryWebhookRepository } from '@mediforce/platform-core/testing';
import type { CallerScope } from '../../../repositories/index';
import { createTestScope, userCaller } from '../../../testing/index';

type Membership = 'owner' | 'admin' | 'member';

export interface WebhookTestWorld {
  webhooks: InMemoryWebhookRepository;
  audit: InMemoryAuditRepository;
  /** Admin of `acme`, member of `beta`. */
  admin: CallerScope;
  /** Plain member of `acme`. */
  member: CallerScope;
}

export function webhookTestWorld(): WebhookTestWorld {
  const webhooks = new InMemoryWebhookRepository();
  const audit = new InMemoryAuditRepository();
  const scopeFor = (uid: string, roles: Map<string, Membership>) =>
    createTestScope({ caller: userCaller(uid, [...roles.keys()], roles), webhookRepo: webhooks, auditRepo: audit });
  return {
    webhooks,
    audit,
    admin: scopeFor('uid-admin', new Map<string, Membership>([['acme', 'admin'], ['beta', 'member']])),
    member: scopeFor('uid-member', new Map<string, Membership>([['acme', 'member']])),
  };
}

export async function seedSubscription(
  world: WebhookTestWorld,
  namespace: string,
  overrides: { id?: string; url?: string } = {},
) {
  return world.webhooks.createSubscription({
    id: overrides.id ?? `sub-${namespace}`,
    namespace,
    url: overrides.url ?? 'https://hooks.example/in',
    events: ['task.created'],
    workflowName: null,
    enabled: true,
    createdBy: 'uid-admin',
    signingSecret: 'whsec_seeded',
  });
}
