import { test, expect } from '../helpers/test-fixtures';
import { createTestUser, deleteAuthUser } from '../helpers/emulator';
import {
  seedPostgresOrganizationNamespace,
  seedPostgresPersonalNamespace,
  seedPostgresUserProfile,
} from '../helpers/postgres-seed';
import { trackPageErrors } from '../helpers/page-errors';

const INVITED_EMAIL = 'invited-user@mediforce.dev';
const INVITED_TEMP_PASSWORD = 'TempPass123!';
const NEW_PASSWORD = 'NewSecurePass456!';

test.describe('Forced Password Change Journey', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async () => {
    // On a retry the test has already changed this user's password, so a plain
    // re-create would sign in with the stale temp password and throw
    // INVALID_PASSWORD. Drop just this account first (scoped — never wipes the
    // shared auth-setup state) so the user is always recreated with the temp
    // password the test signs in with.
    await deleteAuthUser(INVITED_EMAIL);
    const uid = await createTestUser(INVITED_EMAIL, INVITED_TEMP_PASSWORD, 'Invited User');

    // The `(app)` layout reads mustChangePassword from GET /api/users/me, which
    // resolves it from the Postgres `user_profiles` row (ADR-0001 #534, the
    // former Firestore `users/{uid}.mustChangePassword`). Seed the flag plus a
    // personal workspace so the post-change redirect lands on a known handle
    // instead of the lazily-bootstrapped one.
    await seedPostgresUserProfile(uid, true);
    await seedPostgresPersonalNamespace('invited-personal', uid, 'Invited User');
    // A second workspace keeps /workspace-selection on its picker instead of
    // forwarding into the (app) group — the page a gated user used to reach
    // ungated (#1048).
    await seedPostgresOrganizationNamespace('invited-second-org', uid, 'Invited Second Org');
  });

  test('invited user is forced to set a permanent password on first sign-in', async ({ page }) => {
    trackPageErrors(page);

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Mediforce' })).toBeVisible({ timeout: 10_000 });

    await page.getByLabel('Email').click();
    await page.getByLabel('Email').fill(INVITED_EMAIL);
    await page.getByLabel('Password').fill(INVITED_TEMP_PASSWORD);

    await page.getByRole('button', { name: /^sign in$/i }).click();

    // After sign-in the (app) layout detects mustChangePassword and redirects to /change-password
    await page.waitForURL('**/change-password', { timeout: 30_000 });
    // This account has an existing (temp) password, so the page frames it as a
    // replacement — "Change your password" — not the first-time "Create your new
    // password". See change-password/page.tsx (branches on hasPassword).
    await expect(page.getByRole('heading', { name: 'Change your password' })).toBeVisible({ timeout: 10_000 });

    // The gate covers every page, not only the (app) routes (#1048): magic link
    // lands on /workspace-selection and Google sign-in on /, both outside (app).
    await page.goto('/workspace-selection');
    await page.waitForURL('**/change-password', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Change your password' })).toBeVisible({ timeout: 10_000 });

    // This account was seeded WITH a temp password, so the change is a
    // replacement, not a first-time set: the form asks for the current
    // password and the handler bcrypt-verifies it.
    await page.getByLabel('Current password').fill(INVITED_TEMP_PASSWORD);

    await page.getByLabel('New password').click();
    await page.getByLabel('New password').fill(NEW_PASSWORD);
    await page.getByLabel('Confirm password').fill(NEW_PASSWORD);

    await page.getByRole('button', { name: /set password and continue/i }).click();

    // After clearing mustChangePassword the page redirects to workspace-selection,
    // which then redirects to the user's single personal workspace
    await page.waitForURL(/\/(invited-personal|workspace-selection)/, { timeout: 20_000 });
  });
});
