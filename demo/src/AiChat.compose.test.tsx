import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,savedSettings:vi.fn().mockResolvedValue({accounts:[]}),ai:vi.fn(),native:vi.fn().mockResolvedValue({}),cancelAi:vi.fn().mockResolvedValue(undefined)}));
import * as runtime from './runtime';
import {AiChat} from './AiChat';
import {activateChatScope,flushChats} from './chatSession';
import {listConversations,newConversation,saveConversation,savedPayload} from './chatHistory';
const image='data:image/jpeg;base64,YWJj',payload={mode:'materials',args:{resourceId:'canvas:compose',positionMs:23000,text:'附近字幕',screenshot:image,sourceManifest:[{kind:'transcript',id:'canvas:compose',title:'课堂字幕'},{kind:'image',id:'canvas:compose:23000',title:'课堂截图',positionMs:23000}]}};
const props={context:'课堂提问',payload,storageScope:'compose',onTime:vi.fn(),onConfigure:vi.fn()};
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();activateChatScope('compose')});afterEach(()=>{cleanup();activateChatScope('cleanup')});
const ready=()=>waitFor(()=>expect((screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement).disabled).toBe(false));
describe('focused composer',()=>{
  it('sends the displayed suggestion directly without an adoption control',async()=>{
    const row=newConversation('compose','课堂提问',payload);row.messages=[{role:'user',content:'上一问'},{role:'assistant',content:'上一答'}];row.followUps=['为什么数字截止频率相同？'];await saveConversation(row);
    vi.mocked(runtime.ai).mockResolvedValue('频率解释');render(<AiChat {...props}/>);await ready();
    expect((screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement).placeholder).toBe('为什么数字截止频率相同？');expect(screen.queryByText('采用')).toBeNull();expect(screen.queryByRole('button',{name:'扩大输入框'})).toBeNull();expect(screen.queryByText('/ 技能 · @ 课程')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await screen.findByText('频率解释');expect(vi.mocked(runtime.ai).mock.calls[0][2]).toBe('为什么数字截止频率相同？');
  });
  it('does not restore the original image after its annotated version was sent, but accepts a new capture',async()=>{
    const source={...payload,args:{...payload.args,intentId:'capture-one'}};const row=newConversation('compose','课堂',source);const edited={...savedPayload(source),args:{...savedPayload(source).args,screenshot:'data:image/jpeg;base64,ZWRpdGVk'}};
    row.messages=[{role:'user',content:'标记后的问题'},{role:'assistant',content:'旧回答'}];row.turns=[{id:'t',messageIndex:0,payload:edited,status:'open',createdAt:1}];delete row.payload.args.screenshot;await saveConversation(row);
    const view=render(<AiChat {...props} payload={source}/>);await ready();expect(screen.queryByAltText('待发送截图')).toBeNull();view.rerender(<AiChat {...props} payload={{...source,args:{...source.args,intentId:'capture-two'}}}/>);await ready();expect(screen.getByAltText('待发送截图')).toBeTruthy();
  });
  it('keeps the answer scroll position when switching from docked to modal reading',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('很长的解释');const view=render(<AiChat {...props} onClose={()=>{}} docked/>);await ready();fireEvent.click(screen.getByRole('button',{name:'添加操作'}));fireEvent.click(screen.getByRole('button',{name:'解释这一步'}));expect(runtime.ai).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await screen.findByText('很长的解释');const messages=screen.getByLabelText('对话记录');Object.defineProperties(messages,{scrollHeight:{value:1000},clientHeight:{value:200}});messages.scrollTop=180;fireEvent.scroll(messages);view.rerender(<AiChat {...props} onClose={()=>{}} docked={false}/>);expect(screen.getByLabelText('对话记录').scrollTop).toBe(180);
  });
  it('stages the image in the composer, sends it with text and moves it into the sent turn',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('回答');const view=render(<AiChat {...props}/>);await ready();expect(screen.getByAltText('待发送截图').closest('form')).toBeTruthy();expect(screen.queryByRole('button',{name:'模型设置'})).toBeNull();expect(runtime.ai).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:'看这张图的箭头'}});fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await screen.findByText('回答');expect(vi.mocked(runtime.ai).mock.calls[0][1]).toMatchObject({screenshot:image,positionMs:23000,text:'附近字幕'});expect(vi.mocked(runtime.ai).mock.calls[0][2]).toBe('看这张图的箭头');expect(screen.queryByAltText('待发送截图')).toBeNull();expect(screen.getByAltText('已发送的截图')).toBeTruthy();
    flushChats();view.unmount();const rows=await listConversations('compose');expect(rows[0].turns?.[0].payload.args.screenshot).toBe(image);expect(rows[0].payload.args.screenshot).toBeUndefined();
  });
  it('can remove a pending screenshot without sending it or discarding the text',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('仅文字回答');render(<AiChat {...props}/>);await ready();fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:'已有问题'}});fireEvent.click(screen.getByRole('button',{name:'移除提问截图'}));expect(runtime.ai).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await waitFor(()=>expect(runtime.ai).toHaveBeenCalledOnce());expect(vi.mocked(runtime.ai).mock.calls[0][1].screenshot).toBeUndefined();expect(vi.mocked(runtime.ai).mock.calls[0][2]).toBe('已有问题');expect(vi.mocked(runtime.ai).mock.calls[0][1].sourceManifest).toEqual([{kind:'transcript',id:'canvas:compose',title:'课堂字幕'}]);
  });
  it('emerges the expand control only after multiline input and collapses cleanly on request',async()=>{
    render(<AiChat {...props}/>);await ready();const input=screen.getByRole('textbox',{name:'向学习助手提问'});
    expect(screen.queryByRole('button',{name:'扩大输入框'})).toBeNull();
    fireEvent.change(input,{target:{value:'单行问题'}});
    expect(screen.queryByRole('button',{name:'扩大输入框'})).toBeNull();
    const value='第一行问题\n'+'这是一段需要编辑的长问题。'.repeat(100);
    fireEvent.change(input,{target:{value}});
    fireEvent.click(screen.getByRole('button',{name:'扩大输入框'}));
    expect(screen.getByRole('textbox',{name:'向学习助手提问'})).toBe(input);expect(screen.queryByRole('dialog')).toBeNull();
    expect(input.closest('form')?.classList.contains('composer-expanded')).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'收起输入框'}));expect((input as HTMLTextAreaElement).value).toBe(value);expect(runtime.ai).not.toHaveBeenCalled();
  });
  it('Enter sends, Shift+Enter and IME confirmation do not submit',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('键盘回答');render(<AiChat {...props}/>);await ready();const input=screen.getByRole('textbox',{name:'向学习助手提问'});fireEvent.change(input,{target:{value:'问题\n第二行'}});fireEvent.keyDown(input,{key:'Enter',shiftKey:true});fireEvent.keyDown(input,{key:'Enter',isComposing:true});fireEvent.keyDown(input,{key:'Enter',keyCode:229});expect(runtime.ai).not.toHaveBeenCalled();fireEvent.keyDown(input,{key:'Enter'});await screen.findByText('键盘回答');expect(runtime.ai).toHaveBeenCalledTimes(1);expect(vi.mocked(runtime.ai).mock.calls[0][2]).toBe('问题\n第二行');
  });
  it('stages the selected classroom skill and its starter without sending',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('发明家回答');render(<AiChat {...props}/>);await ready();
    fireEvent.click(screen.getByRole('button',{name:'添加操作'}));
    fireEvent.click(screen.getByRole('button',{name:'选择学习 skill'}));fireEvent.click(screen.getByRole('button',{name:/发明家视角/}));fireEvent.click(screen.getByRole('button',{name:'使用发明家视角'}));
    const input=screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement;
    expect(input.value).toContain('发明家');expect(screen.getByText(/已注入.*发明家视角/)).toBeTruthy();expect(runtime.ai).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'发送问题'}));await screen.findByText('发明家回答');
    expect(vi.mocked(runtime.ai).mock.calls[0][1].learningSkillPrompt).toContain('把当前知识点还原成一个必须解决的问题');
  });
  it('keeps the input suggestion but no longer shows follow-up chips below an answer',async()=>{
    const row=newConversation('compose','课堂提问',payload);
    row.messages=[{role:'user',content:'上一问'},{role:'assistant',content:'上一答'}];
    row.followUps=['第 2 步这个边界条件不成立会怎样？','举一个具体数值例子验证这个推导'];
    await saveConversation(row);
    vi.mocked(runtime.ai).mockResolvedValue('芯片追问回答');
    render(<AiChat {...props}/>);await ready();
    const input=screen.getByRole('textbox',{name:'向学习助手提问'}) as HTMLTextAreaElement;
    expect(screen.queryByRole('group',{name:'预测后续提问'})).toBeNull();
    fireEvent.focus(input);
    expect(input.value).toBe('第 2 步这个边界条件不成立会怎样？');
    fireEvent.click(screen.getByRole('button',{name:'发送问题'}));
    await screen.findByText('芯片追问回答');
    expect(vi.mocked(runtime.ai).mock.calls[0][2]).toBe('第 2 步这个边界条件不成立会怎样？');
  });
  it('does not reattach a sent image when an entry rerenders or the panel reopens',async()=>{
    vi.mocked(runtime.ai).mockResolvedValue('已处理图片');const view=render(<AiChat {...props}/>);await ready();fireEvent.change(screen.getByRole('textbox',{name:'向学习助手提问'}),{target:{value:'说明图片'}});fireEvent.click(screen.getByRole('button',{name:'发送问题'}));expect(screen.queryByAltText('待发送截图')).toBeNull();await screen.findByText('已处理图片');view.rerender(<AiChat {...props} payload={{...payload,args:{...payload.args}}}/>);await ready();expect(screen.queryByAltText('待发送截图')).toBeNull();flushChats();view.unmount();render(<AiChat {...props}/>);await ready();expect(screen.queryByAltText('待发送截图')).toBeNull();expect(screen.getByAltText('已发送的截图')).toBeTruthy();
  });
});

it('移动输入框内的两行布局保留独立统计入口，工具收到加号下',async()=>{
 const view=render(<AiChat {...props}/>);await ready();
 const bar=view.container.querySelector('.ms-bottom-bar')!;
 for(const name of ['添加操作','切换模型与思考模式','查看上下文用量','查看速率统计','发送问题'])expect(bar.contains(screen.getByRole('button',{name}))).toBe(true);
 expect(screen.queryByRole('button',{name:'切换工作区与课程'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'添加操作'}));
 expect(screen.getByRole('button',{name:'切换工作区与课程'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'提问资料'})).toBeTruthy();
});
