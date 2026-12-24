import 'fake-indexeddb/auto';
import {describe,it,expect} from 'vitest';
import {fileUnits,fileVersion,getDocument,indexFile,indexLecture,listDocuments,listNotes,saveNote,deleteNote,searchLibrary,loadLinks,saveLinks} from './studyLibrary';
import {readWorkspaceRecord} from './workspaceStore';
const file={id:'42',name:'中文课件.pptx',kind:'PPTX',size:'1 MB',updated:'今天',raw:{id:42,size:100,updatedAt:'2026-10-16',url:'https://host.test/private?token=SECRET',token:'SECRET'}};
const recording={id:'201',title:'第2讲',courseId:'7',source:'canvas' as const,materialsId:8,raw:{url:'https://private.test/?token=SECRET'}};
describe('durable learning library',()=>{
  it('removes stale lecture indexes without touching notes and never indexes slide OCR',async()=>{
    const scope='ocr-retirement';await indexLecture(scope,recording,[{bg:0,res:'旧字幕'}],[{ocrText:'仅在识别图中出现'}]);
    await saveNote({id:'retained-note',scope,courseId:'7',title:'保留',body:'用户笔记',updatedAt:0});
    expect(await searchLibrary(scope,'仅在识别图中出现',new AbortController().signal)).toEqual([]);
    await indexLecture(scope,recording,[],[{ocrText:'仅在识别图中出现'}]);
    expect(await listDocuments(scope)).toEqual([]);expect(await listNotes(scope)).toHaveLength(1);
  });
  it('keeps only explicit source page numbers, with no invented PDF pages',()=>{
    expect(fileUnits('[幻灯片 1]\n第一页\n[幻灯片 5]\n第五页')).toEqual([{page:1,text:'第一页'},{page:5,text:'第五页'}]);
    expect(fileUnits('PDF continuous text')).toEqual([{text:'PDF continuous text'}]);
  });
  it('indexes UTF-8 sources, replaces old revisions and isolates identities',async()=>{
    const scope='["学生甲","1"]';await indexFile(scope,'7',file,'[幻灯片 2]\n傅里叶变换与卷积定理');
    const saved=await getDocument(scope,'42');expect(saved?.file?.raw).not.toHaveProperty('url');expect(JSON.stringify(saved)).not.toContain('SECRET');
    const hits=await searchLibrary(scope,'傅里叶 卷积',new AbortController().signal);expect(hits).toHaveLength(1);expect(hits[0]).toMatchObject({page:2,courseId:'7',file:{id:'42'}});
    expect(await searchLibrary('["学生甲","2"]','傅里叶',new AbortController().signal)).toEqual([]);
    await indexFile(scope,'7',{...file,raw:{...file.raw,updatedAt:'2026-10-17'}},'[幻灯片 3]\n新内容');
    expect(await searchLibrary(scope,'傅里叶',new AbortController().signal)).toEqual([]);expect((await listDocuments(scope)).filter(d=>d.kind==='file')).toHaveLength(1);
    expect((await getDocument(scope,'42'))?.version).not.toBe(fileVersion(file));
  });
  it('stores searchable notes and lecture time references without authenticated URLs',async()=>{
    const scope='note-scope';await indexLecture(scope,recording,[{bg:2500,res:'微积分基本定理'}],[]);
    await saveNote({id:'note1',scope,courseId:'7',title:'积分疑问',body:'微积分推导为何成立',recording,positionMs:7000,updatedAt:0});
    const hits=await searchLibrary(scope,'微积分',new AbortController().signal);expect(hits.map(h=>h.timeMs).sort((a,b)=>a!-b!)).toEqual([2500,7000]);
    const notes=await listNotes(scope,recording);expect(notes[0].recording?.raw).toEqual({});
    await deleteNote('other','note1');expect(await listNotes(scope)).toHaveLength(1);await deleteNote(scope,'note1');expect(await listNotes(scope)).toEqual([]);
  });
  it('migrates legacy document and note indexes before search',async()=>{
    const scope='legacy-library-migration',doc={id:fileDocumentIdForTest(scope,'42'),scope,courseId:'7',title:'迁移讲义.pdf',kind:'file' as const,version:'v1',file:undefined,units:[{text:'迁移后的傅里叶定理',page:4}],updatedAt:Date.now()},note={id:'legacy-note',scope,courseId:'7',title:'旧笔记',body:'迁移后的课堂结论',updatedAt:Date.now()};
    const request=indexedDB.open('canvas-study-library',1),database=await new Promise<IDBDatabase>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onupgradeneeded=()=>{for(const name of ['documents','notes']){const store=request.result.createObjectStore(name,{keyPath:'id'});store.createIndex('scope','scope')}}});
    await new Promise<void>((resolve,reject)=>{const tx=database.transaction(['documents','notes'],'readwrite');tx.objectStore('documents').put(doc);tx.objectStore('notes').put(note);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)});
    expect(await listDocuments(scope)).toMatchObject([{id:doc.id,title:'迁移讲义.pdf'}]);expect(await listNotes(scope)).toMatchObject([{id:'legacy-note'}]);
    expect(await searchLibrary(scope,'傅里叶 课堂',new AbortController().signal)).toHaveLength(0);
    expect(await searchLibrary(scope,'傅里叶',new AbortController().signal)).toMatchObject([{page:4,title:'迁移讲义.pdf'}]);
    expect(await readWorkspaceRecord(scope,'studyDocument',doc.id)).toMatchObject({id:doc.id,units:[{text:'迁移后的傅里叶定理'}]});
    expect(await readWorkspaceRecord(scope,'studyNote','legacy-note')).toMatchObject({id:'legacy-note',body:'迁移后的课堂结论'});database.close();
  });
  it('stops a cancelled search',async()=>{
    const c=new AbortController();c.abort();await expect(searchLibrary('note-scope','微积分',c.signal)).rejects.toThrow('取消');
  });
  it('keeps independent manually confirmed links for multiple course decks',()=>{
    saveLinks('student',recording,[{fileId:'42',fileName:'第一章.pptx',version:'v1',fromMs:1000,page:2},{fileId:'43',fileName:'第二章.pptx',version:'v2',fromMs:40000}]);
    expect(loadLinks('student',recording)).toHaveLength(2);expect(loadLinks('other',recording)).toEqual([]);
    expect(loadLinks('student',{...recording,id:'202'})).toEqual([]);
  });
  it('keeps a newer note and saves a stale editor draft as a conflict copy',async()=>{
    const scope='note-conflict';await saveNote({id:'shared-note',scope,courseId:'7',title:'初稿',body:'原始内容',updatedAt:0});
    const snapshot=(await listNotes(scope))[0];
    await saveNote({...snapshot,title:'甲窗口修改',body:'甲的内容',updatedAt:snapshot.updatedAt});
    await saveNote({...snapshot,title:'乙窗口修改',body:'乙的内容',updatedAt:snapshot.updatedAt});
    const notes=await listNotes(scope);
    expect(notes).toHaveLength(2);
    expect(notes.find(note=>note.id==='shared-note')).toMatchObject({title:'甲窗口修改',body:'甲的内容'});
    expect(notes.find(note=>note.id!=='shared-note')).toMatchObject({title:'乙窗口修改（冲突副本）',body:'乙的内容'});
  });
  it('returns noteId and courseId for ordinary conversation notes without file or recording metadata',async()=>{
    const scope='plain-note-search';await saveNote({id:'plain-note',scope,courseId:'signals',title:'对话提炼',body:'奈奎斯特采样定理的条件',updatedAt:0});
    const [hit]=await searchLibrary(scope,'奈奎斯特',new AbortController().signal);
    expect(hit).toMatchObject({kind:'note',id:'plain-note',noteId:'plain-note',courseId:'signals'});
  });
});
function fileDocumentIdForTest(scope:string,fileId:string){return JSON.stringify([scope,'file',fileId])}
