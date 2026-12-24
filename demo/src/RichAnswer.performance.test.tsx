import {render, cleanup, fireEvent} from '@testing-library/react';
import {it,expect,vi,afterEach} from 'vitest';
import {RichAnswer} from './RichAnswer';

vi.mock('./cloud/clipboard', () => ({copyText: async () => false}));
const parses = vi.hoisted(() => vi.fn());
vi.mock('react-markdown', async importOriginal => {
  const {default: Markdown} = await importOriginal<typeof import('react-markdown')>();
  return {default: (props: Parameters<typeof Markdown>[0]) => {
    parses();
    return <Markdown {...props}/>;
  }};
});
afterEach(cleanup);

it('measures history while the last message streams',()=>{
  const history=Array.from({length:24},(_,i)=>'第'+i+'节 **推导** $x^2+y^2=z^2$ [时间](#video=01:20)\n\n```ts\nconst a = 1;\n```');
  const seek=vi.fn();
  const view=(n:number)=><>{history.map((text,i)=><RichAnswer key={i} text={text} onTime={href=>seek(n,i,href)}/>)}<RichAnswer text={'生成中 '+n}/></>;
  const ui=render(view(0));
  parses.mockClear();
  const timings=[];
  for(let n=1;n<=16;n++){
    const start=performance.now();
    ui.rerender(view(n));
    timings.push(performance.now()-start);
  }
  expect(ui.container.querySelectorAll('.katex').length).toBe(24);
  expect(ui.container.querySelectorAll('.time-link').length).toBe(24);
  expect(ui.container.textContent).toContain('生成中 16');
  expect(parses).toHaveBeenCalledTimes(16);
  fireEvent.click(ui.container.querySelectorAll('.time-link')[3]);
  expect(seek).toHaveBeenCalledWith(16,3,'#video=01:20');
  console.log('median ms',timings.sort((a,b)=>a-b)[8]);
});

it('does not report a successful copy when clipboard access failed', async () => {
  const ui=render(<RichAnswer text={'```ts\nconst n = 1\n```'}/>);
  fireEvent.click(ui.getByRole('button',{name:'复制代码'}));
  expect(await ui.findByRole('button',{name:'复制失败，请重试'})).toBeTruthy();
});
