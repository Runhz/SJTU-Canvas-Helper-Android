function pulse(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ua = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
      if (ua && !ua.isActive) return;
      navigator.vibrate(pattern);
    }
  } catch {
    /* Vibration is optional feedback and never blocks interactions. */
  }
}

export function hapticTap(): void {
  pulse(10);
}

export function hapticSoft(): void {
  pulse(8);
}

export function hapticSuccess(): void {
  pulse([12, 28, 16]);
}
