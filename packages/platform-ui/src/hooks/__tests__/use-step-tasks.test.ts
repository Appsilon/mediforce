import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { HumanTask, InstanceStatus } from '@mediforce/platform-core';
import { buildHumanTask } from '@mediforce/platform-core/testing';
import { createQueryWrapper } from '@/test/react-query';

const listMock = vi.fn<(...args: unknown[]) => Promise<{ tasks: HumanTask[] }>>();
class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
vi.mock('@/lib/mediforce', () => ({
  mediforce: { tasks: { list: listMock } },
  ApiError,
}));

vi.mock('../use-collection', () => ({
  useCollection: () => ({ data: [], loading: false, error: null }),
}));

const { useStepTasks } = await import('../use-tasks');

describe('useStepTasks', () => {
  beforeEach(() => {
    listMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('refetches once after the run turns terminal, so completing the last step lands', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listMock.mockResolvedValue({ tasks: [buildHumanTask({ id: 't1', status: 'pending' })] });
    const { wrapper } = createQueryWrapper();
    const { result, rerender } = renderHook(
      ({ status }: { status: InstanceStatus }) => useStepTasks('inst-a', 'step-a', status),
      { wrapper, initialProps: { status: 'running' } },
    );
    await waitFor(() => expect(result.current.tasks[0]?.status).toBe('pending'));

    // The task was completed and the run finished; the run poll saw it first.
    listMock.mockResolvedValue({ tasks: [buildHumanTask({ id: 't1', status: 'completed' })] });
    rerender({ status: 'completed' });

    await vi.advanceTimersByTimeAsync(2_000);
    await waitFor(() => expect(result.current.tasks[0]?.status).toBe('completed'));

    const callsAfterFinalFetch = listMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listMock).toHaveBeenCalledTimes(callsAfterFinalFetch);
  });

  it('fetches a run that is already terminal once and does not poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    listMock.mockResolvedValue({ tasks: [buildHumanTask({ id: 't1', status: 'completed' })] });
    const { wrapper } = createQueryWrapper();
    renderHook(() => useStepTasks('inst-a', 'step-a', 'completed'), { wrapper });

    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});
