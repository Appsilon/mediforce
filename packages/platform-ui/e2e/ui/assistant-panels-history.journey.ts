import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/test-fixtures';
import { trackPageErrors } from '../helpers/page-errors';
import { JSON_HEADERS } from '../helpers/agent-step-runs';
import { EVALUATION_WORKSPACE, seedEvaluationWorkspace } from '../helpers/evaluation-workspace';
import { scriptOpenRouter, type ScriptedTurn } from '../helpers/mock-openrouter-server';

/**
 * L4 journey for History in the Workflow, Evaluation and Monitoring Assistant
 * panels (#1942), one run per panel: a person asks, reloads, opens History
 * filtered to the panel's own subject, clears the filter to see another
 * subject's conversation, restores theirs and follows up in it; a conversation
 * linked to another subject restores read-only. Restoring a Workflow Assistant
 * conversation leaves the canvas as it is. The model is the scripted mock
 * OpenRouter.
 */

const PLAN = { content: '{"plan":[],"questions":[],"phases":[]}' };

/** An agent step and a human review step, both shown in Monitoring. */
function workflow(name: string): Record<string, unknown> {
  return {
    name,
    title: name,
    steps: [
      { id: 'grade-aes', name: 'Grade adverse events', type: 'creation', executor: 'agent', autonomyLevel: 'L4', agent: { prompt: 'Grade each AE.' } },
      { id: 'review-aes', name: 'Review grades', type: 'review', executor: 'human', allowedRoles: ['operator'] },
      { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
    ],
    transitions: [{ from: 'grade-aes', to: 'review-aes' }, { from: 'review-aes', to: 'done' }],
  };
}

interface PanelCase {
  readonly name: string;
  readonly filterLabel: string;
  /** The filter option History opens on. */
  readonly subjectLabel: (workflowName: string) => string;
  readonly allLabel: string;
  /** The first turn, then the follow-up's. */
  readonly turns: (reply: string, followUp: string) => ScriptedTurn[];
  /** Opens the panel on `workflowName`; returns it. */
  readonly open: (page: Page, workflowName: string) => Promise<Locator>;
  readonly input: (panel: Locator) => Locator;
  /** Saves a conversation of this kind linked to another subject, as the signed-in person. */
  readonly askElsewhere: (page: Page, workflowName: string, otherWorkflow: string, question: string) => Promise<void>;
  /** Called after reload and after restore: what restoring must not change. */
  readonly unchanged?: (page: Page) => Promise<void>;
}

async function askAs(page: Page, url: string, data: Record<string, unknown>): Promise<void> {
  const res = await page.request.post(url, { data });
  expect(res.status(), await res.text()).toBe(200);
}

const CASES: PanelCase[] = [
  {
    name: 'Workflow Assistant',
    filterLabel: 'Workflow',
    subjectLabel: (workflowName) => workflowName,
    allLabel: 'All workflows',
    turns: (reply, followUp) => [
      PLAN,
      { toolCalls: [{ name: 'add_step', arguments: { name: 'Archive AEs', type: 'creation', executor: 'human', insertAfterId: 'review-aes', insertBeforeId: 'done' } }] },
      { content: reply },
      PLAN,
      { content: followUp },
    ],
    open: async (page, workflowName) => {
      await page.goto(`/${EVALUATION_WORKSPACE}/workflows/${encodeURIComponent(workflowName)}/definitions/1`);
      await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 20_000 });
      return page.locator('[data-tour="assistant-pane"]');
    },
    input: (panel) => panel.getByPlaceholder('Ask AI to build your workflow…'),
    askElsewhere: (page, _workflowName, otherWorkflow, question) => askAs(page, `/api/workflow-assistant?namespace=${EVALUATION_WORKSPACE}`, {
      messages: [{ role: 'user', content: question }],
      workflowDefinition: workflow(otherWorkflow),
      workflowName: otherWorkflow,
    }),
    // The saved canvas has three steps; the step the first turn added was never saved, and restoring the thread does not bring it back.
    unchanged: async (page) => {
      await expect(page.locator('.react-flow__node').filter({ hasText: 'Archive AEs' })).toHaveCount(0);
    },
  },
  {
    name: 'Evaluation Assistant',
    filterLabel: 'Step',
    subjectLabel: () => 'This step',
    allLabel: 'All steps',
    turns: (reply, followUp) => [{ content: reply }, { content: followUp }],
    open: async (page, workflowName) => {
      await page.goto(`/${EVALUATION_WORKSPACE}/workflows/${encodeURIComponent(workflowName)}?tab=evaluation`);
      await expect(page.getByTestId('evaluation-step-select')).toHaveValue('grade-aes', { timeout: 20_000 });
      await page.getByTestId('evaluation-setup-manual').click();
      return page.getByTestId('evaluation-assistant');
    },
    input: (panel) => panel.getByTestId('evaluation-assistant-input'),
    askElsewhere: (page, _workflowName, otherWorkflow, question) => askAs(page, '/api/evaluation/assistant', {
      namespace: EVALUATION_WORKSPACE,
      workflowName: otherWorkflow,
      stepId: 'grade-aes',
      messages: [{ role: 'user', content: question }],
    }),
  },
  {
    name: 'Monitoring Assistant',
    filterLabel: 'Step',
    subjectLabel: () => 'Grade adverse events',
    allLabel: 'All steps',
    turns: (reply, followUp) => [{ content: reply }, { content: followUp }],
    open: async (page, workflowName) => {
      await page.goto(`/${EVALUATION_WORKSPACE}/workflows/${encodeURIComponent(workflowName)}?tab=monitoring`);
      const panel = page.getByTestId('workflow-monitoring-assistant');
      await expect(panel).toBeVisible({ timeout: 20_000 });
      return panel;
    },
    input: (panel) => panel.getByTestId('workflow-monitoring-assistant-input'),
    askElsewhere: (page, workflowName, _otherWorkflow, question) => askAs(page, '/api/workflow-monitoring/assistant', {
      namespace: EVALUATION_WORKSPACE,
      workflowName,
      stepId: 'review-aes',
      messages: [{ role: 'user', content: question }],
    }),
  },
];

test.describe('Assistant panels History', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    await seedEvaluationWorkspace();
  });

  for (const panelCase of CASES) {
    test(`${panelCase.name}: ask, reload, filter by subject, clear it, restore, follow up; another subject's restores read-only`, async ({ page, request }) => {
      test.setTimeout(120_000);
      trackPageErrors(page);
      const suffix = randomUUID().slice(0, 8);
      const workflowName = `e2e-history-${suffix}`;
      const otherWorkflow = `e2e-history-other-${suffix}`;
      for (const name of [workflowName, otherWorkflow]) {
        const registered = await request.post(`/api/workflow-definitions?namespace=${EVALUATION_WORKSPACE}`, { headers: JSON_HEADERS, data: workflow(name) });
        expect(registered.status(), await registered.text()).toBe(201);
      }

      const question = `${panelCase.name} question ${randomUUID()}`;
      const reply = `First answer ${suffix}.`;
      const followUpReply = `Follow-up answer ${suffix}.`;
      await scriptOpenRouter(question, panelCase.turns(reply, followUpReply));
      const elsewhere = `${panelCase.name} elsewhere ${randomUUID()}`;
      await scriptOpenRouter(elsewhere, [{ content: `Elsewhere answer ${suffix}.` }]);

      let panel = await panelCase.open(page, workflowName);
      await panelCase.input(panel).fill(question);
      await panelCase.input(panel).press('Enter');
      await expect(panel.getByText(reply)).toBeVisible({ timeout: 30_000 });
      await panelCase.askElsewhere(page, workflowName, otherWorkflow, elsewhere);

      panel = await panelCase.open(page, workflowName);
      await expect(panel.getByText(reply)).toBeHidden();
      await panelCase.unchanged?.(page);

      // History opens on this panel's own subject.
      await panel.getByRole('button', { name: 'History' }).click();
      const history = panel.getByRole('region', { name: 'Conversation history' });
      const filter = history.getByLabel(panelCase.filterLabel, { exact: true });
      await expect(filter.locator('option:checked')).toHaveText(panelCase.subjectLabel(workflowName));
      await expect(history.getByRole('button', { name: new RegExp(`^${question}`) })).toBeVisible({ timeout: 15_000 });
      await expect(history.getByRole('button', { name: new RegExp(`^${elsewhere}`) })).toBeHidden();
      await filter.selectOption({ label: panelCase.allLabel });
      await expect(history.getByRole('button', { name: new RegExp(`^${elsewhere}`) })).toBeVisible({ timeout: 15_000 });
      await expect(history.getByRole('button', { name: new RegExp(`^${elsewhere}`) })).not.toContainText(panelCase.subjectLabel(workflowName));

      await history.getByRole('button', { name: new RegExp(`^${question}`) }).click();
      await expect(panel.getByText('Restored from History')).toBeVisible();
      await expect(panel.getByText(reply)).toBeVisible();
      await panelCase.unchanged?.(page);
      await panelCase.input(panel).fill('And then?');
      await panelCase.input(panel).press('Enter');
      await expect(panel.getByText(followUpReply)).toBeVisible({ timeout: 30_000 });

      // The follow-up appended to the restored conversation instead of starting one.
      const list = await page.request.get(`/api/assistant-conversations?namespace=${EVALUATION_WORKSPACE}`);
      const { conversations } = (await list.json()) as { conversations: Array<{ id: string; title: string }> };
      const restored = conversations.filter((conversation) => conversation.title === question);
      expect(restored).toHaveLength(1);
      const read = await page.request.get(`/api/assistant-conversations/${restored[0]!.id}?namespace=${EVALUATION_WORKSPACE}`);
      expect(((await read.json()) as { conversation: { messages: unknown[] } }).conversation.messages).toHaveLength(4);

      // Another subject's conversation reads, but continues only where it belongs.
      await panel.getByRole('button', { name: 'History' }).click();
      await history.getByLabel(panelCase.filterLabel, { exact: true }).selectOption({ label: panelCase.allLabel });
      await history.getByRole('button', { name: new RegExp(`^${elsewhere}`) }).click();
      await expect(panel.getByText(`Elsewhere answer ${suffix}.`)).toBeVisible();
      await expect(panel.getByText(/open it there to continue/)).toBeVisible();
      await expect(panelCase.input(panel)).toBeDisabled();
      await panel.getByRole('button', { name: 'New chat' }).click();
      await expect(panelCase.input(panel)).toBeEnabled();
    });
  }

  test('New workflow: saving links the conversation to it; another workflow\'s restores read-only', async ({ page }) => {
    test.setTimeout(120_000);
    trackPageErrors(page);
    const suffix = randomUUID().slice(0, 8);
    const workflowName = `e2e-history-new-${suffix}`;
    const question = `New workflow question ${randomUUID()}`;
    const reply = `New workflow answer ${suffix}.`;
    await scriptOpenRouter(question, [PLAN, { content: reply }]);
    const elsewhere = `New workflow elsewhere ${randomUUID()}`;
    await scriptOpenRouter(elsewhere, [{ content: `Elsewhere answer ${suffix}.` }]);
    await askAs(page, `/api/workflow-assistant?namespace=${EVALUATION_WORKSPACE}`, {
      messages: [{ role: 'user', content: elsewhere }],
      workflowDefinition: workflow(`e2e-history-other-${suffix}`),
      workflowName: `e2e-history-other-${suffix}`,
    });

    await page.goto(`/${EVALUATION_WORKSPACE}/workflows/new`);
    await expect(page.locator('.react-flow__node').first()).toBeVisible({ timeout: 20_000 });
    const panel = page.locator('[data-tour="assistant-pane"]');
    const input = panel.getByPlaceholder('Ask AI to build your workflow…');

    // A conversation filed under another workflow reads, but would relink on save, so it does not continue.
    await panel.getByRole('button', { name: 'History' }).click();
    const history = panel.getByRole('region', { name: 'Conversation history' });
    await history.getByRole('button', { name: new RegExp(`^${elsewhere}`) }).click();
    await expect(panel.getByText(/open it there to continue/)).toBeVisible();
    await expect(input).toBeDisabled();
    await panel.getByRole('button', { name: 'New chat' }).click();

    await input.fill(question);
    await input.press('Enter');
    await expect(panel.getByText(reply)).toBeVisible({ timeout: 30_000 });

    await page.getByPlaceholder('Add a Workflow Name…').fill(workflowName);
    await page.getByPlaceholder('Add a workflow description…').fill('Linked to its conversation');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByPlaceholder(/e\.g\. Added AI review step/i).fill('v1');
    await page.getByRole('button', { name: /publish workflow/i }).click();
    await page.waitForURL(new RegExp(`/workflows/${workflowName}/?$`), { timeout: 20_000 });

    const list = await page.request.get(`/api/assistant-conversations?namespace=${EVALUATION_WORKSPACE}&kind=workflow`);
    const { conversations } = (await list.json()) as { conversations: Array<{ title: string; workflowName: string | null }> };
    expect(conversations.find((conversation) => conversation.title === question)?.workflowName).toBe(workflowName);
  });
});
