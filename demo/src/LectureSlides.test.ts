import {describe,it,expect} from 'vitest';
import {normalizeSlides,slideAt} from './LectureSlides';
describe('course slide timeline',()=>{
  it('uses only real, nonempty timestamps and follows backwards seeks',()=>{
    const slides=normalizeSlides([{createSec:'20',ocrText:'第二张'},{createSec:'',ocrText:'没有时间'},{createSec:'10',ocrText:'第一张'},{createSec:'not-time',ocrText:'未知'}]);
    expect(slideAt(slides,9000)).toBe(-1);expect(slideAt(slides,10000)).toBe(0);expect(slideAt(slides,23000)).toBe(1);expect(slideAt(slides,12000)).toBe(0);
    expect(slides[2].timeMs).toBeNull();
  });
  it('parses platform clock offsets, preserves zero, and never uses a wall-clock placeholder',()=>{
    const slides=normalizeSlides([{createSec:'00:07:01'},{createSec:0},{createSec:'00:07:00.250'},{createSec:'1970-01-01 08:00:00'},{imageSnapshotTime:'00:00:02'}]);
    expect(slides.map(s=>s.timeMs)).toEqual([0,420000,421000,null,null]);expect(slideAt(slides,421000)).toBe(2);
  });
  it('accepts two-part minute clocks returned by the slide service',()=>{
    const slides=normalizeSlides([{createSec:'05:56'},{createSec:'00:60'},{createSec:'12:34.5'}]);
    expect(slides.map(s=>s.timeMs)).toEqual([356000,754000,null]);
    expect(slideAt(slides,356000)).toBe(0);
  });
  it('truncates fractional seconds like the backend slide clock',()=>{
    const slides=normalizeSlides([{createSec:'356.9'},{createSec:'00:00:00.999'},{createSec:'12:34.999'}]);
    expect(slides.map(s=>s.timeMs)).toEqual([0,356000,754000]);
  });
  it('does not render file URLs or script schemes as platform images',()=>{
    const slides=normalizeSlides([{createSec:0,pptImgUrl:'javascript:alert(1)'},{createSec:1,pptImgUrl:'https://v.sjtu.edu.cn/ppt/1.jpg'}]);expect(slides[0].image).toBeUndefined();expect(slides[1].image).toContain('https://');
  });
});
