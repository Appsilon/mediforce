import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const setMyModelSettings = vi.fn();
const updateNamespace = vi.fn();

vi.mock('@/hooks/use-namespace-mutations', () => ({
  useSetMyModelSettings: () => ({ mutate: setMyModelSettings, isPending: false }),
  useUpdateNamespace: () => ({ mutate: updateNamespace, isPending: false }),
}));

vi.mock('@/hooks/use-model-registry', () => ({
  useModelRegistry: () => ({
    data: [
      { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', retiredAt: null, supportsTools: true, maxCompletionTokens: 64_000 },
      { id: 'openai/gpt-5.2', name: 'GPT-5.2', retiredAt: null, supportsTools: true, maxCompletionTokens: null },
      { id: 'openai/gpt-4', name: 'GPT-4', retiredAt: '2026-01-01T00:00:00.000Z', supportsTools: true },
    ],
  }),
}));

import { ModelSettingsSection } from '../model-settings-section';

const workspace = { outputBudget: 'high' as const, defaultModel: 'anthropic/claude-sonnet-5.5', reasoningEffort: 'low' as const };

function renderSection(options: { canEditWorkspace: boolean; member?: { outputBudget?: 'low'; defaultModel?: string; reasoningEffort?: 'high' } }) {
  render(
    <ModelSettingsSection
      handle="acme"
      workspace={workspace}
      canEditWorkspace={options.canEditWorkspace}
      member={options.member === undefined ? undefined : { uid: 'u1', outputBudget: options.member.outputBudget, defaultModel: options.member.defaultModel, reasoningEffort: options.member.reasoningEffort }}
      onError={vi.fn()}
    />,
  );
}

describe('ModelSettingsSection', () => {
  beforeEach(() => {
    setMyModelSettings.mockReset();
    updateNamespace.mockReset();
  });

  it('shows a plain member only their own settings, following the workspace', () => {
    renderSection({ canEditWorkspace: false, member: {} });
    expect(screen.queryByText('Owners and admins')).toBeNull();
    const modelSelect = document.getElementById('member-default-model') as HTMLSelectElement;
    expect(within(modelSelect).getByRole('option', { name: 'Follow workspace (Claude Sonnet 5.5)' })).toBeInTheDocument();
  });

  it('lists only live models of the picked vendor', () => {
    renderSection({ canEditWorkspace: true });
    fireEvent.change(screen.getByLabelText('Model vendor'), { target: { value: 'openai' } });
    const modelSelect = document.getElementById('workspace-default-model') as HTMLSelectElement;
    expect(within(modelSelect).getByRole('option', { name: 'GPT-5.2' })).toBeInTheDocument();
    expect(within(modelSelect).queryByRole('option', { name: 'GPT-4' })).toBeNull();
    expect(within(modelSelect).queryByRole('option', { name: 'Claude Sonnet 5.5' })).toBeNull();
  });

  it('saves the workspace default model, and clears it with the platform default', () => {
    renderSection({ canEditWorkspace: true });
    const modelSelect = document.getElementById('workspace-default-model') as HTMLSelectElement;
    fireEvent.change(modelSelect, { target: { value: '' } });
    expect(updateNamespace).toHaveBeenCalledWith({ handle: 'acme', defaultModel: null }, expect.anything());
  });

  it('saves a member override, and clears it when they pick the workspace model', () => {
    renderSection({ canEditWorkspace: false, member: { defaultModel: 'openai/gpt-5.2' } });
    const modelSelect = document.getElementById('member-default-model') as HTMLSelectElement;
    fireEvent.change(screen.getByLabelText('Model vendor'), { target: { value: 'anthropic' } });
    fireEvent.change(modelSelect, { target: { value: 'anthropic/claude-sonnet-5.5' } });
    expect(setMyModelSettings).toHaveBeenCalledWith({ handle: 'acme', defaultModel: null }, expect.anything());
  });

  it('saves a member budget above the workspace budget', () => {
    renderSection({ canEditWorkspace: false, member: {} });
    const slider = screen.getByRole('slider', { name: 'Output budget' });
    fireEvent.change(slider, { target: { value: '3' } });
    fireEvent.pointerUp(slider);
    expect(setMyModelSettings).toHaveBeenCalledWith({ handle: 'acme', outputBudget: 'max' }, expect.anything());
  });

  it('saves the workspace reasoning effort, with Model default as an option', () => {
    renderSection({ canEditWorkspace: true });
    const effortSelect = document.getElementById('workspace-reasoning-effort') as HTMLSelectElement;
    expect(effortSelect.value).toBe('low');
    expect(within(effortSelect).getByRole('option', { name: 'Model default' })).toBeInTheDocument();
    fireEvent.change(effortSelect, { target: { value: 'medium' } });
    expect(updateNamespace).toHaveBeenCalledWith({ handle: 'acme', reasoningEffort: 'medium' }, expect.anything());
  });

  it('saves a member reasoning effort, and clears it when they pick the workspace effort', () => {
    renderSection({ canEditWorkspace: false, member: { reasoningEffort: 'high' } });
    const effortSelect = document.getElementById('member-reasoning-effort') as HTMLSelectElement;
    expect(effortSelect.value).toBe('high');
    fireEvent.change(effortSelect, { target: { value: 'medium' } });
    expect(setMyModelSettings).toHaveBeenLastCalledWith({ handle: 'acme', reasoningEffort: 'medium' }, expect.anything());
    fireEvent.change(effortSelect, { target: { value: 'low' } });
    expect(setMyModelSettings).toHaveBeenLastCalledWith({ handle: 'acme', reasoningEffort: null }, expect.anything());
  });

  it('shows what calls on the workspace default model get, with Max at its full limit', () => {
    render(
      <ModelSettingsSection handle="acme" workspace={{ outputBudget: 'max', defaultModel: 'anthropic/claude-sonnet-5.5', reasoningEffort: 'default' }} canEditWorkspace onError={vi.fn()} />,
    );
    expect(screen.getByText(/On Claude Sonnet 5\.5: assistants 64,000 · cowork 64,000 · voice 64,000 tokens/)).toBeInTheDocument();
  });

  it('says High and Max raise nothing on a model whose limit the registry does not know', () => {
    render(
      <ModelSettingsSection handle="acme" workspace={{ outputBudget: 'high', defaultModel: 'openai/gpt-5.2', reasoningEffort: 'default' }} canEditWorkspace onError={vi.fn()} />,
    );
    expect(screen.getByText(/On GPT-5\.2: assistants 8,000 · cowork 16,384 · voice 4,096 tokens/)).toBeInTheDocument();
    expect(screen.getByText(/doesn't know this model's limit/)).toBeInTheDocument();
  });
});
