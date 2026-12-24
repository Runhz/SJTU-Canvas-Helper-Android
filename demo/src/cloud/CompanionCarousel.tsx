import { Children, isValidElement, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function CompanionCarousel({children}: {children:ReactNode}) {
  const cards=Children.toArray(children).filter(isValidElement);
  const [selected,setSelected]=useState(cards[0]?.key);
  const rail=useRef<HTMLDivElement>(null);
  const drag=useRef<{x:number;left:number;index:number;moved:boolean}>();
  const lastIndex=useRef(0);
  const match=cards.findIndex(c=>c.key===selected);
  const index=match<0?Math.min(lastIndex.current,cards.length-1):match;
  const keys=JSON.stringify(cards.map(c=>c.key));

  function go(target:number) {
    const node=rail.current;
    const next=Math.max(0,Math.min(target,cards.length-1));
    if (!node || !cards[next]) return;
    setSelected(cards[next].key);
    node.scrollTo?.({left:next*node.clientWidth,behavior:'auto'});
  }
  useLayoutEffect(()=>{
    const node=rail.current;
    if(!node || index<0)return;
    lastIndex.current=index;
    if(match<0)setSelected(cards[index].key);
    const slide=node.children[index] as HTMLElement;
    const fit=()=>{ node.style.height=slide.offsetHeight+'px'; };
    fit();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(fit);
    observer?.observe(slide);
    return ()=>observer?.disconnect();
  },[index,keys]);

  useLayoutEffect(()=>{
    const node=rail.current;
    if(!node)return;
    let width=0;
    const align=()=>{
      if(width===node.clientWidth)return;
      width=node.clientWidth;
      node.scrollTo?.({left:lastIndex.current*width,behavior:'instant'});
    };
    align();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(align);
    observer?.observe(node);
    return ()=>observer?.disconnect();
  },[keys]);

  return <div className="companion-cards" role="region" aria-label="动态卡片" aria-roledescription="轮播"
    onKeyDown={e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();
        go(index+(e.key==='ArrowLeft'?-1:1));
      }
    }}>
    <div className="companion-rail" ref={rail}
      onScroll={e=>{
        const node=e.currentTarget;
        if(drag.current?.moved || !node.clientWidth)return;
        const card=cards[Math.round(node.scrollLeft/node.clientWidth)];
        if(card)setSelected(card.key);
      }}
      onPointerDown={e=>{
        if(e.pointerType!=='mouse'||e.button!==0||cards.length<2)return;
        drag.current={x:e.clientX,left:e.currentTarget.scrollLeft,index,moved:false};
      }}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d||e.pointerType!=='mouse'||!(e.buttons&1))return;
        const dx=e.clientX-d.x;
        if(!d.moved && Math.abs(dx)<6)return;
        if(!d.moved){
          d.moved=true;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.dataset.dragging='true';
        }
        e.currentTarget.scrollLeft=d.left-dx;
      }}
      onPointerUp={e=>{
        const d=drag.current;
        drag.current=undefined;
        if(!d?.moved)return;
        delete e.currentTarget.dataset.dragging;
        const dx=d.x-e.clientX;
        go(d.index+(Math.abs(dx)>30?Math.sign(dx):0));
      }}
      onPointerCancel={e=>{
        drag.current=undefined;
        delete e.currentTarget.dataset.dragging;
        go(index);
      }}>
      {cards.map((card,i)=><div className="companion-slide" key={card.key}
        role="group" aria-label={`第 ${i+1} 张，共 ${cards.length} 张`}
        ref={el=>{if(el)el.inert=i!==index}}>{card}</div>)}
    </div>
    {cards.length>1&&<div className="companion-pages">
      <button type="button" aria-label="上一张动态" disabled={!index} onClick={()=>go(index-1)}><ChevronLeft size={14}/></button>
      <div>{cards.map((card,i)=><button type="button" key={card.key} aria-label={`查看第 ${i+1} 张动态`}
        aria-current={i===index?'true':undefined} onClick={()=>go(i)}/>)}</div>
      <button type="button" aria-label="下一张动态" disabled={index===cards.length-1} onClick={()=>go(index+1)}><ChevronRight size={14}/></button>
    </div>}
  </div>;
}
