// @vitest-environment node
import {webcrypto} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {makeStudySyncCode,openStudySyncCipher} from './androidStudySyncCrypto';
import {resetStudySyncCloud,syncAndroidStudy,type AndroidStudySyncPort} from './androidStudySyncCore';
import {projectStudyValue} from './androidStudySyncRecords';
import type {StrictWorkspaceRow} from './workspaceStore';

const crypto=webcrypto as unknown as Crypto;
const clone=<T,>(value:T):T=>structuredClone(value);
const id='12345';
const row=(body:string,extra:Record<string,unknown>={}):StrictWorkspaceRow=>({kind:'studyNote',id:'note-origin',updatedAt:1,value:{title:'笔记',body,courseId:'6',...extra}});
const exampleReview={assignmentId:'6:7',title:'复查',submittedAt:'2026-06-01T12:00:00.000Z',status:'complete',items:[{requirement:'核对单位',detail:'结论缺少单位',status:'issue',evidence:[{quote:'COURSE FILE COPY'}]}],coverage:['PRIVATE-PATH']};
function fixture(){
  const cloud:Record<string,string>={},code=makeStudySyncCode(crypto);
  function connect(scope:string,records:StrictWorkspaceRow[]=[]){
    let rows=records;let active=true;
    const actions:string[]=[];
    const port:AndroidStudySyncPort={
      pull:async()=>{actions.push('pull');return clone(cloud);},
      publish:async(device,ciphertext)=>{actions.push('publish');cloud[device]=ciphertext;},
      read:async()=>clone(rows),
      commit:async(expected,patches)=>{
        expect(expected).toEqual(rows);actions.push('commit');
        for(const {kind,id,value} of patches){rows=rows.filter(old=>old.kind!==kind||old.id!==id);if(value!==undefined)rows.push({kind,id,value,updatedAt:2});}
      },
      active:()=>active,
    };
    return {port,actions,run:(identity=id,key=code)=>syncAndroidStudy(crypto,scope,identity,key,port),rows:(kind:string)=>rows.filter(row=>row.kind===kind),setRows:(value:StrictWorkspaceRow[])=>{rows=value;},deactivate:()=>{active=false;}};
  }
  return {cloud,connect,code};
}

describe('Android same-account study sync',()=>{
  it('restores only allowlisted data across distinct local aliases, never publishes plaintext or loses local-only fields',async()=>{
    const {cloud,connect,code}=fixture();
    const a=connect('alias-a',[row('记住梯度定义',{image:'data:image/jpeg;base64,APPLE',token:'PRIVATE-TOKEN'}),{kind:'studyDocument',id:'doc',updatedAt:1,value:{units:['RAW COURSE FILE']}},{kind:'homeworkReview',id:'review',updatedAt:1,value:exampleReview}]);
    const b=connect('alias-b');
    expect((await a.run()).published).toBe(true);expect(a.actions).toEqual(['pull','commit','publish']);
    const [[device,encrypted]]=Object.entries(cloud);
    for(const secret of ['记住梯度定义','PRIVATE-TOKEN','RAW COURSE FILE','AS1-','COURSE FILE COPY','PRIVATE-PATH'])expect(encrypted).not.toContain(secret);
    const payload=JSON.stringify(await (await openStudySyncCipher(crypto,id,code)).open(device,encrypted));
    expect(payload).toContain('记住梯度定义');
    for(const secret of ['APPLE','PRIVATE-TOKEN','RAW COURSE FILE','COURSE FILE COPY','PRIVATE-PATH'])expect(payload).not.toContain(secret);
    expect((await b.run()).changed).toBe(2);expect(b.actions).toEqual(['pull','commit']);
    expect(b.rows('studyNote')[0].value).toMatchObject({body:'记住梯度定义',scope:'alias-b'});
    expect(a.rows('studyNote')[0].value).toMatchObject({image:'data:image/jpeg;base64,APPLE'});
    expect(b.rows('homeworkReview')[0].value).toMatchObject({items:[{detail:'结论缺少单位',evidence:[]}],coverage:[expect.any(String)]});
    expect((await b.run()).changed).toBe(0);
  });
  it('fails closed with the wrong code, wrong verified identity, swapped device, or damaged ciphertext',async()=>{
    const {cloud,connect}=fixture();
    await connect('a',[row('本地')]).run();
    const b=connect('b');
    await expect(b.run(id,makeStudySyncCode(crypto))).rejects.toThrow('完整性');
    await expect(b.run('43210')).rejects.toThrow('完整性');
    const [[device,payload]]=Object.entries(cloud);
    delete cloud[device];cloud['a'.repeat(32)]=payload;
    await expect(b.run()).rejects.toThrow('完整性');
    delete cloud['a'.repeat(32)];cloud[device]=payload.replace(/^1\.[0-9a-f]/,prefix=>prefix==='1.a'?'1.b':'1.a');
    await expect(b.run()).rejects.toThrow('完整性');
    expect(b.actions).not.toContain('commit');expect(b.actions).not.toContain('publish');
  });
  it('never publishes until local commit succeeds, and retries an unconfirmed publish from durable state',async()=>{
    const {cloud,connect}=fixture();
    const a=connect('a',[row('文字')]);
    const durable=a.port.commit;
    a.port.commit=vi.fn().mockRejectedValue(Error('额度不足'));
    await expect(a.run()).rejects.toThrow('额度不足');expect(a.actions).toEqual(['pull']);
    a.port.commit=durable;
    const write=a.port.publish;
    a.port.publish=vi.fn().mockRejectedValue(Error('网络断开'));
    await expect(a.run()).rejects.toThrow('本地记录已保存');expect(a.rows('androidStudySyncMeta')).toHaveLength(1);
    a.port.publish=write;
    expect((await a.run()).published).toBe(true);expect(Object.keys(cloud)).toHaveLength(1);
    expect((await a.run()).published).toBe(false);
  });
  it('keeps deterministic conflict copies, dedupes replay, and propagates deletion markers',async()=>{
    const {connect}=fixture();const a=connect('a',[row('起点')]),b=connect('b');
    await a.run();await b.run();
    function localEdit(client:typeof a,body:string){client.setRows([...client.rows('androidStudySyncMeta'),row(body)]);}
    localEdit(a,'A 编辑');localEdit(b,'B 编辑');
    await a.run();await b.run();await a.run();
    const values=(client:typeof a)=>client.rows('studyNote').map(note=>(note.value as {body:string}).body).sort();
    expect(values(a)).toEqual(['A 编辑','B 编辑']);expect(values(a)).toEqual(values(b));
    expect((await b.run()).changed).toBe(0);
    a.setRows(a.rows('androidStudySyncMeta'));
    await a.run();await b.run();
    expect(b.rows('studyNote')).toHaveLength(0);expect(b.rows('androidStudyNoteDeletion').length).toBeGreaterThan(0);
    const c=connect('c');await c.run();expect(c.rows('studyNote')).toHaveLength(0);
  });
  it('imports a plain conversation as an openable local record and propagates its deletion',async()=>{
    const {connect}=fixture();
    const chat={title:'文字讨论',scope:'a',source:'agent',payload:{mode:'agent',args:{}},messages:[{role:'user',content:'复习积分',reasoning:'本机思路'},{role:'assistant',content:'从定义出发'}],createdAt:100,updatedAt:200,draft:'本机草稿'};
    const chatRow={id:'conversation-1',kind:'conversation',updatedAt:1,value:chat};
    expect(projectStudyValue('conversation',{...chat,payload:{mode:'agent',args:{screenshot:'IMAGE'}}})).toBeUndefined();
    expect(projectStudyValue('conversation',{...chat,messages:[{role:'user',content:'https://private.invalid'}]})).toBeUndefined();
    const a=connect('a',[chatRow]),b=connect('b');await a.run();await b.run();
    expect(b.rows('conversation')[0].value).toMatchObject({scope:'b',id:chatRow.id,payload:{mode:'agent',args:{}},draft:'',messages:[{role:'user',content:'复习积分'},{role:'assistant',content:'从定义出发'}]});
    expect(JSON.stringify(b.rows('conversation'))).not.toContain('本机');
    a.setRows(a.rows('androidStudySyncMeta'));await a.run();await b.run();
    expect(b.rows('conversation')).toHaveLength(0);expect(b.rows('androidStudyConversationDeletion')).toMatchObject([{id:chatRow.id,value:true}]);
  });
  it('merges completed exam history and preserves a local-only attempt',async()=>{
    const {connect}=fixture();const attempt={drafts:['PRIVATE DRAFT'],photo:'DO NOT EXPORT'};
    function exam(id:string,score:number,at:number):StrictWorkspaceRow{return {id:'6',kind:'examTask',updatedAt:1,value:{courseId:'6',version:1,history:[{id,score,at,max:6}],attempt}};}
    const a=connect('a',[exam('a',4,20)]),b=connect('b',[exam('b',2,10)]),c=connect('c');
    await a.run();await b.run();await c.run();
    expect(b.rows('examTask')[0].value).toMatchObject({attempt,history:[{id:'a'},{id:'b'}]});
    expect(c.rows('examTask')[0].value).not.toHaveProperty('attempt');
    expect(c.rows('examTask')[0].value).toMatchObject({history:[{id:'a'},{id:'b'}]});
  });
  it('continues a remote exam without exporting drafts, and merges concurrent graded questions',async()=>{
    const {connect}=fixture();
    const questions=['积分','极限','微分'].map(topic=>({topic,prompt:`说明${topic}的条件。`}));
    const original={id:'round-1',startedAt:10,progressAt:10,focus:'第 2 章',sources:['本课资料'],questions,grades:[null,null,null],drafts:['仅本机草稿','','']};
    const row=(attempt:unknown):StrictWorkspaceRow=>({id:'6',kind:'examTask',updatedAt:1,value:{courseId:'6',version:1,history:[],attempt}});
    const a=connect('a',[row(original)]),b=connect('b');
    await a.run();await b.run();
    expect(b.rows('examTask')[0].value).toMatchObject({attempt:{id:'round-1',questions,drafts:['','',''],grades:[null,null,null]}});
    const grade={score:1,feedback:'补充定义',reference:'按条件检查',input:'text'};
    const replace=(client:typeof a,attempt:unknown)=>client.setRows([...client.rows('androidStudySyncMeta'),row(attempt)]);
    replace(a,{...original,grades:[grade,null,null],progressAt:20});
    replace(b,{...original,drafts:['','',''],grades:[null,grade,null],progressAt:30});
    await a.run();await b.run();await a.run();
    expect(a.rows('examTask')[0].value).toMatchObject({attempt:{grades:[grade,grade,null],drafts:original.drafts}});
    expect(b.rows('examTask')[0].value).toMatchObject({attempt:{grades:[grade,grade,null],drafts:['','','']}});
    expect((await a.run()).published).toBe(false);
  });
  it('preserves independent local and remote rounds for explicit resumption',async()=>{
    const {connect}=fixture();
    const row=(id:string,startedAt:number):StrictWorkspaceRow=>({id:'6',kind:'examTask',updatedAt:1,value:{courseId:'6',version:1,history:[],attempt:{id,startedAt,focus:id,sources:[],questions:[1,2,3].map(n=>({topic:`题 ${n}`,prompt:'给出推导'})),grades:[null,null,null],drafts:['仅本机','','']}}});
    const a=connect('a',[row('甲',1)]),b=connect('b',[row('乙',2)]);
    await a.run();await b.run();await a.run();
    expect(a.rows('examTask')[0].value).toMatchObject({attempt:{id:'甲',drafts:['仅本机','','']},resumeBackups:[{id:'乙',drafts:['','','']}]});
    expect(b.rows('examTask')[0].value).toMatchObject({attempt:{id:'乙',drafts:['仅本机','','']},resumeBackups:[{id:'甲',drafts:['','','']}]});
  });
  it('syncs only supported study preference fields without cloning competing values',async()=>{
    const {connect}=fixture();
    const pref=(id:string,value:unknown):StrictWorkspaceRow=>({id,kind:'studyPreferences',updatedAt:1,value:{version:1,value}});
    const a=connect('a',[pref('term','all'),pref('modelKey','secret'),pref('pinnedCourses',['6','4'])]);
    const b=connect('b',[pref('term','current'),pref('hiddenCourses',['7'])]);
    await a.run();await b.run();await a.run();
    const values=(client:typeof a)=>client.rows('studyPreferences').filter(row=>row.id!=='modelKey').sort((x,y)=>x.id.localeCompare(y.id)).map(row=>[row.id,row.value]);
    expect(values(a)).toEqual(values(b));
    expect(values(b).map(entry=>entry[0])).toEqual(['hiddenCourses','pinnedCourses','term']);
    expect(b.rows('studyPreferences')).toContainEqual(expect.objectContaining({id:'pinnedCourses',value:{version:1,value:['6','4']}}));
    expect((await a.run()).published).toBe(false);
  });
  it('rejects inline secrets and never starts a publish once the account changes',async()=>{
    expect(projectStudyValue('studyNote',row('Canvas token: SECRET').value)).toBeUndefined();
    expect(projectStudyValue('studyNote',row('![file](data:image/png;base64,AA==)').value)).toBeUndefined();
    const {connect}=fixture(),device=connect('a',[row('有效文本')]);
    const durable=device.port.commit;
    device.port.commit=async(...args)=>{await durable(...args);device.deactivate();};
    await expect(device.run()).rejects.toThrow('账号已切换');
    expect(device.actions).toEqual(['pull','commit']);
  });
  it('compacts superseded edits so repeated saves never hit the 300-operation cap',async()=>{
    const {cloud,connect,code}=fixture(),client=connect('a',[row('第 0 版')]);
    for(let index=1;index<=302;index++){
      client.setRows([...client.rows('androidStudySyncMeta'),row(`第 ${index} 版`)]);
      await client.run();
    }
    expect((await client.run()).published).toBe(false);
    const [[device,cipher]]=Object.entries(cloud);
    const payload=await (await openStudySyncCipher(crypto,id,code)).open(device,cipher);
    expect((payload as {ops:{value:{body:string}}[]}).ops).toHaveLength(1);
    expect((payload as {ops:{value:{body:string}}[]}).ops[0].value.body).toBe('第 302 版');
  });
  it('reports explicit skip reasons for oversized notes, long conversations, and links',async()=>{
    const {connect}=fixture();
    const messages=Array.from({length:41},(_,index)=>({role:index%2?'assistant':'user',content:`消息 ${index}`}));
    const base={scope:'a',source:'agent',payload:{mode:'agent',args:{}},createdAt:100,updatedAt:200,draft:'',interrupted:false};
    const rows= [
      row('x'.repeat(12001)),
      {id:'too-many',kind:'conversation',updatedAt:1,value:{...base,title:'太多消息',messages}},
      {id:'linked',kind:'conversation',updatedAt:1,value:{...base,title:'带链接',messages:[{role:'user',content:'https://private.example'},{role:'assistant',content:'正常回答'}]}},
    ] as StrictWorkspaceRow[];
    const result=await connect('a',rows).run();
    expect(result.skipped).toBe(3);
    expect(result.skippedReasons).toEqual(expect.arrayContaining([
      {reason:'笔记正文超过 12000 字符',count:1},
      {reason:'对话超过 40 条消息',count:1},
      {reason:'用户消息包含链接、附件、图片或长编码内容',count:1},
    ]));
  });
  it('round-trips course mistakes through wrongAnswer and propagates deletion',async()=>{
    const {connect}=fixture();
    const wrong={id:'wrong-course-1',course_id:'signals',course_name:'通信原理',title:'采样定理',question:'如何避免混叠？',my_mistake:'漏掉滤波',correct_analysis:'采样前抗混叠滤波。',tags:['概念混淆'],mastery:'reviewing',review_count:2,created_at:100,last_reviewed_at:200,next_review_at:300,source:'manual',assignmentId:'signals:course-wrong-course-1',reviewId:'course:wrong-course-1'};
    const a=connect('a',[{id:wrong.id,kind:'wrongAnswer',updatedAt:1,value:wrong}]),b=connect('b');
    await a.run();await b.run();
    expect(b.rows('wrongAnswer')[0].value).toMatchObject({course_id:'signals',title:'采样定理',my_mistake:'漏掉滤波',correct_analysis:'采样前抗混叠滤波。',mastery:'reviewing',review_count:2});
    a.setRows(a.rows('androidStudySyncMeta'));await a.run();await b.run();
    expect(b.rows('wrongAnswer')).toHaveLength(0);
  });
  it('clears every old cloud slot, resets local sync state, and republishes without losing local records',async()=>{
    const {cloud,connect}=fixture(),a=connect('a',[row('必须保留')]);
    await a.run();
    const newCode=makeStudySyncCode(crypto);
    expect(await resetStudySyncCloud(crypto,'a',id,newCode,a.port)).toEqual({cleared:1});
    expect(a.rows('studyNote')).toHaveLength(1);
    expect(a.rows('androidStudySyncMeta')).toHaveLength(0);
    const newCipher=await openStudySyncCipher(crypto,id,newCode);
    for(const [device,cipher] of Object.entries(cloud)){
      expect(await newCipher.open(device,cipher)).toEqual({version:1,ops:[]});
    }
    expect((await a.run(id,newCode)).published).toBe(true);
    const exported=await Promise.all(Object.entries(cloud).map(async([device,cipher])=>({device,payload:await newCipher.open(device,cipher)})));
    expect(JSON.stringify(exported)).toContain('必须保留');
  });
});
