import 'fake-indexeddb/auto';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import {AssistantHome} from './AssistantHome';
import {requestNoteOpen} from './noteNavigation';
import {saveNote} from './studyLibrary';

afterEach(()=>{cleanup();sessionStorage.clear()});

describe('global search note navigation',()=>{
  it('opens the requested note even when the assistant workspace mounts after the request',async()=>{
    await saveNote({id:'cold-note',scope:'note-cold',courseId:'7',title:'冷启动笔记',body:'冷启动也能打开的正文',updatedAt:Date.now()});
    requestNoteOpen('cold-note');
    render(<AssistantHome scope="note-cold" onOpen={vi.fn()}/>);
    const dialog=await screen.findByRole('dialog');
    expect(await within(dialog).findByText('笔记 · 只读预览')).toBeTruthy();
    expect(within(dialog).getByText('冷启动也能打开的正文')).toBeTruthy();
    expect(sessionStorage.getItem('yansi-pending-note')).toBeNull();
  });
});
