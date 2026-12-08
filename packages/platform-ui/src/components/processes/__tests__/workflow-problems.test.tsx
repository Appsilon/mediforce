import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { WorkflowProblems } from '../workflow-problems';

const docker = vi.hoisted(() => ({ available: false }));
const deploymentAdmin = vi.hoisted(() => ({ value: false }));

vi.mock('@/hooks/use-docker-images', () => ({
  useDockerImages: () => ({ images: [], isAvailable: docker.available, isLoading: false }),
}));
vi.mock('@/hooks/use-deployment-admin', () => ({
  useIsDeploymentAdmin: () => ({ isDeploymentAdmin: deploymentAdmin.value, loading: false }),
  useDeploymentAdmins: () => ({ data: { admins: [{ displayName: 'Ann Ops', email: 'ann@example.com' }] } }),
}));
vi.mock('@/hooks/use-namespace-role', () => ({
  useNamespaceRole: () => ({ canAdmin: true }),
}));
vi.mock('@/hooks/use-workflow-secret-keys', () => ({
  useWorkflowSecretKeysContext: () => null,
}));

describe('WorkflowProblems — retired file skills', () => {
  it('lists the step and links to the Skills page and the original definition', () => {
    const wd = buildWorkflowDefinition({ name: 'legacy-wf', namespace: 'acme', version: 2 });
    wd.steps[0].executor = 'agent';
    wd.steps[0].agent = { prompt: 'Go.', retiredFileSkill: 'skills/summarize' };
    wd.legacyDefinition = { steps: [] };

    render(<WorkflowProblems handle="acme" latestDocs={new Map([['legacy-wf', wd]])} loading={false} />);

    expect(screen.getByText(/workflow-file skill 'skills\/summarize'/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Import skills' }).getAttribute('href')).toBe('/acme/skills');
    expect(screen.getByRole('link', { name: 'View original definition' }).getAttribute('href'))
      .toBe('/acme/workflows/legacy-wf/definitions/2?view=original');
  });
});

describe('WorkflowProblems — a missing image (#1389)', () => {
  beforeEach(() => {
    docker.available = true;
    deploymentAdmin.value = false;
  });

  function renderMissingImage() {
    const wd = buildWorkflowDefinition({ name: 'needs-image', namespace: 'acme', version: 1 });
    wd.steps[0].executor = 'agent';
    wd.steps[0].agent = { prompt: 'Go.', image: 'gone:v1' };
    render(<WorkflowProblems handle="acme" latestDocs={new Map([['needs-image', wd]])} loading={false} />);
  }

  it('links a deployment admin to Infrastructure', () => {
    deploymentAdmin.value = true;
    renderMissingImage();
    expect(screen.getByRole('link', { name: 'View images' }).getAttribute('href')).toBe('/acme/admin/infrastructure');
    expect(screen.queryByTestId('deployment-admin-note')).toBeNull();
  });

  it('tells a workspace admin who is not one whom to ask, instead of a dead link', () => {
    renderMissingImage();
    expect(screen.queryByRole('link', { name: 'View images' })).toBeNull();
    expect(screen.getByTestId('deployment-admin-note').textContent).toBe(
      'The raw daemon inventory (Admin → Infrastructure) needs a deployment admin: Ann Ops (ann@example.com).',
    );
  });
});
