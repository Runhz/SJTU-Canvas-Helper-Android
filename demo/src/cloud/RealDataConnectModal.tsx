import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  KeyRound,
  LoaderCircle,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { Modal } from '../Modal';
import { courses as demoCourses } from '../domain';
import { originalRecordings } from '../lectureDemoData';
import { hapticTap } from '../haptics';
import { QR_REFRESH_MESSAGE, readQrMessage } from '../qrProtocol';
import { cloudApi } from './cloudApi';
import {
  connectRealCanvas,
  disconnectRealCanvas,
  finishQrLoginAndSync,
  logoutAccountSession,
  refreshCloudHealth,
  switchWorkspace,
  syncCanvasByCookies,
  syncRealCanvas,
  useCloudStore,
} from './cloudStore';

/** Dual-mode & Dual-Auth connector: jAccount QR (Recordings + Cross-Device Cloud Sync) + Canvas Token + Personal RAG Uploader. */
export function RealDataConnectModal({
  open,
  onClose,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}) {
  const cloud = useCloudStore();
  const [token, setToken] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://oc.sjtu.edu.cn');
  const [busyCanvas, setBusyCanvas] = useState(false);
  const [busyUpload, setBusyUpload] = useState(false);
  const [error, setError] = useState('');
  const [uploadMsg, setUploadMsg] = useState('');

  // jAccount QR state
  const [qrUuid, setQrUuid] = useState('');
  const [qrValue, setQrValue] = useState('');
  const [qrStatus, setQrStatus] = useState<'idle' | 'loading' | 'ready' | 'finishing' | 'error'>('idle');
  const [qrError, setQrError] = useState('');
  const [qrBusy, setQrBusy] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  const canvas = cloud.canvasStatus;
  const auth = cloud.authStatus;
  const canvasConnected = Boolean(canvas?.connected);
  const qrConnected = Boolean(auth?.services?.jaccount);

  const closeQrSocket = () => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
  };

  const requestQrSession = async () => {
    closeQrSocket();
    setQrStatus('loading');
    setQrError('');
    setQrValue('');
    try {
      const started = await cloudApi.startQrLogin();
      if (!mountedRef.current) return;
      setQrUuid(started.uuid);
      if (typeof WebSocket === 'undefined') {
        setQrError('当前环境不支持 WebSocket 扫码监听');
        setQrStatus('error');
        return;
      }
      const ws = new WebSocket(started.ws_url || `wss://jaccount.sjtu.edu.cn/jaccount/sub/${started.uuid}`);
      wsRef.current = ws;
      ws.onopen = () => {
        ws.send(QR_REFRESH_MESSAGE);
      };
      ws.onmessage = async ev => {
        const msg = readQrMessage(String(ev.data || ''), started.uuid);
        if (!mountedRef.current || !msg) return;
        if (msg.kind === 'code') {
          setQrValue(msg.url);
          setQrStatus('ready');
          return;
        }
        if (msg.kind === 'login') {
          closeQrSocket();
          setQrStatus('finishing');
          try {
            const authRes = await finishQrLoginAndSync(started.uuid);
            if (!mountedRef.current) return;
            const userLabel = authRes.user?.name || authRes.user?.account || '交大同学';
            const persistedMsg = authRes.account?.is_persistent ? '，云端账号档案与历史对话已自动同步' : '';
            notify(`jAccount 登录成功：${userLabel}${persistedMsg}`);
            setQrStatus('idle');
            setQrValue('');
          } catch (finishErr) {
            if (!mountedRef.current) return;
            setQrError(finishErr instanceof Error ? finishErr.message : String(finishErr));
            setQrStatus('error');
          }
        }
      };
      ws.onerror = () => {
        if (!mountedRef.current) return;
        setQrError('交大扫码 WebSocket 连接中断，请点击刷新重试');
        setQrStatus('error');
      };
    } catch (startErr) {
      if (!mountedRef.current) return;
      setQrError(startErr instanceof Error ? startErr.message : String(startErr));
      setQrStatus('error');
    }
  };

  useEffect(() => {
    if (!open) {
      closeQrSocket();
      return;
    }
    if (cloud.online && !qrConnected && !import.meta.env.VITEST && qrStatus === 'idle' && !qrValue) {
      void requestQrSession();
    }
  }, [open, cloud.online, qrConnected]);

  if (!open) return null;

  async function handleConnectCanvas() {
    const cleanToken = token.trim();
    if (!cleanToken) {
      setError('请粘贴在 oc.sjtu.edu.cn 账号设置页生成的访问令牌');
      return;
    }
    if (busyCanvas) return;
    hapticTap();
    setBusyCanvas(true);
    setError('');
    try {
      const res = await connectRealCanvas(cleanToken, baseUrl.trim() || 'https://oc.sjtu.edu.cn');
      setToken('');
      notify(`已接入真实 Canvas（${res.user_name || '交大同学'} · ${res.course_count ?? res.courses?.length ?? 0} 门课程）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接交大 Canvas 失败，请核对 Token');
    } finally {
      setBusyCanvas(false);
    }
  }

  async function handleSyncCanvas() {
    if (busyCanvas) return;
    hapticTap();
    setBusyCanvas(true);
    setError('');
    try {
      const res = await syncRealCanvas();
      notify(`已同步最新课程与作业（${res.courses?.length ?? 0} 门课程 / ${res.assignments?.length ?? 0} 项作业）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新 Canvas 数据失败');
    } finally {
      setBusyCanvas(false);
    }
  }

  async function handleDisconnectCanvas() {
    if (busyCanvas) return;
    hapticTap();
    setBusyCanvas(true);
    setError('');
    try {
      await disconnectRealCanvas();
      notify('已断开 Canvas Token 并清除会话内 Token');
    } catch (err) {
      setError(err instanceof Error ? err.message : '断开失败');
    } finally {
      setBusyCanvas(false);
    }
  }

  async function handleCookieSync() {
    setQrBusy(true);
    setQrError('');
    try {
      const cs = await syncCanvasByCookies();
      if (cs) {
        notify(`已通过扫码会话同步 Canvas：${cs.course_count ?? cs.courses.length} 门课程 / ${cs.assignment_count ?? cs.assignments.length} 项作业`);
      } else {
        setQrError('未能通过 jAccount Cookie 同步 Canvas，请尝试刷新或同时使用下方 Canvas Token');
      }
    } finally {
      setQrBusy(false);
    }
  }

  async function handleLogoutQr() {
    setQrBusy(true);
    setQrError('');
    try {
      await logoutAccountSession();
      setQrValue('');
      setQrStatus('idle');
      notify('已安全退出 jAccount 会话（你的云端学习档案已保留，下次扫码即可恢复）');
    } catch (err) {
      setQrError(err instanceof Error ? err.message : String(err));
    } finally {
      setQrBusy(false);
    }
  }

  async function handleRagUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busyUpload) return;
    hapticTap();
    setBusyUpload(true);
    setError('');
    setUploadMsg('');
    try {
      if(cloud.experienceMode==='real' && !cloud.authStatus?.account?.is_persistent)
        throw new Error('请先登录个人账号，再导入个人知识库');
      const res = await cloudApi.uploadRagFile(file);
      await refreshCloudHealth();
      setUploadMsg(`已将《${res.filename}》切片（${res.chunks_added} 段）写入你的专属 RAG 知识库`);
      notify(`已导入 ${res.filename} 至个人 RAG`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传资料失败');
    } finally {
      setBusyUpload(false);
    }
  }

  const serviceList = [
    { id: 'jaccount', label: 'jAccount 扫码', ok: Boolean(auth?.services?.jaccount) },
    { id: 'canvas_cookie', label: 'Canvas 网页会话', ok: Boolean(auth?.services?.canvas_cookie) },
    { id: 'video_space', label: '交大录播/字幕', ok: Boolean(auth?.services?.video_space) },
    { id: 'canvas_token', label: 'Canvas Token', ok: Boolean(auth?.services?.canvas_token || canvasConnected) },
  ];

  return (
    <Modal
      wide
      title="体验模式与真实学习空间"
      subtitle="支持 jAccount 扫码与 Canvas 访问令牌双通道并行接入；扫码还可激活跨设备云端个人学习档案"
      onClose={onClose}
    >
      <div className="yansi-real-connect-wrap">
        <div className="yansi-mode-switch-bar" role="radiogroup" aria-label="体验数据模式">
          <button
            type="button"
            role="radio"
            aria-checked={cloud.experienceMode === 'demo'}
            className={`yansi-mode-switch-btn ${cloud.experienceMode === 'demo' ? 'active' : ''}`}
            onClick={() => {
              hapticTap();
              switchWorkspace('demo');
              notify('已切换为「内置示例空间」');
            }}
          >
            <Sparkles size={15} />
            <div>
              <strong>方案一 · 内置示例空间</strong>
              <small>体验 {demoCourses.length} 门课程、{originalRecordings.length} 讲中英双语字幕真人课堂及配套作业与错题</small>
            </div>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={cloud.experienceMode === 'real'}
            className={`yansi-mode-switch-btn ${cloud.experienceMode === 'real' ? 'active' : ''}`}
            onClick={() => {
              hapticTap();
              switchWorkspace('real');
              notify(
                canvasConnected || qrConnected
                  ? '已切换为「我的真实学习空间」'
                  : '已切到真实空间，请扫码登录 jAccount 或填入 Canvas Token',
              );
            }}
          >
            <GraduationCap size={15} />
            <div>
              <strong>方案二 · 我的真实学习空间</strong>
              <small>
                {canvasConnected || qrConnected
                  ? `已连接 ${canvas?.user_name || auth?.user?.name || '个人交大账户'}`
                  : '全量 Canvas、真实录播字幕与跨设备恢复'}
              </small>
            </div>
          </button>
        </div>

        <div className="yansi-service-pills" aria-label="认证服务状态">
          {serviceList.map(svc => (
            <span key={svc.id} className={`yansi-service-pill ${svc.ok ? 'is-ok' : ''}`}>
              <CheckCircle2 size={12} />
              <span>{svc.label}</span>
            </span>
          ))}
        </div>

        {error && <div className="chat-error-bar">{error}</div>}
        {qrError && <div className="chat-error-bar">{qrError}</div>}

        {/* Section 1: jAccount QR Login */}
        <section className="yansi-connect-card" aria-label="交大 jAccount 扫码登录">
          <div className="yansi-connect-head">
            <div>
              <strong><QrCode size={15} /> 1. 方式一：交大 jAccount 扫码登录（推荐 · 解锁真实录播、字幕与跨设备恢复）</strong>
              <small>扫描「交我办 / 微信」二维码直连 v.sjtu.edu.cn 与 Canvas 网页会话，自动同步过往记录与 Soul 记忆</small>
            </div>
            {qrConnected && auth?.account?.is_persistent && (
              <span className="pill green">
                <Cloud size={12} /> 云档案已同步
              </span>
            )}
          </div>

          {qrConnected ? (
            <div className="yansi-canvas-connected-box">
              <p>
                当前已扫码登录：<strong>{auth?.user?.name || auth?.user?.account || '交大同学'}</strong>
                {auth?.user?.account ? `（@${auth.user.account}）` : ''}
                {auth?.account?.conversations_count ? ` · 云端已同步 ${auth.account.conversations_count} 段历史对话` : ''}
              </p>
              <div className="yansi-connect-actions">
                <button
                  type="button"
                  className="button secondary compact"
                  disabled={qrBusy}
                  onClick={() => void handleCookieSync()}
                >
                  {qrBusy ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                  通过扫码会话同步 Canvas
                </button>
                <button
                  type="button"
                  className="button secondary compact danger"
                  disabled={qrBusy}
                  onClick={() => void handleLogoutQr()}
                >
                  <LogOut size={13} />
                  退出当前账号
                </button>
              </div>
            </div>
          ) : (
            <div className="yansi-qr-box">
              <div className="yansi-qr-canvas-wrap">
                {qrValue ? (
                  <QRCodeCanvas value={qrValue} size={152} level="M" includeMargin />
                ) : (
                  <div className="yansi-qr-placeholder">
                    {qrStatus === 'loading' || qrStatus === 'finishing' ? (
                      <LoaderCircle size={24} className="spin" />
                    ) : (
                      <QrCode size={30} />
                    )}
                    <span>
                      {qrStatus === 'finishing'
                        ? '正在建立云端档案会话…'
                        : qrStatus === 'loading'
                          ? '正在请求交大二维码…'
                          : '点击右侧按钮生成二维码'}
                    </span>
                  </div>
                )}
              </div>
              <div className="yansi-qr-meta">
                <p>用手机「交我办 App」或微信扫码登录，同一账号从任何设备扫码均可自动恢复你的对话历史、记忆笔记与错题本。</p>
                <div className="yansi-connect-actions">
                  <button
                    type="button"
                    className="button primary compact"
                    disabled={qrStatus === 'loading' || qrStatus === 'finishing' || !cloud.online}
                    onClick={() => void requestQrSession()}
                  >
                    <RefreshCw size={13} />
                    <span>{qrValue ? '刷新二维码' : '生成 jAccount 二维码'}</span>
                  </button>
                  {qrUuid && qrStatus === 'ready' && (
                    <button
                      type="button"
                      className="button secondary compact"
                      onClick={async () => {
                        setQrStatus('finishing');
                        try {
                          await finishQrLoginAndSync(qrUuid);
                          notify('已确认 jAccount 登录状态并同步账号档案');
                          setQrStatus('idle');
                        } catch (e) {
                          setQrError(e instanceof Error ? e.message : String(e));
                          setQrStatus('ready');
                        }
                      }}
                    >
                      <CheckCircle2 size={13} />
                      <span>我已手机确认</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Canvas Personal Access Token */}
        <section className="yansi-connect-card" aria-label="交大 Canvas 实时直连">
          <div className="yansi-connect-head">
            <div>
              <strong><KeyRound size={15} /> 2. 方式二：Canvas 访问令牌（oc.sjtu.edu.cn · 可与扫码同时启用）</strong>
              <small>支持同步在修课程、作业截止时间、公告与课件。账号连接会加密保存。</small>
            </div>
            {canvasConnected && (
              <span className="pill green">
                <CheckCircle2 size={12} /> 已连接
              </span>
            )}
          </div>

          {canvasConnected ? (
            <div className="yansi-canvas-connected-box">
              <p>
                当前 Canvas：<strong>{cloud.canvasStatus?.user_name || '交大同学'}</strong> · 已同步{' '}
                <strong>{cloud.canvasStatus?.courses?.length ?? 0}</strong> 门课程 /{' '}
                <strong>{cloud.canvasStatus?.assignments?.length ?? 0}</strong> 项作业
                {typeof cloud.canvasStatus?.file_count === 'number' && (
                  <>
                    {' '}· <strong>{cloud.canvasStatus.file_count}</strong> 份课件
                  </>
                )}
                {typeof cloud.canvasStatus?.announcement_count === 'number' && (
                  <>
                    {' '}/ <strong>{cloud.canvasStatus.announcement_count}</strong> 条公告
                  </>
                )}
              </p>
              <div className="yansi-connect-actions">
                <button
                  type="button"
                  className="button secondary compact"
                  disabled={busyCanvas}
                  onClick={() => void handleSyncCanvas()}
                >
                  {busyCanvas ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                  立即刷新课程
                </button>
                <button
                  type="button"
                  className="button secondary compact danger"
                  disabled={busyCanvas}
                  onClick={() => void handleDisconnectCanvas()}
                >
                  <Unlink size={13} />
                  断开 Token
                </button>
              </div>
            </div>
          ) : (
            <div className="yansi-canvas-form">
              <label className="yansi-connect-field">
                <span>Canvas Personal Access Token</span>
                <input
                  type="password"
                  autoComplete="off"
                  placeholder="粘贴在 oc.sjtu.edu.cn 账号设置中生成的访问令牌（可与扫码同时使用）…"
                  value={token}
                  onChange={e => setToken(e.target.value)}
                />
              </label>
              <label className="yansi-connect-field">
                <span>学校 Canvas 地址（仅允许 *.sjtu.edu.cn HTTPS）</span>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={e => setBaseUrl(e.target.value)}
                />
              </label>
              <div className="yansi-canvas-guide" role="region" aria-label="30 秒获取交大 Canvas Token 指引">
                <div className="yansi-canvas-guide-head">
                  <strong><HelpCircle size={13} /> 30 秒获取交大 Canvas 访问令牌</strong>
                  <a
                    href="https://oc.sjtu.edu.cn/profile/settings"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="button secondary compact"
                  >
                    <ExternalLink size={12} /> 一键打开交大 Canvas 设置页
                  </a>
                </div>
                <ol className="yansi-canvas-guide-steps">
                  <li>用 jAccount 登录 <strong>oc.sjtu.edu.cn</strong> → 点击左下角「账号」→ 进入「设置」页。</li>
                  <li>下滑找到「已批准的集成」，点击蓝色的 <strong>+ 新建访问令牌</strong>（用途可填「砚思」）。</li>
                  <li>复制生成的那串 Token，粘贴回上方输入框即可同步全量课程、作业与课件。</li>
                </ol>
              </div>
              <div className="yansi-connect-actions">
                <button
                  type="button"
                  className="button primary"
                  disabled={!cloud.online || !token.trim() || busyCanvas}
                  onClick={() => void handleConnectCanvas()}
                >
                  {busyCanvas ? <LoaderCircle size={14} className="spin" /> : <GraduationCap size={14} />}
                  连接 Token 并同步真实 Canvas
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Section 3: Personal RAG upload */}
        <section className="yansi-connect-card" aria-label="上传个人学习资料到专属 RAG">
          <div className="yansi-connect-head">
            <div>
              <strong><Database size={15} /> 3. 导入个人课件 / 笔记到我的 RAG</strong>
              <small>支持 PDF、Office、Markdown、TXT、CSV（每份最多 20 MB）。{cloud.experienceMode==='demo'?'仅保存在示例空间，登录后不会带入个人账号。':'仅保存到当前账号。'}</small>
            </div>
          </div>
          <label className="yansi-rag-upload-drop">
            <input
              type="file"
              accept=".pdf,application/pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.md,.txt,.csv,.tsv,.odp,.odt,.ipynb,.rtf"
              style={{ display: 'none' }}
              onChange={e => void handleRagUpload(e)}
            />
            {busyUpload ? <LoaderCircle size={18} className="spin" /> : <Upload size={18} />}
            <strong>{busyUpload ? '正在解析切片并写入检索库…' : '选择文件上传至专属 RAG 知识库'}</strong>
            <span>上传后即可直接在「砚思」里围绕这份资料提问</span>
          </label>
          {uploadMsg && (
            <div className="notice" style={{ marginTop: 8 }}>
              <CheckCircle2 size={15} />
              <p>{uploadMsg}</p>
            </div>
          )}
        </section>

        <div className="notice" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 220 }}>
            <ShieldCheck size={17} />
            <p>
              登录后，砚思会加密保存当前账号的连接凭据和课程快照。交大上游会话到期后需重新验证。退出只结束此设备的砚思登录。
            </p>
          </div>
          <button
            type="button"
            className="button secondary compact danger"
            onClick={async () => {
              try {
                await cloudApi.clearSandboxWorkspace();
                await disconnectRealCanvas();
                notify('已清空当前访客上传资料并重置 Canvas 会话');
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
            }}
          >
            <Trash2 size={12} /> 清除访客工作区
          </button>
        </div>
      </div>
    </Modal>
  );
}
