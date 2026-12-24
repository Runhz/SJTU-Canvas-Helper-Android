/** Shared GPU-composited Motion physics presets & spring constants. */

export const JELLY_SPRING = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 23,
  mass: 0.85,
};

export const NAV_JELLY_SPRING = {
  type: 'spring',
  stiffness: 360,
  damping: 28,
  mass: 0.9,
} as const;

export const MORPH_SPRING = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 30,
  mass: 0.9,
};

export const SOFT_SPRING = {
  type: 'spring' as const,
  stiffness: 320,
  damping: 28,
  mass: 0.85,
};

export const GENTLE_EASE = [0.22, 1, 0.36, 1] as const;

export const JELLY_TAP = { scaleX: 0.96, scaleY: 0.92 };
export const JELLY_BUTTON_TAP = { scaleX: 0.91, scaleY: 1.07 };
export const JELLY_POPUP_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 24,
  mass: 0.85,
};
export const JELLY_SEND_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 22,
  mass: 0.78,
};
export const CARD_HOVER = { y: -2 };
export const CARD_TAP = { scale: 0.985 };

// The entering page knows its depth. Presence supplies the destination to the exiting page.
export function drillMotion(depth: number, from: number) {
  const forward = depth > from;
  return {
    initial: { opacity: 0, y: forward ? 22 : -10, scale: forward ? .98 : 1 },
    animate: { opacity: 1, y: 0, scale: 1 },
    transition: { ...MORPH_SPRING, damping: 22, opacity: { duration: .16 } },
    exit: 'depart',
    variants: {
      depart: (destination: number) => ({
        opacity: 0, y: destination < depth ? 16 : -9, scale: destination < depth ? .99 : 1,
        transition: { duration: .105, ease: [.4, 0, .8, .6] as const },
      }),
    },
    style: { transformOrigin: '50% 12%' },
  };
}


export function rollMenu(fromBottom = false) {
  const sign = fromBottom ? 1 : -1;
  return {
    initial: { opacity: 0, y: 15 * sign, rotateX: -12 * sign, scaleY: .85, scaleX: .98 },
    animate: { opacity: 1, y: 0, rotateX: 0, scaleY: 1, scaleX: 1 },
    exit: { opacity: 0, y: 8 * sign, rotateX: -6 * sign, scaleY: .95, transition: { duration: .12 } },
    transition: { ...JELLY_POPUP_SPRING, damping: 21, opacity: { duration: .14 } },
    style: { transformOrigin: fromBottom ? 'bottom center' : 'top right' },
  };
}
