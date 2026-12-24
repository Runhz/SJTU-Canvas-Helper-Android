import { ArrowRight, BookOpen, GraduationCap } from 'lucide-react';
import type { ExperienceMode } from './cloudStore';
import './workspaceEntry.css';

export function WorkspaceEntry({ onChoose }: { onChoose: (mode: ExperienceMode) => void }) {
  return <main className="yansi-workspace-entry" aria-labelledby="workspace-entry-title">
    <section className="yansi-workspace-entry-panel">
      <img src="./app-icon.svg" alt="" width={48} height={48}/>
      <h1 id="workspace-entry-title">选择你的砚思工作区</h1>
      <div className="yansi-workspace-entry-options">
        <button type="button" onClick={() => onChoose('demo')}>
          <BookOpen size={22} aria-hidden="true"/>
          <span><strong>使用演示示例</strong><small>直接体验真人课堂、中英双语字幕和配套课件。</small></span>
          <ArrowRight size={17} aria-hidden="true"/>
        </button>
        <button type="button" onClick={() => onChoose('real')}>
          <GraduationCap size={22} aria-hidden="true"/>
          <span><strong>连接真实账号</strong><small>扫码或填入 Canvas Token，查看自己的课程。</small></span>
          <ArrowRight size={17} aria-hidden="true"/>
        </button>
      </div>
      <small>之后可在设置里切换。</small>
    </section>
  </main>;
}
