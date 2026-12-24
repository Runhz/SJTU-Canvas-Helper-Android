import {beforeEach,describe,it,expect} from 'vitest';
import {lecturePayload,nearbyLecture,parseStudyAnswer,sanitizeFollowUpQuestion,visibleAnswer,loadPresets,savePresets} from './studyAssist';
beforeEach(()=>localStorage.clear());
describe('question context and assistant metadata',()=>{
  it('uses already-played nearby subtitles, preserving real timestamps and avoiding future spoilers',()=>{
    const lines=[{bg:1000,ed:2000,res:'早期内容'},{bg:80000,ed:83000,res:'前置条件'},{bg:190000,ed:191000,res:'当前推导'},{bg:210000,ed:213000,res:'未来结论'}];
    expect(nearbyLecture(lines,195000).map(l=>l.res)).toEqual(['前置条件','当前推导']);const p=lecturePayload('电路','canvas:1','7',195000,lines,'data:image/jpeg;base64,YQ==');expect(p.args.text).toContain('t=190');expect(p.args.text).not.toContain('未来结论');expect(p.args.positionMs).toBe(195000);expect(p.args.timePoints).toEqual([80,190,195]);expect(p.args.sourceManifest).toMatchObject([{kind:'transcript',id:'canvas:1',fromMs:80000,toMs:191000},{kind:'image',positionMs:195000}]);
    expect(nearbyLecture(lines,0)).toEqual([]);
  });
  it('hides incremental metadata and accepts suggestions and only verbatim source-supported symbol evidence',()=>{
    expect(visibleAnswer('回答\n<study_m')).toBe('回答');const raw='说明\n<study_meta>'+JSON.stringify({questions:['还有什么条件？','还有什么条件？','能举例吗？'],symbols:[{symbol:'L',meaning:'电感',evidence:'L 表示电感'},{symbol:'R',meaning:'电阻',evidence:'R 表示电阻'}]})+'</study_meta>';
    const result=parseStudyAnswer(raw,{mode:'materials',args:{text:'这里 L 表示电感，单位 H',positionMs:9000}});expect(result.answer).toBe('说明');expect(result.questions).toEqual(['还有什么条件？','能举例吗？']);expect(result.symbols).toEqual([{symbol:'L',meaning:'电感',evidence:'L 表示电感',positionMs:9000}]);
    expect(parseStudyAnswer('正常回答<study_meta>broken',{mode:'agent',args:{}}).questions).toEqual([]);
  });
  it('keeps custom presets isolated by account and rejects invalid stored prompts',()=>{
    savePresets('a',[{id:'mine',label:'我的习惯',prompt:'先直觉，再公式',favorite:true}]);expect(loadPresets('a')[0].prompt).toBe('先直觉，再公式');expect(loadPresets('b')[0].id).toBe('explain');localStorage.setItem('canvas-ai-presets-v1:a',JSON.stringify([{id:'x',label:'x',prompt:12}]));expect(loadPresets('a')[0].id).toBe('explain');
  });
  it('rewrites assistant-persona follow-ups into first-person user questions while preserving normal user prompts',()=>{
    expect(sanitizeFollowUpQuestion('需要我为你举个具体例子吗？')).toBe('举个具体例子');
    expect(sanitizeFollowUpQuestion('你想知道为什么这里电流连续吗？')).toBe('为什么这里电流连续？');
    expect(sanitizeFollowUpQuestion('我可以帮你把结果导出成表格吗？')).toBe('把结果导出成表格');
    expect(sanitizeFollowUpQuestion('还有什么条件？')).toBe('还有什么条件？');
    expect(sanitizeFollowUpQuestion('能举例吗？')).toBe('能举例吗？');
  });
  it('never truncates body paragraphs after a complete or unclosed study_meta block',()=>{
    const meta='<study_meta>{"questions":["追问A"]}</study_meta>';
    expect(visibleAnswer(`前半段\n${meta}\n后半段重要结论与推导过程`)).toBe('前半段\n\n后半段重要结论与推导过程');
    expect(visibleAnswer(`开头\n<study_meta>{"questions":["未完成"]\n\n后续仍然要保留的正文段落，长度足够长且包含完整句子。`)).toContain('后续仍然要保留的正文段落，长度足够长且包含完整句子。');
    expect(visibleAnswer(`正文结尾\n<study_meta>{"questions":["a"`)).toBe('正文结尾');
    expect(visibleAnswer('正文后接短标签 <study_meta> 然后是正文继续')).toContain('然后是正文继续');
  });
});
