import { describe, it, expect, afterEach, vi } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForbiddenError } from '../../../errors';
import { verifyWebhookSignature } from '../../../testing/webhook-signature';
import { testWebhookSubscription } from '../test-webhook-subscription';
import { seedSubscription, webhookTestWorld } from './fixtures';

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
}

let server: Server | null = null;

async function receiver(status: number): Promise<{ url: string; received: Received[] }> {
  const received: Received[] = [];
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
    request.on('end', () => {
      received.push({ headers: request.headers, body });
      response.statusCode = status;
      response.end();
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${String(port)}/hook`, received };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  if (server !== null) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = null;
});

describe('testWebhookSubscription handler', () => {
  it('sends a signed ping the receiver can verify with the signing secret', async () => {
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOK_URLS', 'true');
    const { url, received } = await receiver(204);
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme', { url });

    const result = await testWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.admin);

    expect(result).toEqual({ delivered: true, status: 204, error: null });
    expect(received).toHaveLength(1);
    const [ping] = received;
    const body = JSON.parse(ping!.body) as { id: string; type: string; subscriptionId: string };
    expect(body).toMatchObject({ type: 'ping', namespace: 'acme', subscriptionId: 'sub-acme' });
    expect(ping!.headers['mediforce-event-id']).toBe(body.id);
    expect(verifyWebhookSignature({
      secret: 'whsec_seeded',
      header: String(ping!.headers['mediforce-signature']),
      body: ping!.body,
      now: new Date(),
    })).toBe(true);
  });

  it('reports a receiver that answers with an error', async () => {
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOK_URLS', 'true');
    const { url } = await receiver(500);
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme', { url });

    expect(await testWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.admin))
      .toEqual({ delivered: false, status: 500, error: 'HTTP 500' });
  });

  it('refuses a receiver on the deployment network unless the deployment opts in, and never reaches it', async () => {
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOK_URLS', '');
    const { url, received } = await receiver(204);
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme', { url });

    expect(await testWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.admin))
      .toEqual({ delivered: false, status: null, error: 'Receiver address is not publicly reachable' });
    expect(received).toEqual([]);
  });

  it('refuses a member who is not owner or admin', async () => {
    const world = webhookTestWorld();
    await seedSubscription(world, 'acme');
    await expect(testWebhookSubscription({ namespaceHandle: 'acme', id: 'sub-acme' }, world.member)).rejects.toThrow(ForbiddenError);
  });
});
