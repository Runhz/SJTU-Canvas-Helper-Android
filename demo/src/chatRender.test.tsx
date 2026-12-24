import {afterEach, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, renderHook, screen} from '@testing-library/react';
import {useRef} from 'react';
import {useChatHistoryWindow, useStreamPreview} from './chatRender';

afterEach(() => {cleanup();vi.useRealTimers();vi.restoreAllMocks()});

function History({id, count, search=false}: {id:string; count:number; search?:boolean}) {
  const el = useRef<HTMLDivElement>(null);
  const win = useChatHistoryWindow(id, count, search, el, useRef(false));
  return <div ref={el} data-testid="viewport">
    {win.start > 0 && <button onClick={win.earlier}>更早</button>}
    {Array.from({length:count-win.start},(_,i)=>i+win.start).map(n=>
      <article key={n} data-message-index={n}>{n}</article>)}
  </div>;
}

it('bounds initial 2000-message history, anchors prepends and searches across the whole chat',()=>{
  const view=render(<History id="a" count={0}/>);
  view.rerender(<History id="a" count={2000}/>);
  expect(view.container.querySelectorAll('article')).toHaveLength(40);
  const anchor=screen.getByText('1960');
  vi.spyOn(anchor,'getBoundingClientRect').mockImplementation(()=>({top: view.container.querySelectorAll('article').length*50} as DOMRect));
  fireEvent.click(screen.getByText('更早'));
  expect(screen.getByTestId('viewport').scrollTop).toBe(2000);
  expect(screen.getByText('1960')).toBe(anchor);
  view.rerender(<History id="a" count={2001} search/>);
  expect(screen.getByText('0')).toBeTruthy();
  view.rerender(<History id="b" count={300}/>);
  expect(view.container.querySelectorAll('article')).toHaveLength(40);
  expect(screen.getByText('260')).toBeTruthy();
});

it('batches long output without starving continuous updates or holding the final answer',()=>{
  vi.useFakeTimers();
  const prefix='公式'.repeat(700);
  const hook=renderHook(({key,text,busy})=>useStreamPreview(key,text,busy),
    {initialProps:{key:'a',text:prefix,busy:true}});
  for(let i=0;i<5;i++){
    hook.rerender({key:'a',text:prefix+i,busy:true});
    expect(hook.result.current).toBe(prefix);
    act(()=>vi.advanceTimersByTime(20));
  }
  expect(hook.result.current).toBe(prefix+'4');
  hook.rerender({key:'a',text:prefix+'4完成',busy:false});
  expect(hook.result.current).toBe(prefix+'4完成');
  hook.rerender({key:'b',text:'新对话',busy:true});
  expect(hook.result.current).toBe('新对话');
  expect(vi.getTimerCount()).toBe(0);
});
