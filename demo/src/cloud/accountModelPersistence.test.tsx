import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cloudApi, applyAccountModel, clearSessionModels, loadZhiyuanOverrides, type AccountModelProfile } from './cloudApi';
import { getCloudState, refreshAccountModel } from './cloudStore';
import { ZhiyuanConfigModal } from './ZhiyuanConfigModal';

afterEach(() => {
  cleanup();
  clearSessionModels();
  vi.restoreAllMocks();
});

it('stores custom settings by default for signed-in users and restores without returning a key', async () => {
  const state = getCloudState();
  state.authStatus = {account:{tenant_id:'test-owner',can_save_connections:true}} as typeof state.authStatus;
  vi.spyOn(cloudApi,'models').mockResolvedValue({ok:true,source:'test',base_url:'',latency_ms:0,models:[],error:null});
  vi.spyOn(cloudApi,'healthz').mockRejectedValue(new Error('offline'));
  const profile: AccountModelProfile = {
    base_url:'https://api.deepseek.com/v1',model:'deepseek-chat',model_ids:['deepseek-chat'],
    vision_model:'',context_tokens:65000,model_profiles:{},
  };
  const save = vi.spyOn(cloudApi,'saveAccountModel').mockResolvedValue({profile});
  const close=vi.fn();
  render(<ZhiyuanConfigModal open onClose={close}/>);
  fireEvent.click(screen.getByRole('button',{name:'DeepSeek'}));
  expect((screen.getByLabelText(/加密保存到砚思账号/) as HTMLInputElement).checked).toBe(true);
  fireEvent.change(screen.getByLabelText(/API Key（自定义/),{target:{value:'test-only-key'}});
  fireEvent.click(screen.getByRole('button',{name:'保存完成'}));
  await waitFor(()=>expect(close).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({api_key:'test-only-key'}));
  expect(JSON.stringify(sessionStorage)).not.toContain('test-only-key');
  expect(JSON.stringify(localStorage)).not.toContain('test-only-key');
  clearSessionModels();
  expect(loadZhiyuanOverrides('custom')).toBeUndefined();
  applyAccountModel(profile);
  expect(loadZhiyuanOverrides()).toMatchObject({accountManaged:true,customModel:'deepseek-chat',apiKey:'',contextWindowTokens:65000});
});

it('recovers a saved model on demand and distinguishes an empty profile from a network error', async () => {
  const state = getCloudState();
  const auth = state.authStatus = {account:{tenant_id:'test-owner',can_save_connections:true}} as NonNullable<typeof state.authStatus>;
  const get = vi.spyOn(cloudApi,'getAccountModel').mockResolvedValueOnce({profile:null})
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({profile:{base_url:'https://example.org/v1',model:'example',model_ids:['example'],vision_model:'',model_profiles:{}}});
  expect(await refreshAccountModel(auth)).toBe('missing');
  expect(await refreshAccountModel(auth)).toBe('unavailable');
  expect(await refreshAccountModel(auth)).toBe('restored');
  expect(loadZhiyuanOverrides('custom')?.customModel).toBe('example');
  expect(await refreshAccountModel(null)).toBe('unavailable');
  expect(loadZhiyuanOverrides('custom')?.customModel).toBe('example');
  expect(get).toHaveBeenCalledTimes(3);
});
