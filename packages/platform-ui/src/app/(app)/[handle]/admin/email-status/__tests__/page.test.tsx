import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const deploymentAdmin = vi.hoisted(() => ({ value: false }));
const emailStatusMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useParams: () => ({ handle: 'acme' }),
}));
vi.mock('@/lib/mediforce', () => ({
  mediforce: { system: { emailStatus: () => emailStatusMock() } },
}));
vi.mock('@/hooks/use-deployment-admin', () => ({
  useIsDeploymentAdmin: () => ({ isDeploymentAdmin: deploymentAdmin.value, loading: false }),
  useDeploymentAdmins: () => ({ data: { admins: [{ displayName: 'Ann Ops', email: 'ann@example.com' }] } }),
}));

import AdminEmailStatusPage from '../page';

describe('AdminEmailStatusPage (#1389)', () => {
  beforeEach(() => {
    deploymentAdmin.value = false;
    emailStatusMock.mockReset();
    emailStatusMock.mockResolvedValue({ configured: true, provider: 'smtp', from: 'noreply@example.com' });
  });

  it('shows a deployment admin the email provider status', async () => {
    deploymentAdmin.value = true;
    render(<AdminEmailStatusPage />);
    expect(await screen.findByText('noreply@example.com')).toBeInTheDocument();
    expect(screen.queryByTestId('deployment-admin-note')).toBeNull();
  });

  it('tells a user who is not a deployment admin whom to ask, without fetching the status', () => {
    render(<AdminEmailStatusPage />);
    expect(screen.getByTestId('deployment-admin-note')).toHaveTextContent(/Ann Ops/);
    expect(screen.queryByText('Email provider')).toBeNull();
    expect(emailStatusMock).not.toHaveBeenCalled();
  });
});
