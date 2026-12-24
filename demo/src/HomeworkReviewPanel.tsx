import {useEffect, useRef, useState} from 'react';
import {CheckSquare, FileDown, LoaderCircle, NotebookPen} from 'lucide-react';
import type {Assignment} from './domain';
import {RichAnswer} from './RichAnswer';
import type {ImportedFile} from './runtime';
import {homeworkChanged, homeworkReviewKind, preflightHomework, reviewSubmittedHomework, wrongAnswerKind, type HomeworkCheckItem, type HomeworkEvidence, type HomeworkResult, type HomeworkReview, type WrongAnswer} from './homeworkReview';
import {listWorkspaceRecords} from './workspaceStore';
import './homeworkReview.css';
import './studyNativeMotion.css';

const statusName = {pass:'匹配',issue:'发现问题',verify:'待核对'};
function Evidence({rows}:{rows: HomeworkEvidence[]}) {
  return rows.length > 0 && <ul className="homework-evidence">{rows.map((e,index)=><li key={index}><strong>{e.source}：</strong><q>{e.quote}</q></li>)}</ul>;
}
function Checklist({items}:{items: HomeworkCheckItem[]}) {
  return <ul className="homework-list">{items.map((item,index)=><li key={index}><span className={`homework-status ${item.status}`}>{statusName[item.status]}</span><RichAnswer text={item.requirement}/><RichAnswer text={item.detail}/><Evidence rows={item.evidence}/></li>)}</ul>;
}
function Result({result}:{result: HomeworkResult}) {
  return <><ul className="homework-coverage">{result.coverage.map((line,index)=><li key={index}>{line}</li>)}</ul><Checklist items={result.items}/></>;
}
function PrintButton({scope,title,corrections,review}:{scope:string;title:string;corrections:WrongAnswer[];review?:HomeworkReview}) {
  const [busy,setBusy] = useState(false), [error,setError] = useState('');
  async function print(){
    setBusy(true);setError('');
    try{await (await import('./homeworkPdf')).printHomeworkPdf(scope,title,corrections,review);}
    catch{setError('PDF 导出未打开，请稍后重试。');}
    finally{setBusy(false);}
  }
  return <><button type="button" className="button secondary" disabled={busy} onClick={()=>void print()}>{busy?<LoaderCircle size={16} className="spin"/>:<FileDown size={16}/>}导出 PDF</button>{error&&<p role="alert">{error}</p>}</>;
}

export function HomeworkReviewPanel({scope,assignment,files,modelReady,disabled=false}:{scope:string;assignment:Assignment;files:readonly ImportedFile[];modelReady:boolean;disabled?:boolean}) {
  const [preflight,setPreflight] = useState<HomeworkResult>(), [review,setReview] = useState<HomeworkReview>();
  const [busy,setBusy] = useState<'draft'|'submitted'>(), [progress,setProgress] = useState(''), [error,setError] = useState('');
  const active = useRef<{controller:AbortController;mode:'draft'|'submitted'}>();
  useEffect(()=>{
    function stop(event: Event){if((event as CustomEvent).detail?.scope === scope) active.current?.controller.abort();}
    window.addEventListener('canvas-account-logout',stop);
    return ()=>{active.current?.controller.abort();window.removeEventListener('canvas-account-logout',stop);};
  },[scope,assignment.id]);
  useEffect(()=>{if(active.current?.mode==='draft')active.current.controller.abort();},[files]);
  const submitted = assignment.submission === 'submitted' || assignment.submission === 'late';
  async function run(mode: 'draft' | 'submitted') {
    if(active.current || disabled) return;
    const controller = new AbortController();
    active.current = {controller,mode};
    setBusy(mode);setProgress('');setError('');
    try {
      if(mode==='draft'){
        const result = await preflightHomework(scope,assignment,files,modelReady,controller.signal,setProgress);
        if(!controller.signal.aborted)setPreflight(result);
      }else{
        const result = await reviewSubmittedHomework(scope,assignment,controller.signal,setProgress);
        if(!controller.signal.aborted)setReview(result);
      }
    }catch(error){if(!controller.signal.aborted)setError(error instanceof Error && /^(Canvas 未确认|未能核实|此作业没有)/.test(error.message) ? error.message : '无法核对 Canvas 作业，请检查连接后重试。');}
    finally{if(active.current?.controller===controller){active.current=undefined;setBusy(undefined);}}
  }
  return <section className="detail-section homework-review" aria-label="作业检查">
    <h3><CheckSquare size={17}/> 作业检查</h3>
    <p className="paragraph">仅检查，不提交。使用 AI 核对时，已读要求和答卷文字会发送到你配置的模型服务。</p>
    <div className="homework-actions">
      <button type="button" className="button secondary" disabled={!!busy||disabled||(!files.length&&submitted)} onClick={()=>void run('draft')}>检查待提交材料</button>
      {submitted&&<button type="button" className="button secondary" disabled={!!busy||disabled||!modelReady} onClick={()=>void run('submitted')}>{review?.status==='failed'?'重试已提交版本复查':'复查 Canvas 已提交版本'}</button>}
    </div>
    {!modelReady&&<p className="subtle">尚未配置 AI 服务；提交前可核对 Canvas 上传规则。</p>}
    <div className="homework-progress-slot">{busy&&<p className="homework-progress" role="status"><LoaderCircle size={15} className="spin"/> {progress||'正在检查…'}{(busy==='draft'?preflight:review)&&<span className="subtle">（显示上次检查结果）</span>}</p>}</div>
    {error&&<p className="notice amber" role="alert">{error}</p>}
    {preflight&&<div className={`homework-result-box ${busy==='draft'?'is-stale':''}`}><Result result={preflight}/></div>}
    {review&&<div className={`homework-result-box ${busy==='submitted'?'is-stale':''}`}><h4>Canvas 提交：{new Date(review.submittedAt).toLocaleString('zh-CN')}{review.attempt ? ` · 第 ${review.attempt} 次` : ''}</h4><Result result={review}/>{review.status==='complete'&&<p className="subtle">已保存此版本的检查；有原文证据的错题可在错题本查看和导出。</p>}</div>}
  </section>;
}

export function HomeworkNotebook({scope}:{scope:string}) {
  const [records,setRecords] = useState<{reviews:HomeworkReview[];answers:WrongAnswer[]}>();
  useEffect(()=>{
    let active = true, revision = 0;
    setRecords(undefined);
    function refresh(){
      const load = ++revision;
      void Promise.all([listWorkspaceRecords<HomeworkReview>(scope,homeworkReviewKind),listWorkspaceRecords<WrongAnswer>(scope,wrongAnswerKind)]).then(([reviews,answers])=>{
        if(active&&revision===load)setRecords({reviews:reviews.map(row=>row.value).filter(row=>row.status==='complete'),answers:answers.map(row=>row.value)});
      });
    }
    function changed(event: Event){if((event as CustomEvent).detail===scope)refresh();}
    refresh();window.addEventListener(homeworkChanged,changed);
    return ()=>{active=false;window.removeEventListener(homeworkChanged,changed);};
  },[scope]);
  return <section className="detail-section homework-review" aria-label="作业错题本">
    <h3><NotebookPen size={17}/> 作业错题本</h3>
    {!records?<p role="status">正在读取作业检查…</p>:!records.reviews.length?<p className="subtle">尚无已保存的复查。请到作业详情复查 Canvas 已提交版本。</p>:<><p className="subtle">正确答案是 AI 推导建议，不是教师答案。导出时在 Android 打印界面选择「另存为 PDF」。</p>
      {records.reviews.map(review=>{
        const corrections=records.answers.filter(row=>row.reviewId===review.id).sort((a,b)=>a.id.localeCompare(b.id,undefined,{numeric:true}));
        return <details key={review.id} className="homework-notebook-entry">
          <summary>{review.title} · {new Date(review.submittedAt).toLocaleString('zh-CN')}{review.attempt ? ` · 第 ${review.attempt} 次` : ''} · {corrections.length} 项错题</summary>
          <Result result={review}/>
          {!corrections.length&&<p>未生成有证据的错题；不代表全部答对。</p>}
          {corrections.map(item=><article key={item.id} className="homework-correction"><RichAnswer text={item.question}/><h4>原提交答案</h4><RichAnswer text={item.submittedAnswer}/><h4>建议正确答案</h4><RichAnswer text={item.correctAnswer}/><h4>推导与复核</h4><RichAnswer text={item.rationale}/><h4>原文依据</h4><Evidence rows={item.evidence}/></article>)}
          <PrintButton scope={scope} title={`${review.title} · 作业复盘`} corrections={corrections} review={review}/>
        </details>;
      })}
    </>}
  </section>;
}
