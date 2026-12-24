import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceEntry } from './WorkspaceEntry';

afterEach(cleanup);

it('offers the demo and real-data entry before opening the workspace', () => {
  const choose = vi.fn();
  render(<WorkspaceEntry onChoose={choose}/>);
  fireEvent.click(screen.getByRole('button', { name: /使用演示示例/ }));
  fireEvent.click(screen.getByRole('button', { name: /连接真实账号/ }));
  expect(choose.mock.calls).toEqual([['demo'], ['real']]);
});
