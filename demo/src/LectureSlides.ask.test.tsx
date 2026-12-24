import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {act,render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,native:vi.fn()}));
import {native} from './runtime';
import {LectureSlides} from './LectureSlides';
const recording={source:'canvas' as const,id:'201',courseId:'7',title:'测试电路课',materialsId:501,raw:{}};
const first='https://v.sjtu.edu.cn/one.jpg',second='https://v.sjtu.edu.cn/two.jpg',firstImage='data:image/jpeg;base64,YWJj',secondImage='data:image/jpeg;base64,ZGVm';
const slides=[{createSec:10,pptImgUrl:first,ocrText:'公式一'},{createSec:20,pptImgUrl:second,ocrText:'公式二'}];
const lines=[{bg:9000,ed:11000,res:'第一步'},{bg:20000,ed:25000,res:'第二步'}];
beforeEach(()=>{localStorage.clear();vi.resetAllMocks();vi.mocked(native).mockImplementation(async(method,args)=>method==='captureSlideImage'?{image:args?.url===first?firstImage:secondImage} as never:{} as never);vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}})});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
const askButton=()=>screen.getByRole<HTMLButtonElement>('button',{name:'课件切片问 AI'});
async function showPage(number:number,src:string){const img=await screen.findByRole('img',{name:`课堂切片 ${number}`});expect(img.getAttribute('src')).toBe(src);fireEvent.load(img);}

it('asks with exactly the manually displayed image and cue, without downloading it again or loading course files',async()=>{
  const ask=vi.fn(),loadFiles=vi.fn();render(<LectureSlides scope="student" recording={recording} onAi={ask} onSeek={()=>{}} loadFiles={loadFiles} positionMs={23000} lines={lines} slides={slides}/>);
  expect(screen.queryByRole('button',{name:'关联课件'})).toBeNull();expect(loadFiles).not.toHaveBeenCalled();
  await showPage(2,secondImage);
  fireEvent.click(screen.getByRole('button',{name:'上一张课件切片'}));expect(askButton().disabled).toBe(true);
  await showPage(1,firstImage);
  fireEvent.click(askButton());
  expect(native).toHaveBeenCalledWith('captureSlideImage',{scope:'student',url:first});
  expect(vi.mocked(native).mock.calls.filter(([method])=>method==='captureSlideImage')).toHaveLength(2);
  expect(ask.mock.calls[0][1]).toMatchObject({mode:'materials',args:{resourceId:'canvas:201',positionMs:10000,slideNumber:1,slideTimeMs:10000,screenshot:firstImage,recording}});
  expect(ask.mock.calls[0][1].args.text).toContain('第一步');expect(ask.mock.calls[0][1].args.text).not.toContain('公式一');expect(ask.mock.calls[0][1].args.text).not.toContain('第二步');
});

it('follows playback, preserves manual paging until resumed, and attaches the cue from full screen',async()=>{
  const ask=vi.fn();const viewAt=(positionMs:number)=><LectureSlides scope="follow" recording={recording} onAi={ask} onSeek={()=>{}} positionMs={positionMs} slides={slides}/>;
  const view=render(viewAt(11000));await showPage(1,firstImage);
  view.rerender(viewAt(23000));await showPage(2,secondImage);
  fireEvent.click(screen.getByRole('button',{name:'上一张课件切片'}));await showPage(1,firstImage);
  view.rerender(viewAt(26000));expect(screen.getByRole('img',{name:'课堂切片 1'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'恢复跟随'}));await showPage(2,secondImage);
  const fetches=vi.mocked(native).mock.calls.filter(([method])=>method==='captureSlideImage').length;
  fireEvent.click(screen.getByRole('button',{name:'全屏预览'}));expect(screen.getByRole('dialog')).toBeTruthy();
  await showPage(2,secondImage);fireEvent.click(askButton());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(vi.mocked(native).mock.calls.filter(([method])=>method==='captureSlideImage')).toHaveLength(fetches);
  expect(ask.mock.calls[0][1].args).toMatchObject({slideNumber:2,slideTimeMs:20000,positionMs:20000,screenshot:secondImage});
});

it('blocks asking until a failed load is retried and the correct image is displayed',async()=>{
  vi.mocked(native).mockRejectedValueOnce(Error('unavailable'));
  const ask=vi.fn();render(<LectureSlides scope="retry" recording={recording} onAi={ask} onSeek={()=>{}} positionMs={10000} slides={slides}/>);
  fireEvent.click(await screen.findByRole('button',{name:'重新加载'}));expect(askButton().disabled).toBe(true);
  await showPage(1,firstImage);fireEvent.click(askButton());
  expect(ask).toHaveBeenCalledOnce();expect(ask.mock.calls[0][1].args.screenshot).toBe(firstImage);
});

it('does not replace the active page with a late result or attach an absent image',async()=>{
  let resolve!: (frame:{image:string})=>void;
  vi.mocked(native).mockReturnValueOnce(new Promise(r=>{resolve=r}));
  const ask=vi.fn();render(<LectureSlides scope="missing" recording={recording} onAi={ask} onSeek={()=>{}} positionMs={0} slides={[slides[0],{createSec:20,pptImgUrl:null}]}/>);
  await waitFor(()=>expect(native).toHaveBeenCalledWith('captureSlideImage',{scope:'missing',url:first}));
  fireEvent.click(screen.getByRole('button',{name:'下一张课件切片'}));
  await act(async()=>resolve({image:firstImage}));
  expect(screen.getByText('课件画面暂不可用')).toBeTruthy();expect(screen.queryByRole('img')).toBeNull();
  expect(askButton().disabled).toBe(true);fireEvent.click(askButton());expect(ask).not.toHaveBeenCalled();
});
