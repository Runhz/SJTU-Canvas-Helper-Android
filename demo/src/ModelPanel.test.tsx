import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,native:vi.fn().mockResolvedValue({}),blankAccount:()=>({}),modelList:vi.fn(),modelCapabilities:vi.fn().mockResolvedValue({}),testModel:vi.fn()}));
import * as runtime from './runtime';
import {ModelPanel} from './NativePanels';
afterEach(()=>{cleanup();vi.clearAllMocks()});
describe('模型配置',()=>{
  it('服务返回模型后通过应用面板搜索选择，不再暴露读取预算',async()=>{
    const account={accountId:'test',token:'',cookie:'',modelKey:'fixture-only',modelUrl:'https://example.test/v1',modelName:'old'};
    const save=vi.fn().mockResolvedValue(undefined);const live={account,model:save} as unknown as Parameters<typeof ModelPanel>[0]['live'];
    vi.mocked(runtime.modelList).mockResolvedValue(['model-alpha','model-beta']);render(<ModelPanel live={live} notify={()=>{}} onDone={()=>{}}/>);
    fireEvent.click(screen.getByRole('button',{name:'获取模型列表'}));await waitFor(()=>expect(screen.getByRole('button',{name:'选择模型'})).toBeTruthy());
    fireEvent.click(screen.getByRole('button',{name:'选择模型'}));
    fireEvent.click(screen.getByRole('button',{name:'model-beta'}));
    expect(screen.queryByLabelText('AI 文件大小上限')).toBeNull();expect(screen.queryByLabelText('AI 资料上下文')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'保存模型配置'}));await waitFor(()=>expect(save).toHaveBeenCalledWith(expect.objectContaining({modelName:'model-beta'})));
  });
});

it('限定上下文范围，保存推理强度时保留独立向量配置',async()=>{
 const account={accountId:'local',modelKey:'fixture-only',modelUrl:'https://example.test/v1',modelName:'test',embeddingUrl:'https://example.test/embed',embeddingKey:'fixture-only',embeddingModel:'fixture-embedding'};
 const model=vi.fn().mockResolvedValue(undefined);
 render(<ModelPanel live={{account,model} as unknown as Parameters<typeof ModelPanel>[0]['live']} notify={()=>{}} onDone={()=>{}}/>);
 const input=screen.getByRole('spinbutton');const submit=screen.getByRole('button',{name:'保存模型配置'});
 fireEvent.change(input,{target:{value:'88'}});expect(submit.hasAttribute('disabled')).toBe(true);
 fireEvent.change(input,{target:{value:'65536'}});fireEvent.change(screen.getByRole('slider',{name:'思考强度'}),{target:{value:'3'}});fireEvent.click(submit);
 await waitFor(()=>expect(model).toHaveBeenCalledWith(expect.objectContaining({contextWindowTokens:65536,reasoningEffort:'high',embeddingModel:'fixture-embedding'})));
});
