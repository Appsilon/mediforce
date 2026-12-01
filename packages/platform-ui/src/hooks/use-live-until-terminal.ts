'use client';

import { useRef } from 'react';
import type { InstanceStatus } from '@mediforce/platform-core';
import { TERMINAL_STATUSES } from '@/lib/polling-cadence';

type PolledQuery = { state: { error: Error | null; dataUpdatedAt: number } };

/**
 * `refetchInterval` for a read that follows a run: polls at `intervalMs` while
 * the run is live and stops once it is terminal. A run seen turning terminal
 * gets one more fetch first — without it, a change written just before the run
 * finished (completing its last human step) is lost whenever the run poll
 * lands before this one. A run terminal from the start needs no extra fetch.
 *
 * Also stops on any error (PRD §9 rule 4). `undefined` status means "not yet
 * known" and polls.
 */
export function useLiveUntilTerminal(
  instanceStatus: InstanceStatus | undefined,
  intervalMs: number,
): (query: PolledQuery) => number | false {
  const seenLive = useRef(false);
  const turnedTerminalAt = useRef<number | null>(null);
  const isTerminal = instanceStatus !== undefined && TERMINAL_STATUSES.has(instanceStatus);
  if (isTerminal === false) {
    if (instanceStatus !== undefined) seenLive.current = true;
    turnedTerminalAt.current = null;
  } else if (seenLive.current === true && turnedTerminalAt.current === null) {
    turnedTerminalAt.current = Date.now();
  }

  return (query) => {
    if (query.state.error !== null) return false;
    if (isTerminal === false) return intervalMs;
    const turnedAt = turnedTerminalAt.current;
    return turnedAt !== null && query.state.dataUpdatedAt <= turnedAt ? intervalMs : false;
  };
}
