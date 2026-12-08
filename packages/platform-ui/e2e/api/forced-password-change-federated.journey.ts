import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, deleteAuthUser, signInAndGetSessionCookie } from '../helpers/emulator';
import { seedPostgresFederatedAccount, seedPostgresUserProfile } from '../helpers/postgres-seed';

const LINKED_EMAIL = 'gated-google-linked@mediforce.dev';
const EMAIL_ONLY_EMAIL = 'gated-email-only@mediforce.dev';
const PASSWORD = 'TempPass123!';

/**
 * #1048: a user who signs in through a linked Google / customer-SSO identity has
 * no use for a password, so `GET /api/users/me` projects the forced-change flag
 * away for them. A magic-link (email-only) user has no `auth_accounts` row and
 * stays gated.
 */
test.describe('Forced password change — federated users (API E2E)', () => {
  test('a gated user with a linked Google account reads mustChangePassword: false', async ({ request }) => {
    await deleteAuthUser(LINKED_EMAIL);
    const uid = await createTestUser(LINKED_EMAIL, PASSWORD, 'Linked User');
    await seedPostgresUserProfile(uid, true);
    await seedPostgresFederatedAccount(uid, 'google');
    const cookie = await signInAndGetSessionCookie(LINKED_EMAIL, PASSWORD);

    const response = await request.get('/api/users/me', {
      headers: { Cookie: `authjs.session-token=${cookie}` },
    });

    expect(response.status(), await response.text()).toBe(200);
    const body = (await response.json()) as { user: { uid: string; mustChangePassword: boolean } };
    expect(body.user.uid).toBe(uid);
    expect(body.user.mustChangePassword).toBe(false);
  });

  test('a gated user with no linked account still reads mustChangePassword: true', async ({ request }) => {
    await deleteAuthUser(EMAIL_ONLY_EMAIL);
    const uid = await createTestUser(EMAIL_ONLY_EMAIL, PASSWORD, 'Email Only User');
    await seedPostgresUserProfile(uid, true);
    const cookie = await signInAndGetSessionCookie(EMAIL_ONLY_EMAIL, PASSWORD);

    const response = await request.get('/api/users/me', {
      headers: { Cookie: `authjs.session-token=${cookie}` },
    });

    expect(response.status(), await response.text()).toBe(200);
    const body = (await response.json()) as { user: { mustChangePassword: boolean } };
    expect(body.user.mustChangePassword).toBe(true);
  });
});
