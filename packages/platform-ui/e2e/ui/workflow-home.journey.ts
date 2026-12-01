import { test, expect } from '../helpers/test-fixtures';
import { TEST_ORG_HANDLE } from '../helpers/constants';
import { trackPageErrors } from '../helpers/page-errors';

test.describe('Workflow Home Journey', () => {
  test('browse workflows, check run data, and navigate to run detail', async ({ page }) => {
    trackPageErrors(page);
    await page.goto(`/${TEST_ORG_HANDLE}`);
    await expect(page.getByRole('heading', { name: 'Workflows' })).toBeVisible({ timeout: 10_000 });

    // Workflow cards visible. The heading above renders before the workflow
    // query resolves, so waiting for it is not waiting for data — the first
    // card needs a timeout of its own, or the assertion races the list on a
    // busy server and reports "no workflows" as "element not found".
    await expect(page.getByText('Supply Chain Review').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Data Quality Review')).toBeVisible();

    // Run counts visible (exact numbers may vary if other tests mutated state)
    await expect(page.getByText(/\d+ runs/).first()).toBeVisible();
    await expect(page.getByText(/\d+ active/).first()).toBeVisible();

    // Instance row data — at least one active run preview visible (run hash display was
    // removed in favour of step-status rows; check for the running step label instead)
    await expect(page.getByText('In Progress').first()).toBeVisible();

    // Display popover
    await page.getByRole('button', { name: /display/i }).click();
    await expect(page.getByText('Completed runs')).toBeVisible();
    // Close popover
    await page.locator('body').click({ position: { x: 0, y: 0 } });

    // Navigate to run detail via the dedicated runs list, filtered to Supply
    // Chain Review — the home card only previews its 3 most-recently-updated
    // runs, and with 9 active runs under this workflow the one seeded as
    // 'running' is not guaranteed to be among them (same class of ordering
    // issue the comment above used to describe for the whole page).
    await page.goto(`/${TEST_ORG_HANDLE}/runs?workflow=${encodeURIComponent('Supply Chain Review')}`);
    const row = page.locator('tbody tr', { hasText: 'In Progress' }).first();
    await row.getByRole('link', { name: 'View' }).click();
    await expect(page.getByRole('heading', { name: 'Supply Chain Review' })).toBeVisible({ timeout: 30_000 });
  });
});
