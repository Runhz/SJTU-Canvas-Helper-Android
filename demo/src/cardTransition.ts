export function captureCardOrigin(el: HTMLElement | null | undefined): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !el || typeof el.getBoundingClientRect !== 'function') {
    return;
  }
  const rect = el.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    return;
  }
  const vw = Math.max(1, window.innerWidth || 1);
  const vh = Math.max(1, window.innerHeight || 1);
  const x = Math.max(8, Math.min(92, ((rect.left + rect.width / 2) / vw) * 100));
  const y = Math.max(8, Math.min(92, ((rect.top + rect.height / 2) / vh) * 100));
  document.documentElement.style.setProperty('--card-origin-x', `${x.toFixed(1)}%`);
  document.documentElement.style.setProperty('--card-origin-y', `${y.toFixed(1)}%`);
}
