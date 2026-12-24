import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDualTouchScroll } from './useDualTouchScroll';

afterEach(cleanup);

function Harness({ enabled }: { enabled: boolean }) {
  const ref = useDualTouchScroll(enabled);
  return (
    <div className="dashboard-layout" ref={ref}>
      <div className="dashboard-summary" data-testid="summary" />
      <div className="dashboard-timeline" data-testid="timeline" />
    </div>
  );
}

function makeTouch(identifier: number, target: EventTarget, clientY: number): Touch {
  return {
    identifier,
    target,
    clientX: 0,
    clientY,
    screenX: 0,
    screenY: clientY,
    pageX: 0,
    pageY: clientY,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: 1,
  };
}

function dispatchTouch(
  el: HTMLElement,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  touches: Touch[],
  changedTouches: Touch[] = touches,
) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as unknown as TouchEvent & Event;
  Object.defineProperty(event, 'touches', { value: touches });
  Object.defineProperty(event, 'targetTouches', { value: touches });
  Object.defineProperty(event, 'changedTouches', { value: changedTouches });
  el.dispatchEvent(event);
  return event;
}

describe('useDualTouchScroll', () => {
  it('leaves single-finger touch completely untouched for native scroll', () => {
    const { getByTestId } = render(<Harness enabled />);
    const summary = getByTestId('summary');
    summary.scrollTop = 100;

    dispatchTouch(summary, 'touchstart', [makeTouch(1, summary, 400)]);
    const moveEvent = dispatchTouch(summary, 'touchmove', [makeTouch(1, summary, 320)]);

    expect(moveEvent.defaultPrevented).toBe(false);
    expect(summary.scrollTop).toBe(100);
  });

  it('independently scrolls both columns when two fingers touch both columns simultaneously', () => {
    const { getByTestId } = render(<Harness enabled />);
    const summary = getByTestId('summary');
    const timeline = getByTestId('timeline');
    summary.scrollTop = 120;
    timeline.scrollTop = 200;

    const t1Start = makeTouch(1, summary, 400);
    const t2Start = makeTouch(2, timeline, 500);
    dispatchTouch(summary, 'touchstart', [t1Start]);
    dispatchTouch(timeline, 'touchstart', [t1Start, t2Start], [t2Start]);

    // Left finger drags up (-60px => scrollTop +60), right finger drags down (+45px => scrollTop -45)
    const t1Move = makeTouch(1, summary, 340);
    const t2Move = makeTouch(2, timeline, 545);
    const moveEvent = dispatchTouch(timeline, 'touchmove', [t1Move, t2Move], [t1Move, t2Move]);

    expect(moveEvent.defaultPrevented).toBe(true);
    expect(summary.scrollTop).toBe(180);
    expect(timeline.scrollTop).toBe(155);

    dispatchTouch(timeline, 'touchend', [], [t1Move, t2Move]);
  });
});
