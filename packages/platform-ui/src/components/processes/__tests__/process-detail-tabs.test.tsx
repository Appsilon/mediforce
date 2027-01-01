import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildProcessInstance, buildWorkflowDefinition } from '@mediforce/platform-core/testing';
import { createQueryWrapper } from '@/test/react-query';
import { ProcessDetail } from '../process-detail';

/**
 * The run page sits on a white surface. `bg-background` is the grey page
 * token (#fafafa), so a sticky row painted with it reads as a bar behind
 * Log, Audit and Diagram. Other tab rows do not do that.
 */
describe('ProcessDetail side-panel tabs', () => {
  it('does not paint a grey bar behind the Log, Audit and Diagram tabs', () => {
    const { wrapper } = createQueryWrapper();
    render(
      <ProcessDetail
        instance={buildProcessInstance({ status: 'running' })}
        stepExecutions={[]}
        auditEvents={[]}
        auditEventsLoading={false}
        definition={buildWorkflowDefinition()}
      />,
      { wrapper },
    );

    const row = screen.getByRole('button', { name: 'Log' }).parentElement;
    expect(row).not.toBeNull();
    expect(row).toContainElement(screen.getByRole('button', { name: 'Audit' }));
    expect(row).toContainElement(screen.getByRole('button', { name: 'Diagram' }));
    expect(row).toHaveClass('bg-white');
    expect(row?.className.split(/\s+/)).not.toContain('bg-background');
  });
});
