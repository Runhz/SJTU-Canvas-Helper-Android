import * as runtime from './runtime';
import {prepareSource,seedSources,type StudySource} from './studyAttachments';
import {reuseDocumentPayload,type AiPayload} from './chatHistory';
import {readDocumentEvidence,writeDocumentEvidence} from './documentEvidence';

export interface ReadDocument {id:string;courseId:string;name:string;text:string;preparedId?:string;version?:string;images?:{page:number;image:string}[];pages?:number;coverage:string;sourceKey?:string}
const QUERY_STOPWORDS=new Set(['资料','解释','问题','内容','一下','什么','怎么','如何','这个','那个','请问','帮我','请帮','继续','详细','部分','回答','意思','可以','能否','基础','直观','偏离','重新','对照','刚才','上一','一条','引用','看看','讲讲','说明','第一次','一次','换成','保留','必需','正式','提问','针对','旧问','the','and','for','with','this','that','what','how','page']);
const VISUAL_SIGNAL_RE=/图|表|公式|示意|电路|波形|曲线|坐标|矩阵|框图|推导|扫描|\bdiagram\b|\bfigure\b|\bchart\b|\btable\b/i;
const IMAGE_EXTENSIONS=new Set(['png','jpg','jpeg','webp','bmp','gif']);
const EXTENSION_GUIDANCE:Record<string,string>={
  zip:'本机提问暂不解压课程 ZIP，请先在压缩包预览中打开单个文件后再选择',
  doc:'本机暂不能直接提取旧版 .doc 正文，请另存为 .docx 或使用平台预览',
  xls:'本机暂不能直接提取旧版 .xls 表格，请另存为 .xlsx 或使用平台预览',
  rtf:'本机暂不能直接读取 RTF，请另存为 DOCX/TXT 或使用平台预览',
  svg:'本机暂不能识别 SVG 图片，请转为 PNG/JPG/PDF 或使用平台预览',
};
function extensionOf(name:string){return (name.split('.').pop()||'').toLowerCase()}
function unsupportedNativeReason(name:string){return EXTENSION_GUIDANCE[extensionOf(name)]}
function initialCoverage(name:string){
 const ext=extensionOf(name);
 if(ext==='docx')return '已读取 DOCX 正文与表格文字；未读取页眉、页脚、脚注、尾注、批注及自动编号，图片内容未识别';
 if(ext==='xlsx'||ext==='xlsm')return '已读取工作簿中的单元格文字；公式与缓存值分开标注，图表、图片和未支持的数字格式未识别';
 return '已读取文字正文；未识别嵌入图片';
}

function extractQueryTerms(question:string):string[]{
 const stripped=question.replace(/\n引用上一条解释：[\s\S]*$/,'').replace(/\n\n我引用的是：[\s\S]*$/,'').replace(/第?\s*\d{1,5}(?:\s*[-—~～至到]\s*\d{1,5})?\s*页|\bpage\s+\d+\b/gi,' ');
 const clean=stripped.normalize('NFKC').toLowerCase();
 const words:string[]=(clean.match(/[a-z\d_]{2,}/g)||[]).filter(w=>!QUERY_STOPWORDS.has(w));
 for(const run of clean.match(/[\u3400-\u9fff]{2,}/g)||[]){
  for(let i=0;i+1<run.length;i++){
   const bi=run.slice(i,i+2);
   if(!QUERY_STOPWORDS.has(bi))words.push(bi);
   if(i+2<run.length){
    const tri=run.slice(i,i+3);
    if(!QUERY_STOPWORDS.has(tri))words.push(tri);
   }
  }
 }
 return [...new Set(words)].slice(0,80);
}

/** Rank PDF pages using per-page text markers (`[PDF 第 N 页]`) and return top relevant 1-based page numbers. */
export function locatePdfPagesByQuestion(text:string,question:string,total:number,maxPages=3):number[]{
 if(!text.trim()||!question.trim()||total<1)return [];
 const terms=extractQueryTerms(question);
 if(!terms.length)return [];
 const markers=[...text.matchAll(/^\[PDF 第 (\d+) 页\][ \t]*\r?$/gm)];
 if(!markers.length)return [];
 const visualHint=VISUAL_SIGNAL_RE.test(question);
 const scored:{page:number;score:number}[]=[];
 for(let i=0;i<markers.length;i++){
  const page=Number(markers[i][1]);
  if(!Number.isInteger(page)||page<1||page>total)continue;
  const start=markers[i].index!+markers[i][0].length;
  const end=markers[i+1]?.index??text.length;
  const body=text.slice(start,end).normalize('NFKC').toLowerCase();
  if(!body.trim())continue;
  let score=0;
  for(const term of terms){
   if(body.includes(term))score+=Math.min(term.length,8);
  }
  if(score>0)scored.push({page,score});
 }
 if(!scored.length)return [];
 scored.sort((a,b)=>b.score-a.score||a.page-b.page);
 const top=scored[0].score;
 const minThreshold=visualHint||scored.length<=maxPages?2:4;
 if(top<minThreshold)return [];
 const ratio=visualHint?0.45:0.55;
 return scored.filter((item,idx)=>idx===0||(item.score>=minThreshold&&item.score>=top*ratio)).slice(0,maxPages).map(item=>item.page).sort((a,b)=>a-b);
}

export function requestedPdfPages(question:string,total:number){
 const pages=new Set<number>();const pattern=/第?\s*(\d{1,5})(?:\s*[-—~～至到]\s*(\d{1,5}))?\s*页|page\s+(\d{1,5})/gi;
 for(const match of question.matchAll(pattern)){const start=Number(match[1]||match[3]),end=Number(match[2]||start);if(start<1||end<start||end>total)throw Error(`PDF 页码范围为 1—${total}`);if(end-start>=3)throw Error('每次最多查看 3 页图像，请分段提问');for(let page=start;page<=end;page++)pages.add(page);}
 if(pages.size>3)throw Error('每次最多查看 3 页图像，请分段提问');return [...pages];
}
/** Reuse the account's download once, then parse locally. Never send a path or URL to the model. */
export async function readStudyFile(source:StudySource,scope:string,accountId:string|undefined,signal:AbortSignal,progress:(text:string)=>void,question=''):Promise<ReadDocument>{
 const cached=await readDocumentEvidence(scope,source);if(signal.aborted)throw Error('已取消读取资料');if(cached){progress(`正在使用已读资料：${source.name}`);return cached;}
 return loadStudyFile(source,scope,accountId,signal,progress,true,question);
}

/** Index the text layer and page count without eagerly rendering page images. */
export function readStudyIndexFile(source:StudySource,scope:string,accountId:string|undefined,signal:AbortSignal,progress:(text:string)=>void){
 return loadStudyFile(source,scope,accountId,signal,progress,false);
}

async function loadStudyFile(source:StudySource,scope:string,accountId:string|undefined,signal:AbortSignal,progress:(text:string)=>void,preview:boolean,question=''):Promise<ReadDocument>{
 const earlyGuidance=unsupportedNativeReason(source.name);if(earlyGuidance)throw Error(earlyGuidance);
 const item=await prepareSource(source,scope,accountId,signal,progress);
 const name=item.name||source.name;
 const guidance=unsupportedNativeReason(name);if(guidance)throw Error(guidance);
 const ext=extensionOf(name),isImage=IMAGE_EXTENSIONS.has(ext),isPdf=ext==='pdf';
 const check=()=>{if(signal.aborted)throw Error('已取消读取资料')};check();
 progress(`正在读取 ${source.name}…`);
 const staged=await runtime.native<{path:string}>('studyStageForAi',{scope,id:item.id});check();
 const requestId=`document-${Date.now()}-${Math.random().toString(36).slice(2)}`;
 const cancel=()=>{void runtime.cancelAi(requestId).catch(()=>{})};signal.addEventListener('abort',cancel,{once:true});
 let text='';
 try{if(!isImage)text=(await runtime.readPreparedFile(staged.path,name,requestId,progress)).text;}
 catch(e){if(!String(e).includes('[NO_TEXT]')||!isPdf)throw e;}
 finally{signal.removeEventListener('abort',cancel)}check();
 const result:ReadDocument={id:source.resourceId,courseId:source.courseId,name,text,preparedId:item.id,version:source.key,coverage:isImage?'图片已按原始画面读取；未执行 OCR':initialCoverage(name)};
 if(isPdf||isImage){
  try{
  const info=await runtime.native<{pages:number}>('documentInfo',{scope,id:item.id});check();result.pages=isImage?1:info.pages;
  if(!preview)return result;
  if(isImage){
   progress(`正在读取 ${source.name}…`);
   const image=await runtime.native<{image:string}>('documentPage',{scope,id:item.id,page:0,width:1000});check();
   result.images=[{page:1,image:image.image}];
   result.coverage='图片已按原始画面读取；未执行 OCR，文字内容需由视觉模型识别';
  }else{
   // Render a bounded preview or question-targeted pages without loading a whole PDF into WebView.
  const explicit=text.trim()&&question?requestedPdfPages(question,info.pages):[];
  const autoPages=text.trim()&&question&&!explicit.length?locatePdfPagesByQuestion(text,question,info.pages):[];
  const selectedPages=explicit.length?explicit:autoPages.length?autoPages:Array.from({length:Math.min(text.trim()?1:3,info.pages)},(_,i)=>i+1);
  result.images=[];
  for(const pageNum of selectedPages){progress(`正在读取 ${source.name} · 第 ${pageNum}/${info.pages} 页…`);const image=await runtime.native<{image:string}>('documentPage',{scope,id:item.id,page:pageNum-1,width:1000});check();result.images.push({page:pageNum,image:image.image});}
  const pageList=selectedPages.join('、');
  const tail=info.pages>selectedPages.length?'。其余页面图像尚未读取':'';
  result.coverage=explicit.length?`文字正文已提取；已按指定页提供第 ${pageList} 页图像，共 ${info.pages} 页${tail}`:autoPages.length?`文字正文已提取；已按问题自动定位第 ${pageList} 页图像，共 ${info.pages} 页${tail}`:`文字${text?'正文已提取':'层为空'}；已提供第 ${pageList} 页图像，共 ${info.pages} 页${tail}`;
  }
  }catch(e){check();if(!preview||!text.trim())throw e;result.images=[];result.coverage='已读取 PDF 文字正文；页面图像无法渲染，本次不能依据图片作答';}
 }
 if(!text.trim()&&!result.images?.length)throw Error(`${source.name} 没有可读取的内容`);
 await writeDocumentEvidence(scope,source,result);
 return result;
}
export async function readQuestionMaterials(payload:AiPayload,scope:string,signal:AbortSignal,progress:(text:string)=>void,question=''):Promise<AiPayload>{
 payload=reuseDocumentPayload(payload);
 const sources=seedSources(String(payload.args.title||payload.args.fileName||'课程资料'),payload).filter(s=>s.kind==='file');
 if(!sources.length||!runtime.NATIVE)return payload;
 if(sources.length>6)throw Error('每次最多读取 6 个文件，请分批提问');
 let accountId:string|undefined;try{accountId=JSON.parse(scope)[0]}catch{accountId=undefined}
 const previous=(Array.isArray(payload.args.documents)?payload.args.documents:[]) as ReadDocument[],documents:ReadDocument[]=[];
 for(const source of sources){
  const old=previous.find(d=>d.id===source.resourceId&&d.courseId===source.courseId);
  const cached=await readDocumentEvidence(scope,source);if(signal.aborted)throw Error('已取消读取资料');
  if(old||cached)progress('正在使用已读资料…');
  let doc=old&&old.version===source.key?old:cached||await readStudyFile(source,scope,accountId,signal,progress,question);
   if(doc.preparedId&&doc.pages&&doc.name.toLowerCase().endsWith('.pdf')){const explicit=requestedPdfPages(question,doc.pages);const autoPages=!explicit.length&&doc.text?locatePdfPagesByQuestion(doc.text,question,doc.pages):[];const retained=Array.isArray(payload.args.documentPages)?payload.args.documentPages.find(p=>p.id===doc.id&&p.courseId===doc.courseId)?.pages:[];const pages:number[]=explicit.length?explicit:autoPages.length?autoPages:(Array.isArray(retained)?retained:[]);if(pages.some(p=>p<1||p>doc.pages!))throw Error(`PDF 页码范围为 1—${doc.pages}`);if(pages.length&&(explicit.length>0||autoPages.length>0||pages.length!==doc.images?.length||pages.some((p,i)=>p!==doc.images?.[i]?.page))){
    const images=[];
    let preparedId=doc.preparedId;
    for(const page of pages){
      if(signal.aborted)throw Error('已取消读取资料');
      progress(`正在读取 ${doc.name} · 第 ${page} 页…`);
      const cachedImg=doc.images?.find(i=>i.page===page);
      if(cachedImg){images.push(cachedImg);continue;}
      let image:{image:string};
      try{image=await runtime.native<{image:string}>('documentPage',{scope,id:preparedId,page:page-1,width:1000});}
      catch(error){
        // A downloaded source may have been removed since the conversation was saved.
        if(signal.aborted)throw new Error('已取消读取资料',{cause:error});
        if(!/文件记录已失效|文件已丢失/.test(String(error)))throw error;
        progress(`正在重新获取 ${doc.name}…`);
        const freshSource={...source,prepared:undefined,file:source.file?{...source.file,raw:{...source.file.raw,preparedId:undefined}}:undefined};
        const restored=(await prepareSource(freshSource,scope,accountId,signal,progress)).id;
        if(preparedId.startsWith('file:')&&restored!==preparedId)throw new Error('课件版本已更新，请重新选择文件后提问',{cause:error});
        preparedId=restored;
        if(signal.aborted)throw new Error('已取消读取资料',{cause:error});
        image=await runtime.native<{image:string}>('documentPage',{scope,id:preparedId,page:page-1,width:1000});
      }
      if(signal.aborted)throw Error('已取消读取资料');
      images.push({page,image:image.image});
    }
    const modeNote=explicit.length?`本次图像为第 ${pages.join('、')} 页`:autoPages.length?`已按问题自动定位第 ${pages.join('、')} 页图像`:`本次图像为第 ${pages.join('、')} 页`;
    doc={...doc,preparedId,images,coverage:`文字${doc.text?'正文已提取':'层为空'}；${modeNote}，共 ${doc.pages} 页，其余页图像未提供`};
    await writeDocumentEvidence(scope,source,doc);
  }}
  if(signal.aborted)throw Error('已取消读取资料');documents.push(doc);
 }
 if(documents.reduce((n,d)=>n+d.text.length,0)>2_000_000)throw Error('所选文件正文过多，请按章节或减少文件后提问');
 const existingManifest=Array.isArray(payload.args.sourceManifest)?payload.args.sourceManifest.filter((entry:{kind?:unknown})=>entry&&entry.kind!=='document'):[];
 const sourceManifest=[...existingManifest,...documents.map(doc=>({kind:'document',id:doc.id,title:doc.name,coverage:doc.coverage,...(doc.images?.length?{pages:doc.images.map(image=>image.page)}:{})}))];
 return{mode:payload.mode,args:{...payload.args,documents,sourceManifest,documentPages:documents.filter(d=>d.images?.length).map(d=>({id:d.id,courseId:d.courseId,pages:d.images!.map(i=>i.page)}))}};
}
