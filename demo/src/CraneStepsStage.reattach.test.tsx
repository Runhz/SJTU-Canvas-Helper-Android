import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

vi.mock('./CraneStepsScene', () => ({
  createCraneStepsScene: (box: HTMLElement) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.craneFrames = '3';
    box.appendChild(canvas);
    return {
      setProgress: vi.fn(),
      setPaused: vi.fn(),
      setDark: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };
  },
}));

import { CraneStepsStage } from './CraneStepsStage';

describe('CraneStepsStage canvas ownership', () => {
  it('re-mounts and remains ready after switching active state off and on alongside another instance', async () => {
    const primary = render(<CraneStepsStage completed={1} total={3} active sceneKind="shanshui" />);
    await waitFor(() => expect(primary.container.querySelector('canvas')).not.toBeNull());

    // Hide primary tab
    primary.rerender(<CraneStepsStage completed={1} total={3} active={false} sceneKind="shanshui" />);

    // Mount and unmount a second instance (simulating split pane dashboard)
    const secondary = render(<CraneStepsStage completed={1} total={3} active sceneKind="shanshui" />);
    await waitFor(() => expect(secondary.container.querySelector('.crane-steps-stage')).not.toBeNull());
    secondary.unmount();

    // Reactivate primary tab — canvas must still exist and stage must be ready
    primary.rerender(<CraneStepsStage completed={1} total={3} active sceneKind="shanshui" />);
    await waitFor(() => expect(primary.container.querySelector('.crane-steps-stage.crane-ready')).not.toBeNull());
    expect(primary.container.querySelector('canvas')).not.toBeNull();
    expect(primary.container.querySelector('img.crane-still')).toBeNull();
  });
});
