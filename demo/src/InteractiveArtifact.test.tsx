import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it} from 'vitest';
import {InteractiveArtifact} from './InteractiveArtifact';

afterEach(cleanup);

describe('interactive artifact',()=>{
  it('renders model html in an isolated, network-blocked frame',()=>{
    render(<InteractiveArtifact kind="html" code={'<div id="demo"><button>切换</button></div><script>document.querySelector("button").onclick=()=>{}</script>'}/>);
    const frame=screen.getByTitle('AI 交互图解') as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.srcdoc).toContain('Content-Security-Policy');
    expect(frame.srcdoc).toContain("connect-src 'none'");
    expect(frame.srcdoc).toContain('切换');
  });

  it('wraps svg fragments without allowing external loads',()=>{
    render(<InteractiveArtifact kind="svg" code={'<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>'}/>);
    const frame=screen.getByTitle('AI 交互图解') as HTMLIFrameElement;
    expect(frame.srcdoc).toContain('<svg');
    expect(frame.srcdoc).toContain("default-src 'none'");
  });
});
