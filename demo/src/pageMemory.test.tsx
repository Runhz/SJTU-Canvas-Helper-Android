import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
vi.mock('./CanvasWater',()=>({createCanvasWater:()=>({setFill:vi.fn(),impulse:vi.fn(),dispose:vi.fn()})}));
import App from './App';
import {accountScope,decodeLecture,decodePage,lectureMemoryKey} from './pageMemory';
beforeEach(()=>{Object.defineProperty(window,'innerWidth',{value:393,configurable:true});localStorage.clear();window.scrollTo=vi.fn();vi.useFakeTimers();});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers();});
describe('page memory',()=>{
  it('keeps course section, search and scroll when switching pages and after restarting',()=>{
    const view=render(<App/>);
    fireEvent.click(screen.getByRole('button',{name:'课程'}));fireEvent.click(screen.getByRole('button',{name:/CS3310.*计算机网络/}));
    fireEvent.change(screen.getByRole('textbox',{name:'搜索课程资料'}),{target:{value:'.pdf'}});
    const main=screen.getByRole('main');main.scrollTop=200;fireEvent.scroll(main);
    fireEvent.click(screen.getByRole('button',{name:'下载'}));fireEvent.click(screen.getByRole('button',{name:'课程'}));
    expect((screen.getByRole('textbox',{name:'搜索课程资料'}) as HTMLInputElement).value).toBe('.pdf');expect(main.scrollTop).toBe(200);
    fireEvent.click(screen.getByRole('button',{name:'课程大纲'}));view.unmount();
    render(<App/>);expect(screen.getByRole('button',{name:'课程大纲'}).classList.contains('selected')).toBe(true);
  });
  it('restores video position, subtitles and speed when returning from another tab',()=>{
    render(<App/>);fireEvent.click(screen.getByRole('button',{name:'录播'}));fireEvent.click(screen.getByRole('button',{name:/计算机网络.*查看录播/}));
    fireEvent.change(screen.getByRole('slider',{name:'播放进度'}),{target:{value:'24'}});fireEvent.click(screen.getByRole('tab',{name:'同步字幕'}));
    fireEvent.change(screen.getByRole('textbox',{name:'搜索字幕'}),{target:{value:'路由'}});
    fireEvent.change(screen.getByRole('combobox',{name:'播放倍速'}),{target:{value:'1.5'}});
    fireEvent.click(screen.getByRole('button',{name:'课程'}));fireEvent.click(screen.getByRole('button',{name:'录播'}));
    expect((screen.getByRole('slider',{name:'播放进度'}) as HTMLInputElement).value).toBe('24');expect((screen.getByRole('combobox',{name:'播放倍速'}) as HTMLSelectElement).value).toBe('1.5');
    expect((screen.getByRole('textbox',{name:'搜索字幕'}) as HTMLInputElement).value).toBe('路由');
  });
  it('loads real lecture captions on demand and isolates playback between two originals',async()=>{
    const request=vi.fn().mockResolvedValue({ok:true,json:async()=>({lines:[[0,9000,'packet switching','分组交换']]})});
    vi.stubGlobal('fetch',request);
    const view=render(<App/>);
    fireEvent.click(screen.getByRole('button',{name:'录播'}));
    expect(request.mock.calls.some(([url])=>String(url).includes('media/ocw/'))).toBe(false);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/计算机网络.*查看录播/}));});
    expect(view.container.querySelector('video')?.getAttribute('src')).toContain('/ocw/a7-');
    expect(screen.getAllByText(/packet switching/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('slider',{name:'播放进度'}),{target:{value:'230'}});
    expect(screen.getByText('分组交换')).toBeTruthy();
    expect(view.container.querySelector('track')?.getAttribute('src')).toMatch(/\.vtt$/);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/以太网与介质访问控制/}));});
    expect((screen.getByRole('slider',{name:'播放进度'}) as HTMLInputElement).value).toBe('0');
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:/分组交换与数据报首部/}));});
    expect((screen.getByRole('slider',{name:'播放进度'}) as HTMLInputElement).value).toBe('230');
  });
  it('validates corrupt state and excludes URLs from recording memory',()=>{
    expect(decodePage({tab:'bad',courseSection:'bad'}).tab).toBe('dashboard');
    expect(decodeLecture({courseId:'1',selected:{id:'2',title:'课堂',source:'canvas',courseId:'1',materialsId:3,raw:{url:'private'}}}).selected?.raw).toEqual({});
    expect(accountScope({accountId:'same',identityId:'1'} as never)).not.toBe(accountScope({accountId:'same',identityId:'2'} as never));
    expect(lectureMemoryKey('["same","1"]','left')).toBe('canvas-lecture-v1:["same","1"]');
    expect(lectureMemoryKey('["same","1"]','right')).toBe('canvas-lecture-v1:["same","1"]:right');
  });
});
