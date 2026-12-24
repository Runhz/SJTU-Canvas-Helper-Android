import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {ExamTasks} from './ExamTasks';
import {EXAM_TASK_KIND, loadExamTask} from './examTaskModel';
import {prepareExamPhoto} from './examTaskPhoto';
import * as runtime from './runtime';
import {courseIndex} from './studyLibrary';
import {writeWorkspaceRecord} from './workspaceStore';
import type {Course} from './domain';

vi.mock('./runtime', () => ({NATIVE: true, ai: vi.fn(), modelCapabilities: vi.fn(), cancelAi: vi.fn()}));
vi.mock('./studyLibrary', () => ({courseIndex: vi.fn()}));
vi.mock('./examTaskPhoto', async importOriginal => ({...await importOriginal<typeof import('./examTaskPhoto')>(), prepareExamPhoto: vi.fn()}));
const scope = '["test","student"]';
const account: runtime.AccountConfig = {accountId: 'test', token: '', cookie: '', modelKey: 'unit-test-key', modelUrl: 'https://example.test', modelName: 'test-model'};
const course: Course = {id: '322', name: '统计', code: 'MA', teacher: '', color: 'blue', glyph: '', files: []};
const questions = [{topic: '期望', prompt: '求随机变量的期望。'}, {topic: '方差', prompt: '写出方差公式。'}, {topic: '密度', prompt: '说明密度的归一化条件。'}];
const photo = {name: 'work.jpg', image: 'data:image/jpeg;base64,/9j/4AAQ'};
const ai = vi.mocked(runtime.ai);
const reply = (value: unknown) => ai.mockResolvedValueOnce(JSON.stringify(value));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.mocked(courseIndex).mockResolvedValue([]);
  vi.mocked(runtime.modelCapabilities).mockResolvedValue({vision: null, contextTokens: null, maxFileBytes: null, inputTypes: []});
  vi.mocked(runtime.cancelAi).mockResolvedValue(undefined);
});
afterEach(cleanup);

const panel = () => <ExamTasks scope={scope} course={course} account={account}/>;
async function start() {
  reply({questions});
  fireEvent.change(await screen.findByLabelText('复习范围（可选）'), {target: {value: '随机变量'}});
  fireEvent.click(screen.getByRole('button', {name: '生成诊断题'}));
  return screen.findByLabelText('文字答案');
}

async function grade(text: string) {
  reply({status: 'graded', score: 1, feedback: '检查定义', reference: '从定义开始'});
  fireEvent.change(screen.getByLabelText('文字答案'), {target: {value: text}});
  fireEvent.click(screen.getByRole('button', {name: '提交批阅'}));
}

describe('Android course exam workflow', () => {
  it('resumes drafts and reviews, persists plan progress, and makes a new retest without deleting the prior score', async () => {
    const first = render(panel());
    const draft = await start();
    fireEvent.change(draft, {target: {value: '期望草稿'}});
    first.unmount();
    const resumed = render(panel());
    expect((await screen.findByLabelText<HTMLInputElement>('文字答案')).value).toBe('期望草稿');
    await grade('期望答案');
    await screen.findByRole('heading', {name: '第 2 题 · 方差'});
    await grade('方差答案');
    await screen.findByRole('heading', {name: '第 3 题 · 密度'});
    await grade('密度答案');
    const planButton = await screen.findByRole('button', {name: '生成复习计划'});
    expect((await loadExamTask(scope, course.id))?.history[0].score).toBe(3);
    reply({summary: '优先补定义', steps: [{topic: '期望', activity: '重做', check: '推导'}, {topic: '方差', activity: '整理公式', check: '自测'}]});
    fireEvent.click(planButton);
    const check = await screen.findByRole('checkbox', {name: '标记完成：期望'});
    fireEvent.click(check);
    await waitFor(() => expect((check as HTMLInputElement).checked).toBe(true));
    resumed.unmount();
    render(panel());
    expect((await screen.findByRole<HTMLInputElement>('checkbox', {name: '标记完成：期望'})).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', {name: '开始复测'}));
    ai.mockRejectedValueOnce('模型服务超时');
    fireEvent.click(screen.getByRole('button', {name: '生成复测题'}));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '模型服务超时');
    expect(screen.getByRole('checkbox', {name: '标记完成：期望'})).toHaveProperty('checked', true);
    reply({questions: questions.map(q => ({...q, prompt: '复测：' + q.prompt}))});
    fireEvent.click(screen.getByRole('button', {name: '生成复测题'}));
    expect(await screen.findByText('复测：求随机变量的期望。')).toBeTruthy();
    expect(screen.getByText('往轮结果（1）')).toBeTruthy();
  });

  it('lets an unknown capability try a photo and preserves the draft on vision failure; text retry is explicit', async () => {
    render(panel());
    const draft = await start();
    fireEvent.change(draft, {target: {value: '另附关键步骤'}});
    vi.mocked(prepareExamPhoto).mockResolvedValueOnce(photo);
    fireEvent.change(screen.getByLabelText('答题图片'), {target: {files: [new File(['photo'], photo.name, {type: 'image/jpeg'})]}});
    await screen.findByAltText('待批阅的答题图片');
    ai.mockRejectedValueOnce('模型不接受图片');
    fireEvent.click(screen.getByRole('button', {name: '提交批阅'}));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', '模型不接受图片');
    const stored = await loadExamTask(scope, course.id);
    expect(stored?.attempt?.grades[0]).toBeNull();
    expect(stored?.attempt?.drafts[0]).toBe('另附关键步骤');
    expect(JSON.stringify(stored)).not.toContain(photo.image);
    expect(ai).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', {name: '移除图片'}));
    await grade('手动转写答案');
    await screen.findByRole('heading', {name: '第 2 题 · 方差'});
    expect(ai.mock.calls[2][1]).not.toHaveProperty('documents');
  });

  it('blocks the file chooser for an explicitly text-only model and accepts history-only sync records', async () => {
    vi.mocked(runtime.modelCapabilities).mockResolvedValue({vision: false, contextTokens: null, maxFileBytes: null, inputTypes: ['text']});
    await writeWorkspaceRecord(scope, EXAM_TASK_KIND, course.id, {version: 1, courseId: course.id, updatedAt: 10,
      history: [{id: 'imported-attempt', at: 10, score: 4, max: 6}]});
    render(panel());
    expect(await screen.findByText('往轮结果（1）')).toBeTruthy();
    await start();
    expect(screen.getByRole('button', {name: '选择答题图片'})).toHaveProperty('disabled', true);
    expect(screen.getByText(/当前模型不支持图片/)).toBeTruthy();
  });
});
