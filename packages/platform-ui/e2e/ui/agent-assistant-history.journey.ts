import { randomUUID } from 'node:crypto';
import { test, expect } from '../helpers/test-fixtures';
import { trackPageErrors } from '../helpers/page-errors';
import { JSON_HEADERS } from '../helpers/agent-step-runs';
import { EVALUATION_WORKSPACE, seedEvaluationWorkspace } from '../helpers/evaluation-workspace';
import { scriptOpenRouter } from '../helpers/mock-openrouter-server';

/**
 * L4 journey for the Agent Assistant's History (#1941): a person asks, reloads,
 * finds the conversation under History, filters it by the agent it was linked
 * to, restores it and follows up in the same conversation; a new chat stays a
 * separate conversation and deleting it removes it. The model is the scripted
 * mock OpenRouter.
 */
test.describe('Agent Assistant History', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    await seedEvaluationWorkspace();
  });

  test('ask, reload, restore from History, follow up; new chat and delete', async ({ page, request }) => {
    test.setTimeout(90_000);
    trackPageErrors(page);
    const agentName = `History grader ${randomUUID().slice(0, 8)}`;
    const created = await request.post('/api/agents', {
      headers: JSON_HEADERS,
      data: {
        name: agentName,
        iconName: 'Bot',
        description: 'Grades adverse events',
        runtimeId: 'claude-code-agent',
        foundationModel: 'anthropic/claude-sonnet-4',
        systemPrompt: 'You grade adverse events by CTCAE v5.',
        inputDescription: 'Extracted AEs',
        outputDescription: 'Graded AEs',
        namespace: EVALUATION_WORKSPACE,
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const agentId = ((await created.json()) as { agent: { id: string } }).agent.id;

    const question = `Which agent grades AEs ${randomUUID()}`;
    await scriptOpenRouter(question, [
      { toolCalls: [{ name: 'propose_agent_match', arguments: { agentId, rationale: 'It grades AEs.' } }] },
      { content: 'Use the history grader.' },
      { content: 'It grades by CTCAE v5.' },
    ]);
    const other = `Unrelated question ${randomUUID()}`;
    await scriptOpenRouter(other, [{ content: 'Nothing to match.' }]);

    const panel = page.getByTestId('agent-assistant');
    await page.goto(`/${EVALUATION_WORKSPACE}/agents`);
    await page.getByTestId('agent-assistant-input').fill(question);
    await page.getByTestId('agent-assistant-send').click();
    await expect(panel.getByText('Use the history grader.')).toBeVisible({ timeout: 20_000 });

    await page.reload();
    await expect(panel.getByText('New conversation')).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByText('Use the history grader.')).toBeHidden();

    // A new chat is its own conversation.
    await page.getByTestId('agent-assistant-input').fill(other);
    await page.getByTestId('agent-assistant-send').click();
    await expect(panel.getByText('Nothing to match.')).toBeVisible({ timeout: 20_000 });
    await panel.getByRole('button', { name: 'New chat' }).click();
    await expect(panel.getByText('Nothing to match.')).toBeHidden();

    await panel.getByRole('button', { name: 'History' }).click();
    const history = panel.getByRole('region', { name: 'Conversation history' });
    await expect(history.getByRole('button', { name: new RegExp(`^${question}`) })).toBeVisible({ timeout: 15_000 });
    await expect(history.getByRole('button', { name: new RegExp(`^${other}`) })).toBeVisible();

    await history.getByLabel('Agent', { exact: true }).selectOption({ label: agentName });
    await expect(history.getByRole('button', { name: new RegExp(`^${other}`) })).toBeHidden();
    await history.getByRole('button', { name: new RegExp(`^${question}`) }).click();

    await expect(panel.getByText('Restored from History')).toBeVisible();
    await expect(panel.getByText('Use the history grader.')).toBeVisible();
    await page.getByTestId('agent-assistant-input').fill('By which grading scale?');
    await page.getByTestId('agent-assistant-send').click();
    await expect(panel.getByText('It grades by CTCAE v5.')).toBeVisible({ timeout: 20_000 });

    // The follow-up appended to the restored conversation instead of starting one.
    const list = await page.request.get(`/api/assistant-conversations?namespace=${EVALUATION_WORKSPACE}&kind=agent&agentId=${agentId}`);
    const { conversations } = (await list.json()) as { conversations: Array<{ id: string }> };
    expect(conversations).toHaveLength(1);
    const read = await page.request.get(`/api/assistant-conversations/${conversations[0]!.id}?namespace=${EVALUATION_WORKSPACE}`);
    expect(((await read.json()) as { conversation: { messages: unknown[] } }).conversation.messages).toHaveLength(4);

    await panel.getByRole('button', { name: 'History' }).click();
    await history.getByLabel('Agent', { exact: true }).selectOption({ label: 'All agents' });
    await history.getByRole('button', { name: `Delete conversation: ${other}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(history.getByRole('button', { name: new RegExp(`^${other}`) })).toBeHidden();
    await expect(history.getByRole('button', { name: new RegExp(`^${question}`) })).toBeVisible();
  });
});
