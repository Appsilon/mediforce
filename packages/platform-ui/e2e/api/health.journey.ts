import { test, expect } from '@playwright/test';

// The sidebar footer's release version comes from this response, read from the
// server's environment at request time. playwright.config.ts starts the server
// with MEDIFORCE_VERSION=0.0.0-e2e.
test('GET /api/health reports the release version the server runs with', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.status).toBe('ok');
  expect(body.version).toBe('0.0.0-e2e');
  expect(body).toHaveProperty('gitSha');
  expect(body).toHaveProperty('gitBranch');
});
