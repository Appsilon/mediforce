import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const deploymentAdmin = vi.hoisted(() => ({ value: false }));

vi.mock('@/hooks/use-deployment-admin', () => ({
  useIsDeploymentAdmin: () => ({ isDeploymentAdmin: deploymentAdmin.value, loading: false }),
}));

import { WorkspaceAdministrationSection } from '../workspace-administration-section';

describe('WorkspaceAdministrationSection', () => {
  beforeEach(() => {
    deploymentAdmin.value = false;
  });

  it('offers Infrastructure and Email to a deployment admin (ADR-0036)', () => {
    deploymentAdmin.value = true;
    render(<WorkspaceAdministrationSection handle="acme" />);
    expect(screen.getByRole('link', { name: /Infrastructure/ })).toHaveAttribute(
      'href',
      '/acme/admin/infrastructure',
    );
    expect(screen.getByRole('link', { name: /Email/ })).toHaveAttribute(
      'href',
      '/acme/admin/email-status',
    );
  });

  it('hides Infrastructure and Email from a workspace admin who is not one, keeping the rest (#1389)', () => {
    render(<WorkspaceAdministrationSection handle="acme" />);
    expect(screen.queryByRole('link', { name: /Infrastructure/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Email/ })).toBeNull();
    expect(screen.getByRole('link', { name: /MCP servers/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /OAuth providers/ })).toBeInTheDocument();
  });
});
