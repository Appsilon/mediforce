'use client';

import * as React from 'react';

/** Each side pane remembers its own width; the Evaluation key predates the others, so stored widths survive. */
export const EVALUATION_ASSISTANT_WIDTH_KEY = 'mediforce.evaluation-assistant.width';
export const AGENT_ASSISTANT_WIDTH_KEY = 'mediforce.agent-assistant.width';
export const WORKFLOW_ASSISTANT_WIDTH_KEY = 'mediforce.workflow-assistant.width';

const DEFAULT_ASSISTANT_WIDTH = 380;
const MIN_ASSISTANT_WIDTH = 320;
// The content beside the assistant keeps at least this much room, plus the 1rem column gap.
const MIN_SECTIONS_WIDTH = 360;
const COLUMN_GAP = 16;
const KEYBOARD_RESIZE_STEP = 32;

/** The assistant's CSS width; min() keeps a remembered width from squeezing the content beside it (plus `reserve`px more) on a narrower window. */
export function assistantCssWidth(width: number, reserve = 0): string {
  return `min(${width}px, calc(100% - ${MIN_SECTIONS_WIDTH + COLUMN_GAP + reserve}px))`;
}

/** The grid columns beside the assistant. */
export function assistantColumns(width: number): string {
  return `minmax(0,1fr) ${assistantCssWidth(width)}`;
}

const MIN_ASSISTANT_HEIGHT = 360;
const ASSISTANT_BOTTOM_GAP = 24;

function scrollParent(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.documentElement;
}

/**
 * The assistant's height: the visible part of the scroll pane from where the
 * panel sits down to the bottom gap — what is left below it before it sticks,
 * the whole pane once it does — so its input shows without scrolling. Re-measured
 * on scroll and as the pane or the content in it changes.
 */
export function useAssistantHeight(): { ref: (panel: HTMLDivElement | null) => void } {
  const [panel, setPanel] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (panel === null) return;
    const scroller = scrollParent(panel);
    const scrollTarget: HTMLElement | Window = scroller === document.documentElement ? window : scroller;
    const measure = () => {
      const paneTop = scroller === document.documentElement ? 0 : scroller.getBoundingClientRect().top;
      const topInPane = panel.getBoundingClientRect().top - paneTop;
      const stickyTop = Number.parseFloat(getComputedStyle(panel).top);
      const top = Math.max(topInPane, Number.isFinite(stickyTop) ? stickyTop : 0);
      // Written straight onto the panel's style: a state update here would re-render the whole page on every scroll event.
      const height = Math.max(MIN_ASSISTANT_HEIGHT, Math.round(scroller.clientHeight - top - ASSISTANT_BOTTOM_GAP));
      panel.style.setProperty('--assistant-height', `${height}px`);
    };
    measure();
    scrollTarget.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (observer !== null) {
      observer.observe(scroller);
      for (const child of Array.from(scroller.children)) observer.observe(child);
    }
    return () => {
      scrollTarget.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [panel]);
  return { ref: setPanel };
}

/**
 * An assistant side pane's width: dragged or arrow-keyed from its left edge, remembered per browser under the pane's own key.
 * `reserve` is room the layout row needs beyond the content's minimum — other panels and margins in the same row.
 */
export function useAssistantWidth(
  layoutRef: React.RefObject<HTMLDivElement | null>,
  { storageKey, defaultWidth = DEFAULT_ASSISTANT_WIDTH, reserve = 0 }: { storageKey: string; defaultWidth?: number; reserve?: number },
) {
  const [width, setWidth] = React.useState(defaultWidth);

  React.useEffect(() => {
    try {
      const stored = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(stored) && stored >= MIN_ASSISTANT_WIDTH) setWidth(stored);
    } catch {
      // Storage unavailable (private window, blocked site data): keep the default.
    }
  }, [storageKey]);

  const clamp = (next: number) => {
    const available = (layoutRef.current?.clientWidth ?? Number.POSITIVE_INFINITY) - MIN_SECTIONS_WIDTH - COLUMN_GAP - reserve;
    return Math.round(Math.max(MIN_ASSISTANT_WIDTH, Math.min(next, available)));
  };
  const resize = (next: number) => setWidth(clamp(next));
  const persist = (next: number) => {
    try {
      localStorage.setItem(storageKey, String(next));
    } catch {
      // Not remembered; the width still applies for this visit.
    }
  };
  const commit = (next: number) => {
    const clamped = clamp(next);
    setWidth(clamped);
    persist(clamped);
  };
  // A remembered width the window no longer fits shows capped; dragging and arrow keys start from what shows.
  const shown = () => clamp(width);
  return { width, defaultWidth, cssWidth: assistantCssWidth(width, reserve), shown, resize, persist, commit };
}

export function AssistantResizeHandle({ width, defaultWidth, shown, resize, persist, commit, label, testId }: ReturnType<typeof useAssistantWidth> & {
  label: string;
  testId: string;
}) {
  const drag = React.useRef<{ startX: number; startWidth: number } | null>(null);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={MIN_ASSISTANT_WIDTH}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      data-testid={testId}
      className="group absolute -left-4 top-0 z-10 hidden h-full w-4 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none lg:flex"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startWidth: shown() };
      }}
      onPointerMove={(event) => {
        if (drag.current === null) return;
        resize(drag.current.startWidth + drag.current.startX - event.clientX);
      }}
      onPointerUp={() => {
        if (drag.current === null) return;
        drag.current = null;
        persist(width);
      }}
      onDoubleClick={() => commit(defaultWidth)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft') commit(shown() + KEYBOARD_RESIZE_STEP);
        else if (event.key === 'ArrowRight') commit(shown() - KEYBOARD_RESIZE_STEP);
        else return;
        event.preventDefault();
      }}
    >
      <div className="h-12 w-1 rounded-full bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary" />
    </div>
  );
}
