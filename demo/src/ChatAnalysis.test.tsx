import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { applyTraceEvent, createInitialTrace } from './agent/types';
import { placeDownloads, restoreChatActivity } from './chatActivity';
import { ChatAnalysis, ChatTimeline } from './ChatAnalysis';

it('renders reasoning and a single compact tool line in stream order', () => {
  const before = '先定位原文公式。';
  const after = '正文证实均值有衰减。';
  const trace = applyTraceEvent(createInitialTrace('general'), {
    type: 'tool_done', id: 'lookup', arguments:{page:33}, name: 'fetch_webpage', label: '读取附录公式', ok: true, summary: '命中式（33）',
  });
  render(<ChatAnalysis text={before + after} trace={trace} defaultOpen
    activity={[{kind:'reasoning',end:before.length},{kind:'tool',id:'lookup'},{kind:'reasoning',end:before.length+after.length}]} />);
  const card = screen.getByLabelText('模型思考');
  const rows = [...card.querySelectorAll('.reasoning-content, .chat-activity-tool')];
  expect(rows.map(row => row.textContent)).toEqual([before,'读取附录公式完成',after]);
  expect(card.textContent).not.toContain('命中式');
  (rows[1] as HTMLElement).click();
  expect(card.querySelector('details[open] pre')?.textContent).toBe(JSON.stringify({page:33},null,2));
});

it('hides tool feedback and retrieval sources or intermediate downloads', () => {
  const trace = applyTraceEvent(createInitialTrace('general'), {
    type:'tool_done', id:'t', name:'subtitle_markdown', label:'整理字幕', ok:true, summary:'已核对两门课',
  });
  const zip = '[下载课程字幕 ZIP](./api/v1/artifacts/subtitles_'+'a'.repeat(32)+'.zip)';
  const md = '[清洗稿](./api/v1/artifacts/result_a.md)';
  const props = {body:zip+'\n\n'+md, text:'', trace:{...trace,citations:[{title:'涵鹿记忆',source:'agent'}]},
    defaultOpen:true, renderBody:(text:string)=><b>{text}</b>};
  const {container,rerender}=render(<ChatTimeline {...props}/>);
  expect(container.textContent).not.toContain('已核对两门课');
  expect(container.textContent).not.toMatch(/参考来源|涵鹿记忆|\.zip/);
  expect(container.textContent).toContain(md);
  rerender(<ChatTimeline {...props} question="保留原始字幕 ZIP 和清洗稿" />);
  expect(container.textContent).toContain(zip);
  rerender(<ChatTimeline {...props} body={zip} />);
  expect(container.textContent).toContain(zip);
});

it('restores interleaved output and avoids duplicate artifact links', () => {
  const activity=restoreChatActivity([{kind:'reasoning',end:1,answerAt:2},{kind:'reasoning',end:2,answerAt:4}],2);
  const {container}=render(<ChatTimeline body="开头中间结尾" text="甲乙" activity={activity} defaultOpen
    renderBody={text=><b>{text}</b>} />);
  expect([...container.querySelectorAll('b,.reasoning-content')].map(e=>e.textContent)).toEqual(['开头','甲','中间','乙','结尾']);
  const markdown='[下载](./api/v1/artifacts/result_a.md)';
  const result=placeDownloads('开头中间结尾',[{at:2,markdown}],activity);
  expect(result.body).toBe('开头\n\n'+markdown+'\n\n中间结尾');
  expect(result.events[1].answerAt).toBe(result.body.indexOf('结尾'));
  const original='前[正文链接](/api/v1/artifacts/result_a.md)后';
  expect(placeDownloads(original,[{at:0,markdown}],activity).body).toBe(original);
});

it('only orbits before the first visible response', () => {
  const props = {active:true,text:'',body:'',renderBody:(body:string)=>body};
  const {container,rerender}=render(<ChatTimeline {...props}/>);
  expect(container.querySelectorAll('.waiting-orbit i')).toHaveLength(3);
  rerender(<ChatTimeline {...props} body="正文"/>);
  expect(container.querySelector('.waiting-orbit')).toBeNull();
  rerender(<ChatTimeline {...props} text="开始推导"/>);
  expect(container.querySelector('.waiting-orbit')).toBeNull();
  rerender(<ChatTimeline {...props} active={false}/>);
  expect(container.querySelector('.waiting-orbit')).toBeNull();
});
