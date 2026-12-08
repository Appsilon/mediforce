import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AssistantResizeHandle, assistantCssWidth, useAssistantHeight, useAssistantWidth } from '../assistant-width';

function rect(top: number): DOMRect {
  return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
}

function HeightProbe() {
  const assistantHeight = useAssistantHeight();
  return (
    <div data-testid="scroller" style={{ overflowY: 'auto' }}>
      <div ref={assistantHeight.ref} data-testid="panel" style={{ position: 'sticky', top: '24px' }} />
    </div>
  );
}

const panelHeight = () => screen.getByTestId('panel').style.getPropertyValue('--assistant-height');

describe('useAssistantHeight', () => {
  const scrollerTop = 64;
  const scrollerHeight = 794;

  function mount(panelTop: { current: number }) {
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLElement) {
      if (this.dataset.testid === 'panel') return rect(panelTop.current);
      if (this.dataset.testid === 'scroller') return rect(scrollerTop);
      return original.call(this);
    };
    const restore = () => { HTMLElement.prototype.getBoundingClientRect = original; };
    const view = render(<HeightProbe />);
    Object.defineProperty(screen.getByTestId('scroller'), 'clientHeight', { configurable: true, value: scrollerHeight });
    return { view, restore };
  }

  it('fills what is left below the panel before it sticks, and the whole pane once it sticks', () => {
    const panelTop = { current: scrollerTop + 400 };
    const { view, restore } = mount(panelTop);
    try {
      view.rerender(<HeightProbe />);
      const scroller = screen.getByTestId('scroller');
      act(() => { fireEvent.scroll(scroller); });
      expect(panelHeight()).toBe(`${scrollerHeight - 400 - 24}px`);

      panelTop.current = scrollerTop + 24;
      act(() => { fireEvent.scroll(scroller); });
      expect(panelHeight()).toBe(`${scrollerHeight - 24 - 24}px`);

      panelTop.current = scrollerTop - 500;
      act(() => { fireEvent.scroll(scroller); });
      expect(panelHeight()).toBe(`${scrollerHeight - 24 - 24}px`);
    } finally {
      restore();
    }
  });

  it('keeps a floor when the panel starts below the fold', () => {
    const panelTop = { current: scrollerTop + 2000 };
    const { view, restore } = mount(panelTop);
    try {
      view.rerender(<HeightProbe />);
      act(() => { fireEvent.scroll(screen.getByTestId('scroller')); });
      expect(panelHeight()).toBe('360px');
    } finally {
      restore();
    }
  });
});

function WidthProbe({ storageKey, defaultWidth, reserve }: { storageKey: string; defaultWidth?: number; reserve?: number }) {
  const layoutRef = React.useRef<HTMLDivElement>(null);
  const assistantWidth = useAssistantWidth(layoutRef, { storageKey, defaultWidth, reserve });
  return (
    <div ref={layoutRef} data-testid="layout">
      <div data-testid="pane" data-width={assistantWidth.width} data-css-width={assistantWidth.cssWidth}>
        <AssistantResizeHandle {...assistantWidth} label="Resize Probe Assistant" testId="probe-resize" />
      </div>
    </div>
  );
}

describe('useAssistantWidth', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const paneWidth = () => Number(screen.getByTestId('pane').dataset.width);

  it('remembers each panel under its own key', () => {
    localStorage.setItem('probe.a', '500');
    localStorage.setItem('probe.b', '600');
    render(<WidthProbe storageKey="probe.a" />);
    Object.defineProperty(screen.getByTestId('layout'), 'clientWidth', { configurable: true, value: 1200 });
    expect(paneWidth()).toBe(500);
    fireEvent.keyDown(screen.getByTestId('probe-resize'), { key: 'ArrowLeft' });
    expect(paneWidth()).toBe(532);
    expect(localStorage.getItem('probe.a')).toBe('532');
    expect(localStorage.getItem('probe.b')).toBe('600');
  });

  it('names the handle per panel and resets to the panel default on double-click', () => {
    localStorage.setItem('probe.agents', '700');
    render(<WidthProbe storageKey="probe.agents" defaultWidth={320} />);
    const handle = screen.getByRole('separator', { name: 'Resize Probe Assistant' });
    expect(paneWidth()).toBe(700);
    fireEvent.doubleClick(handle);
    expect(paneWidth()).toBe(320);
    expect(localStorage.getItem('probe.agents')).toBe('320');
  });

  it('narrows with ArrowRight down to the minimum and widens with ArrowLeft up to what the content leaves', () => {
    render(<WidthProbe storageKey="probe.clamp" defaultWidth={340} />);
    Object.defineProperty(screen.getByTestId('layout'), 'clientWidth', { configurable: true, value: 900 });
    const handle = screen.getByTestId('probe-resize');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(paneWidth()).toBe(320);
    for (let press = 0; press < 20; press += 1) fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(paneWidth()).toBe(900 - 360 - 16);
  });

  it('caps a remembered width the window no longer fits, leaving the content and any reserved panels their room', () => {
    localStorage.setItem('probe.cap', '900');
    render(<WidthProbe storageKey="probe.cap" reserve={332} />);
    expect(screen.getByTestId('pane').dataset.cssWidth).toBe(assistantCssWidth(900, 332));
    expect(assistantCssWidth(900, 332)).toBe('min(900px, calc(100% - 708px))');
  });

  it('narrows from the width that shows, not a larger remembered one', () => {
    localStorage.setItem('probe.shown', '900');
    render(<WidthProbe storageKey="probe.shown" />);
    Object.defineProperty(screen.getByTestId('layout'), 'clientWidth', { configurable: true, value: 1100 });
    fireEvent.keyDown(screen.getByTestId('probe-resize'), { key: 'ArrowRight' });
    expect(paneWidth()).toBe(1100 - 360 - 16 - 32);
  });
});
