import {afterEach, describe, expect, it, vi} from 'vitest';
import {StrictMode} from 'react';
import {cleanup, render, screen} from '@testing-library/react';
import {CountUpNumber, SmoothHeight, ThinkingDots, fireNativeCelebration, mergeNativeRefs, useNativeListMotion} from './nativeMotionLib';

afterEach(() => {
  cleanup();
  vi.doUnmock('./runtime');
  vi.doUnmock('@formkit/auto-animate');
  vi.resetModules();
});

function ProbeList({disabled, externalRef}: {disabled?: boolean; externalRef?: (node: HTMLDivElement | null) => void}) {
  const ref = useNativeListMotion<HTMLDivElement>({disabled, ref: externalRef});
  return <div ref={ref} data-testid="list"><div>一</div><div>二</div></div>;
}

describe('nativeMotionLib', () => {
  it('renders an accessible three-dot status indicator or a purely decorative orbit', () => {
    render(<ThinkingDots />);
    const status = screen.getByRole('status', {name: '正在思考'});
    expect(status.querySelectorAll('.yansi-thinking-dot')).toHaveLength(3);

    cleanup();
    render(<ThinkingDots decorative className="custom-dots" />);
    expect(screen.queryByRole('status')).toBeNull();
    const decorative = document.querySelector('.yansi-thinking-dots.custom-dots');
    expect(decorative?.getAttribute('aria-hidden')).toBe('true');
    expect(decorative?.querySelectorAll('.yansi-thinking-dot')).toHaveLength(3);
  });

  it('renders CountUpNumber and SmoothHeight synchronously in tests and web', () => {
    const view = render(<><CountUpNumber value={12} prefix="已交 " suffix=" 份" /><SmoothHeight open={false}><b>内容</b></SmoothHeight></>);
    expect(screen.getByText('已交 12 份').textContent).toBe('已交 12 份');
    expect(view.container.querySelector('.yansi-thinking-dots')).toBeNull();
    view.rerender(<><CountUpNumber value={47} prefix="已交 " suffix=" 份" /><SmoothHeight open><b>内容</b></SmoothHeight></>);
    expect(screen.getByText('已交 47 份').textContent).toBe('已交 47 份');
    expect(view.container.querySelector('div')).toBeNull();
    expect(screen.getByText('内容').tagName).toBe('B');
  });

  it('merges object and callback refs safely', () => {
    const holder: {current: HTMLDivElement | null} = {current: null};
    const seen: Array<HTMLDivElement | null> = [];
    const node = document.createElement('div');
    mergeNativeRefs(holder, item => seen.push(item))(node);
    expect(holder.current).toBe(node);
    expect(seen).toEqual([node]);
    mergeNativeRefs(holder, item => seen.push(item))(null);
    expect(holder.current).toBeNull();
  });

  it('attaches and destroys autoAnimate cleanly under NATIVE StrictMode when platform APIs exist', async () => {
    const destroy = vi.fn();
    const autoAnimateSpy = vi.fn().mockImplementation((el: HTMLElement) => ({parent: el, enable: vi.fn(), disable: vi.fn(), isEnabled: () => true, destroy}));
    vi.resetModules();
    vi.doMock('./runtime', async original => ({...await original<typeof import('./runtime')>(), NATIVE: true}));
    vi.doMock('@formkit/auto-animate', () => ({default: autoAnimateSpy}));

    const originalRO = window.ResizeObserver;
    const originalMatchMedia = window.matchMedia;
    const originalAnimate = Element.prototype.animate;
    class FakeResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    (window as unknown as {ResizeObserver: unknown}).ResizeObserver = FakeResizeObserver;
    window.matchMedia = vi.fn().mockReturnValue({matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null});
    Element.prototype.animate = vi.fn().mockReturnValue({cancel() {}, finish() {}} as unknown as Animation);

    try {
      const {useNativeListMotion: nativeHook, AutoList} = await import('./nativeMotionLib');
      function NativeProbe({disabled}: {disabled?: boolean}) {
        const ref = nativeHook<HTMLDivElement>(disabled);
        return <div ref={ref} data-testid="native-list"><span>甲</span><span>乙</span></div>;
      }
      const view = render(<StrictMode><NativeProbe /></StrictMode>);
      expect(autoAnimateSpy).toHaveBeenCalled();
      expect(autoAnimateSpy.mock.calls[0][1]).toEqual({duration: 220, easing: 'cubic-bezier(.22, 1, .36, 1)'});
      view.rerender(<StrictMode><NativeProbe disabled /></StrictMode>);
      expect(destroy).toHaveBeenCalled();
      view.unmount();

      const autoListView = render(<AutoList className="plain-list"><span>子项</span></AutoList>);
      expect(autoListView.container.firstElementChild?.className).toBe('plain-list');
      autoListView.unmount();
    } finally {
      if (originalRO) (window as unknown as {ResizeObserver: unknown}).ResizeObserver = originalRO;
      else delete (window as unknown as {ResizeObserver?: unknown}).ResizeObserver;
      if (originalMatchMedia) window.matchMedia = originalMatchMedia;
      else delete (window as unknown as {matchMedia?: unknown}).matchMedia;
      if (originalAnimate) Element.prototype.animate = originalAnimate;
      else delete (Element.prototype as unknown as {animate?: unknown}).animate;
    }
  });

  it('skips autoAnimate and confetti safely in non-native or unsupported environments', () => {
    const external = vi.fn();
    const view = render(<ProbeList externalRef={external} />);
    expect(screen.getByTestId('list')).toBeTruthy();
    expect(external).toHaveBeenCalled();
    view.rerender(<ProbeList disabled externalRef={external} />);
    view.unmount();

    const before = document.querySelectorAll('canvas').length;
    expect(fireNativeCelebration()).toBe(false);
    expect(fireNativeCelebration({x: 0.3, y: 0.4})).toBe(false);
    expect(document.querySelectorAll('canvas')).toHaveLength(before);
  });
});
