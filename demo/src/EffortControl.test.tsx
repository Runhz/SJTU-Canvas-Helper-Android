import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {EffortControl} from './EffortControl';

afterEach(cleanup);
describe('EffortControl',()=>{
  it('renders the same effort levels on a slider',()=>{
    const onChange=vi.fn();
    render(<EffortControl levels={['low','medium','high','xhigh']} value="low" onChange={onChange} variant="mobile"/>);
    const slider=screen.getByRole('slider',{name:'思考强度'}) as HTMLInputElement;
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('4');
    expect(slider.value).toBe('1');
    expect(slider.getAttribute('aria-valuetext')).toBe('低');
    fireEvent.change(slider,{target:{value:'3'}});
    expect(onChange).toHaveBeenCalledWith('high');
  });
  it('keeps the default level at the left end and only offers reset after changing it',()=>{
    const onChange=vi.fn();
    const {rerender}=render(<EffortControl levels={['low','medium','high','xhigh']} value="auto" onChange={onChange} variant="mobile"/>);
    const slider=screen.getByRole('slider',{name:'思考强度'}) as HTMLInputElement;
    expect(slider.value).toBe('0');
    expect(screen.queryByRole('button',{name:'恢复服务商默认思考强度'})).toBeNull();
    rerender(<EffortControl levels={['low','medium','high','xhigh']} value="high" onChange={onChange} variant="mobile"/>);
    fireEvent.click(screen.getByRole('button',{name:'恢复服务商默认思考强度'}));
    expect(onChange).toHaveBeenCalledWith('auto');
  });
  it('uses the special wave treatment only at the highest level',()=>{
    const {container,rerender}=render(<EffortControl levels={['low','medium','high','xhigh']} value="xhigh" onChange={()=>{}} variant="mobile"/>);
    expect(container.querySelector('.effort-xhigh-wave')).not.toBeNull();
    rerender(<EffortControl levels={['low','medium','high','xhigh']} value="high" onChange={()=>{}} variant="mobile"/>);
    expect(container.querySelector('.effort-xhigh-wave')).toBeNull();
  });
  it('keeps the web control on its original labels without mobile decoration',()=>{
    const {container}=render(<EffortControl levels={['low','medium','high','xhigh']} value="low" onChange={()=>{}}/>);
    expect(screen.getByRole('slider',{name:'思考强度'}).getAttribute('aria-valuetext')).toBe('轻度');
    expect(container.querySelector('.effort-knob')?.textContent).toBe('低');
    expect(container.querySelector('.mobile-effort')).toBeNull();
    expect(container.querySelector('.effort-xhigh-wave')).toBeNull();
    expect(container.querySelector('.effort-scale')).toBeNull();
  });
  it('keeps the classic reset button available at the default level',()=>{
    render(<EffortControl levels={['low','medium','high','xhigh']} value="auto" onChange={()=>{}}/>);
    expect(screen.getByRole('button',{name:'恢复服务商默认思考强度'})).toBeTruthy();
  });
});
