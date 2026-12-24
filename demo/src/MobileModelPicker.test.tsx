import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import type {useLiveCanvas} from './useLiveCanvas';
import {MobileModelContext,MobileModelPicker} from './MobileModelPicker';

vi.mock('./runtime',()=>({
  modelList:vi.fn().mockResolvedValue(['old-model','new-model']),
}));

const liveFor=(account:Record<string,unknown>,model=vi.fn().mockResolvedValue(undefined))=>
  ({account,model} as unknown as ReturnType<typeof useLiveCanvas>);

afterEach(()=>{cleanup();vi.clearAllMocks()});

describe('MobileModelPicker',()=>{
  it('flushes a pending effort change when the menu closes',async()=>{
    const model=vi.fn().mockResolvedValue(undefined);
    const live=liveFor({accountId:'account-a',modelKey:'key',modelUrl:'https://example.test/v1',modelName:'old-model'},model);
    const result=render(<MobileModelContext.Provider value={live}><MobileModelPicker configure={()=>{}}/></MobileModelContext.Provider>);
    fireEvent.change(screen.getByRole('slider',{name:'思考强度'}),{target:{value:'1'}});
    result.unmount();
    await waitFor(()=>expect(model).toHaveBeenCalledWith(expect.objectContaining({accountId:'account-a',reasoningEffort:'low'})));
  });

  it('does not let a pending effort write overwrite a model switch',async()=>{
    const model=vi.fn().mockResolvedValue(undefined);
    const live=liveFor({accountId:'account-a',modelKey:'key',modelUrl:'https://example.test/v1',modelName:'old-model'},model);
    render(<MobileModelContext.Provider value={live}><MobileModelPicker configure={()=>{}}/></MobileModelContext.Provider>);
    expect(screen.queryByRole('button',{name:'获取模型列表'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'选择对话模型，当前 old-model'}));
    const next=await screen.findByRole('button',{name:'new-model'});
    expect(screen.getByRole('button',{name:'获取模型列表'})).toBeTruthy();
    fireEvent.change(screen.getByRole('slider',{name:'思考强度'}),{target:{value:'1'}});
    fireEvent.click(next);
    await waitFor(()=>expect(model).toHaveBeenCalledWith(expect.objectContaining({modelName:'new-model',reasoningEffort:undefined})));
    await act(()=>new Promise(resolve=>window.setTimeout(resolve,320)));
    expect(model).toHaveBeenCalledTimes(1);
  });
});
