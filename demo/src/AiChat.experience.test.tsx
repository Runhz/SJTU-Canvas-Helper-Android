import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,savedSettings:vi.fn().mockResolvedValue({currentId:'',accounts:[]}),modelCapabilities:vi.fn().mockResolvedValue(null),ai:vi.fn(),suggestFollowUps:vi.fn().mockResolvedValue([]),native:vi.fn(),cancelAi:vi.fn().mockResolvedValue(undefined)}));
import * as runtime from './runtime';
import {AiChat} from './AiChat';
import {activateChatScope} from './chatSession';
import {listConversations} from './chatHistory';
const payload={mode:'materials',args:{resourceId:'canvas:1',title:'电路课',text:'L 表示电感',positionMs:23000,positionLabel:'00:00:23',timePoints:[10],studyAssist:true}};
const props={context:'电路课',payload,storageScope:'experience',onTime:vi.fn(),onConfigure:vi.fn()};
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();activateChatScope('experience')});afterEach(()=>{cleanup();activateChatScope('cleanup')});
async function ready(){await waitFor(()=>expect((screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement).disabled).toBe(false))}
function sendQuestion(question='解释这一步'){
  fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:question}});
  fireEvent.click(screen.getByRole('button',{name:'发送问题'}));
}
describe('low-friction classroom assistant',()=>{
  it('sends a preset immediately, keeps follow-ups in composer suggestion without replacing a draft or appending study_meta',async()=>{
    let complete!:(s:string)=>void;vi.mocked(runtime.ai).mockImplementation(()=>new Promise(r=>complete=r));vi.mocked(runtime.suggestFollowUps).mockResolvedValue(['这个条件可以去掉吗？','能举例吗？']);render(<AiChat {...props}/>);await ready();
    sendQuestion();expect(runtime.ai).toHaveBeenCalledOnce();fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:'我已经开始写下一问'}});
    await act(async()=>complete('这是对当前电路条件的详细解释与推导说明。<study_meta>{"questions":["这个条件可以去掉吗？","能举例吗？"],"symbols":[]}</study_meta>'));
    expect(screen.queryByText(/study_meta/)).toBeNull();expect((screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement).value).toBe('我已经开始写下一问');expect(runtime.ai).toHaveBeenCalledOnce();
    await waitFor(()=>expect(runtime.suggestFollowUps).toHaveBeenCalled());
    fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:''}});fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await waitFor(()=>expect(runtime.ai).toHaveBeenCalledTimes(2));expect(vi.mocked(runtime.ai).mock.calls[1][2]).toContain('这个条件可以去掉吗？');
  });
  it('keeps one-tap feedback attached to the original answer position after moving the video context',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('解释内容');const view=render(<AiChat {...props}/>);await ready();sendQuestion();await screen.findByText('解释内容');
    view.rerender(<AiChat {...props} payload={{...payload,args:{...payload.args,positionMs:90000,positionLabel:'00:01:30',text:'另一个片段'}}}/>);await ready();
    fireEvent.click(screen.getByRole('button',{name:'更多回答操作'}));fireEvent.click(screen.getByRole('menuitem',{name:/太难了/}));await waitFor(()=>expect(runtime.ai).toHaveBeenCalledTimes(2));expect(vi.mocked(runtime.ai).mock.calls[1][1]).toEqual(expect.objectContaining({positionMs:23000,text:'L 表示电感'}));
  });
  it('marks questions and resumes from a deliberate five-second lead-in without automatically playing on close',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('回答');const onPlayback=vi.fn();render(<AiChat {...props} onPlayback={onPlayback}/>);await ready();sendQuestion();await screen.findByText('回答');fireEvent.click(screen.getByRole('button',{name:'更多回答操作'}));fireEvent.click(screen.getByRole('menuitem',{name:'稍后再看'}));await waitFor(async()=>expect((await listConversations('experience'))[0].turns?.[0].status).toBe('later'));expect(onPlayback).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'对话工具'}));fireEvent.click(screen.getByRole('menuitem',{name:'从 00:00:18 继续看'}));expect(onPlayback).toHaveBeenCalledWith(expect.objectContaining({args:expect.objectContaining({positionMs:23000})}),18000,true);
  });
  it('keeps a compact text composer without the removed speech entry and emerges expand only past one line',async()=>{
    render(<AiChat {...props}/>);await ready();const input=screen.getByRole('textbox',{name:'向学习助手提问'});
    fireEvent.change(input,{target:{value:'已有草稿'}});expect(screen.queryByRole('button',{name:'语音输入'})).toBeNull();expect(screen.queryByRole('button',{name:'扩大输入框'})).toBeNull();
    fireEvent.change(input,{target:{value:'已有草稿\n第二行补充'}});
    const expand=screen.getByRole('button',{name:'扩大输入框'});expect(expand.closest('.compose-main')).toBeTruthy();expect(expand.textContent).toBe('');fireEvent.click(expand);expect((input as HTMLTextAreaElement).value).toBe('已有草稿\n第二行补充');expect(runtime.ai).not.toHaveBeenCalled();
  });
  it('quotes selected answer text cleanly above composer without redundant button and preserves the selected source when sending',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('电感电流在有限电压下连续');const view=render(<AiChat {...props}/>);await ready();sendQuestion();const answer=await screen.findByText('电感电流在有限电压下连续');
    view.rerender(<AiChat {...props} payload={{...payload,args:{...payload.args,positionMs:90000,text:'稍后的讲解'}}}/>);await ready();
    const removeAllRanges=vi.fn(),selection=vi.spyOn(window,'getSelection').mockReturnValue({isCollapsed:false,rangeCount:1,anchorNode:answer.firstChild,focusNode:answer.firstChild,toString:()=> '有限电压下连续',getRangeAt:()=>({getBoundingClientRect:()=>({left:120,bottom:200})}),removeAllRanges} as unknown as Selection);
    try{fireEvent.pointerUp(answer);
      expect(screen.queryByRole('button',{name:'取消引用'})).toBeNull();
      fireEvent(answer.closest('article')!,new CustomEvent('yansi-quote-selection',{bubbles:true,detail:'有限电压下连续'}));expect(screen.queryByRole('button',{name:'追问'})).toBeNull();expect(screen.queryByRole('button',{name:'解释这句'})).toBeNull();expect(screen.getByRole('button',{name:'取消引用'})).toBeTruthy();expect(runtime.ai).toHaveBeenCalledTimes(1);
      fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:'为什么需要这个条件？'}});fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await waitFor(()=>expect(runtime.ai).toHaveBeenCalledTimes(2));expect(vi.mocked(runtime.ai).mock.calls[1][1]).toEqual(expect.objectContaining({positionMs:23000,text:'L 表示电感'}));expect(vi.mocked(runtime.ai).mock.calls[1][2]).toContain('有限电压下连续');
    }finally{selection.mockRestore()}
  });
});
