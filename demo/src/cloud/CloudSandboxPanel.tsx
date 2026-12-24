import { useEffect, useState } from 'react';
import { Cpu, FileText, FolderOpen, HardDrive, LoaderCircle, Play, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { cloudApi, type DynamicPythonSandboxResponse, type SandboxWorkspaceResponse } from './cloudApi';
import { useCloudStore } from './cloudStore';
import { hapticTap } from '../haptics';

const FALLBACK_LIMIT_BYTES = 256 * 1024 * 1024;
const DEFAULT_PYTHON_SNIPPET = `t = np.linspace(0, 6, 120)
y = 1.0 - np.exp(-0.75 * t) * np.cos(3.2 * t)
print(f"峰值超调: {(np.max(y) - 1.0) * 100:.2f}%, 可用数据集: {AVAILABLE_DATASETS}")
fig, ax = plt.subplots(figsize=(5.6, 3.2))
ax.plot(t, y, color="#C85A32", linewidth=2, label="阻尼响应")
ax.axhline(1.0, color="#666666", linestyle="--", linewidth=1, label="目标稳态")
ax.set_xlabel("时间 t (s)")
ax.set_ylabel("幅值")
ax.set_title(CHART_TITLE or "二阶系统阶跃响应仿真")
ax.legend(frameon=False)
fig.savefig(PLOT_PATH, dpi=300, bbox_inches="tight")`;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Web multi-user cloud sandbox quota & temporary files manager (256 MB per isolated session). */
export function CloudSandboxPanel({ notify }: { notify: (msg: string) => void }) {
  const cloud = useCloudStore();
  const [workspace, setWorkspace] = useState<SandboxWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [pythonCode, setPythonCode] = useState(DEFAULT_PYTHON_SNIPPET);
  const [chartTitle, setChartTitle] = useState('二阶系统阶跃响应仿真');
  const [runningPy, setRunningPy] = useState(false);
  const [pyResult, setPyResult] = useState<DynamicPythonSandboxResponse | null>(null);
  const [pyError, setPyError] = useState('');

  async function refresh() {
    if (!cloud.online) return;
    setLoading(true);
    try {
      const res = await cloudApi.getSandboxWorkspace();
      setWorkspace(res);
    } catch {
      notify('暂时无法获取云端沙箱空间状态');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [cloud.online]);

  async function handleClear() {
    if (!cloud.online || clearing) return;
    hapticTap();
    setClearing(true);
    try {
      const res = await cloudApi.clearSandboxWorkspace();
      setWorkspace(res);
      notify('已清空当前访客的云端临时文件（记忆与错题本不受影响）');
    } catch (err) {
      notify(err instanceof Error ? err.message : '清理临时文件失败');
    } finally {
      setClearing(false);
    }
  }

  async function handleRunPython() {
    if (!cloud.online || runningPy || !pythonCode.trim()) return;
    hapticTap();
    setRunningPy(true);
    setPyError('');
    try {
      const res = await cloudApi.runDynamicPythonSandbox(pythonCode, chartTitle);
      setPyResult(res);
      if (res.ok) {
        notify('动态 Python 沙箱执行完成');
        await refresh();
      }
    } catch (err) {
      setPyError(err instanceof Error ? err.message : '动态 Python 沙箱执行失败');
    } finally {
      setRunningPy(false);
    }
  }

  const limitBytes = workspace?.limit_bytes || FALLBACK_LIMIT_BYTES;
  const usedBytes = workspace?.used_bytes || 0;
  const pct = Math.min(100, Math.round((usedBytes / limitBytes) * 100));
  const files = workspace?.files || [];

  return (
    <div className="yansi-cloud-sandbox-panel">
      <div className="notice">
        <ShieldCheck size={17} />
        <div>
          <strong>无网 Bubblewrap 隔离执行环境</strong>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
            每人独立会话工作区，默认配额 {Math.round(limitBytes / (1024 * 1024))} MB，上传的实验数据与输出图表仅当前访客可见。
          </p>
        </div>
      </div>

      <div className="yansi-sandbox-quota-card">
        <div className="yansi-sandbox-quota-head">
          <span>
            <HardDrive size={14} /> 临时工作区已用
          </span>
          <strong>
            {formatBytes(usedBytes)} / {Math.round(limitBytes / (1024 * 1024))} MB ({pct}%)
          </strong>
        </div>
        <div className="yansi-sandbox-bar">
          <i style={{ width: `${Math.max(usedBytes > 0 ? 2 : 0, pct)}%` }} />
        </div>
        <div className="yansi-sandbox-actions">
          <button
            type="button"
            className="button secondary compact"
            disabled={!cloud.online || loading}
            onClick={() => void refresh()}
          >
            {loading ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
            刷新用量
          </button>
          <button
            type="button"
            className="button secondary compact danger"
            disabled={!cloud.online || clearing || files.length === 0}
            onClick={() => void handleClear()}
          >
            {clearing ? <LoaderCircle size={13} className="spin" /> : <Trash2 size={13} />}
            清空我的临时文件
          </button>
        </div>
      </div>

      <div className="yansi-sandbox-files" style={{ marginBottom: 14 }}>
        <div className="yansi-sandbox-files-head">
          <span><Play size={13} /> 动态 Python 科学计算与 300 DPI 绘图</span>
          <small>已预置 numpy / pandas / plt / PLOT_PATH / DATA_DIR</small>
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <input
            type="text"
            aria-label="图表标题（可选）"
            placeholder="图表标题（可选）"
            value={chartTitle}
            onChange={e => setChartTitle(e.target.value)}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface-soft)', color: 'var(--text)', fontSize: 12 }}
          />
          <textarea
            aria-label="动态 Python 计算与绘图脚本"
            rows={7}
            value={pythonCode}
            onChange={e => setPythonCode(e.target.value)}
            style={{ width: '100%', padding: '10px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface-soft)', color: 'var(--text)', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.55 }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="button primary compact"
              disabled={!cloud.online || runningPy || !pythonCode.trim()}
              onClick={() => void handleRunPython()}
            >
              {runningPy ? <LoaderCircle size={13} className="spin" /> : <Play size={13} />}
              {runningPy ? '沙箱执行中…' : '运行 Python 脚本'}
            </button>
            {pyResult && (
              <span className={`pill ${pyResult.ok ? 'green' : 'amber'}`}>
                {pyResult.ok ? `完成 · ${pyResult.runtime_driver}` : `退出码 ${pyResult.returncode}`}
              </span>
            )}
          </div>
          {pyError && <p className="notice amber" role="alert">{pyError}</p>}
          {pyResult && (pyResult.stdout || pyResult.stderr) && (
            <pre style={{ margin: 0, padding: 10, borderRadius: 10, background: 'var(--surface-soft)', border: '1px solid var(--line)', fontSize: 11, maxHeight: 160, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
              {[pyResult.stdout, pyResult.stderr].filter(Boolean).join('\n')}
            </pre>
          )}
          {pyResult?.plot_url && (
            <img
              src={pyResult.plot_url}
              alt={chartTitle || '动态计算输出图表'}
              style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--line)', background: '#fff' }}
            />
          )}
        </div>
      </div>

      <div className="yansi-sandbox-files">
        <div className="yansi-sandbox-files-head">
          <span><Cpu size={13} /> 当前沙箱临时文件（{files.length}）</span>
          <small>不影响长期记忆与错题本</small>
        </div>
        {!cloud.online ? (
          <p className="subtle">连接云端网关后可查看并清理你的独立沙箱工作区文件。</p>
        ) : files.length === 0 ? (
          <div className="yansi-sandbox-empty">
            <FolderOpen size={20} />
            <span>暂无临时上传或生成的文件，空间充裕。</span>
          </div>
        ) : (
          <ul className="yansi-sandbox-file-list">
            {files.map(item => (
              <li key={`${item.dir}-${item.name}`}>
                <FileText size={14} />
                <div>
                  {item.dir === 'artifacts' ? (
                    <a
                      href={`./api/v1/artifacts/${encodeURIComponent(item.name)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--accent)', textDecoration: 'underline', fontWeight: 600 }}
                    >
                      {item.name}
                    </a>
                  ) : (
                    <strong>{item.name}</strong>
                  )}
                  <small>{item.dir === 'artifacts' ? '生成产物 · 点击下载/预览' : '上传数据集'}</small>
                </div>
                <span>{formatBytes(item.size_bytes)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
