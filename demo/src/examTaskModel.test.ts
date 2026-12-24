import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Course, Assignment} from './domain';
import * as runtime from './runtime';
import {courseIndex, type StudyDocument} from './studyLibrary';
import {
  beginExam, computeTopicMastery, decodeExamTask, EXAM_TASK_KIND, examSources, generateExamAttempt,
  generateExamPlan, gradeExamQuestion, loadExamTask, scoreExam, updateExamTask,
} from './examTaskModel';
import {assertExamPhotoFile, examPhotoByteLimit, MAX_MODEL_BYTES} from './examTaskPhoto';
import {readWorkspaceRecord} from './workspaceStore';

vi.mock('./runtime', () => ({NATIVE: true, ai: vi.fn()}));
vi.mock('./studyLibrary', () => ({courseIndex: vi.fn()}));
const course: Course = {id: '120', name: '条件概率', code: 'C120', teacher: '', color: 'blue', glyph: '', files: []};
const questions = [
  {topic: '条件概率', prompt: '写出条件概率，并说明分母条件。'},
  {topic: '贝叶斯公式', prompt: '给出贝叶斯公式。'},
  {topic: '独立性', prompt: '说明事件独立与互斥的区别。'},
];
const request = {requestId: 'exam-test'};
const photo = {name: 'answer.jpg', image: 'data:image/jpeg;base64,/9j/4AAQ'};
const scope = '["test","identity-a"]';
const ai = vi.mocked(runtime.ai);
const answer = (value: unknown) => ai.mockResolvedValueOnce(JSON.stringify(value));

beforeEach(() => {localStorage.clear(); vi.resetAllMocks();});

describe('exam model and scope', () => {
  it('uses actual course text excerpts and excludes other courses and scan-only sources', async () => {
    const doc = (name: string, units: StudyDocument['units']): StudyDocument => ({id: name, scope, courseId: course.id, title: name, version: 'v1', kind: 'file', units, updatedAt: 1});
    vi.mocked(courseIndex).mockResolvedValue([doc('课件甲', [{text: '贝叶斯定理', page: 6}]), doc('无文字', [])]);
    const assignment = (courseId: string, title: string, description: string): Assignment => ({id: title, courseId, title, description, dueAt: 1, submission: 'unsubmitted'});
    const sources = await examSources(scope, course, [assignment(course.id, '计算', '求条件概率'), assignment('123', 'other', 'DO NOT SEND')]);
    expect(courseIndex).toHaveBeenCalledWith(scope, course.id);
    expect(sources).toEqual([{name: '已索引课件：课件甲', excerpt: '第 6 页：贝叶斯定理'}, {name: '作业说明：计算', excerpt: '求条件概率'}]);
    ai.mockResolvedValueOnce('```json\n' + JSON.stringify({questions}) + '\n```');
    const attempt = await generateExamAttempt(course, '', sources, request);
    expect(attempt.questions).toEqual(questions);
    expect(attempt.grades).toEqual([null, null, null]);
    expect(ai.mock.calls[0][0]).toBe('materials');
    expect(ai.mock.calls[0][1]).toMatchObject({courseId: course.id, text: expect.stringContaining('贝叶斯定理')});
    expect(ai.mock.calls[0][5]).toMatchObject(request);
  });

  it('does not call the model without readable material or an explicit focus, and rejects malformed and duplicate retests', async () => {
    await expect(generateExamAttempt(course, ' ', [], request)).rejects.toThrow('没有可读的课程资料');
    expect(ai).not.toHaveBeenCalled();
    ai.mockResolvedValueOnce('{"questions":');
    await expect(generateExamAttempt(course, '概率', [], request)).rejects.toThrow('格式不完整');
    answer({questions});
    const first = await generateExamAttempt(course, '概率', [], request);
    answer({questions});
    await expect(generateExamAttempt(course, '概率', [], request, first)).rejects.toThrow('有效的新题');
  });

  it('sends a required image document and cannot silently accept text-only grading', async () => {
    answer({status: 'graded', score: 2, feedback: '结论正确', reference: '写出公式'});
    await expect(gradeExamQuestion(course, questions[0], '', photo, request)).rejects.toThrow('未收到有效的图片识读');
    const [, args, prompt] = ai.mock.calls[0];
    expect(args).not.toHaveProperty('screenshot');
    expect(args.documents).toMatchObject([{text: '', images: [{page: 1, image: photo.image}]}]);
    expect(prompt).toContain('必须实际读取');
    answer({status: 'unreadable'});
    await expect(gradeExamQuestion(course, questions[0], '补充', photo, request)).rejects.toThrow('未评分');
    ai.mockRejectedValueOnce('模型不接受图片');
    await expect(gradeExamQuestion(course, questions[0], '补充', photo, request)).rejects.toBe('模型不接受图片');
    expect(ai).toHaveBeenCalledTimes(3);
    answer({status: 'graded', score: 1, feedback: '说清分母', reference: '定义', observedAnswer: '分子写了交集'});
    await expect(gradeExamQuestion(course, questions[0], '补充', photo, request)).resolves.toMatchObject({score: 1, input: 'both', observedAnswer: '分子写了交集'});
  });

  it('validates a plan and summarizes all scored questions instead of sending raw answers', async () => {
    answer({questions});
    const first = await generateExamAttempt(course, '概率', [], request);
    await expect(generateExamPlan(course, first, request)).rejects.toThrow('所有题目');
    const grades = questions.map((_, i) => ({score: i, input: 'text' as const, feedback: `诊断反馈 ${i}`, reference: '参考步骤'}));
    const steps = [{topic: '条件概率', activity: '重做两题', check: '能说明分母'}, {topic: '独立性', activity: '画图', check: '能举反例'}];
    answer({summary: '先复习条件概率', steps});
    const plan = await generateExamPlan(course, {...first, grades, drafts: ['PRIVATE DRAFT', '', '']}, request);
    expect(plan.steps).toEqual(steps);
    expect(ai.mock.calls[1][2]).toContain('诊断反馈 0');
    expect(ai.mock.calls[1][2]).not.toContain('PRIVATE DRAFT');
    expect(scoreExam({...first, grades})).toEqual({score: 3, max: 6});
  });

  it('serializes local course updates, keeps grade summaries on retest, and isolates account and course', async () => {
    answer({questions});
    const attempt = await generateExamAttempt(course, '概率', [], request);
    await updateExamTask(scope, course.id, current => beginExam(course.id, attempt, current));
    await Promise.all([
      updateExamTask(scope, course.id, row => row?.attempt ? {...row, attempt: {...row.attempt, drafts: ['草稿', '', '']}} : row),
      updateExamTask(scope, course.id, row => row?.attempt ? {...row, attempt: {...row.attempt,
        grades: row.attempt.questions.map(() => ({score: 1, input: 'text', feedback: '还需补充', reference: '讲解'}))}} : row),
    ]);
    const resumed = await loadExamTask(scope, course.id);
    expect(resumed?.attempt?.drafts[0]).toBe('草稿');
    expect(resumed?.attempt?.grades[0]?.score).toBe(1);
    expect(resumed?.history).toEqual([{id: attempt.id, at: resumed!.updatedAt, score: 3, max: 6}]);
    expect(decodeExamTask({...resumed, attempt: undefined}, course.id)).toEqual({
      version: 1, courseId: course.id, updatedAt: resumed!.updatedAt, history: resumed!.history,
    });
    expect(await readWorkspaceRecord(scope, EXAM_TASK_KIND, course.id)).toEqual(resumed);
    expect(await loadExamTask('another-account', course.id)).toBeUndefined();
    expect(await loadExamTask(scope, 'another-course')).toBeUndefined();
    expect(decodeExamTask({...resumed, courseId: 'another-course'}, course.id)).toBeUndefined();
    const retest = {...attempt, id: 'exam-retest'};
    await updateExamTask(scope, course.id, current => beginExam(course.id, retest, current));
    expect((await loadExamTask(scope, course.id))?.history).toEqual([{id: attempt.id, at: resumed!.updatedAt, score: 3, max: 6}]);
  });

  it('validates selected source files and bounds output for the model transport', () => {
    expect(() => assertExamPhotoFile(new File(['x'], 'png.svg', {type: 'image/svg+xml'}))).toThrow('请选择 JPG');
    expect(() => assertExamPhotoFile(new File([], 'image.jpg', {type: 'image/jpeg'}))).toThrow('非空');
    expect(() => assertExamPhotoFile(new File(['x'], 'image.JPG', {type: 'application/octet-stream'}))).not.toThrow();
    expect(examPhotoByteLimit(1024)).toBe(1024);
    expect(examPhotoByteLimit(MAX_MODEL_BYTES * 2)).toBe(MAX_MODEL_BYTES);
    expect(examPhotoByteLimit(null)).toBe(MAX_MODEL_BYTES);
  });

  it('computes sorted topic mastery levels without altering ExamTaskState schema', () => {
    const mastery = computeTopicMastery({
      id: 'att-1',
      startedAt: 1,
      focus: '概率',
      sources: [],
      questions,
      drafts: ['', '', ''],
      grades: [
        { score: 2, feedback: 'ok', reference: 'ref', input: 'text' },
        { score: 0, feedback: 'bad', reference: 'ref', input: 'text' },
        { score: 1, feedback: 'mid', reference: 'ref', input: 'text' },
      ],
    });
    expect(mastery.map(m => [m.topic, m.level])).toEqual([
      ['贝叶斯公式', 'weak'],
      ['独立性', 'review'],
      ['条件概率', 'mastered'],
    ]);
  });
});
