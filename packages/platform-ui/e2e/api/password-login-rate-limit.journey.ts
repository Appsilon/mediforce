import { randomInt, randomUUID } from 'node:crypto';
import { test, expect } from '../helpers/test-fixtures';

/**
 * API-level journey for the password sign-in rate limit (#1003).
 *
 * Past ten attempts for one email inside the window, `/api/auth/password-login`
 * answers 429 with `Retry-After` instead of checking the password. The email
 * is unique per run so the per-email budget starts empty. Every request also
 * carries a random TEST-NET `x-forwarded-for` address (the route keys on the
 * last hop), so reruns against a reused server don't drain the shared
 * per-client-address budget (50 per 15 min) and turn the expected 401s into 429s.
 */
const PER_EMAIL_LIMIT = 10;

test.describe('POST /api/auth/password-login rate limit', () => {
  test('answers 429 with Retry-After once an email has used its attempts', async ({ request }) => {
    const email = `rate-limit-${randomUUID()}@mediforce.dev`;
    const headers = { 'x-forwarded-for': `198.51.100.${randomInt(1, 255)}` };

    for (let attempt = 0; attempt < PER_EMAIL_LIMIT; attempt += 1) {
      const res = await request.post('/api/auth/password-login', {
        data: { email, password: 'not-the-password' },
        headers,
      });
      expect(res.status()).toBe(401);
      expect(await res.json()).toEqual({ error: 'Incorrect email or password.' });
    }

    const limited = await request.post('/api/auth/password-login', {
      data: { email, password: 'not-the-password' },
      headers,
    });

    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);
    expect(await limited.json()).toEqual({ error: 'Too many attempts. Try again later.' });
    expect(limited.headers()['set-cookie']).toBeUndefined();
  });
});
