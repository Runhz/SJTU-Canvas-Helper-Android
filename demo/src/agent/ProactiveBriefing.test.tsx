import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProactiveBriefing } from './ProactiveBriefing';
import { HOUR, type Assignment, type Course } from '../domain';

afterEach(cleanup);

describe('ProactiveBriefing', () => {
  it('summarizes 48h deadlines, collapses cleanly, and launches Agent study planning', () => {
    const now = 1_700_000_000_000;
    const courses: Course[] = [
      { id: 'c1', name: '信号与系统', code: 'EE201', teacher: '', color: 'blue', glyph: '', files: [] },
    ];
    const assignments: Assignment[] = [
      {
        id: 'c1:1',
        courseId: 'c1',
        title: 'HW3 卷积练习',
        description: '',
        dueAt: now + 10 * HOUR,
        submission: 'unsubmitted',
      },
      {
        id: 'c1:2',
        courseId: 'c1',
        title: '已完成报告',
        description: '',
        dueAt: now + 5 * HOUR,
        submission: 'submitted',
      },
    ];
    const onLaunchAgent = vi.fn();
    render(
      <ProactiveBriefing
        assignments={assignments}
        courses={courses}
        now={now}
        onLaunchAgent={onLaunchAgent}
      />,
    );

    expect(screen.getByText(/48 小时内/)).toBeTruthy();
    expect(screen.getByText(/HW3 卷积练习/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /生成今日攻坚计划/ }));
    expect(onLaunchAgent).toHaveBeenCalledWith(
      '今日攻坚计划',
      expect.stringContaining('plan_and_track'),
    );

    fireEvent.click(screen.getByRole('button', { name: /收起/ }));
    expect(screen.queryByRole('button', { name: /生成今日攻坚计划/ })).toBeNull();
  });
});
