import 'fake-indexeddb/auto';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {LazyMotion,domMax} from 'motion/react';

vi.mock('./agent/localSandbox',()=>({listSandboxFiles:vi.fn(),readSandboxFile:vi.fn(),writeSandboxFile:vi.fn()}));

import {listSandboxFiles,readSandboxFile,writeSandboxFile} from './agent/localSandbox';
import {mergeTransferPack,planTransferRows,projectTransferValue,Today} from './MobileSpace';
import {readWorkspaceRecord,writeWorkspaceRecord,type StrictWorkspaceRow} from './workspaceStore';

beforeEach(()=>{localStorage.clear();vi.clearAllMocks();Object.defineProperty(window,'scrollTo',{value:vi.fn(),writable:true});});
afterEach(()=>{cleanup();localStorage.clear();});

describe('focus clock',()=>{
  it('returns to 25 minutes at expiry, emits completion, and can be started again',async()=>{
    const scope='focus-expiry';localStorage.setItem(`focus:${scope}`,String(Date.now()-1000));localStorage.setItem(`focus:${scope}left`,'0');
    const complete=vi.fn();window.addEventListener('yansi-focus-complete',complete);
    try{
      render(<LazyMotion features={domMax}><Today scope={scope} assignments={[]}/></LazyMotion>);
      await waitFor(()=>expect(screen.getByText('25:00')).toBeTruthy());
      expect(screen.getByRole('button',{name:'开始专注'})).toBeTruthy();
      expect(complete).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button',{name:'开始专注'}));
      expect(screen.getByRole('button',{name:'暂停专注'})).toBeTruthy();
      expect(Number(localStorage.getItem(`focus:${scope}`))).toBeGreaterThan(Date.now());
    }finally{window.removeEventListener('yansi-focus-complete',complete);}
  });

  it('recovers an already expired stored timer and restarts from 1500 seconds',async()=>{
    const scope='focus-stale';localStorage.setItem(`focus:${scope}`,String(Date.now()-5000));localStorage.setItem(`focus:${scope}left`,'0');
    render(<LazyMotion features={domMax}><Today scope={scope} assignments={[]}/></LazyMotion>);
    await waitFor(()=>expect(screen.getByText('25:00')).toBeTruthy());
    fireEvent.click(screen.getByRole('button',{name:'开始专注'}));
    expect(screen.getByText('25:00')).toBeTruthy();
    expect(screen.getByRole('button',{name:'暂停专注'})).toBeTruthy();
  });
});

describe('LAN transfer preservation and conflicts',()=>{
  it('keeps note images, conversation context, attachments, and drafts while removing credentials',()=>{
    const note=projectTransferValue('studyNote','note-1',{title:'笔记',body:'正文',image:'data:image/jpeg;base64,QUJD',file:{id:'42',name:'讲义.pdf',raw:{url:'https://private.invalid/token=secret'}},token:'PRIVATE'});
    expect(note).toMatchObject({title:'笔记',body:'正文',image:'data:image/jpeg;base64,QUJD',file:{id:'42',name:'讲义.pdf'}});
    expect(JSON.stringify(note)).not.toContain('PRIVATE');expect(JSON.stringify(note)).not.toContain('private.invalid');

    const chat=projectTransferValue('conversation','chat-1',{title:'对话',payload:{mode:'agent',args:{text:'上下文',file:{id:42},documents:[{id:'42',text:'附件正文'}]}},messages:[{role:'user',content:'问题'},{role:'assistant',content:'回答'}],turns:[{id:'turn',payload:{mode:'agent',args:{text:'轮次上下文'}}}],draft:'尚未发送的草稿',token:'PRIVATE'});
    expect(chat).toMatchObject({draft:'尚未发送的草稿',payload:{args:{text:'上下文',file:{id:42},documents:[{text:'附件正文'}]}},turns:[{id:'turn'}]});
    expect(JSON.stringify(chat)).not.toContain('PRIVATE');
  });

  it('skips identical same-ID rows and creates a conflict copy for different content',()=>{
    const existingValue={id:'c1',scope:'local',title:'旧对话',payload:{mode:'agent',args:{}},messages:[{role:'user',content:'问题'}],draft:'本机草稿'};
    const existing:StrictWorkspaceRow[]=[{kind:'conversation',id:'c1',updatedAt:1,value:existingValue}];
    const identical=planTransferRows(existing,[{kind:'conversation',id:'c1',value:{...existingValue,scope:'remote',updatedAt:99}}],'local');
    expect(identical).toMatchObject({added:0,conflicts:0,patches:[]});
    const changed=planTransferRows(existing,[{kind:'conversation',id:'c1',value:{...existingValue,messages:[{role:'user',content:'不同问题'}],draft:'对方草稿'}}],'local');
    expect(changed).toMatchObject({added:0,conflicts:1});
    expect(changed.patches[0].id).toContain('c1-conflict-');
    expect(changed.patches[0].value).toMatchObject({title:'旧对话（冲突副本）',draft:'对方草稿'});
    expect(changed.patches[0].id).not.toBe('c1');
  });

  it('imports a conflict copy and renames a same-name file with different contents',async()=>{
    const scope='transfer-merge';
    await writeWorkspaceRecord(scope,'conversation','c1',{id:'c1',scope,title:'本机对话',payload:{mode:'agent',args:{}},messages:[{role:'user',content:'问题'}],draft:'本机草稿'});
    vi.mocked(listSandboxFiles).mockResolvedValue({stats:{totalFiles:2,totalBytes:7,workspaceBytes:7},files:[
      {path:'/workspace/收到的文件/讲义.pdf',name:'讲义.pdf',size:3,readonly:false},
      {path:'/workspace/收到的文件/相同.txt',name:'相同.txt',size:4,readonly:false},
    ] as never});
    vi.mocked(readSandboxFile).mockImplementation(async(_scope,path)=>({name:String(path).split('/').pop()||'',content:path.endsWith('相同.txt')?'U0FNRQ==':'T0xE',truncated:false}) as never);
    vi.mocked(writeSandboxFile).mockResolvedValue(undefined as never);
    const result=await mergeTransferPack(scope,{rows:[
      {kind:'conversation',id:'c1',value:{id:'c1',scope:'remote',title:'对方对话',payload:{mode:'agent',args:{}},messages:[{role:'user',content:'不同问题'}],draft:'对方草稿'}},
    ],files:[
      {name:'讲义.pdf',data:'TkVX'},
      {name:'相同.txt',data:'U0FNRQ=='},
    ]});
    expect(result).toMatchObject({added:0,conflicts:1,files:1,renamed:1});
    expect(writeSandboxFile).toHaveBeenCalledWith(scope,'/workspace/收到的文件/讲义 (1).pdf',expect.objectContaining({base64:'TkVX'}));
    expect(writeSandboxFile).toHaveBeenCalledTimes(1);
    expect(await readWorkspaceRecord<{title:string}>(scope,'conversation',result.patches[0].id)).toMatchObject({title:'对方对话（冲突副本）'});
  });
});
