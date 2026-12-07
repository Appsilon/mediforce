import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../helpers/test-fixtures';
import {
  OUTSIDER_EMAIL,
  apiKeyHeaders,
  sessionCookieHeaders,
  setupMultiNamespaceCallers,
  type MultiNamespaceFixture,
} from '../helpers/multi-namespace';

/**
 * Deployment admin (#1389): the one flag that opens the deployment-wide
 * surfaces — the shared Docker daemon and the email provider status. Owning a
 * workspace no longer does, because everyone owns their personal one.
 *
 * The outsider owns `other` and nothing else, which is exactly the caller the
 * old "admin of any workspace" gate let through.
 */
test.describe('Deployment admins — API E2E', () => {
  let callers: MultiNamespaceFixture;

  test.beforeAll(async () => {
    callers = await setupMultiNamespaceCallers();
  });

  const grant = (request: APIRequestContext) =>
    request.post('/api/system/deployment-admins', {
      headers: apiKeyHeaders(),
      data: { email: OUTSIDER_EMAIL },
    });
  const revoke = (request: APIRequestContext) =>
    request.delete('/api/system/deployment-admins', {
      headers: apiKeyHeaders(),
      data: { email: OUTSIDER_EMAIL },
    });

  test('a workspace owner is refused until the API key grants them, and again once revoked', async ({
    request,
  }) => {
    const outsider = sessionCookieHeaders(callers.outsider);
    await revoke(request);

    try {
      const emailRefused = await request.get('/api/admin/email-status', { headers: outsider });
      expect(emailRefused.status(), await emailRefused.text()).toBe(403);
      expect(await emailRefused.text()).toContain('Email status needs a deployment admin');

      const rmiRefused = await request.delete('/api/admin/docker-images', {
        headers: outsider,
        data: { imageId: `mediforce-e2e-no-such-image-${Date.now()}:v0` },
      });
      expect(rmiRefused.status(), await rmiRefused.text()).toBe(403);
      const rmiBody = await rmiRefused.text();
      expect(rmiBody).toContain('Removing images from the shared daemon needs a deployment admin');
      expect(rmiBody).toContain('delete the catalog entry with images');

      const meBefore = await request.get('/api/users/me', { headers: outsider });
      expect(((await meBefore.json()) as { user: { deploymentAdmin: boolean } }).user.deploymentAdmin).toBe(false);

      // Only the operator's API key grants: no user, however privileged, mints one.
      const selfGrant = await request.post('/api/system/deployment-admins', {
        headers: outsider,
        data: { email: OUTSIDER_EMAIL },
      });
      expect(selfGrant.status(), await selfGrant.text()).toBe(403);

      const granted = await grant(request);
      expect(granted.status(), await granted.text()).toBe(200);
      expect(((await granted.json()) as { user: { deploymentAdmin: boolean } }).user.deploymentAdmin).toBe(true);

      const listed = await request.get('/api/system/deployment-admins', { headers: outsider });
      expect(listed.status(), await listed.text()).toBe(200);
      expect(((await listed.json()) as { admins: unknown[] }).admins).toContainEqual({
        displayName: 'Outsider',
        email: OUTSIDER_EMAIL,
      });

      const meAfter = await request.get('/api/users/me', { headers: outsider });
      expect(((await meAfter.json()) as { user: { deploymentAdmin: boolean } }).user.deploymentAdmin).toBe(true);

      const emailAllowed = await request.get('/api/admin/email-status', { headers: outsider });
      expect(emailAllowed.status(), await emailAllowed.text()).toBe(200);

      const revoked = await revoke(request);
      expect(revoked.status(), await revoked.text()).toBe(200);

      const emailRefusedAgain = await request.get('/api/admin/email-status', { headers: outsider });
      expect(emailRefusedAgain.status(), await emailRefusedAgain.text()).toBe(403);
    } finally {
      await revoke(request);
    }
  });

  test('granting an email nobody signed up with is a 404', async ({ request }) => {
    const res = await request.post('/api/system/deployment-admins', {
      headers: apiKeyHeaders(),
      data: { email: `nobody-${Date.now()}@mediforce.dev` },
    });
    expect(res.status(), await res.text()).toBe(404);
  });
});
