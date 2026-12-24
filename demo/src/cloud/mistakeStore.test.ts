import 'fake-indexeddb/auto';
import {beforeEach,describe,expect,it} from 'vitest';
import {addCourseMistake,deleteCourseMistake,getMistakeStoreState,refreshMistakes,reviewCourseMistake} from './mistakeStore';
import {listWorkspaceRecords,readWorkspaceRecord,writeWorkspaceRecord} from '../workspaceStore';
import {projectStudyValue} from '../androidStudySyncRecords';

beforeEach(async()=>{
  localStorage.clear();
  await new Promise<void>(resolve=>{const request=indexedDB.deleteDatabase('canvas-workspace-store');request.onsuccess=request.onerror=request.onblocked=()=>resolve();});
});

describe('course mistake workspace unification',()=>{
  it('stores course mistakes in wrongAnswer with sync fields and keeps review/delete in sync',async()=>{
    const added=await addCourseMistake({course_id:'signals',course_name:'通信原理',title:'采样定理',question:'如何避免混叠？',my_mistake:'漏掉滤波',correct_analysis:'采样前抗混叠滤波并满足采样率条件。',tags:['概念混淆'],source:'manual'});
    const [row]=await listWorkspaceRecords<Record<string,unknown>>('demo','wrongAnswer');
    expect(row.value).toMatchObject({course_id:'signals',title:'采样定理',my_mistake:'漏掉滤波',correct_analysis:'采样前抗混叠滤波并满足采样率条件。'});
    expect(String(row.value.assignmentId)).toMatch(/^signals:/);
    expect(projectStudyValue('wrongAnswer',row.value,row.id)).toMatchObject({course_id:'signals',title:'采样定理',mastery:'pending'});

    const reviewed=await reviewCourseMistake(added.id,'good');
    expect(reviewed).toMatchObject({mastery:'mastered',review_count:1});
    expect((await readWorkspaceRecord<Record<string,unknown>>('demo','wrongAnswer',added.id))?.mastery).toBe('mastered');

    await deleteCourseMistake(added.id);
    expect(await readWorkspaceRecord('demo','wrongAnswer',added.id)).toBeUndefined();
    expect(getMistakeStoreState().items).toEqual([]);
  });

  it('migrates legacy local mistake lists and old tenant demo keys without losing entries',async()=>{
    const general={id:'legacy-general',course_id:'net',course_name:'计算机网络',title:'旧错题一',question:'题目一',my_mistake:'错因一',correct_analysis:'解析一',tags:['概念混淆'],mastery:'pending',review_count:0,created_at:100,last_reviewed_at:null,next_review_at:100,source:'manual'};
    const tenant={...general,id:'legacy-tenant',course_id:'os',course_name:'操作系统',title:'旧错题二',question:'题目二'};
    localStorage.setItem('yansi-course-mistakes-v1',JSON.stringify([general]));
    localStorage.setItem('yansi-sample-review-v1:tenant-a',JSON.stringify([tenant]));
    await refreshMistakes();
    const rows=await listWorkspaceRecords<Record<string,unknown>>('demo','wrongAnswer');
    expect(rows.map(row=>row.id).sort()).toEqual(['legacy-general','legacy-tenant']);
    expect(localStorage.getItem('yansi-course-mistakes-v1')).toBeNull();
    expect(localStorage.getItem('yansi-sample-review-v1:tenant-a')).toBeNull();
    expect(getMistakeStoreState().items.map(item=>item.title).sort()).toEqual(['旧错题一','旧错题二']);
  });

  it('makes existing homework wrong answers visible to the course mistake notebook',async()=>{
    await writeWorkspaceRecord('demo','wrongAnswer','homework-1',{
      id:'homework-1',reviewId:'review-1',assignmentId:'signals:9',title:'作业中的卷积题',question:'卷积交换律？',
      submittedAnswer:'写反了',correctAnswer:'卷积满足交换律',rationale:'换元即可证明',evidence:[{source:'答卷',quote:'写反了'}],
      submittedAt:'2026-06-01T12:00:00.000Z',updatedAt:1000,
    });
    await refreshMistakes();
    expect(getMistakeStoreState().items).toContainEqual(expect.objectContaining({id:'homework-1',course_id:'signals',title:'作业中的卷积题',source:'agent'}));
  });
});
