import {describe,it,expect,vi,beforeEach} from 'vitest';
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:()=>true,Channel:class{}}));
import {invoke} from '@tauri-apps/api/core';
import {loadDashboard,normalizeCanvasToken,settleAll,ai,materialText,mapCourse,mapAssignment,restoreSession,configure,api,enqueueFile,enqueueRecording} from './runtime';
beforeEach(()=>vi.clearAllMocks());
describe('连接与同步隔离',()=>{
  it('课堂问答携带连续历史而不跨课复用上下文',async()=>{
    vi.mocked(invoke).mockResolvedValue('回答');
    await ai('materials',{text:'课堂一字幕'},'请继续解释',()=>{},[{role:'user',content:'先前问题'},{role:'assistant',content:'先前回答'}]);
    const args=vi.mocked(invoke).mock.calls.map(call=>call[1] as any).find(call=>call?.messages);
    expect(args.messages.map((m:any)=>m.content)).toEqual(['先前问题','先前回答','请继续解释']);
    expect(args.args.text).toBe('课堂一字幕');
  });
  it('无字幕和 OCR 时不把课堂标题当作可总结资料',async()=>{
    vi.mocked(invoke).mockImplementation(async(_command,args:any)=>args.action==='videoInfo'?{courId:10}:args.action==='slides'?[]:{});
    const result=await materialText({id:'1',title:'空课堂',courseId:'9',source:'canvas',materialsId:10,raw:{}});
    expect(result.text).toBe('');expect(result.lines).toHaveLength(0);
  });
  it('组装后字幕在原始字幕为空时回退并排序去重',async()=>{
    vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{
      if(!args?.action)return {};
      if(args.action==='videoInfo')return {courId:10};
      if(args.action==='subtitles')return {beforeAssemblyList:[{bg:0,ed:0,res:'  '}],afterAssemblyList:[{bg:2000,ed:2500,res:'第二段'},{bg:1000,ed:1500,res:' 第一段 '},{bg:2000,ed:3000,res:'第二段'}]};
      if(args.action==='slides')return [];
      return {};
    });
    const result=await materialText({id:'1',title:'课堂',courseId:'9',source:'canvas',materialsId:10,raw:{}});
    expect(result.lines.map(line=>line.res)).toEqual(['第一段','第二段']);
    expect(result.lines[1].ed).toBe(3000);
    expect(result.text).toContain('第一段');
  });
  it('字幕请求失败时不返回可缓存空成功',async()=>{
    vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{
      if(!args?.action)return {};
      if(args.action==='videoInfo')return {courId:10};
      if(args.action==='subtitles')throw new Error('401');
      if(args.action==='slides')return [];
      return {};
    });
    await expect(materialText({id:'1',title:'课堂',courseId:'9',source:'canvas',materialsId:10,raw:{}})).rejects.toThrow(/字幕读取失败/);
  });
  it('按学生或教学班 override 计算有效截止时间',async()=>{
    vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
      if(command==='native_call')return {};
      if(command==='restore_session')return {};
      return {};
    });
    await restoreSession({accountId:'student',identityId:'42',token:'token',cookie:'',modelUrl:'',modelKey:'',modelName:''});
    mapCourse({id:7,name:'课程',enrollments:[{course_section_id:77}]});
    const base='2026-10-01T15:59:00Z',student='2026-10-05T15:59:00Z',section='2026-10-04T15:59:00Z';
    const allDates=[{id:1,base:true,due_at:base},{id:10,due_at:section},{id:11,due_at:student}];
    const withStudent=mapAssignment('7',{id:1,due_at:base,overrides:[{id:10,course_section_id:77,due_at:section},{id:11,student_ids:[42],due_at:student}],all_dates:allDates});
    expect(withStudent.dueAt).toBe(Date.parse(student));
    const withSection=mapAssignment('7',{id:2,due_at:base,overrides:[{id:10,course_section_id:77,due_at:section}],all_dates:allDates});
    expect(withSection.dueAt).toBe(Date.parse(section));
  });
  it('无效新账号配置不会污染旧会话的后续请求',async()=>{
    vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
      if(command==='native_call'&&args?.method==='resumeWebSession')return {webCookies:{}};
      if(command==='configure_session')throw new Error('bad token');
      if(command==='canvas_request')return ['ok'];
      return {};
    });
    await restoreSession({accountId:'old',token:'good-token',cookie:'',modelUrl:'',modelKey:'',modelName:''});
    await expect(configure({accountId:'new',token:'bad-token',cookie:'',modelUrl:'',modelKey:'',modelName:''})).rejects.toThrow('bad token');
    expect(await api('courses')).toEqual(['ok']);
  });
  it('文件下载传递大小和更新时间以识别远端更新',async()=>{
    const calls:any[]=[];
    vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
      calls.push([command,args]);
      if(command==='canvas_request'&&args?.action==='downloadPlan')return {url:'https://v.sjtu.edu.cn/a',headers:{},name:'a.pdf',resourceId:5,size:1234,updatedAt:'2026-10-01T08:00:00Z'};
      if(command==='native_call'&&args?.method==='downloadFolder')return {name:'Downloads'};
      return {id:1};
    });
    await enqueueFile({id:'5',name:'a.pdf',size:'1 KB',kind:'PDF',updated:'今天',raw:{id:5}}, '7','student');
    const enqueue=calls.find(([,args])=>args?.method==='enqueueDownload')?.[1].args;
    expect(enqueue).toMatchObject({expectedSize:1234,requiredAfter:Date.parse('2026-10-01T08:00:00Z')});
  });
  it('录播下载按来源设置 Referer',async()=>{
    const calls:any[]=[];
    vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
      calls.push([command,args]);
      if(command==='canvas_request'&&args?.action==='videoDownloadPlan')return {url:'https://v.sjtu.edu.cn/video',headers:{Referer:'https://courses.sjtu.edu.cn/'},name:'v.mp4',resourceId:'201'};
      if(command==='native_call'&&args?.method==='downloadFolder')return {name:'Downloads'};
      return {id:1};
    });
    await enqueueRecording({id:'201',title:'课',courseId:'7',source:'canvas',materialsId:0,raw:{}},'student');
    await enqueueRecording({id:'202',title:'旧课',courseId:'7',source:'legacy',materialsId:0,raw:{}},'student');
    const enqueues=calls.filter(([,args])=>args?.method==='enqueueDownload').map(([,args])=>args.args);
    expect(enqueues[0].headers.Referer).toBe('https://v.sjtu.edu.cn/');
    expect(enqueues[1].headers.Referer).toBe('https://courses.sjtu.edu.cn/');
  });
  it('旧 WebView 没有 allSettled 时仍能隔离失败任务',async()=>{
    const original=Promise.allSettled;
    try{Object.defineProperty(Promise,'allSettled',{value:undefined,configurable:true,writable:true});expect(await settleAll([Promise.resolve(1),Promise.reject('offline')])).toEqual([{status:'fulfilled',value:1},{status:'rejected',reason:'offline'}]);}
    finally{Object.defineProperty(Promise,'allSettled',{value:original,configurable:true,writable:true});}
  });
  it('处理手机粘贴的前缀、换行和不可见字符，拒绝说明文字',()=>{
    expect(normalizeCanvasToken(' Bearer demo\nToken\u200b123 ')).toBe('demoToken123');
    expect(()=>normalizeCanvasToken('demoToken这里是令牌')).toThrow('Token 格式');
    expect(()=>normalizeCanvasToken('')).toThrow('Token 格式');
  });
  it('先交付课程，单门作业失败不会丢失其他课程结果',async()=>{
    vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{
      if(args.action==='courses')return [{id:1,name:'课程一'},{id:2,name:'课程二'}];
      if(args.args.courseId===2)throw new Error('permission denied');
      return [{id:11,name:'中文作业',submission:{workflow_state:'unsubmitted'}}];
    });
    const received=vi.fn();const result=await loadDashboard(received);
    expect(received.mock.calls[0][0]).toHaveLength(2);
    expect(result.assignments.map(a=>a.id)).toEqual(['1:11']);
    expect(result.failedCourseIds).toEqual(['2']);
  });
});
