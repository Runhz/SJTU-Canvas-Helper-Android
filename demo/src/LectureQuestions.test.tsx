import 'fake-indexeddb/auto';
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {LectureQuestions} from './LectureQuestions';
import {deleteConversation,newConversation,saveConversation} from './chatHistory';
const make=async(scope:string,resourceId:string,question:string,positionMs=0)=>{const row=newConversation(scope,'课堂',{mode:'materials',args:{resourceId,positionMs}});row.messages=[{role:'user',content:question}];row.turns=[{id:'turn-'+row.id,messageIndex:0,payload:row.payload,status:'open',createdAt:Date.now()}];await saveConversation(row);return row};
afterEach(cleanup);
it('seeks to the start of a lecture for a question anchored at zero',async()=>{
 await make('lecture-zero','canvas:1','开头问题',0);const seek=vi.fn();render(<LectureQuestions scope="lecture-zero" resourceId="canvas:1" positionMs={90000} onAsk={()=>{}} onSeek={seek}/>);await screen.findAllByText(/开头问题/);
 fireEvent.click(screen.getByText('回看'));expect(seek).toHaveBeenCalledWith(0);
});
it('deduplicates repeated timestamps into one badge with a count while preserving tray turns',async()=>{
 const row=newConversation('lecture-dedupe','课堂',{mode:'materials',args:{resourceId:'canvas:3',positionMs:0}});
 row.messages=[{role:'user',content:'第一问'},{role:'assistant',content:'答一'},{role:'user',content:'第二问'}];
 row.turns=[{id:'t1',messageIndex:0,payload:row.payload,status:'open',createdAt:1},{id:'t2',messageIndex:2,payload:row.payload,status:'later',createdAt:2}];
 await saveConversation(row);
 const seek=vi.fn(),view=render(<LectureQuestions scope="lecture-dedupe" resourceId="canvas:3" positionMs={0} onAsk={()=>{}} onSeek={seek}/>);
 await screen.findByText('×2');
 const dots=view.container.querySelectorAll('.lecture-question-dots > button');
 expect(dots).toHaveLength(1);
 expect(dots[0].className).toBe('later');
 fireEvent.click(dots[0]);
 expect(seek).toHaveBeenCalledWith(0);
 expect(screen.getByText(/本堂问题 · 2/)).toBeTruthy();
});
it('removes a deleted conversation from the lecture and falls back to its previous conversation',async()=>{
 const old=await make('lecture-delete','canvas:2','更早的问题');const latest=await make('lecture-delete','canvas:2','将删除的问题');latest.updatedAt=old.updatedAt+1000;await saveConversation(latest);
 render(<LectureQuestions scope="lecture-delete" resourceId="canvas:2" positionMs={0} onAsk={()=>{}} onSeek={()=>{}}/>);await screen.findAllByText(/将删除的问题/);await act(async()=>deleteConversation(latest.scope,latest.id));
 await waitFor(()=>expect(screen.queryAllByText(/将删除的问题/)).toHaveLength(0));expect((await screen.findAllByText(/更早的问题/)).length).toBeGreaterThan(0);await act(async()=>deleteConversation(old.scope,old.id));await waitFor(()=>expect(screen.queryByRole('button',{name:/继续问/})).toBeNull());
});
