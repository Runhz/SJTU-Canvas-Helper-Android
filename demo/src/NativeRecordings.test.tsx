import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,api:vi.fn(),modelCapabilities:vi.fn().mockResolvedValue({}),materialText:vi.fn(),recordingTracks:vi.fn(),native:vi.fn(),enqueueRecording:vi.fn()}));
import * as runtime from './runtime';
import {NativeRecordings,NativeSyllabus} from './NativePanels';
import type {Course} from './domain';
const course:Course={id:'1',name:'测试课程',code:'TEST',teacher:'',color:'blue',glyph:'network',files:[]};
const recording:runtime.Recording={id:'201',title:'测试课堂',courseId:'1',source:'canvas',materialsId:501,raw:{}};
beforeEach(()=>{localStorage.clear();Object.defineProperty(HTMLElement.prototype,'scrollTo',{configurable:true,value:vi.fn()});});
beforeEach(()=>{vi.clearAllMocks();vi.mocked(runtime.native).mockResolvedValue({});vi.mocked(runtime.recordingTracks).mockResolvedValue([{url:'https://example.test/video.mp4',headers:{}}]);vi.mocked(runtime.materialText).mockResolvedValue({lines:[{bg:1000,ed:4000,res:'课堂原始字幕'}],slides:[],text:'课堂原始字幕'});vi.stubGlobal('requestAnimationFrame',(f:()=>void)=>setTimeout(f,0));vi.stubGlobal('cancelAnimationFrame',clearTimeout);});
afterEach(()=>{cleanup();delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;vi.unstubAllGlobals()});
async function setup(){
  const live={account:{accountId:'test'},courses:[course],recordings:[recording],videos:vi.fn().mockResolvedValue([recording]),loadMaterials:runtime.materialText,peekMaterials:()=>null} as unknown as Parameters<typeof NativeRecordings>[0]['live'];
  const onAi=vi.fn();render(<NativeRecordings live={live} courses={[course]} allCourses={[course]} term="current" setTerm={()=>{}} notify={()=>{}} onAi={onAi} obscured={false}/>);
  fireEvent.click(screen.getByRole('button',{name:/测试课程.*查看录播/}));
  await waitFor(()=>expect(live.videos).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button',{name:/测试课堂/}));
  await waitFor(()=>expect(screen.getByText('课堂原始字幕')).toBeTruthy());return {onAi};
}
describe('课堂学习页',()=>{
  it('AI 学习直接打开课堂问答，并把当前资料带入对话',async()=>{
    const {onAi}=await setup();fireEvent.click(screen.getByRole('button',{name:'AI 学习'}));expect(onAi).toHaveBeenCalledWith('测试课堂 · 课堂问答',expect.objectContaining({mode:'materials',args:expect.objectContaining({resourceId:'canvas:201'})}));
  });
  it('主动选择不附字幕时仍可进入自由提问，不偷偷附加附近字幕',async()=>{
    const {onAi}=await setup();fireEvent.click(screen.getByRole('button',{name:'提问资料'}));fireEvent.click(screen.getByRole('button',{name:'不附字幕'}));fireEvent.click(screen.getByRole('button',{name:'AI 学习'}));await waitFor(()=>expect(onAi).toHaveBeenCalled());expect(onAi.mock.calls[0][1].args).toMatchObject({text:'',subtitleLines:[],contextLabel:'自由提问'});
  });
  it('选中字幕后直接发起提问，只附所选原文和时间范围',async()=>{
    const {onAi}=await setup();fireEvent.click(screen.getByRole('button',{name:'选择字幕'}));fireEvent.click(screen.getByRole('button',{name:'选择字幕 1'}));fireEvent.click(screen.getByRole('button',{name:'用所选字幕提问'}));
    expect(onAi).toHaveBeenCalledWith('测试课堂 · 课堂问答',expect.objectContaining({args:expect.objectContaining({contextLabel:'所选字幕',positionMs:1000,timePoints:[1],text:expect.stringContaining('00:00:01—00:00:04'),subtitleLines:[{bg:1000,ed:4000,res:'课堂原始字幕'}]})}));
  });
  it.each([393,768])('字幕资料选择在宽度 %i 时通知原生视频让位，关闭后恢复',async(width)=>{
    vi.stubGlobal('innerWidth',width);
    await setup();fireEvent.click(screen.getByRole('button',{name:'播放本堂课'}));
    await waitFor(()=>expect(runtime.native).toHaveBeenCalledWith('embedPlayer',expect.objectContaining({rect:expect.objectContaining({viewportWidth:width})})));
    fireEvent.click(screen.getByRole('button',{name:'提问资料'}));
    expect(runtime.native).toHaveBeenCalledWith('playerControl',{action:'occlusion',obscured:true});
    fireEvent.click(screen.getByRole('button',{name:'仅所选字幕'}));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(runtime.native).toHaveBeenCalledWith('playerControl',{action:'occlusion',obscured:false});
  });
  it('播放使用内嵌播放器，字幕定位沿用当前播放器',async()=>{
    await setup();fireEvent.click(screen.getByRole('button',{name:'播放本堂课'}));
    await waitFor(()=>expect(runtime.native).toHaveBeenCalledWith('embedPlayer',expect.objectContaining({resourceId:'canvas:201'})));
    fireEvent.click(screen.getByRole('button',{name:/00:00:01.*课堂原始字幕/}));
    expect(runtime.native).toHaveBeenCalledWith('playerControl',expect.objectContaining({action:'seek',positionMs:1000,resourceId:'canvas:201',ownerId:expect.any(String)}));
  });
  it('原生全屏课件提问仅接受当前录播及与显示切片匹配的时间',async()=>{
    const {onAi}=await setup();const image='data:image/jpeg;base64,YWJj';
    fireEvent.click(screen.getByRole('button',{name:'播放本堂课'}));await screen.findByRole('button',{name:'放大全屏'});
    const ownerId=vi.mocked(runtime.native).mock.calls.find(([method])=>method==='embedPlayer')?.[1]?.ownerId;
    const dispatch=(detail:Record<string,unknown>)=>window.dispatchEvent(new CustomEvent('canvas-player-question',{detail:{ownerId,...detail}}));
    dispatch({resourceId:'canvas:999',image,slideNumber:2,slideTimeMs:2000,positionMs:2000});
    dispatch({resourceId:'canvas:201',image,slideNumber:2,slideTimeMs:2000,positionMs:8000});
    expect(onAi).not.toHaveBeenCalled();
    dispatch({resourceId:'canvas:201',image,slideNumber:2,slideTimeMs:2000,positionMs:2000});
    expect(onAi).toHaveBeenCalledWith('测试课堂 · 课件提问',expect.objectContaining({args:expect.objectContaining({resourceId:'canvas:201',positionMs:2000,slideTimeMs:2000,slideNumber:2,screenshot:image,contextLabel:'课件切片 2 · 00:00:02'})}));
    dispatch({resourceId:'canvas:201',image,slideNumber:3,slideTimeMs:null,positionMs:5000});
    expect(onAi.mock.calls[1][1].args).toMatchObject({slideTimeMs:null,positionMs:5000,contextLabel:'课件切片 3 · 切片时间未知；播放位置 00:00:05'});
  });
  it('下载字幕保持原始时间，课堂提问绑定当前课堂资料',async()=>{
    const {onAi}=await setup();fireEvent.click(screen.getByRole('button',{name:'下载 SRT 字幕'}));
    expect(runtime.native).toHaveBeenCalledWith('exportFile',expect.objectContaining({name:'测试课堂.srt',text:'1\n00:00:01,000 --> 00:00:04,000\n课堂原始字幕\n'}));
    fireEvent.click(screen.getByRole('button',{name:/00:00:01.*课堂原始字幕/}));fireEvent.click(screen.getByRole('button',{name:'AI 学习'}));
    await waitFor(()=>expect(onAi).toHaveBeenCalled());
    expect(onAi).toHaveBeenCalledWith('测试课堂 · 课堂问答',expect.objectContaining({mode:'materials',args:expect.objectContaining({text:expect.stringContaining('课堂原始字幕'),resourceId:'canvas:201',timePoints:[1]})}));
  });
  it('录播资料标签栏带刷新按钮标记，且课程大纲失败后支持点击重试',async()=>{
    await setup();
    expect(document.querySelector('.learning-materials .underlined-tabs.has-refresh')).toBeTruthy();
    vi.mocked(runtime.api).mockRejectedValueOnce(new Error('network error')).mockResolvedValueOnce({syllabus_body:'<p>课程简介已恢复</p>'});
    cleanup();
    render(<NativeSyllabus course={course}/>);
    fireEvent.click(await screen.findByRole('button',{name:'重新加载'}));
    expect(await screen.findByText('课程简介已恢复')).toBeTruthy();
  });
});

it('固定课程直接加载该课录播，不出现跨课程选择器，切课不串课',async()=>{
  const other={...course,id:'2',name:'另一门课程'};
  const videos=vi.fn().mockResolvedValue([recording]);
  const live={account:{accountId:'fixed-test'},courses:[course,other],recordings:[recording],videos,loadMaterials:runtime.materialText,peekMaterials:()=>null} as unknown as Parameters<typeof NativeRecordings>[0]['live'];
  const renderCourse=(id:string)=><NativeRecordings fixedCourseId={id} live={live} courses={[course,other]} allCourses={[course,other]} term="current" setTerm={()=>{}} notify={()=>{}} onAi={vi.fn()} obscured={false}/>;
  const view=render(renderCourse('1'));
  await waitFor(()=>expect(videos).toHaveBeenCalledWith(course,false));
  expect(screen.queryByText('返回全部课程')).toBeNull();
  expect(screen.queryByRole('button',{name:/查看录播/})).toBeNull();
  expect(await screen.findByRole('button',{name:/测试课堂/})).toBeTruthy();
  view.rerender(renderCourse('2'));
  await waitFor(()=>expect(videos).toHaveBeenCalledWith(other,false));
  expect(screen.queryByRole('button',{name:/测试课堂/})).toBeNull();
});
