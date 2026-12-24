export const ONBOARDING_SEEN_KEY = 'yansi-onboarding-v6-seen';

export function hasSeenOnboarding(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
}
