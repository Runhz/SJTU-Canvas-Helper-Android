import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./CraneStepsScene', () => ({
  createCraneStepsScene: vi.fn((host: HTMLElement) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.craneFrames = '1';
    host.appendChild(canvas);
    return {
      setProgress: vi.fn(),
      hop: vi.fn(),
      setPaused: vi.fn(),
      setDark: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };
  }),
}));

vi.mock('./inkGallery/sceneInkPlum', () => ({
  createInkPlumScene: vi.fn((host: HTMLElement) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.inkFrames = '1';
    host.appendChild(canvas);
    return {
      setProgress: vi.fn(),
      triggerInteract: vi.fn(),
      setPaused: vi.fn(),
      setDark: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };
  }),
}));

vi.mock('./inkGallery/sceneInkMoon', () => ({
  createInkMoonScene: vi.fn((host: HTMLElement) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.inkFrames = '1';
    host.appendChild(canvas);
    return {
      setProgress: vi.fn(),
      triggerInteract: vi.fn(),
      setPaused: vi.fn(),
      setDark: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };
  }),
}));

import { createCraneStepsScene } from './CraneStepsScene';
import { createInkPlumScene } from './inkGallery/sceneInkPlum';
import { createInkMoonScene } from './inkGallery/sceneInkMoon';
import { CraneStepsStage } from './CraneStepsStage';
import {
  PROGRESS_SCENE_STORAGE_KEY,
  ProgressScenePicker,
  useProgressScene,
} from './ProgressScene';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.progressScene;
  vi.clearAllMocks();
});

function SceneHarness() {
  const { scene, setScene } = useProgressScene();
  return (
    <div>
      <CraneStepsStage completed={2} total={6} sceneKind={scene} />
      <ProgressScenePicker scene={scene} onChange={setScene} />
    </div>
  );
}

describe('ProgressScene switcher and ink 3D stages', () => {
  it('switches among shanshui, plum and moon in settings, persists to localStorage and syncs same-window hook', async () => {
    render(<SceneHarness />);
    await waitFor(() => expect(createCraneStepsScene).toHaveBeenCalledOnce());
    expect(document.querySelector('[data-scene-kind="shanshui"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /墨梅初绽/ }));
    await waitFor(() => expect(createInkPlumScene).toHaveBeenCalledOnce());
    expect(localStorage.getItem(PROGRESS_SCENE_STORAGE_KEY)).toBe('plum');
    expect(document.querySelector('[data-scene-kind="plum"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: /云海观月/ }));
    await waitFor(() => expect(createInkMoonScene).toHaveBeenCalledOnce());
    expect(localStorage.getItem(PROGRESS_SCENE_STORAGE_KEY)).toBe('moon');
    expect(document.querySelector('[data-scene-kind="moon"]')).toBeTruthy();
  });

  it('handles zero total tasks cleanly with Arabic numerals and without hint or broken cipher controls', () => {
    const { container } = render(<CraneStepsStage completed={0} total={0} sceneKind="shanshui" />);
    const countStrong = container.querySelector('.crane-steps-count strong');
    expect(countStrong?.textContent).toBe('0 / 0');
    expect(screen.queryByRole('button', { name: '启卷' })).toBeNull();
    expect(container.querySelector('.crane-steps-hint')).toBeNull();
    expect(container.querySelector('.crane-fallback-svg')).toBeNull();
  });

  it('renders Arabic numerals without hint or fallback SVG thumbnail when 3D loads normally', async () => {
    const { container } = render(<CraneStepsStage completed={24} total={33} sceneKind="plum" />);
    expect(container.querySelector('.crane-steps-count strong')?.textContent).toBe('24 / 33');
    expect(container.querySelector('.crane-steps-hint')).toBeNull();
    expect(container.querySelector('.crane-fallback-svg')).toBeNull();
    await waitFor(() => expect(createInkPlumScene).toHaveBeenCalledWith(expect.any(HTMLElement), 24, 33, expect.any(Boolean)));
  });

  it('pauses only when offscreen and resumes the same scene on return', async () => {
    let intersect!: (inView:boolean) => void;
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (rows: Array<{isIntersecting:boolean}>) => void) {
        intersect = inView => callback([{isIntersecting:inView}]);
      }
      observe() {}
      disconnect = disconnect;
    });
    try {
      const view = render(<CraneStepsStage completed={2} total={5} sceneKind="plum"/>);
      await waitFor(()=>expect(createInkPlumScene).toHaveBeenCalledOnce());
      const handle = vi.mocked(createInkPlumScene).mock.results[0].value;
      act(()=>intersect(false));
      expect(handle.setPaused).toHaveBeenLastCalledWith(true);
      act(()=>intersect(true));
      await waitFor(()=>expect(handle.setPaused).toHaveBeenLastCalledWith(false));
      expect(createInkPlumScene).toHaveBeenCalledOnce();
      view.unmount();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });

  it('shows fallback SVG only if WebGL initialization fails', async () => {
    vi.mocked(createCraneStepsScene).mockImplementationOnce((_host, _c, _t, onFallback) => {
      onFallback?.();
      return {
        setProgress: vi.fn(),
        hop: vi.fn(),
        setPaused: vi.fn(),
        setDark: vi.fn(),
        resize: vi.fn(),
        dispose: vi.fn(),
      };
    });
    const { container } = render(<CraneStepsStage completed={24} total={33} sceneKind="shanshui" />);
    await waitFor(() => expect(container.querySelector('.crane-fallback-svg')).toBeTruthy());
  });
});
