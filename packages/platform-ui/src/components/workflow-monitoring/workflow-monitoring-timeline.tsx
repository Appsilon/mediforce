'use client';

import * as React from 'react';
import type { StepMonitoringTimelineBucketView } from '@mediforce/platform-api/contract';
import { cn } from '@/lib/utils';

export interface TimelineVersionMarker {
  readonly version: number;
  readonly createdAt: string;
}

interface VersionBand {
  readonly version: number;
  readonly startIndex: number;
  readonly endIndex: number;
}

function formatBucketLabel(iso: string, unit: 'week' | 'month'): string {
  const date = new Date(iso);
  return unit === 'month'
    ? date.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatRate(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  const minutes = ms / 60_000;
  if (minutes < 1) return `${Math.round(ms / 1000)}s`;
  if (minutes < 60) return `${minutes.toFixed(1)}m`;
  return `${(minutes / 60).toFixed(1)}h`;
}

/** One background band per version, spanning from where it started to where
 *  the next one did (or the series end) — only meaningful when every version
 *  is pooled into one series. Zero-width bands (two versions in the same
 *  bucket) are dropped: nothing to show for the earlier one. */
function versionBands(buckets: readonly StepMonitoringTimelineBucketView[], versions: readonly TimelineVersionMarker[]): VersionBand[] {
  if (buckets.length === 0 || versions.length === 0) return [];
  const sorted = [...versions].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const starts = sorted.map((v) => {
    const createdAt = new Date(v.createdAt).getTime();
    let index = 0;
    for (let i = 0; i < buckets.length; i++) {
      if (new Date(buckets[i].bucketStart).getTime() <= createdAt) index = i;
    }
    return { version: v.version, index };
  });
  return starts
    .map((s, i) => ({ version: s.version, startIndex: s.index, endIndex: i + 1 < starts.length ? starts[i + 1].index : buckets.length }))
    .filter((band) => band.endIndex > band.startIndex);
}

/** The Monitoring tab's timeline chart, following the design doc's chart
 *  panel: a run-count axis on the left, an acceptance-rate axis on the
 *  right, a tinted background band per version, stacked bars, and an
 *  overlaid line — hoverable per bucket. No chart library.
 *
 *  Adaptation: the design stacks 4 verdict categories (first-time / revised
 *  / rejected / escalated); `reject`/`escalate` aren't real verdict values
 *  yet (see the repository's `getStepMonitoringStats` shortcut comment), so
 *  this stacks 2: accepted first time vs. not. */
export function WorkflowMonitoringTimeline({ buckets, bucketUnit, versions, loading, metricLabel = 'accepted first time', trackAcceptance = true }: {
  buckets: StepMonitoringTimelineBucketView[];
  bucketUnit: 'week' | 'month';
  versions?: TimelineVersionMarker[];
  loading: boolean;
  /** The step card's own wording for the acceptance metric (design-defined, e.g. "accepted on the first draft"). */
  metricLabel?: string;
  /** False for a step with no autonomy level (human/script/action/decision/
   *  terminal): it never produces a verdict, so bars show plain run counts
   *  instead of an accepted/other split, and the rate line/axis are dropped. */
  trackAcceptance?: boolean;
}) {
  const [hovered, setHovered] = React.useState<number | null>(null);

  if (!loading && buckets.length === 0) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No runs in this window.</p>;
  }

  const maxRuns = Math.max(1, ...buckets.map((b) => b.runCount));
  const count = Math.max(1, buckets.length);
  const points = trackAcceptance
    ? buckets
      .map((b, index) => (b.acceptanceRate === null ? null : { x: ((index + 0.5) / count) * 100, y: 100 - b.acceptanceRate * 100 }))
      .filter((p): p is { x: number; y: number } => p !== null)
    : [];
  const bands = versionBands(buckets, versions ?? []);
  const labelEvery = buckets.length > 16 ? Math.ceil(buckets.length / 10) : 1;
  const hoveredBucket = hovered === null ? undefined : buckets[hovered];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {trackAcceptance ? (
          <>
            <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm bg-primary/70" />{metricLabel}</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-400/70 dark:bg-amber-500/60" />Other</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-3 bg-foreground" />Acceptance rate</span>
          </>
        ) : (
          <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm bg-primary/40" />Runs</span>
        )}
        {bands.length > 0 && <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm bg-foreground/10" />Version</span>}
      </div>

      <div className="flex gap-1.5">
        <div className="relative h-48 w-6 shrink-0 text-right text-[11px] text-muted-foreground">
          <span className="absolute right-0 top-0">{maxRuns}</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2">{Math.round(maxRuns / 2)}</span>
          <span className="absolute bottom-0 right-0">0</span>
        </div>

        <div
          role="img"
          aria-label={`Timeline of ${buckets.length} ${bucketUnit}ly buckets, up to ${maxRuns} runs each`}
          className={cn('relative h-48 flex-1 transition-opacity', loading && 'opacity-50')}
        >
          {bands.map((band, i) => (
            <div
              key={band.version}
              aria-hidden
              className={cn('pointer-events-none absolute inset-y-0', i % 2 === 0 ? 'bg-foreground/[0.035]' : 'bg-foreground/[0.07]')}
              style={{ left: `${(band.startIndex / count) * 100}%`, width: `${((band.endIndex - band.startIndex) / count) * 100}%` }}
            >
              <span className="absolute left-1 top-1 text-[10px] font-semibold text-muted-foreground">v{band.version}</span>
            </div>
          ))}

          <div className="absolute inset-0 flex items-stretch">
            {buckets.map((b, index) => {
              // A null rate means no decision data for this bucket — never
              // render that as 100% "Other" (that reads as "nothing accepted"
              // when really nothing was ever judged here).
              const rate = trackAcceptance ? b.acceptanceRate : null;
              const acceptedPct = rate === null ? 0 : rate * 100;
              return (
                <button
                  key={b.bucketStart}
                  type="button"
                  className="group relative flex flex-1 flex-col justify-end outline-none"
                  onMouseEnter={() => setHovered(index)}
                  onFocus={() => setHovered(index)}
                  onMouseLeave={() => setHovered((current) => (current === index ? null : current))}
                  onBlur={() => setHovered((current) => (current === index ? null : current))}
                >
                  <div
                    aria-hidden
                    className={cn('mx-0.5 flex flex-col-reverse overflow-hidden rounded-t-sm transition-opacity', hovered === index && 'opacity-80')}
                    style={{ height: `${(b.runCount / maxRuns) * 100}%`, minHeight: b.runCount > 0 ? '2px' : 0 }}
                  >
                    {rate === null ? (
                      <span className="bg-primary/40" style={{ height: '100%' }} />
                    ) : (
                      <>
                        <span className="bg-primary/70" style={{ height: `${acceptedPct}%` }} />
                        <span className="bg-amber-400/70 dark:bg-amber-500/60" style={{ height: `${100 - acceptedPct}%` }} />
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* `preserveAspectRatio="none"` stretches x and y independently to fill a wide,
              short box — exactly what the line needs to map data to pixels, but it would
              squash a `<circle>` into an ellipse. Dots are plain fixed-size divs instead,
              positioned at the same percentages, so they stay round regardless of aspect ratio. */}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            {points.length > 1 && (
              <polyline
                points={points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                className="text-foreground"
              />
            )}
          </svg>
          {points.map((p, i) => (
            <span
              key={i}
              aria-hidden
              className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-foreground bg-background"
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
            />
          ))}

          {hoveredBucket !== undefined && (
            <div
              className="pointer-events-none absolute bottom-full z-10 mb-1.5 w-40 -translate-x-1/2 rounded-md border bg-popover p-2 text-xs shadow-md"
              style={{ left: `${((hovered! + 0.5) / count) * 100}%` }}
            >
              <p className="font-medium">{formatBucketLabel(hoveredBucket.bucketStart, bucketUnit)}</p>
              <p className="text-muted-foreground">{hoveredBucket.runCount} runs</p>
              {trackAcceptance && <p className="text-muted-foreground">{formatRate(hoveredBucket.acceptanceRate)} {metricLabel}</p>}
              <p className="text-muted-foreground">{formatDuration(hoveredBucket.meanDurationMs)} mean duration</p>
            </div>
          )}
        </div>

        {trackAcceptance && (
          <div className="relative h-48 w-9 shrink-0 text-[11px] text-muted-foreground">
            <span className="absolute left-0 top-0">100%</span>
            <span className="absolute left-0 top-1/2 -translate-y-1/2">50%</span>
            <span className="absolute bottom-0 left-0">0%</span>
          </div>
        )}
      </div>

      <div className={cn('ml-[30px] flex', trackAcceptance && 'mr-9')} aria-hidden>
        {buckets.map((b, index) => (
          <span key={b.bucketStart} className="flex-1 truncate text-center text-[11px] text-muted-foreground">
            {index % labelEvery === 0 ? formatBucketLabel(b.bucketStart, bucketUnit) : ''}
          </span>
        ))}
      </div>
    </div>
  );
}
