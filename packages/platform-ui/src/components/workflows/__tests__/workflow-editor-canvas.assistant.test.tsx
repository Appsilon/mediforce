import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import type { WorkflowStep } from '@mediforce/platform-core';

const secretState = vi.hoisted(() => ({ keys: ['OPENROUTER_API_KEY'] as string[] }));

const assistantState = vi.hoisted(() => ({
  planCalls: [] as { messages: { role: string; content: string }[]; signal?: AbortSignal }[],
  askCalls: [] as { messages: { role: string; content: string }[]; signal?: AbortSignal; onProgress?: (event: { round: number }) => void }[],
  plan: { plan: ['Poll SFTP, validate, then report.'], questions: [] as unknown[], phases: [] as string[] },
  askResolver: null as null | ((value: unknown) => void),
  askResult: null as null | { reply?: string; toolCalls?: unknown[] },
  planError: null as null | Error,
  askError: null as null | Error,
}));

vi.mock('@/lib/mediforce', () => {
  const assistant = {
    plan: (input: { messages: { role: string; content: string }[] }, options: { signal?: AbortSignal }) => {
      assistantState.planCalls.push({ messages: input.messages, signal: options.signal });
      if (assistantState.planError !== null) return Promise.reject(assistantState.planError);
      return Promise.resolve(assistantState.plan);
    },
    ask: (input: { messages: { role: string; content: string }[] }, options: { signal?: AbortSignal; onProgress?: (event: { round: number }) => void }) => {
      assistantState.askCalls.push({ messages: input.messages, signal: options.signal, onProgress: options.onProgress });
      if (assistantState.askError !== null) return Promise.reject(assistantState.askError);
      if (assistantState.askResult !== null) return Promise.resolve(assistantState.askResult);
      return new Promise((resolve, reject) => {
        assistantState.askResolver = resolve;
        options.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    },
  };
  const secrets = { list: () => Promise.resolve({ keys: secretState.keys }) };
  return {
    ApiError: class ApiError extends Error {
      constructor(
        public readonly status: number,
        message: string,
        public readonly body?: unknown,
        public readonly code?: string,
        public readonly details?: unknown,
      ) {
        super(message);
      }
    },
    mediforce: { assistant, secrets },
    mediforceSilent: { assistant, secrets },
  };
});

const toastState = vi.hoisted(() => ({ calls: [] as { title?: string }[] }));

vi.mock('@/components/command-palette', () => ({
  useToast: () => ({ toast: (opts: { title?: string }) => { toastState.calls.push(opts); } }),
}));

const roleState = vi.hoisted(() => ({ held: ['data-manager'] as string[] | null }));

vi.mock('@/hooks/use-workspace-roles', () => ({
  useWorkspaceRoles: () => ({ roles: [], workflowNames: [], heldRoles: roleState.held, loading: false, error: null }),
}));

vi.mock('@/hooks/use-docker-images', () => ({
  useDockerImages: () => ({ images: [] }),
  isImageAvailable: () => true,
}));

vi.mock('@/hooks/use-image-catalog', () => ({
  useImageCatalogEntries: () => ({ entries: [], loading: false, error: null }),
}));

vi.mock('@/hooks/use-model-registry', () => ({
  usePinnedDefaultModel: () => 'anthropic/claude-sonnet-5.5',
  useDefaultModel: () => '~anthropic/claude-sonnet-latest',
}));

vi.mock('@/hooks/use-child-workflows', () => ({
  useChildDefinitionExpansion: () => undefined,
}));

vi.mock('@/hooks/use-step-evaluation', () => ({
  useCurrentAgentVersions: () => new Map(),
}));

vi.mock('../workflow-editor/step-editor', () => ({
  StepEditor: () => <div data-testid="step-editor" />,
}));

vi.mock('@/components/workflows/workflow-diagram', () => ({
  WorkflowDiagram: () => <div data-testid="diagram" />,
}));

import { WorkflowEditorCanvas } from '../workflow-editor-canvas';
import { ApiError } from '@/lib/mediforce';

Element.prototype.scrollTo = vi.fn();
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const STEPS: WorkflowStep[] = [
  { id: 'draft', name: 'Draft', type: 'creation', executor: 'human' },
  { id: 'done', name: 'Done', type: 'terminal', executor: 'human' },
];

function openAssistant(): void {
  render(
    <WorkflowEditorCanvas
      initialSteps={STEPS}
      initialTransitions={[{ from: 'draft', to: 'done' }]}
      namespace="acme"
      workflowName="cdisc"
    />,
  );
}

async function ask(text: string): Promise<void> {
  fireEvent.change(screen.getByPlaceholderText(/ask ai to build/i), { target: { value: text } });
  fireEvent.click(screen.getByLabelText('Send message to the assistant'));
  await waitFor(() => { expect(assistantState.askCalls.length).toBe(1); });
}

describe('WorkflowEditorCanvas — the assistant pane', () => {
  beforeEach(() => {
    assistantState.planCalls = [];
    assistantState.askCalls = [];
    assistantState.askResolver = null;
    assistantState.askResult = null;
    secretState.keys = ['OPENROUTER_API_KEY'];
    toastState.calls = [];
    assistantState.planError = null;
    assistantState.askError = null;
    roleState.held = ['data-manager'];
    assistantState.plan = { plan: ['Poll SFTP, validate, then report.'], questions: [], phases: [] };
  });

  it('does not send the plan it showed back to the model', async () => {
    openAssistant();
    await ask('Build a CDISC validation workflow.');

    expect(screen.getByText('Poll SFTP, validate, then report.')).toBeTruthy();
    expect(assistantState.askCalls[0]?.messages).toEqual([
      { role: 'user', content: 'Build a CDISC validation workflow.' },
    ]);
  });

  it('says a build cannot be saved yet, without waiting for the canvas state to commit', async () => {
    assistantState.askResult = {
      reply: 'Added a validation step.',
      toolCalls: [{
        tool: 'add_step',
        arguments: { type: 'creation', executor: 'script', name: 'Validate', insertAfterId: 'draft', insertBeforeId: 'done' },
      }],
    };
    openAssistant();
    await ask('Add a validation script step.');

    await waitFor(() => {
      expect(screen.getByText(/This will not save yet: .*script block/)).toBeTruthy();
    });
  });

  it('warns, before you type, when the workspace has no OpenRouter key', async () => {
    secretState.keys = ['STUDY_ID'];
    openAssistant();

    const warning = await screen.findByLabelText(/assistant needs a key|OPENROUTER_API_KEY/i);
    expect(warning.className).toContain('animate-pulse');
    fireEvent.focus(warning);
    await waitFor(() => {
      expect(screen.getAllByText(/OPENROUTER_API_KEY is missing/i).length).toBeGreaterThan(0);
    });
  });

  it('says nothing when the key is set', async () => {
    openAssistant();
    await waitFor(() => { expect(screen.getByPlaceholderText(/ask ai to build/i)).toBeTruthy(); });
    expect(screen.queryByLabelText(/assistant needs a key|OPENROUTER_API_KEY/i)).toBeNull();
  });

  it('keeps a refused turn in the thread with Retry, once, not once per call', async () => {
    assistantState.planError = new ApiError(400, 'OPENROUTER_API_KEY not configured in workspace secrets', null, 'validation');
    openAssistant();
    fireEvent.change(screen.getByPlaceholderText(/ask ai to build/i), { target: { value: 'Build it.' } });
    fireEvent.click(screen.getByLabelText('Send message to the assistant'));

    const failure = await screen.findByText(/OPENROUTER_API_KEY not configured in workspace secrets/);
    expect(failure.closest('[data-tone="warning"]')).not.toBeNull();
    expect(screen.getAllByText(/OPENROUTER_API_KEY not configured/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(toastState.calls).toHaveLength(0);
    expect(assistantState.askCalls).toHaveLength(0);
  });

  it('re-plans and builds a refused turn on Retry, without the failure or a second copy of the message', async () => {
    assistantState.planError = new ApiError(400, 'OPENROUTER_API_KEY not configured in workspace secrets', null, 'validation');
    assistantState.askResult = { reply: 'Built it.' };
    openAssistant();
    fireEvent.change(screen.getByPlaceholderText(/ask ai to build/i), { target: { value: 'Build it.' } });
    fireEvent.click(screen.getByLabelText('Send message to the assistant'));
    await screen.findByRole('button', { name: 'Retry' });

    assistantState.planError = null;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await screen.findByText('Built it.');
    expect(assistantState.planCalls[1]?.messages).toEqual([{ role: 'user', content: 'Build it.' }]);
    expect(assistantState.askCalls[0]?.messages).toEqual([{ role: 'user', content: 'Build it.' }]);
    expect(screen.getAllByText('Build it.')).toHaveLength(1);
    expect(screen.queryByText(/OPENROUTER_API_KEY not configured/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('keeps a failed build in the thread with the server text and Retry, not a toast', async () => {
    assistantState.askError = new ApiError(400, 'The model rejected the request.', null, 'validation');
    openAssistant();
    await ask('Build a CDISC validation workflow.');

    const failure = await screen.findByText(/The model rejected the request\./);
    expect(failure.closest('[data-tone="warning"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText(/Output budget/)).toBeNull();
    expect(toastState.calls).toHaveLength(0);
  });

  it('points a build that ran out of room at the Output budget setting', async () => {
    assistantState.askError = new ApiError(
      400,
      'The assistant ran out of room before it finished its answer, so nothing was applied.',
      null,
      'validation',
      { reason: 'output_limit' },
    );
    openAssistant();
    await ask('Build a CDISC validation workflow.');

    const link = await screen.findByRole('link', { name: /Output budget/ });
    expect(link.getAttribute('href')).toBe('/acme/settings');
    // A new tab keeps this thread, its Retry and the unsaved canvas.
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.closest('p')?.textContent).toMatch(/opens in a new tab\), then Retry/);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('re-sends the same turn on Retry, with the message once and none of the narration', async () => {
    assistantState.askError = new ApiError(400, 'The model rejected the request.', null, 'validation');
    openAssistant();
    await ask('Build a CDISC validation workflow.');
    await screen.findByRole('button', { name: 'Retry' });

    assistantState.askError = null;
    assistantState.askResult = { reply: 'Built it.' };
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await screen.findByText('Built it.');
    expect(assistantState.askCalls).toHaveLength(2);
    expect(assistantState.askCalls[1]?.messages).toEqual([
      { role: 'user', content: 'Build a CDISC validation workflow.' },
    ]);
    expect(assistantState.planCalls).toHaveLength(1);
    expect(screen.getAllByText('Build a CDISC validation workflow.')).toHaveLength(1);
    expect(screen.queryByText(/The model rejected the request\./)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('says when a step it just wrote names a role nobody holds', () => {
    assistantState.askResult = {
      reply: 'Added a senior lab approval step.',
      toolCalls: [{
        tool: 'add_step',
        arguments: {
          type: 'creation', executor: 'human', name: 'Senior approval',
          allowedRoles: ['senior-lab-member'],
          insertAfterId: 'draft', insertBeforeId: 'done',
        },
      }],
    };
    openAssistant();
    return ask('A senior lab member should approve it.').then(() => waitFor(() => {
      const warning = screen.getByText(/nobody holds "senior-lab-member"/i);
      expect(warning.textContent).toMatch(/Settings → Members/);
      expect(warning.closest('[data-tone="warning"]')).not.toBeNull();
    }));
  });

  it('stays quiet when the role is one somebody holds', () => {
    assistantState.askResult = {
      reply: 'Added a review step.',
      toolCalls: [{
        tool: 'add_step',
        arguments: {
          type: 'creation', executor: 'human', name: 'Review',
          allowedRoles: ['data-manager'],
          insertAfterId: 'draft', insertBeforeId: 'done',
        },
      }],
    };
    openAssistant();
    return ask('A data manager should review it.').then(() => waitFor(() => {
      expect(screen.getByText('Added a review step.')).toBeTruthy();
    })).then(() => {
      expect(screen.queryByText(/nobody holds/i)).toBeNull();
    });
  });

  it('renders a multi-line plan as a list, not one run-on paragraph', async () => {
    assistantState.plan = {
      plan: ['Fix the regex escape error', 'Replace the patterns with R syntax', 'Test the script'],
      questions: [],
      phases: [],
    };
    openAssistant();
    await ask('Fix the script.');

    await waitFor(() => {
      const plan = [...document.querySelectorAll('.cm-assistant-reply')]
        .find((node) => node.textContent?.includes('Fix the regex escape error') === true);
      expect(plan?.querySelectorAll('li')).toHaveLength(3);
    });
    expect(screen.queryByText(/error Replace/)).toBeNull();
  });

  it('renders the reply as markdown, not as the characters it is written in', async () => {
    assistantState.askResult = { reply: 'Added two steps:\n\n- **Poll** the drop\n- Validate the file' };
    openAssistant();
    await ask('Build it.');

    await waitFor(() => {
      expect(document.querySelector('.cm-assistant-reply strong')?.textContent).toBe('Poll');
    });
    const reply = document.querySelector('.cm-assistant-reply strong')?.closest('.cm-assistant-reply');
    expect(reply?.querySelectorAll('li')).toHaveLength(2);
    expect(screen.queryByText(/\*\*Poll\*\*/)).toBeNull();
  });

  it('does not send twice when Enter and the Send button both fire before the pane disables', async () => {
    openAssistant();
    const textarea = screen.getByPlaceholderText(/ask ai to build/i);
    fireEvent.change(textarea, { target: { value: 'What does the Databricks step do?' } });
    act(() => {
      fireEvent.keyDown(textarea, { key: 'Enter' });
      fireEvent.click(screen.getByLabelText('Send message to the assistant'));
    });

    await waitFor(() => { expect(assistantState.planCalls.length).toBeGreaterThan(0); });
    expect(assistantState.planCalls).toHaveLength(1);
  });

  it('halts the turn in flight and says so, rather than leaving it running', async () => {
    openAssistant();
    await ask('Build a CDISC validation workflow.');

    fireEvent.click(screen.getByLabelText('Stop the assistant'));

    expect(assistantState.askCalls[0]?.signal?.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByText(/Stopped\. Nothing was changed on the canvas\./)).toBeTruthy();
    });
    expect(screen.queryByLabelText('Stop the assistant')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(toastState.calls).toHaveLength(0);
  });

  it('asks for a progress stream, advancing the status label as rounds come in', async () => {
    openAssistant();
    await ask('Build a CDISC validation workflow.');

    expect(assistantState.askCalls[0]?.onProgress).toBeTypeOf('function');
    expect(screen.getByText('Thinking…')).toBeTruthy();

    act(() => {
      assistantState.askCalls[0]?.onProgress?.({ round: 3 });
    });

    expect(screen.getByText('Building steps…')).toBeTruthy();
  });
});
