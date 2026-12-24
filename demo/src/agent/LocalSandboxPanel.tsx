import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2Off,
  LoaderCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import * as runtime from '../runtime';
import {
  PERMISSION_MODE_META,
  loadPermissionMode,
  savePermissionMode,
  type AgentPermissionMode,
} from './agentPermissions';
import {
  clearPyodideRuntime,
  clearSandboxWorkspace,
  deleteSandboxFile,
  getPyodideStatus,
  getSandboxConfig,
  importFilesToSandbox,
  installPyodidePack,
  installPyodideRuntime,
  linkSandboxFolder,
  listSandboxFiles,
  MAX_WORKSPACE_BYTES,
  removePyodidePack,
  runSandboxCleanup,
  saveSandboxConfig,
  selfTestLocalJs,
  selfTestLocalPython,
  subscribePyodideProgress,
  unlinkSandboxFolder,
  type PyodideInstallProgress,
  type PyodidePackId,
  type PyodidePackStatus,
  type PyodideStatus,
  type SandboxConfig,
  type SandboxFileEntry,
} from './localSandbox';

const FALLBACK_PACKS: PyodidePackStatus[] = [
  {
    id: 'docs',
    name: '文档与表格处理包',
    description: 'pypdf 7.2 · openpyxl 3.1（合并/拆分/裁剪 PDF、提取文本与多表 Excel 公式分析）',
    packages: ['pypdf', 'openpyxl', 'et_xmlfile'],
    approxSize: '~0.7 MB',
    installed: false,
    fileCount: 3,
    presentCount: 0,
    totalBytes: 0,
  },
  {
    id: 'math',
    name: '科学计算与符号推导包',
    description: 'numpy 1.26 · sympy 1.12（矩阵特征值、最小二乘拟合、微积分解析解）',
    packages: ['numpy', 'sympy'],
    approxSize: '~6 MB',
    installed: false,
    fileCount: 0,
    presentCount: 0,
    totalBytes: 0,
  },
  {
    id: 'plot',
    name: '科研绘图与图像包',
    description: 'matplotlib 3.5 · pillow 10.2（实验曲线、误差棒、频谱与相图直出 PNG）',
    packages: ['matplotlib', 'pillow'],
    approxSize: '~18 MB',
    installed: false,
    fileCount: 0,
    presentCount: 0,
    totalBytes: 0,
  },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function LocalSandboxPanel({
  scope,
  notify,
}: {
  scope: string;
  notify: (msg: string) => void;
}) {
  const [pyStatus, setPyStatus] = useState<PyodideStatus | null>(null);
  const [config, setConfig] = useState<SandboxConfig | null>(null);
  const [permMode, setPermMode] = useState<AgentPermissionMode>(() => loadPermissionMode(scope));
  const [files, setFiles] = useState<SandboxFileEntry[]>([]);
  const [dirFilter, setDirFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [busyPack, setBusyPack] = useState<PyodidePackId | null>(null);
  const [progress, setProgress] = useState<PyodideInstallProgress | null>(null);
  const [testingPy, setTestingPy] = useState(false);
  const [testingJs, setTestingJs] = useState(false);
  const [importing, setImporting] = useState(false);
  const [linking, setLinking] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [diagnostic, setDiagnostic] = useState('');
  const [error, setError] = useState('');

  async function refreshAll() {
    setLoading(true);
    setError('');
    try {
      const [status, list, cfg] = await Promise.all([
        getPyodideStatus(),
        listSandboxFiles(scope),
        getSandboxConfig(scope),
      ]);
      setPyStatus(status);
      setFiles(list.files);
      setConfig(cfg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }

  useEffect(() => {
    setPermMode(loadPermissionMode(scope));
    void refreshAll();
    const unsub = subscribePyodideProgress(p => setProgress(p));
    return unsub;
  }, [scope]);

  function handlePermChange(next: AgentPermissionMode) {
    setPermMode(savePermissionMode(scope, next));
    notify(`智能体权限模式已切换为「${PERMISSION_MODE_META[next].label}」`);
  }

  async function handleRetentionChange(days: number) {
    setError('');
    try {
      const next = await saveSandboxConfig(scope, { retentionDays: days });
      setConfig(next);
      notify(`临时文件保留周期已设为 ${days} 天；成品与导入文件不会自动删除`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleRunCleanup(forceAllTemp = true) {
    if (cleaning) return;
    setCleaning(true);
    setError('');
    try {
      const res = await runSandboxCleanup(scope, forceAllTemp);
      setDiagnostic(
        `已清理 ${res.removedFiles} 个过期临时文件，释放 ${formatBytes(res.freedBytes)}；成品与导入已保留`,
      );
      notify(`沙箱清理完成，释放 ${formatBytes(res.freedBytes)}`);
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCleaning(false);
    }
  }

  async function handleInstallPython() {
    if (installing || busyPack) return;
    setInstalling(true);
    setError('');
    setDiagnostic('');
    try {
      const next = await installPyodideRuntime();
      setPyStatus(next);
      notify('本机 Python (Pyodide 0.26.4) 已下载并完成校验');
      setDiagnostic('已就绪：可离线执行 CPython 3.12 标准库及文件处理脚本');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      notify(`下载本机 Python 失败：${msg}`);
    } finally {
      setInstalling(false);
      setProgress(null);
    }
  }

  async function handleClearPython() {
    setError('');
    try {
      const next = await clearPyodideRuntime();
      setPyStatus(next);
      setDiagnostic('已清理本机 Python 离线缓存，仍保留零延迟 JS 沙箱');
      notify('已清理 Python 离线缓存');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleInstallPack(packId: PyodidePackId) {
    if (busyPack || installing) return;
    setBusyPack(packId);
    setError('');
    setDiagnostic('');
    try {
      const next = await installPyodidePack(packId);
      setPyStatus(next);
      const packName = (next.packs || FALLBACK_PACKS).find(p => p.id === packId)?.name || packId;
      notify(`「${packName}」已离线安装就绪`);
      setDiagnostic(`已安装扩展包「${packName}」，后续断网也能直接在沙箱 import 使用`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      notify(`安装扩展包失败：${msg}`);
    } finally {
      setBusyPack(null);
      setProgress(null);
    }
  }

  async function handleRemovePack(packId: PyodidePackId) {
    if (busyPack || installing) return;
    setBusyPack(packId);
    setError('');
    try {
      const next = await removePyodidePack(packId);
      setPyStatus(next);
      notify('已移除该 Python 扩展包缓存');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyPack(null);
    }
  }

  async function handleTestPython() {
    setTestingPy(true);
    setError('');
    try {
      const res = await selfTestLocalPython(scope);
      if (res.ok) {
        const msg = `Python ${res.version} 自检通过（${res.durationMs} ms）· 联网屏蔽=${res.networkBlocked ? '已阻断' : '异常'} · 只读保护=${res.readonlyProtected ? '已拦截' : '异常'}`;
        setDiagnostic(msg);
        notify('本机 Python 沙箱自检通过');
      } else {
        setError(res.error || 'Python 自检未通过');
      }
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTestingPy(false);
    }
  }

  async function handleTestJs() {
    setTestingJs(true);
    setError('');
    try {
      const res = await selfTestLocalJs(scope);
      if (res.ok) {
        setDiagnostic(`内置 JS Worker 沙箱自检通过（${res.durationMs} ms）· 联网阻断与只读保护正常`);
        notify('内置 JS 沙箱自检通过');
      } else {
        setError(res.error || 'JS 沙箱自检未通过');
      }
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTestingJs(false);
    }
  }

  async function handleImportFiles() {
    setImporting(true);
    setError('');
    try {
      const res = await importFilesToSandbox();
      if (res.files?.length) {
        notify(`已导入 ${res.files.length} 个文件到 /workspace/imported/`);
        setDiagnostic(`已导入：${res.files.map(f => f.name).join('、')}`);
      }
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  }

  async function handleLinkFolder() {
    if (linking) return;
    setLinking(true);
    setError('');
    try {
      const res = await linkSandboxFolder();
      if (res.ok && res.label) {
        notify(`已只读挂载文件夹「${res.label}」至 /workspace/linked/`);
        setDiagnostic(`外挂目录已就绪：/workspace/linked/${res.label}/`);
        await refreshAll();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLinking(false);
    }
  }

  async function handleUnlinkFolder(id: string) {
    setError('');
    try {
      await unlinkSandboxFolder(id);
      notify('已解除外挂目录授权');
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleClearWorkspace() {
    setError('');
    try {
      await clearSandboxWorkspace(scope, false);
      notify('已清空沙箱中间文件与成品，导入文件已保留');
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDeleteFile(path: string) {
    setError('');
    try {
      await deleteSandboxFile(scope, path, true);
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const progressText = progress
    ? `(${progress.index || 1}/${progress.totalFiles || 5}) ${progress.file || ''} ${
        progress.totalBytes && progress.bytes
          ? `${Math.min(100, Math.round((progress.bytes / progress.totalBytes) * 100))}%`
          : progress.bytes
            ? formatBytes(progress.bytes)
            : ''
      }`
    : '';

  const maxBytes = config?.maxWorkspaceBytes || MAX_WORKSPACE_BYTES;
  const usedBytes = config?.workspaceBytes || 0;
  const usedPct = Math.min(100, Math.round((usedBytes / maxBytes) * 100));
  const oldWebView=Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]||999)<91;
  const packs = pyStatus?.packs?.length ? pyStatus.packs : FALLBACK_PACKS;
  const visibleFiles =
    dirFilter === 'all' ? files : files.filter(f => f.dir === dirFilter);

  return (
    <div className="native-form">
      <div className="notice"><ShieldCheck size={18}/> 脚本在本机运行，导入的原件只读。</div>

      <div className="detail-section">
        <div className="section-heading">
          <h3 style={{ justifyContent: 'flex-start', gap: 6 }}>
            <HardDrive size={16} /> 存储与清理
          </h3>
          <span className="pill gray">
            {formatBytes(usedBytes)} / {formatBytes(maxBytes)}
          </span>
        </div>

        <div className="sandbox-quota-card">
          <div className="sandbox-quota-bar" role="progressbar" aria-valuenow={usedPct} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.max(usedBytes > 0 ? 3 : 0, usedPct)}%` }} />
          </div>
          <div className="sandbox-retention-row">
            <small>临时文件保留时间</small>
            <div className="segmented compact">
              {[3, 7, 14, 30].map(days => (
                <button
                  key={days}
                  type="button"
                  className={(config?.retentionDays || 7) === days ? 'selected' : ''}
                  onClick={() => void handleRetentionChange(days)}
                >
                  {days} 天
                </button>
              ))}
            </div>
          </div>
          <div className="sandbox-cleanup-footer">
            <small>
              {config?.lastCleanupAt
                ? `上次清理释放 ${formatBytes(config.lastFreedBytes)}（${config.lastRemovedFiles} 个文件）`
                : '后台只清理过期 .tmp 缓存；成品与导入文件保留'}
            </small>
            <button
              type="button"
              className="button secondary compact"
              disabled={cleaning}
              onClick={() => void handleRunCleanup(true)}
            >
              {cleaning ? <LoaderCircle size={13} className="spin" /> : <Trash2 size={13} />}
              清理过期临时文件
            </button>
          </div>
        </div>
      </div>

      <details className="detail-section"><summary>工具权限 · {PERMISSION_MODE_META[permMode].label}</summary>
        <div className="sandbox-mode-grid">
          {(['safe', 'workspace', 'full_auto'] as AgentPermissionMode[]).map(key => {
            const meta = PERMISSION_MODE_META[key];
            const selected = permMode === key;
            return (
              <button
                key={key}
                type="button"
                className={`sandbox-mode-card ${selected ? 'selected' : ''}`}
                onClick={() => handlePermChange(key)}
              >
                <div className="sandbox-mode-head">
                  <strong>{meta.label}</strong>
                  {selected && <span className="pill green">当前</span>}
                </div>
                <small>{meta.description}</small>
              </button>
            );
          })}
        </div>
      </details>

      <div className="detail-section">
        <h3 style={{ justifyContent: 'flex-start', gap: 6 }}>
          <Terminal size={16} /> Python 3.12 · 本地运行
        </h3>
        <div className="model-card">
          <Cpu size={21} />
          <div>
            <strong>
              {pyStatus?.installed
                ? `已离线就绪 · ${formatBytes(pyStatus.totalWithPacksBytes ?? pyStatus.totalBytes)}`
                : runtime.NATIVE
                  ? '核心文件待恢复'
                  : '浏览器预览模式'}
            </strong>
            <span>
              {installing
                ? `正在下载校验核心文件 ${progressText}`
                : pyStatus?.installed
                  ? oldWebView?'请先更新 Android System WebView，再运行 Python':'内置标准库，更多扩展按需下载'
                  : '重启应用可恢复内置运行环境'}
            </span>
          </div>
          <span className={`pill ${pyStatus?.installed ? 'green' : installing ? 'blue' : 'gray'}`}>
            {oldWebView?'需更新':pyStatus?.installed ? '已就绪' : installing ? '下载中' : '按需下载'}
          </span>
        </div>

        <div className="button-row" style={{ marginTop: 10, flexWrap: 'wrap', gap: 8 }}>
          {runtime.NATIVE && !pyStatus?.installed && (
            <button
              type="button"
              className="button primary"
              disabled={installing}
              onClick={() => void handleInstallPython()}
            >
              {installing ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}
              {installing ? '正在下载…' : '下载本机 Python 引擎'}
            </button>
          )}
          {pyStatus?.installed && (
            <button
              type="button"
              className="button primary"
              disabled={testingPy || installing || Boolean(busyPack)}
              onClick={() => void handleTestPython()}
            >
              {testingPy ? <LoaderCircle size={15} className="spin" /> : <CheckCircle2 size={15} />}
              自检 Python
            </button>
          )}
          {pyStatus?.installed && (
            <button
              type="button"
              className="button secondary"
              disabled={installing || testingPy || Boolean(busyPack)}
              onClick={() => void handleClearPython()}
            >
              <Trash2 size={15} />
              清理 Python 缓存
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            disabled={testingJs}
            onClick={() => void handleTestJs()}
          >
            {testingJs ? <LoaderCircle size={15} className="spin" /> : <Cpu size={15} />}
            测试 JavaScript
          </button>
        </div>

        <div className="sandbox-pack-grid">
          {packs.map(pack => {
            const isBusy = busyPack === pack.id;
            return (
              <div className="sandbox-pack-card" key={pack.id}>
                <div className="sandbox-pack-info">
                  <div className="sandbox-pack-title">
                    <Package size={15} />
                    <strong>{pack.name}</strong>
                    <span className={`pill ${pack.installed ? 'green' : 'gray'}`}>
                      {pack.installed ? `已装 ${formatBytes(pack.totalBytes)}` : pack.approxSize}
                    </span>
                  </div>
                  <small>{pack.description}</small>
                  <small className={`sandbox-pack-progress${isBusy && progress ? ' is-visible' : ''}`}>
                    {isBusy && progress ? `正在下载 ${progressText}` : ''}
                  </small>
                </div>
                {runtime.NATIVE && (
                  pack.installed ? (
                    <button
                      type="button"
                      className="button secondary compact"
                      disabled={Boolean(busyPack) || installing}
                      onClick={() => void handleRemovePack(pack.id)}
                    >
                      {isBusy ? <LoaderCircle size={13} className="spin" /> : <Trash2 size={13} />}
                      卸载
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button primary compact"
                      disabled={!pyStatus?.installed || Boolean(busyPack) || installing}
                      onClick={() => void handleInstallPack(pack.id)}
                    >
                      {isBusy ? <LoaderCircle size={13} className="spin" /> : <Download size={13} />}
                      {pyStatus?.installed ? '下载' : '需先装核心'}
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>

      {diagnostic && (
        <div role="status" className="notice">
          <CheckCircle2 size={16} />
          <p>{diagnostic}</p>
        </div>
      )}

      {error && (
        <div role="alert" className="notice amber">
          <p>{error}</p>
        </div>
      )}

      {runtime.NATIVE && (
        <div className="detail-section">
          <div className="section-heading">
            <h3 style={{ justifyContent: 'flex-start', gap: 6 }}>
              <FolderPlus size={16} /> 外部只读文件夹（{config?.linkedFolders.length || 0}）
            </h3>
            <button
              type="button"
              className="button secondary compact"
              disabled={linking}
              onClick={() => void handleLinkFolder()}
            >
              {linking ? <LoaderCircle size={13} className="spin" /> : <FolderPlus size={13} />}
              授权挂接目录
            </button>
          </div>
          {!config?.linkedFolders.length ? (
            <p className="paragraph subtle">
              尚未挂接本机外部目录；授权后可在 /workspace/linked/ 中只读读取指定文件夹内的讲义、数据或文档。
            </p>
          ) : (
            <div className="sandbox-linked-list">
              {config.linkedFolders.map(folder => (
                <div className="attachment-row" key={folder.id}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong>/workspace/linked/{folder.label}/</strong>
                    <small>Android SAF 持久化只读授权目录</small>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void handleUnlinkFolder(folder.id)}
                  >
                    <Link2Off size={14} /> 解绑
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="detail-section">
        <div className="section-heading">
          <h3 style={{ justifyContent: 'flex-start', gap: 6 }}>
            <HardDrive size={16} /> 工作区文件（{visibleFiles.length}/{files.length}）
          </h3>
          <button
            type="button"
            className="text-button"
            disabled={loading}
            onClick={() => void refreshAll()}
          >
            <RefreshCw size={14} className={loading && hasLoaded ? 'spin' : undefined} /> 刷新
          </button>
        </div>

        <div className="button-row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          {runtime.NATIVE && (
            <button
              type="button"
              className="button secondary"
              disabled={importing}
              onClick={() => void handleImportFiles()}
            >
              {importing ? <LoaderCircle size={15} className="spin" /> : <FolderOpen size={15} />}
              导入外部文件（多选）
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            disabled={loading}
            onClick={() => void handleClearWorkspace()}
          >
            <Trash2 size={15} /> 清空中间文件与成品
          </button>
        </div>

        <div className="filter-pills" style={{ marginBottom: 10 }}>
          {[
            ['all', '全部'],
            ['/workspace', '工作区'],
            ['/workspace/out', '成品 /out'],
            ['/workspace/downloads', '下载'],
            ['/workspace/imported', '已导入'],
            ['/workspace/linked', '外挂目录'],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={dirFilter === val ? 'selected' : ''}
              onClick={() => setDirFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>

        {loading && !hasLoaded && files.length === 0 ? (
          <p className="paragraph subtle">正在读取沙箱目录…</p>
        ) : visibleFiles.length === 0 ? (
          <p className="paragraph subtle">
            当前筛选目录下暂无文件。可先在录播/资料页下载文件，或点击上方「导入外部文件」。
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto', opacity: loading ? 0.75 : 1, transition: 'opacity .2s ease' }} className="sandbox-file-list">
            {visibleFiles.slice(0, 60).map(item => (
              <div className="attachment-row" key={item.path}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.path}
                  </strong>
                  <small>
                    {formatBytes(item.size)} ·{' '}
                    {item.dir === '/workspace/downloads'
                      ? '系统下载(只读)'
                      : item.dir === '/workspace/linked'
                        ? 'SAF 外挂(只读)'
                        : item.readonly
                          ? '已导入(只读)'
                          : item.dir === '/workspace/out'
                            ? '成品输出'
                            : '工作区可读写'}
                  </small>
                </div>
                 {item.dir !== '/workspace/downloads' && item.dir !== '/workspace/linked' && <button type="button" className="text-button" onClick={()=>void import('../runtime').then(r=>r.native('openFile',{sandboxPath:item.path,name:item.name})).catch(()=>notify('请使用系统阅读器打开'))}>预览</button>}
                {item.dir !== '/workspace/downloads' && item.dir !== '/workspace/linked' && (
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`保存 ${item.name} 到下载文件夹`}
                    onClick={()=>void import('../runtime').then(r=>r.native<{savedPath:string}>('exportFile',{sandboxPath:item.path,name:item.name})).then(result=>notify(`已保存到 ${result.savedPath}`)).catch(e=>notify(String(e)))}
                  >保存</button>
                )}
                {item.dir !== '/workspace/downloads' && item.dir !== '/workspace/linked' && (
                  <button type="button" className="text-button"
                    aria-label={`删除 ${item.name}`}
                    onClick={() => void handleDeleteFile(item.path)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
