import * as runtime from './runtime';
import type {CourseFile} from './domain';
import {fileSource,prepareSource} from './studyAttachments';
import {readStudyIndexFile} from './studyFileReader';
import {courseIndex,fileVersion,getDocument,indexFile,type StudyDocument} from './studyLibrary';

const pdfFile=(name:string)=>/\.pdf$/i.test(name);
function accountFrom(scope:string):string|undefined{try{const id=JSON.parse(scope)?.[0];return typeof id==='string'&&id?id:undefined}catch{return undefined}}
function check(signal:AbortSignal){if(signal.aborted)throw Error('已取消读取课程资料')}

export async function buildCourseFile(scope:string,courseId:string,file:CourseFile,signal:AbortSignal,progress:(text:string)=>void){
  const existing=await getDocument(scope,file.id);check(signal);
  if(existing?.courseId===courseId&&existing.version===fileVersion(file)&&(!pdfFile(file.name)||existing.pdf))return existing;
  const result=await readStudyIndexFile(fileSource(file,courseId),scope,accountFrom(scope),signal,progress);check(signal);
  return indexFile(scope,courseId,file,result.text,result.pages&&result.preparedId?{pages:result.pages,preparedId:result.preparedId}:undefined);
}

const normalized=(s:string)=>s.normalize('NFKC').toLowerCase();
function terms(text:string){
  const clean=normalized(text.replace(/第\s*\d+\s*页|page\s+\d+/gi,' '));
  const words:string[]=clean.match(/[a-z\d_]{2,}/g)||[];
  for(const run of clean.match(/[\u3400-\u9fff]{2,}/g)||[]){for(let i=0;i+1<run.length;i++){words.push(run.slice(i,i+2));if(i+2<run.length)words.push(run.slice(i,i+3));}}
  return [...new Set(words)].slice(0,80);
}
function estimate(body:string,words:string[]){const value=normalized(body);return words.reduce((total,word)=>total+(value.includes(word)?Math.min(word.length,8):0),0)}
function excerpt(text:string,words:string[]){
  if(text.length<=800)return text;
  const body=normalized(text),ranked=words.map(word=>({word,at:body.indexOf(word)})).filter(entry=>entry.at>=0).sort((a,b)=>b.word.length-a.word.length||a.at-b.at);
  const offset=Math.max(0,Math.min(text.length-800,(ranked[0]?.at||0)-180));
  return `${offset?'…':''}${text.slice(offset,offset+800)}${offset+800<text.length?'…':''}`;
}
interface Candidate{doc:StudyDocument;page?:number;text:string;score:number;order:number}
export function rankCourseEvidence(rows:StudyDocument[],question:string):Candidate[]{
  const words=terms(question),pageMatches=[...question.matchAll(/第\s*(\d{1,5})\s*页|\bpage\s+(\d{1,5})\b/gi)],requested=new Set(pageMatches.map(match=>Number(match[1]||match[2])).filter(n=>n>0));
  const named=rows.filter(doc=>normalized(question).includes(normalized(doc.title)));
  const scope=named.length?named:rows;
  if(requested.size&&scope.filter(doc=>doc.pdf||doc.units.some(unit=>unit.page)).length>1&&named.length!==1)throw Error('多个课件都有页码，请写明文件名后再指定页码。');
  const items:Candidate[]=[];
  for(const doc of scope){
    const title=estimate(doc.title,words),explicit=normalized(question).includes(normalized(doc.title));
    if(requested.size){
      for(const page of requested){
        const unit=doc.units.find(value=>value.page===page);
        if(unit||doc.pdf&&page<=doc.pdf.pages)items.push({doc,page,text:excerpt(unit?.text||'',words),score:100+(explicit?1000:0)+title*5+estimate(unit?.text||'',words),order:page});
      }
      continue;
    }
    if(explicit&&!doc.units.length&&doc.pdf){items.push({doc,page:1,text:'',score:1000,order:0});continue;}
    for(const [order,unit] of doc.units.entries()){
      const score=estimate(unit.text,words)*3+title+(explicit?50:0);
      if(score)items.push({doc,page:unit.page,text:excerpt(unit.text,words),score,order});
    }
  }
  return items.sort((a,b)=>b.score-a.score||a.order-b.order||a.doc.id.localeCompare(b.doc.id)).slice(0,4);
}
function pageRanges(pages:number[]){
  const ranges:string[]=[];let first=0,last=0;
  for(const page of pages){if(!first){first=last=page;}else if(page===last+1){last=page;}else{ranges.push(first===last?`${first}`:`${first}–${last}`);first=last=page;}}
  if(first)ranges.push(first===last?`${first}`:`${first}–${last}`);
  return ranges.length>12?`${ranges.slice(0,12).join('、')} 等`:ranges.join('、');
}

export async function retrieveCourse(scope:string,courseId:string,question:string,signal:AbortSignal,progress:(text:string)=>void){
  const rows=await courseIndex(scope,courseId);check(signal);
  if(!rows.length)throw Error('本课程还没有索引。请先在搜索里准备本课程资料。');
  const candidates=rankCourseEvidence(rows,question);
  if(!candidates.length)throw Error('已索引的本课程资料中未找到匹配内容。扫描页请写明 PDF 文件名和页码，未索引文件请先准备。');
  const needsImages=/图|表|扫描|公式|示意|电路|\bdiagram\b|\bfigure\b/i.test(question);
  const body:string[]=[];
  const documents:{id:string;name:string;courseId:string;pages?:number;text:string;coverage:string;images:{page:number;image:string}[]}[]=[];
  const sourceManifest:{kind:'document';id:string;title:string;pages:number[];coverage:string}[]=[];
  let remainingImages=3;
  for(const doc of new Set(candidates.map(hit=>hit.doc))){
    const hits=candidates.filter(hit=>hit.doc===doc),images:{page:number;image:string}[]=[],failed:number[]=[];
    const pages=[...new Set(hits.flatMap(hit=>hit.page?[hit.page]:[]))];
    const want=[...new Set(hits.filter(hit=>!hit.text||needsImages).flatMap(hit=>hit.page&&doc.pdf?[hit.page]:[]))];
    const delayed=want.slice(remainingImages);
    for(const page of want.slice(0,remainingImages)){
      check(signal);progress(`读取 ${doc.title} · 第 ${page} 页图像…`);
      try{
        let id=doc.pdf!.preparedId;
        const render=()=>runtime.native<{image:string}>('documentPage',{scope,id,page:page-1,width:1000});
        let result;
        try{result=await render();}catch(error){
          check(signal);
          if(!/记录已失效|文件已丢失|可能已加密、损坏或已被移除/.test(String(error)))throw error;
          const restored=await prepareSource(fileSource(doc.file!,courseId),scope,accountFrom(scope),signal,progress);check(signal);
          if(id!==restored.id)throw Error('课件版本已更新，请重新建立课程索引');
          id=restored.id;result=await render();
        }
        check(signal);
        if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(result.image))throw Error('页面图像无效');
        images.push({page,image:result.image});remainingImages--;
      }catch{check(signal);failed.push(page);}
    }
    const text=hits.filter(hit=>hit.text).map(hit=>`[${doc.title}${hit.page?` · 第 ${hit.page} 页`:''}]\n${hit.text}`).join('\n\n');
    const noText=doc.pdf?(()=>{const withText=new Set(doc.units.filter(unit=>unit.text&&unit.page).map(unit=>unit.page!));return withText.size>0?Array.from({length:doc.pdf.pages},(_,i)=>i+1).filter(page=>!withText.has(page)):[];})():[];
    const coverage=[doc.pdf?`${doc.pdf.pages} 页 PDF，${doc.units.length?'已索引文字层':'未提取到文字层'}`:'已索引正文',pages.length?`命中第 ${pages.join('、')} 页`:'无原始页码',images.length?`读取第 ${images.map(image=>image.page).join('、')} 页图像，其余图像未读取`:'本轮未读取图像',noText.length?`没有索引文字的页：${pageRanges(noText)}`:'',failed.length?`图像读取失败：第 ${failed.join('、')} 页`:'',delayed.length?`受本轮图像上限限制：第 ${delayed.join('、')} 页未读取`:'' ].filter(Boolean).join('；');
    if(text)body.push(text);
    documents.push({id:doc.file!.id,name:doc.title,courseId,pages:doc.pdf?.pages,text,coverage,images});
    sourceManifest.push({kind:'document',id:doc.file!.id,title:doc.title,pages,coverage});
  }
  if(!body.length&&!documents.some(doc=>doc.images.length))throw Error('匹配页没有可提取文字，图像也未读到。请重新建立课程索引后重试。');
  return {text:`检索范围：仅本科已索引的 ${rows.length} 份资料；未索引的文件未搜索。引用请写明文件名和已知页码。\n\n${body.join('\n\n')}`,documents,sourceManifest};
}
