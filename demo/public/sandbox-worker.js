/* Classic isolated Web Worker for YanSi local sandbox (JS + on-demand Pyodide Python). */
'use strict';

let pyodideInstance = null;
let pyodideBaseUrl = '';
let pyodidePackSig = '';
let pyodideLoadPromise = null;
let networkLocked = false;

function lockdownNetwork() {
  if (networkLocked) return;
  networkLocked = true;
  const blocked = function (name) {
    return function () {
      throw new Error('沙箱安全边界已禁用网络或持久化访问：' + name);
    };
  };
  const keys = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches'];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const fn = blocked(key);
    try {
      Object.defineProperty(self, key, {
        value: fn,
        configurable: false,
        writable: false,
      });
    } catch (_) {
      try {
        self[key] = fn;
      } catch (__) {
        /* Ignore non-configurable built-in hosts */
      }
    }
  }
  if (self.navigator && typeof self.navigator === 'object') {
    try {
      Object.defineProperty(self.navigator, 'sendBeacon', {
        value: blocked('navigator.sendBeacon'),
        configurable: false,
        writable: false,
      });
    } catch (_) {
      /* Ignore read-only navigator properties */
    }
  }
}

function normalizeVirtualPath(raw) {
  const cleaned = String(raw || '').trim().replace(/\\/g, '/');
  const prefixed = cleaned.startsWith('/') ? cleaned : '/' + cleaned;
  const parts = [];
  const rawParts = prefixed.split('/');
  for (let i = 0; i < rawParts.length; i++) {
    const seg = rawParts[i];
    if (!seg || seg === '.') continue;
    if (seg === '..' || seg.startsWith('.')) {
      throw new Error('非法沙箱路径：' + raw);
    }
    parts.push(seg);
  }
  return '/' + parts.join('/');
}

function toCanonicalWorkspacePath(raw) {
  const norm = normalizeVirtualPath(raw);
  if (norm === '/in/downloads' || norm.indexOf('/in/downloads/') === 0) {
    return '/workspace/downloads' + norm.slice('/in/downloads'.length);
  }
  if (norm === '/in/imported' || norm.indexOf('/in/imported/') === 0) {
    return '/workspace/imported' + norm.slice('/in/imported'.length);
  }
  if (norm === '/in/linked' || norm.indexOf('/in/linked/') === 0) {
    return '/workspace/linked' + norm.slice('/in/linked'.length);
  }
  if (norm === '/work' || norm.indexOf('/work/') === 0) {
    return '/workspace' + norm.slice('/work'.length);
  }
  if (norm === '/out' || norm.indexOf('/out/') === 0) {
    return '/workspace/out' + norm.slice('/out'.length);
  }
  return norm;
}

function isWritablePath(path) {
  const c = toCanonicalWorkspacePath(path);
  if (c !== '/workspace' && c.indexOf('/workspace/') !== 0) return false;
  if (c === '/workspace/downloads' || c.indexOf('/workspace/downloads/') === 0) return false;
  if (c === '/workspace/imported' || c.indexOf('/workspace/imported/') === 0) return false;
  if (c === '/workspace/linked' || c.indexOf('/workspace/linked/') === 0) return false;
  return true;
}

function buildImagePreviewDataUrl(path, bytes, base64) {
  if (!path || path.indexOf('/workspace/out/') !== 0) return null;
  if (!bytes || bytes.length === 0 || bytes.length > 2 * 1024 * 1024) return null;
  const dot = path.lastIndexOf('.');
  const ext = dot >= 0 ? path.slice(dot + 1).toLowerCase() : '';
  let mime = '';
  if (ext === 'png') mime = 'image/png';
  else if (ext === 'jpg' || ext === 'jpeg') mime = 'image/jpeg';
  else if (ext === 'svg') mime = 'image/svg+xml';
  if (!mime) return null;
  return 'data:' + mime + ';base64,' + base64;
}

function base64ToBytes(b64) {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes) {
  if (!bytes || bytes.length === 0) return '';
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

function bytesEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function formatLogArg(val) {
  if (typeof val === 'string') return val;
  if (val instanceof Error) return val.stack || val.message || String(val);
  try {
    return JSON.stringify(val);
  } catch (_) {
    return String(val);
  }
}

async function runJsTask(code, mountedFiles) {
  lockdownNetwork();

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const files = new Map();
  const initialWork = new Map();
  const dirtyPaths = new Set();
  const deletedPaths = new Set();

  for (let i = 0; i < (mountedFiles || []).length; i++) {
    const item = mountedFiles[i];
    if (!item || !item.path) continue;
    const norm = toCanonicalWorkspacePath(item.path);
    const bytes = base64ToBytes(item.base64 || '');
    files.set(norm, bytes);
    if (isWritablePath(norm)) {
      initialWork.set(norm, bytes);
    }
  }

  const fs = {
    list: function (dir) {
      const rawNorm = dir ? normalizeVirtualPath(dir).replace(/\/+$/, '') : '';
      const isLegacyIn = rawNorm === '/in';
      const canonical = rawNorm && !isLegacyIn ? toCanonicalWorkspacePath(rawNorm).replace(/\/+$/, '') : '/';
      const prefix = canonical === '/' ? '/' : canonical + '/';
      const out = [];
      files.forEach(function (bytes, p) {
        const match = isLegacyIn
          ? (p.indexOf('/workspace/downloads/') === 0 || p.indexOf('/workspace/imported/') === 0 || p.indexOf('/workspace/linked/') === 0)
          : (prefix === '/' || p.indexOf(prefix) === 0 || p === canonical);
        if (match) {
          out.push({
            path: p,
            size: bytes.length,
            readonly: !isWritablePath(p),
          });
        }
      });
      out.sort(function (a, b) {
        return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
      });
      return out;
    },
    exists: function (path) {
      return files.has(toCanonicalWorkspacePath(path));
    },
    readBytes: function (path) {
      const norm = toCanonicalWorkspacePath(path);
      const val = files.get(norm);
      if (!val) throw new Error('ENOENT: 找不到文件 ' + norm);
      return new Uint8Array(val);
    },
    readText: function (path) {
      try {
        return decoder.decode(fs.readBytes(path)).replace(/^\uFEFF/, '');
      } catch (_) {
        throw new Error('文本不是有效的 UTF-8，请使用 readBytes 按实际编码解码，或先转换编码');
      }
    },
    writeBytes: function (path, data) {
      const norm = toCanonicalWorkspacePath(path);
      if (!isWritablePath(norm)) {
        throw new Error('EACCES: 仅允许写入 /workspace/ 或 /workspace/out/：' + norm);
      }
      let bytes;
      if (ArrayBuffer.isView(data)) {
        bytes = new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      } else if (data instanceof ArrayBuffer || Object.prototype.toString.call(data) === '[object ArrayBuffer]') {
        bytes = new Uint8Array(data);
      } else if (Array.isArray(data)) {
        bytes = Uint8Array.from(data);
      } else {
        throw new Error('writeBytes 参数须为 Uint8Array、ArrayBuffer 或字节数组');
      }
      if (bytes.length > 36 * 1024 * 1024) {
        throw new Error('写入文件不能超过 36 MB');
      }
      files.set(norm, bytes);
      dirtyPaths.add(norm);
      deletedPaths.delete(norm);
    },
    writeText: function (path, text) {
      fs.writeBytes(path, encoder.encode(String(text == null ? '' : text)));
    },
    remove: function (path) {
      const norm = toCanonicalWorkspacePath(path);
      if (!isWritablePath(norm)) {
        throw new Error('EACCES: 仅允许删除 /workspace/ 或 /workspace/out/ 文件：' + norm);
      }
      const had = files.delete(norm);
      dirtyPaths.delete(norm);
      if (initialWork.has(norm)) deletedPaths.add(norm);
      return had;
    },
  };

  let stdout = '';
  let stderr = '';
  const appendOut = function (target, args) {
    const line = Array.prototype.slice.call(args).map(formatLogArg).join(' ') + '\n';
    if (target === 'err') {
      if (stderr.length < 65536) stderr = (stderr + line).slice(0, 65536);
    } else {
      if (stdout.length < 65536) stdout = (stdout + line).slice(0, 65536);
    }
  };
  const safeConsole = {
    log: function () { appendOut('out', arguments); },
    info: function () { appendOut('out', arguments); },
    warn: function () { appendOut('err', arguments); },
    error: function () { appendOut('err', arguments); },
  };

  let ok = true;
  let returnValue = null;
  const blockedParam = function (name) {
    return function () {
      throw new Error('沙箱安全边界已禁用网络或持久化访问：' + name);
    };
  };
  try {
    const AsyncFn = new Function(
      'fs',
      'console',
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'EventSource',
      'importScripts',
      'indexedDB',
      'caches',
      'globalThis',
      '"use strict"; return (async () => {\n' + String(code || '') + '\n})();',
    );
    const val = await AsyncFn(
      fs,
      safeConsole,
      blockedParam('fetch'),
      blockedParam('XMLHttpRequest'),
      blockedParam('WebSocket'),
      blockedParam('EventSource'),
      blockedParam('importScripts'),
      blockedParam('indexedDB'),
      blockedParam('caches'),
      self,
    );
    if (val !== undefined) {
      returnValue = typeof val === 'string' ? val.slice(0, 8192) : formatLogArg(val).slice(0, 8192);
    }
  } catch (err) {
    ok = false;
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    stderr = (stderr + (stderr ? '\n' : '') + msg).slice(0, 65536);
  }

  const writtenFiles = [];
  const discardedOutputs = [];
  let writtenBytesTotal = 0;
  dirtyPaths.forEach(function (norm) {
    if (!ok && norm.indexOf('/workspace/out/') === 0) {
      discardedOutputs.push(norm);
      return;
    }
    const bytes = files.get(norm);
    if (!bytes) return;
    writtenBytesTotal += bytes.length;
    if (writtenBytesTotal > 48 * 1024 * 1024) {
      throw new Error('沙箱单次输出文件总大小超出 48 MB 限制');
    }
    const b64 = bytesToBase64(bytes);
    const previewDataUrl = buildImagePreviewDataUrl(norm, bytes, b64);
    const entry = {
      path: norm,
      base64: b64,
      bytes: bytes.length,
    };
    if (previewDataUrl) entry.previewDataUrl = previewDataUrl;
    writtenFiles.push(entry);
  });

  return {
    ok: ok,
    engine: 'javascript',
    stdout: stdout,
    stderr: stderr,
    returnValue: returnValue,
    writtenFiles: writtenFiles,
    deletedPaths: Array.from(deletedPaths),
    discardedOutputs: discardedOutputs,
  };
}

function buildPackSignature(baseUrl, lockPackages, pureWheels) {
  const locks = Array.isArray(lockPackages) ? lockPackages.slice().sort() : [];
  const wheels = Array.isArray(pureWheels) ? pureWheels.slice().sort() : [];
  return String(baseUrl || '') + '|' + JSON.stringify(locks) + '|' + JSON.stringify(wheels);
}

async function ensurePyodide(baseUrl, lockPackages, pureWheels) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]+\/$/.test(String(baseUrl || ''))) {
    throw new Error('无效的本机 Pyodide 资源地址');
  }
  const sig = buildPackSignature(baseUrl, lockPackages, pureWheels);
  if (pyodideInstance && pyodideBaseUrl === baseUrl && pyodidePackSig === sig) {
    lockdownNetwork();
    return pyodideInstance;
  }
  if (!pyodideLoadPromise || pyodideBaseUrl !== baseUrl || pyodidePackSig !== sig) {
    if (networkLocked && pyodideInstance) {
      throw new Error('扩展包状态已变更，请重新启动沙箱 Worker');
    }
    pyodideBaseUrl = baseUrl;
    pyodidePackSig = sig;
    pyodideLoadPromise = (async function () {
      if (typeof self.loadPyodide !== 'function') {
        self.importScripts('/pyodide.js','/pyodide.asm.js');
      }
      const instance = await self.loadPyodide({ indexURL: baseUrl });
      const locks = Array.isArray(lockPackages) ? lockPackages.filter(Boolean) : [];
      if (locks.length > 0) {
        await instance.loadPackage(locks);
      }
      const wheels = Array.isArray(pureWheels) ? pureWheels.filter(Boolean) : [];
      if (wheels.length > 0) {
        const sitePackages = String(
          instance.runPython('import sysconfig; sysconfig.get_path("purelib")') || '/lib/python3.12/site-packages',
        );
        for (let i = 0; i < wheels.length; i++) {
          const whlName = String(wheels[i] || '');
          if (!whlName || whlName.indexOf('/') !== -1 || whlName.indexOf('..') !== -1) continue;
          const resp = await self.fetch(baseUrl + whlName);
          if (!resp.ok) {
            throw new Error('加载本地 Python 扩展包失败：' + whlName + ' (' + resp.status + ')');
          }
          const buf = await resp.arrayBuffer();
          await instance.unpackArchive(buf, 'zip', { extractDir: sitePackages });
        }
      }
      lockdownNetwork();
      pyodideInstance = instance;
      return instance;
    })();
  }
  return await pyodideLoadPromise;
}

function rmEmscriptenTree(FS, dirPath) {
  let st;
  try {
    st = FS.lstat(dirPath);
  } catch (_) {
    return;
  }
  if (FS.isLink(st.mode) || !FS.isDir(st.mode)) {
    try { FS.unlink(dirPath); } catch (_) {}
    return;
  }
  const names = FS.readdir(dirPath);
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    if (n === '.' || n === '..') continue;
    const child = dirPath === '/' ? '/' + n : dirPath + '/' + n;
    rmEmscriptenTree(FS, child);
  }
  try { FS.rmdir(dirPath); } catch (_) {}
}

function collectEmscriptenFiles(FS, dirPath, outMap, skipPrefixes) {
  let names = [];
  try {
    names = FS.readdir(dirPath);
  } catch (_) {
    return;
  }
  const skipped = Array.isArray(skipPrefixes) ? skipPrefixes : [];
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    if (n === '.' || n === '..') continue;
    const full = dirPath === '/' ? '/' + n : dirPath + '/' + n;
    let skip = false;
    for (let j = 0; j < skipped.length; j++) {
      if (full === skipped[j] || full.indexOf(skipped[j] + '/') === 0) {
        skip = true;
        break;
      }
    }
    if (skip) continue;
    let st;
    try {
      st = FS.lstat(full);
    } catch (_) {
      continue;
    }
    if (FS.isLink(st.mode)) continue;
    if (FS.isDir(st.mode)) {
      collectEmscriptenFiles(FS, full, outMap, skipped);
    } else if (FS.isFile(st.mode)) {
      outMap.set(full, FS.readFile(full));
    }
  }
}

async function runPythonTask(baseUrl, code, mountedFiles, lockPackages, pureWheels) {
  const pyodide = await ensurePyodide(baseUrl, lockPackages, pureWheels);
  const FS = pyodide.FS;

  rmEmscriptenTree(FS, '/in');
  rmEmscriptenTree(FS, '/work');
  rmEmscriptenTree(FS, '/out');
  rmEmscriptenTree(FS, '/workspace');
  FS.mkdirTree('/workspace/downloads');
  FS.mkdirTree('/workspace/imported');
  FS.mkdirTree('/workspace/linked');
  FS.mkdirTree('/workspace/out');
  FS.mkdirTree('/in');
  try { FS.symlink('/workspace/downloads', '/in/downloads'); } catch (_) {}
  try { FS.symlink('/workspace/imported', '/in/imported'); } catch (_) {}
  try { FS.symlink('/workspace/linked', '/in/linked'); } catch (_) {}
  try { FS.symlink('/workspace', '/work'); } catch (_) {}
  try { FS.symlink('/workspace/out', '/out'); } catch (_) {}

  const initialWork = new Map();
  for (let i = 0; i < (mountedFiles || []).length; i++) {
    const item = mountedFiles[i];
    if (!item || !item.path) continue;
    const norm = toCanonicalWorkspacePath(item.path);
    const parent = norm.slice(0, norm.lastIndexOf('/')) || '/';
    FS.mkdirTree(parent);
    const bytes = base64ToBytes(item.base64 || '');
    FS.writeFile(norm, bytes);
    if (isWritablePath(norm)) {
      initialWork.set(norm, bytes);
    }
  }

  const pyRunner = [
    'import sys, io, os, json, traceback',
    'os.environ.setdefault("MPLBACKEND", "Agg")',
    'os.chdir("/workspace")',
    '__out = io.StringIO()',
    '__err = io.StringIO()',
    '__prev_out, __prev_err = sys.stdout, sys.stderr',
    'sys.stdout, sys.stderr = __out, __err',
    '__ok = True',
    '__tb = ""',
    'try:',
    '    __ns = {',
    '        "__name__": "__main__",',
    '        "WORKSPACE_DIR": "/workspace",',
    '        "IN_DIR": "/in",',
    '        "WORK_DIR": "/workspace",',
    '        "OUT_DIR": "/workspace/out",',
    '        "DOWNLOADS_DIR": "/workspace/downloads",',
    '        "IMPORTED_DIR": "/workspace/imported",',
    '        "LINKED_DIR": "/workspace/linked",',
    '    }',
    '    exec(compile(__yansi_user_code, "<sandbox>", "exec"), __ns)',
    'except BaseException:',
    '    __ok = False',
    '    __tb = traceback.format_exc()',
    'finally:',
    '    sys.stdout, sys.stderr = __prev_out, __prev_err',
    '__err_text = (__err.getvalue() + ("\\n" + __tb if __tb else "")) if (__err.getvalue() or __tb) else ""',
    'json.dumps({"ok": __ok, "stdout": __out.getvalue()[:65536], "stderr": __err_text[:65536]})',
  ].join('\n');

  pyodide.globals.set('__yansi_user_code', String(code || ''));
  let rawJson;
  try {
    rawJson = await pyodide.runPythonAsync(pyRunner);
  } finally {
    try { pyodide.globals.delete('__yansi_user_code'); } catch (_) {}
  }

  const parsed = JSON.parse(String(rawJson || '{"ok":false,"stderr":"Empty response"}'));
  const finalWork = new Map();
  collectEmscriptenFiles(FS, '/workspace', finalWork, ['/workspace/downloads', '/workspace/imported', '/workspace/linked']);

  const writtenFiles = [];
  const discardedOutputs = [];
  let totalOutBytes = 0;
  finalWork.forEach(function (bytes, path) {
    if (!parsed.ok && path.indexOf('/workspace/out/') === 0) {
      discardedOutputs.push(path);
      return;
    }
    const prev = initialWork.get(path);
    if (!prev || !bytesEqual(prev, bytes)) {
      totalOutBytes += bytes.length;
      if (bytes.length > 36 * 1024 * 1024 || totalOutBytes > 48 * 1024 * 1024) {
        throw new Error('Python 沙箱输出文件总大小超出限制');
      }
      const b64 = bytesToBase64(bytes);
      const previewDataUrl = buildImagePreviewDataUrl(path, bytes, b64);
      const entry = {
        path: path,
        base64: b64,
        bytes: bytes.length,
      };
      if (previewDataUrl) entry.previewDataUrl = previewDataUrl;
      writtenFiles.push(entry);
    }
  });

  const deletedPaths = [];
  initialWork.forEach(function (_, path) {
    if (!finalWork.has(path)) {
      deletedPaths.push(path);
    }
  });

  return {
    ok: Boolean(parsed.ok),
    engine: 'python',
    stdout: String(parsed.stdout || ''),
    stderr: String(parsed.stderr || ''),
    returnValue: null,
    writtenFiles: writtenFiles,
    deletedPaths: deletedPaths,
    discardedOutputs: discardedOutputs,
  };
}

self.onmessage = async function (event) {
  const msg = event && event.data ? event.data : {};
  const id = msg.id;
  try {
    let result;
    if (msg.type === 'run_python') {
      result = await runPythonTask(
        msg.baseUrl,
        msg.code,
        msg.mountedFiles || [],
        msg.lockPackages || [],
        msg.pureWheels || [],
      );
    } else if (msg.type === 'run_js') {
      result = await runJsTask(msg.code, msg.mountedFiles || []);
    } else {
      throw new Error('未知沙箱任务类型：' + String(msg.type));
    }
    self.postMessage(Object.assign({ id: id }, result));
  } catch (err) {
    const message = err instanceof Error ? err.stack || err.message : String(err);
    self.postMessage({
      id: id,
      ok: false,
      engine: msg.type === 'run_python' ? 'python' : 'javascript',
      stdout: '',
      stderr: message.slice(0, 65536),
      returnValue: null,
      writtenFiles: [],
      deletedPaths: [],
      discardedOutputs: [],
    });
  }
};
