import type {DownloadTask} from './domain';
import {courses} from './domain';
import {getLectureRecording} from './lectureDemoData';
import {cloudApi} from './cloud/cloudApi';

export function demoResource(task:Pick<DownloadTask,'courseId'|'id'>) {
  const course=courses.find(c=>c.id===task.courseId);
  if(!course||!task.id.startsWith(course.id+':'))return;
  const key=task.id.slice(course.id.length+1);
  const movie=key.startsWith('video-')?getLectureRecording(key.slice(6)):undefined;
  if(movie?.courseId===course.id&&key==='video-'+movie.id)return {url:movie.slideVideoUrl,name:movie.downloadName};
  const file=course.files.find(f=>f.id===key);
  if(file)return {url:cloudApi.docDownloadUrl(file.docId || file.id),name:file.name};
}

export async function prepareDownload(url:string,signal:AbortSignal,progress:(n:number)=>void,name='') {
  const res=await fetch(url,{signal,credentials:'same-origin'});
  if(!res.ok||res.headers.get('content-type')?.includes('text/html'))throw Error('原文件暂时不可用');
  const total=Number(res.headers.get('content-length'));
  const reader=res.body?.getReader();
  if(!reader)throw Error('没有收到文件内容');
  const parts:BlobPart[]=[];
  let size=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    parts.push(value.slice().buffer);
    size+=value.byteLength;
    if(total>0)progress(Math.min(99,Math.floor(100*size/total)));
  }
  if(!size||(total>0&&!res.headers.has('content-encoding')&&size!==total))throw Error('文件传输不完整');
  const blob=new Blob(parts,{type:res.headers.get('content-type')||'application/octet-stream'});
  const head=await blob.slice(0,1024).text();
  if (/^\s*(?:<!doctype html|<html[ >])/i.test(head) && !/\.html?$/i.test(name))
    throw Error('收到登录或维护页面，请检查连接后重试');
  if ((/\.pdf$/i.test(name) && !head.includes('%PDF-')) ||
      (/\.(?:zip|docx|pptx|xlsx)$/i.test(name) && !head.startsWith('PK') && new Uint8Array(await blob.slice(0,1).arrayBuffer())[0]!==0xd0) ||
      (/\.mp4$/i.test(name) && !head.includes('ftyp')))
    throw Error('文件内容与扩展名不符，请刷新资料后重试');
  return blob;
}
