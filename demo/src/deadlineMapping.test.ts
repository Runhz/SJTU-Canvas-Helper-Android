import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:()=>true,Channel:class{}}));
import {invoke} from '@tauri-apps/api/core';
import {NO_DEADLINE,applyLocalDueOverride,clearSession,mapAssignment,mapCourse,restoreSession,setLocalDueOverride} from './runtime';

const termStart='2026-08-13T16:00:00Z';
const baseDue='2026-01-10T15:59:59Z';
const createdAt='2026-12-01T12:23:31Z';
const rawCourse={id:7,name:'测试课程',term:{id:30,name:'2026-2027-1',start_at:termStart,end_at:'2027-02-09T16:00:00Z'},enrollments:[{course_section_id:77}]};

beforeEach(async()=>{
  localStorage.clear();
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockResolvedValue({});
  await clearSession();
  await restoreSession({accountId:'student',identityId:'42',token:'token',cookie:'',modelUrl:'',modelKey:'',modelName:''});
  mapCourse(rawCourse);
});

describe('截止时间映射与年份纠错',()=>{
  it('老师年份填错的 Assignment 4 标记为待核对并保留原始平台时间',()=>{
    const a=mapAssignment('7',{id:442823,name:'Assignment 4',created_at:createdAt,due_at:baseDue,unlock_at:'2025-11-24T16:00:00Z',all_dates:[{due_at:baseDue,unlock_at:'2025-11-24T16:00:00Z',lock_at:null,base:true}],submission:{workflow_state:'unsubmitted'}});
    expect(a.platformDueAt).toBe(Date.parse(baseDue));
    expect(a.dueAt).toBe(Date.parse(baseDue));
    expect(a.deadlineUncertain).toBe(true);
    expect(a.deadlineNote).toContain('2026/1/10');
    expect(a.deadlineNote).toContain('疑似教师年份填写有误');
  });

  it('已提交作业或正常学期内截止不误报',()=>{
    const submitted=mapAssignment('7',{id:1,created_at:createdAt,due_at:baseDue,submission:{submitted_at:'2026-10-01T00:00:00Z',workflow_state:'submitted'}});
    expect(submitted.deadlineUncertain).toBe(false);
    const normal=mapAssignment('7',{id:2,created_at:'2026-10-01T00:00:00Z',due_at:'2026-12-31T15:59:59Z',submission:{workflow_state:'unsubmitted'}});
    expect(normal.deadlineUncertain).toBe(false);
  });

  it('个人 override 优先于班级 override 和基础 due_at',()=>{
    const a=mapAssignment('7',{id:3,created_at:'2026-11-01T00:00:00Z',due_at:baseDue,overrides:[{id:10,course_section_id:77,due_at:'2026-12-20T15:59:00Z'},{id:11,student_ids:[42],due_at:'2027-01-15T15:59:59Z'}],all_dates:[{base:true,due_at:baseDue}],submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(Date.parse('2027-01-15T15:59:59Z'));
    expect(a.deadlineUncertain).toBe(false);
  });

  it('override 命中且 due_at 为 null 时返回无截止',()=>{
    const a=mapAssignment('7',{id:4,due_at:baseDue,overrides:[{id:11,student_ids:[42],due_at:null}],submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(NO_DEADLINE);
    expect(a.platformDueAt).toBe(NO_DEADLINE);
    expect(a.deadlineUncertain).toBe(false);
  });

  it('override 没有 due_at 键时回退基础 due_at',()=>{
    const a=mapAssignment('7',{id:5,due_at:baseDue,overrides:[{id:10,student_ids:[42],unlock_at:'2026-12-01T00:00:00Z'}],all_dates:[{base:true,due_at:baseDue}],submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(Date.parse(baseDue));
  });

  it('override 不带 due_at 时从 all_dates 匹配对应非 base 项',()=>{
    const a=mapAssignment('7',{id:6,due_at:'2026-12-20T15:59:00Z',overrides:[{id:10,course_section_id:77,unlock_at:'2026-11-01T00:00:00Z'}],all_dates:[{base:true,due_at:'2026-12-20T15:59:00Z'},{id:10,due_at:'2026-12-25T15:59:00Z'}],submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(Date.parse('2026-12-25T15:59:00Z'));
  });

  it('用户 section 已知且不属于延期 override 时使用基础 due_at',()=>{
    const a=mapAssignment('7',{id:7,due_at:'2026-12-20T15:59:00Z',overrides:[{id:10,course_section_id:999,due_at:'2027-01-20T15:59:00Z'}],all_dates:[{base:true,due_at:'2026-12-20T15:59:00Z'}],submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(Date.parse('2026-12-20T15:59:00Z'));
    expect(a.deadlineUncertain).toBe(false);
  });

  it('无法确认是否属于延期 override 时返回 uncertain 而不是直接判逾期',async()=>{
    await clearSession();
    await restoreSession({accountId:'student',identityId:'42',token:'token',cookie:'',modelUrl:'',modelKey:'',modelName:''});
    const a=mapAssignment('8',{id:8,due_at:'2026-12-20T15:59:00Z',overrides:[{id:10,course_section_id:999,due_at:'2027-01-20T15:59:00Z'}],all_dates:[{base:true,due_at:'2026-12-20T15:59:00Z'}],submission:{workflow_state:'unsubmitted'}});
    expect(a.deadlineUncertain).toBe(true);
    expect(a.dueAt).toBe(Date.parse('2026-12-20T15:59:00Z'));
  });

  it('防御秒级数字时间戳',()=>{
    const seconds=Date.parse('2026-12-20T15:59:00Z')/1000;
    const a=mapAssignment('7',{id:9,due_at:seconds,created_at:Date.parse('2026-11-01T00:00:00Z')/1000});
    expect(a.dueAt).toBe(seconds*1000);
  });

  it('本机自定义截止时间覆盖疑似错误时间并在清除后恢复',()=>{
    const localTs=Date.parse('2027-01-12T15:59:59Z');
    setLocalDueOverride('7:442823',localTs);
    let a=mapAssignment('7',{id:442823,created_at:createdAt,due_at:baseDue,submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(localTs);
    expect(a.customDueAt).toBe(localTs);
    expect(a.platformDueAt).toBe(Date.parse(baseDue));
    expect(a.deadlineUncertain).toBe(false);
    expect(a.deadlineNote).toBe('已使用本机自定义提醒时间');
    setLocalDueOverride('7:442823',null);
    a=mapAssignment('7',{id:442823,created_at:createdAt,due_at:baseDue,submission:{workflow_state:'unsubmitted'}});
    expect(a.dueAt).toBe(Date.parse(baseDue));
    expect(a.deadlineUncertain).toBe(true);
    expect(a.customDueAt).toBeUndefined();
  });

  it('applyLocalDueOverride 在刷新/缓存合并后保持清除待核对状态',()=>{
    const stale=mapAssignment('7',{id:442823,created_at:createdAt,due_at:baseDue,submission:{workflow_state:'unsubmitted'}});
    expect(stale.deadlineUncertain).toBe(true);
    const localTs=Date.parse('2027-01-12T15:59:59Z');
    setLocalDueOverride('7:442823',localTs);
    const merged=applyLocalDueOverride(stale);
    expect(merged.dueAt).toBe(localTs);
    expect(merged.customDueAt).toBe(localTs);
    expect(merged.platformDueAt).toBe(Date.parse(baseDue));
    expect(merged.deadlineUncertain).toBe(false);
    expect(merged.deadlineNote).toBe('已使用本机自定义提醒时间');
    setLocalDueOverride('7:442823',null);
    const untouched=applyLocalDueOverride(stale);
    expect(untouched.deadlineUncertain).toBe(true);
    expect(untouched.customDueAt).toBeUndefined();
  });

  it('过滤无有效 term.id 的脏课程',async()=>{
    vi.mocked(invoke).mockImplementation(async(_cmd,args:any)=>{
      if(args?.action==='courses')return [rawCourse,{id:8,name:'幽灵课',term:null},{id:9,name:'坏学期',term:{id:0}}];
      if(args?.action==='me')return {id:42};
      return [];
    });
    const {loadDashboard}=await import('./runtime');
    const result=await loadDashboard();
    expect(result.courses.map(c=>c.id)).toEqual(['7']);
  });
});
