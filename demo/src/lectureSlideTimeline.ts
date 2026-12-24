export interface TimedSlide {timeMs:number|null;text:string;image?:string;key:string}
export function slideTime(value:unknown):number|null{
  const raw=String(value??'').trim(),hms=/^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(raw),mss=/^(\d+):([0-5]\d(?:\.\d+)?)$/.exec(raw);
  const seconds=hms?Number(hms[1])*3600+Number(hms[2])*60+Number(hms[3]):mss?Number(mss[1])*60+Number(mss[2]):/^\d+(?:\.\d+)?$/.test(raw)?Number(raw):NaN;
  const ms=Math.floor(seconds)*1000;return Number.isSafeInteger(ms)?ms:null;
}
export function normalizeSlides(slides:Record<string,any>[]):TimedSlide[]{return slides.map((s,i)=>({key:String(i),timeMs:slideTime(s.createSec),text:'',image:typeof s.pptImgUrl==='string'&&/^https:\/\//.test(s.pptImgUrl)?s.pptImgUrl:undefined})).sort((a,b)=>(a.timeMs??Infinity)-(b.timeMs??Infinity));}
export function slideAt(slides:TimedSlide[],positionMs:number){let index=-1;for(let i=0;i<slides.length;i++){if(slides[i].timeMs===null)continue;if(slides[i].timeMs!<=positionMs)index=i;else break;}return index;}
