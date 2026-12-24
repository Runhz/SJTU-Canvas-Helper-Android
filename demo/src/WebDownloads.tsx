import { useState } from 'react';
import { ArrowDownToLine, ChevronRight, FolderOpen, RefreshCw, Trash2, X } from 'lucide-react';
import * as m from 'motion/react-m';
import type { DownloadTask } from './domain';
import { FileTypeBadge } from './fileTypeBadge';
import { JELLY_SPRING, JELLY_TAP } from './motionPresets';
import './webDownloads.css';

type Action = (row: DownloadTask) => void;
export function WebDownloads({rows,real,course,open,save,remove,clear,visit}:{
  rows: DownloadTask[];real:boolean;course:(id:string)=>string;
  open:Action;save:Action;remove:Action;clear:()=>void;visit:()=>void;
}) {
  const [filter,setFilter]=useState('all');
  const [query,setQuery]=useState('');
  const tabs=[['all','全部'],['running','进行中'],['completed','已完成'],['failed','未完成']];
  const matches=(t:DownloadTask,id:string)=>id==='all'||t.status===id||(id==='failed'&&t.status==='cancelled');
  const shown=rows.filter(t=>matches(t,filter)&&(t.name+' '+course(t.courseId)).toLowerCase().includes(query.trim().toLowerCase())).reverse();
  return <section className="web-files motion-view" aria-label="下载中心">
    <header><div><h1>下载中心</h1>
      <p>{real?'本标签页的课程文件 · 点击文件名在线阅读':'示例课程资料与录播 · 点击文件名预览或播放'}</p></div>
      <button type="button" className="text-button" disabled={!rows.some(t=>t.status!=='running')} onClick={clear}>清理记录</button>
    </header>
    <div className="web-files-tools">
      <div>{tabs.map(([id,label])=><m.button type="button" key={id} aria-pressed={filter===id}
        whileTap={JELLY_TAP} transition={JELLY_SPRING} onClick={()=>setFilter(id)}>
        {label} <span>{rows.filter(t=>matches(t,id)).length}</span></m.button>)}</div>
      <input type="search" aria-label="搜索下载记录" placeholder="搜索文件或课程" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {!shown.length && <div className="web-files-empty"><FolderOpen size={30}/><strong>{rows.length?'没有匹配的记录':'还没有下载记录'}</strong>
      <button className="text-button" type="button" onClick={()=>{if(rows.length){setQuery('');setFilter('all');}else visit();}}>{rows.length?'显示全部':'浏览课程资料'}<ChevronRight size={15}/></button></div>}
    {shown.map(t=>{
      const ready=t.status==='completed', running=t.status==='running';
      return <m.article layout="position" transition={JELLY_SPRING} className="web-file" key={t.id}>
        <button type="button" className="web-file-name" disabled={!ready} onClick={()=>open(t)} aria-label={'打开 '+t.name}>
          <FileTypeBadge name={t.name} size="md"/><span><strong>{t.name}</strong><small>{course(t.courseId)}</small></span>
        </button>
        <span className="web-file-state" data-state={t.status}>{ready?'已就绪':running?t.progress+'%':t.status==='cancelled'?'已取消':'下载失败'}</span>
        <div className="web-file-actions">
          {ready && <button type="button" onClick={()=>open(t)}>{/\.mp4$/i.test(t.name)?'播放':'打开'}</button>}
          {!running && <button type="button" onClick={()=>save(t)}>{ready?<ArrowDownToLine size={15}/>:<RefreshCw size={15}/>}{ready?'保存文件':'重试'}</button>}
          <button type="button" aria-label={(running?'取消下载 ':'移除记录 ')+t.name} title={running?'取消下载':'移除记录'} onClick={()=>remove(t)}>{running?<X size={15}/>:<Trash2 size={15}/>}</button>
        </div>
        {running && <progress value={t.progress} max={100} aria-label={t.name}/>}
      </m.article>;
    })}
  </section>;
}
