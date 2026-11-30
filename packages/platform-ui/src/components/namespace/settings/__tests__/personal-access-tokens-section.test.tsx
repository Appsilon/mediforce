import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PersonalAccessTokenView } from '@mediforce/platform-api/contract';

const listMock = vi.fn();
const createMock = vi.fn();
const revokeMock = vi.fn();

vi.mock('@/lib/mediforce', () => ({
  mediforce: {
    tokens: {
      list: (...args: unknown[]) => listMock(...args),
      create: (...args: unknown[]) => createMock(...args),
      revoke: (...args: unknown[]) => revokeMock(...args),
    },
  },
}));

vi.mock('@/hooks/use-all-user-namespaces', () => ({
  useAllUserNamespaces: () => ({
    namespaces: [
      { handle: 'acme', type: 'organization', displayName: 'Acme Labs', role: 'member' },
      { handle: 'beta', type: 'organization', displayName: 'Beta Corp', role: 'member' },
    ],
    loading: false,
    isError: false,
    error: null,
  }),
}));

import { PersonalAccessTokensSection } from '../personal-access-tokens-section';

function token(overrides: Partial<PersonalAccessTokenView> & Pick<PersonalAccessTokenView, 'id'>): PersonalAccessTokenView {
  return {
    uid: 'user-1',
    name: 'CI pipeline',
    tokenPrefix: 'mf_pat_ab12',
    namespace: 'acme',
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    status: 'active',
    ...overrides,
  };
}

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <PersonalAccessTokensSection handle="acme" userId="user-1" />
    </QueryClientProvider>,
  );
}

describe('PersonalAccessTokensSection', () => {
  beforeEach(() => {
    listMock.mockReset();
    createMock.mockReset();
    revokeMock.mockReset();
  });

  it('lists tokens by prefix, workspace and status, offering revoke only on live ones', async () => {
    listMock.mockResolvedValue({
      tokens: [
        token({ id: 'tok-1', name: 'CI pipeline', tokenPrefix: 'mf_pat_ab12' }),
        token({ id: 'tok-2', name: 'Old laptop', tokenPrefix: 'mf_pat_cd34', namespace: null, status: 'revoked', revokedAt: '2026-11-10T00:00:00.000Z' }),
      ],
    });
    renderSection();

    const table = await screen.findByRole('table', { name: 'Personal access tokens' });
    expect(within(table).getByText('mf_pat_ab12…')).toBeInTheDocument();
    expect(within(table).getByText('mf_pat_cd34…')).toBeInTheDocument();
    expect(within(table).getByText('Active')).toBeInTheDocument();
    expect(within(table).getByText('Revoked')).toBeInTheDocument();
    expect(within(table).getByText('All')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Revoke access token CI pipeline' })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Revoke access token Old laptop' })).toBeNull();
  });

  it('defaults to this workspace and shows the plaintext once after creating', async () => {
    listMock.mockResolvedValue({ tokens: [] });
    createMock.mockResolvedValue({
      token: token({ id: 'tok-new', name: 'Script', tokenPrefix: 'mf_pat_ef56' }),
      plaintext: 'mf_pat_ef56secretsecret',
    });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('No access tokens yet.');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    expect(screen.getByLabelText('Workspace')).toHaveValue('acme');
    await user.type(screen.getByLabelText('Name'), 'Script');
    await user.type(screen.getByLabelText(/Expires in/), '30');
    await user.click(screen.getByRole('button', { name: 'Create token' }));

    expect(createMock).toHaveBeenCalledWith({ name: 'Script', namespace: 'acme', expiresInDays: 30 });
    expect(await screen.findByLabelText('Access token')).toHaveValue('mf_pat_ef56secretsecret');
    expect(screen.getByText(/cannot be shown again/)).toBeInTheDocument();
  });

  it('omits the workspace restriction when the token reaches all workspaces', async () => {
    listMock.mockResolvedValue({ tokens: [] });
    createMock.mockResolvedValue({ token: token({ id: 'tok-all', namespace: null }), plaintext: 'mf_pat_all' });
    const user = userEvent.setup();
    renderSection();

    await screen.findByText('No access tokens yet.');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    await user.type(screen.getByLabelText('Name'), 'Everywhere');
    await user.selectOptions(screen.getByLabelText('Workspace'), 'All my workspaces');
    await user.click(screen.getByRole('button', { name: 'Create token' }));

    expect(createMock).toHaveBeenCalledWith({ name: 'Everywhere' });
  });

  it('revokes a token through the client', async () => {
    listMock.mockResolvedValue({ tokens: [token({ id: 'tok-1' })] });
    revokeMock.mockResolvedValue({ token: token({ id: 'tok-1', status: 'revoked' }) });
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: 'Revoke access token CI pipeline' }));

    await waitFor(() => expect(revokeMock).toHaveBeenCalledWith({ id: 'tok-1' }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
  });
});
