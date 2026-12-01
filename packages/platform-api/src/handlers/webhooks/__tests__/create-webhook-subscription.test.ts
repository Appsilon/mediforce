import { describe, it, expect } from 'vitest';
import { WEBHOOK_SIGNING_SECRET_PREFIX } from '@mediforce/platform-core';
import { CreateWebhookSubscriptionInputSchema } from '../../../contract/webhooks';
import { ForbiddenError } from '../../../errors';
import { createWebhookSubscription } from '../create-webhook-subscription';
import { webhookTestWorld } from './fixtures';

describe('createWebhookSubscription handler', () => {
  it('stores the subscription and returns its signing secret once, never auditing it', async () => {
    const world = webhookTestWorld();

    const result = await createWebhookSubscription(
      { namespaceHandle: 'acme', url: 'https://hooks.example/in', events: ['task.created', 'run.failed'], workflowName: 'intake' },
      world.admin,
    );

    expect(result.subscription).toMatchObject({
      namespace: 'acme',
      url: 'https://hooks.example/in',
      events: ['task.created', 'run.failed'],
      workflowName: 'intake',
      enabled: true,
      createdBy: 'uid-admin',
    });
    expect(result.signingSecret.startsWith(WEBHOOK_SIGNING_SECRET_PREFIX)).toBe(true);
    expect(await world.webhooks.getSigningSecret(result.subscription.id)).toBe(result.signingSecret);
    expect('signingSecret' in result.subscription).toBe(false);

    const [entry] = await world.audit.getByEntity('webhookSubscription', result.subscription.id);
    expect(entry?.action).toBe('webhook_subscription.created');
    expect(JSON.stringify(entry)).not.toContain(result.signingSecret);
  });

  it('refuses a member who is not owner or admin, and a workspace the caller only belongs to', async () => {
    const world = webhookTestWorld();
    const input = { namespaceHandle: 'acme', url: 'https://hooks.example/in', events: ['task.created' as const] };
    await expect(createWebhookSubscription(input, world.member)).rejects.toThrow(ForbiddenError);
    await expect(createWebhookSubscription({ ...input, namespaceHandle: 'beta' }, world.admin)).rejects.toThrow(ForbiddenError);
  });

  it('accepts https anywhere and http only to localhost', () => {
    const parse = (url: string) =>
      CreateWebhookSubscriptionInputSchema.safeParse({ namespaceHandle: 'acme', url, events: ['task.created'] }).success;
    expect(parse('https://hooks.example/in')).toBe(true);
    expect(parse('http://localhost:4000/in')).toBe(true);
    expect(parse('http://127.0.0.1:4000/in')).toBe(true);
    expect(parse('http://hooks.example/in')).toBe(false);
    expect(parse('https://user:pass@hooks.example/in')).toBe(false);
    expect(parse('ftp://hooks.example/in')).toBe(false);
    expect(parse('not a url')).toBe(false);
  });

  it('rejects an empty or repeated event list', () => {
    const parse = (events: string[]) =>
      CreateWebhookSubscriptionInputSchema.safeParse({ namespaceHandle: 'acme', url: 'https://hooks.example/in', events }).success;
    expect(parse([])).toBe(false);
    expect(parse(['task.created', 'task.created'])).toBe(false);
    expect(parse(['task.viewed'])).toBe(false);
  });
});
