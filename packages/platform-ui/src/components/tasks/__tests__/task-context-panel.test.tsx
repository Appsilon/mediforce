import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { RunOutputFileEntry } from '@mediforce/platform-api/contract';

const mockRunOutputFiles = vi.fn();
vi.mock('@/hooks/use-run-output-files', () => ({
  useRunOutputFiles: (...args: unknown[]) => mockRunOutputFiles(...args),
}));

import { TaskContextPanel } from '../task-context-panel';

const reportFile: RunOutputFileEntry = {
  stepId: 'interpret-validation',
  name: 'presentation.html',
  path: '.mediforce/output/interpret-validation/presentation.html',
  size: 2048,
};

describe('TaskContextPanel', () => {
  beforeEach(() => {
    mockRunOutputFiles.mockReset();
    mockRunOutputFiles.mockReturnValue({ data: [], loading: false, error: null });
  });

  it('shows the previous step\'s result.json, with the Output Files the task context returned', () => {
    render(
      <TaskContextPanel
        runId="inst-1"
        previousStepOutput={{ stepId: 'interpret-validation', executionId: 'exec-1', output: { findings: 2 } }}
        runFiles={[reportFile]}
        runStatus="running"
        loading={false}
      />,
    );

    expect(screen.getByText('(interpret-validation)')).toBeInTheDocument();
    const picker = screen.getByRole('combobox', { name: 'Step output file' });
    expect(picker).toHaveValue('result.json');
    expect(within(picker).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['result.json', 'presentation.html (2.0 KB)']);
    expect(within(screen.getByTestId('step-result-json')).getByText('Findings')).toBeInTheDocument();
    expect(mockRunOutputFiles).toHaveBeenCalledWith(null, 'running');
  });

  it('renders nothing when there is no previous step output to show', () => {
    const { container } = render(
      <TaskContextPanel runId="inst-1" previousStepOutput={null} runFiles={[]} runStatus="running" loading={false} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
