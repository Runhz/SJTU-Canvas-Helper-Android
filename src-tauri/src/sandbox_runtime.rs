//! On-demand offline Pyodide runtime manager and token-gated loopback server for the local sandbox.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{Path as AxumPath, State as AxumState};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures::StreamExt;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

pub const PYODIDE_VERSION: &str = "0.26.4";

const PYODIDE_CORE_FILES: &[&str] = &[
    "pyodide.js",
    "pyodide.asm.js",
    "pyodide.asm.wasm",
    "python_stdlib.zip",
    "pyodide-lock.json",
];

const PYODIDE_MIRRORS: &[&str] = &[
    "https://cdn.jsdelivr.net/pyodide/v0.26.4/full",
    "https://fastly.jsdelivr.net/pyodide/v0.26.4/full",
    "https://unpkg.com/pyodide@0.26.4",
];

const PYPI_MIRRORS: &[&str] = &[
    "https://pypi.tuna.tsinghua.edu.cn/packages",
    "https://files.pythonhosted.org/packages",
];

const DOCS_PACK_WHEELS: &[(&str, &str)] = &[
    (
        "pypdf-7.2.0-py3-none-any.whl",
        "9d/b5/36b52010264f40f35fcd469f62586c0d88753c16682f2e156c42347f884b/pypdf-7.2.0-py3-none-any.whl",
    ),
    (
        "openpyxl-3.1.5-py2.py3-none-any.whl",
        "c0/da/977ded879c29cbd04de313843e76868e6e13408a94ed6b987245dc7c8506/openpyxl-3.1.5-py2.py3-none-any.whl",
    ),
    (
        "et_xmlfile-2.0.0-py3-none-any.whl",
        "c1/8b/5fe2cc11fee489817272089c4203e679c63b570a5aaeb18d852ae3cbba6a/et_xmlfile-2.0.0-py3-none-any.whl",
    ),
];

struct PackSpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    packages: &'static [&'static str],
    approx_mb: &'static str,
}

const PACK_SPECS: &[PackSpec] = &[
    PackSpec {
        id: "docs",
        name: "文档与表格处理包",
        description: "pypdf 7.2 · openpyxl 3.1（合并/拆分/裁剪 PDF、提取文本与多表 Excel 公式分析）",
        packages: &["pypdf", "openpyxl", "et_xmlfile"],
        approx_mb: "~0.7 MB",
    },
    PackSpec {
        id: "math",
        name: "科学计算与符号推导包",
        description: "numpy 1.26 · sympy 1.12（矩阵特征值、最小二乘拟合、微积分解析解）",
        packages: &["numpy", "sympy"],
        approx_mb: "~6 MB",
    },
    PackSpec {
        id: "plot",
        name: "科研绘图与图像包",
        description: "matplotlib 3.5 · pillow 10.2（实验曲线、误差棒、频谱与相图直出 PNG）",
        packages: &["matplotlib", "pillow"],
        approx_mb: "~18 MB",
    },
];

const MAX_RUNTIME_FILE_BYTES: u64 = 48 * 1024 * 1024;

fn is_safe_wheel_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 160
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name.ends_with(".whl")
}

#[derive(Clone)]
struct ServerContext {
    token: String,
    root_dir: PathBuf,
}

struct LoopbackServer {
    base_url: String,
    root_dir: PathBuf,
}

#[derive(Default)]
pub struct SandboxRuntimeState {
    server: Mutex<Option<LoopbackServer>>,
    install_lock: Mutex<()>,
}

fn pyodide_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("无法定位应用数据目录：{e}"))?;
    Ok(base.join("pyodide").join(PYODIDE_VERSION))
}

fn content_type_for(filename: &str) -> &'static str {
    if filename.ends_with(".wasm") {
        "application/wasm"
    } else if filename.ends_with(".zip") {
        "application/zip"
    } else if filename.ends_with(".json") {
        "application/json; charset=utf-8"
    } else {
        "application/javascript; charset=utf-8"
    }
}

pub fn validate_pyodide_file(name: &str, path: &Path) -> bool {
    let meta = match std::fs::metadata(path) {
        Ok(m) if m.is_file() => m,
        _ => return false,
    };
    let len = meta.len();
    match name {
        "pyodide.asm.wasm" => {
            if len < 1_000_000 || len > MAX_RUNTIME_FILE_BYTES {
                return false;
            }
            let Ok(mut f) = std::fs::File::open(path) else {
                return false;
            };
            let mut magic = [0u8; 4];
            use std::io::Read;
            f.read_exact(&mut magic).is_ok() && &magic == b"\0asm"
        }
        "python_stdlib.zip" => {
            if len < 1_000_000 || len > MAX_RUNTIME_FILE_BYTES {
                return false;
            }
            let Ok(mut f) = std::fs::File::open(path) else {
                return false;
            };
            let mut magic = [0u8; 4];
            use std::io::Read;
            f.read_exact(&mut magic).is_ok() && &magic == b"PK\x03\x04"
        }
        "pyodide-lock.json" => {
            if !(10_000..=10_000_000).contains(&len) {
                return false;
            }
            let Ok(bytes) = std::fs::read(path) else {
                return false;
            };
            serde_json::from_slice::<Value>(&bytes).is_ok_and(|v| v.is_object())
        }
        "pyodide.js" | "pyodide.asm.js" => (10_000..=10_000_000).contains(&len),
        _ if is_safe_wheel_filename(name) => {
            if !(1_024..=MAX_RUNTIME_FILE_BYTES).contains(&len) {
                return false;
            }
            let Ok(mut f) = std::fs::File::open(path) else {
                return false;
            };
            let mut magic = [0u8; 4];
            use std::io::Read;
            f.read_exact(&mut magic).is_ok() && &magic == b"PK\x03\x04"
        }
        _ => false,
    }
}

fn content_type_for_wheel(filename: &str) -> &'static str {
    if filename.ends_with(".whl") || filename.ends_with(".zip") {
        "application/zip"
    } else {
        content_type_for(filename)
    }
}

#[derive(Clone)]
struct PackArtifact {
    filename: String,
    urls: Vec<String>,
}

fn resolve_lockfile_pack_artifacts(dir: &Path, roots: &[&str]) -> Vec<PackArtifact> {
    let lock_path = dir.join("pyodide-lock.json");
    let Ok(bytes) = std::fs::read(&lock_path) else {
        return Vec::new();
    };
    let Ok(lock) = serde_json::from_slice::<Value>(&bytes) else {
        return Vec::new();
    };
    let Some(pkgs) = lock["packages"].as_object() else {
        return Vec::new();
    };
    let mut normalized_lookup: HashMap<String, String> = HashMap::new();
    for k in pkgs.keys() {
        normalized_lookup.insert(k.to_ascii_lowercase().replace('_', "-"), k.clone());
    }

    let mut visited: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<String> = roots.iter().map(|s| s.to_string()).collect();
    let mut out = Vec::new();

    while let Some(raw_name) = queue.pop_front() {
        let lookup = raw_name.to_ascii_lowercase().replace('_', "-");
        let Some(actual_key) = normalized_lookup.get(&lookup).cloned() else {
            continue;
        };
        if !visited.insert(actual_key.clone()) {
            continue;
        }
        let Some(entry) = pkgs.get(&actual_key) else {
            continue;
        };
        if let Some(fname) = entry["file_name"].as_str().filter(|s| is_safe_wheel_filename(s)) {
            let urls = PYODIDE_MIRRORS
                .iter()
                .map(|m| format!("{m}/{fname}"))
                .collect();
            out.push(PackArtifact {
                filename: fname.to_string(),
                urls,
            });
        }
        if let Some(deps) = entry["depends"].as_array() {
            for dep in deps {
                if let Some(d) = dep.as_str() {
                    queue.push_back(d.to_string());
                }
            }
        }
    }
    out
}

fn pack_artifacts(dir: &Path, pack_id: &str) -> Option<Vec<PackArtifact>> {
    match pack_id {
        "docs" => Some(
            DOCS_PACK_WHEELS
                .iter()
                .map(|(fname, rel_url)| PackArtifact {
                    filename: (*fname).to_string(),
                    urls: PYPI_MIRRORS
                        .iter()
                        .map(|m| format!("{m}/{rel_url}"))
                        .collect(),
                })
                .collect(),
        ),
        "math" => Some(resolve_lockfile_pack_artifacts(dir, &["numpy", "sympy"])),
        "plot" => Some(resolve_lockfile_pack_artifacts(dir, &["matplotlib", "pillow"])),
        _ => None,
    }
}

fn collect_pack_statuses(dir: &Path) -> (Vec<Value>, Vec<String>, Vec<String>) {
    let mut packs_json = Vec::with_capacity(PACK_SPECS.len());
    let mut lock_packages: Vec<String> = Vec::new();
    let mut pure_wheels: Vec<String> = Vec::new();

    for spec in PACK_SPECS {
        let artifacts = pack_artifacts(dir, spec.id).unwrap_or_default();
        let expected = if spec.id == "docs" {
            DOCS_PACK_WHEELS.len()
        } else {
            artifacts.len()
        };
        let mut present_count = 0usize;
        let mut total_bytes = 0u64;
        for art in &artifacts {
            let p = dir.join(&art.filename);
            if validate_pyodide_file(&art.filename, &p) {
                present_count += 1;
                total_bytes += std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
            }
        }
        let installed = expected > 0 && present_count == expected;
        if installed {
            if spec.id == "docs" {
                for art in &artifacts {
                    if !pure_wheels.contains(&art.filename) {
                        pure_wheels.push(art.filename.clone());
                    }
                }
            } else {
                for pkg in spec.packages {
                    let s = (*pkg).to_string();
                    if !lock_packages.contains(&s) {
                        lock_packages.push(s);
                    }
                }
            }
        }
        packs_json.push(json!({
            "id": spec.id,
            "name": spec.name,
            "description": spec.description,
            "packages": spec.packages,
            "approxSize": spec.approx_mb,
            "installed": installed,
            "fileCount": expected,
            "presentCount": present_count,
            "totalBytes": total_bytes,
        }));
    }

    (packs_json, lock_packages, pure_wheels)
}

fn collect_file_statuses(dir: &Path) -> (bool, u64, Vec<Value>) {
    let mut all_valid = true;
    let mut total_bytes = 0u64;
    let mut files = Vec::with_capacity(PYODIDE_CORE_FILES.len());

    for &name in PYODIDE_CORE_FILES {
        let p = dir.join(name);
        let present = validate_pyodide_file(name, &p);
        let bytes = if present {
            std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0)
        } else {
            0
        };
        if !present {
            all_valid = false;
        }
        total_bytes += bytes;
        files.push(json!({
            "name": name,
            "present": present,
            "bytes": bytes,
        }));
    }

    (all_valid, total_bytes, files)
}

async fn serve_pyodide_asset(
    AxumState(ctx): AxumState<Arc<ServerContext>>,
    AxumPath((req_token, filename)): AxumPath<(String, String)>,
) -> Response {
    if req_token != ctx.token {
        return (StatusCode::FORBIDDEN, "Forbidden").into_response();
    }
    if !PYODIDE_CORE_FILES.contains(&filename.as_str()) && !is_safe_wheel_filename(&filename) {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    }
    let path = ctx.root_dir.join(&filename);
    if !validate_pyodide_file(&filename, &path) {
        return (StatusCode::NOT_FOUND, "Asset Not Ready").into_response();
    }
    match tokio::fs::read(&path).await {
        Ok(bytes) => {
            let mut resp = Response::new(Body::from(bytes));
            *resp.status_mut() = StatusCode::OK;
            let headers = resp.headers_mut();
            headers.insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static(content_type_for_wheel(&filename)),
            );
            headers.insert(
                header::ACCESS_CONTROL_ALLOW_ORIGIN,
                HeaderValue::from_static("*"),
            );
            headers.insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=31536000, immutable"),
            );
            resp
        }
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "Read Error").into_response(),
    }
}

fn build_loopback_router(ctx: Arc<ServerContext>) -> Router {
    Router::new()
        .route("/{token}/{filename}", get(serve_pyodide_asset))
        .with_state(ctx)
}

async fn ensure_server_started(state: &SandboxRuntimeState, dir: &Path) -> Result<String, String> {
    let mut guard = state.server.lock().await;
    if let Some(existing) = guard.as_ref() {
        if existing.root_dir == dir {
            return Ok(existing.base_url.clone());
        }
    }

    let token = uuid::Uuid::new_v4().simple().to_string();
    let ctx = Arc::new(ServerContext {
        token: token.clone(),
        root_dir: dir.to_path_buf(),
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("无法启动本地沙箱资源服务：{e}"))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("无法获取本地沙箱端口：{e}"))?;
    let base_url = format!("http://127.0.0.1:{}/{}/", addr.port(), token);
    let router = build_loopback_router(ctx);

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });

    *guard = Some(LoopbackServer {
        base_url: base_url.clone(),
        root_dir: dir.to_path_buf(),
    });
    Ok(base_url)
}

fn build_status_value(dir: &Path, base_url: Option<String>) -> Value {
    let (installed, core_bytes, files) = collect_file_statuses(dir);
    let (packs, lock_packages, pure_wheels) = collect_pack_statuses(dir);
    let pack_bytes: u64 = packs
        .iter()
        .filter_map(|p| p["totalBytes"].as_u64())
        .sum();
    json!({
        "installed": installed,
        "version": PYODIDE_VERSION,
        "totalBytes": core_bytes,
        "totalWithPacksBytes": core_bytes + pack_bytes,
        "baseUrl": base_url,
        "files": files,
        "packs": packs,
        "installedLockPackages": lock_packages,
        "installedPureWheels": pure_wheels,
    })
}

async fn download_validated_asset(
    client: &reqwest::Client,
    dir: &Path,
    filename: &str,
    urls: &[String],
    index: usize,
    total_files: usize,
    on_progress: &Channel<Value>,
) -> Result<(), String> {
    let dest = dir.join(filename);
    if validate_pyodide_file(filename, &dest) {
        let len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
        let _ = on_progress.send(json!({
            "phase": "cached",
            "file": filename,
            "index": index + 1,
            "totalFiles": total_files,
            "bytes": len,
            "totalBytes": len,
        }));
        return Ok(());
    }

    let tmp = dir.join(format!("{filename}.tmp"));
    let mut last_err = String::new();
    for url in urls {
        let _ = on_progress.send(json!({
            "phase": "downloading",
            "file": filename,
            "index": index + 1,
            "totalFiles": total_files,
            "bytes": 0,
            "totalBytes": 0,
            "mirror": url,
        }));
        let resp = match client.get(url).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                last_err = format!("{url} 返回 HTTP {}", r.status().as_u16());
                continue;
            }
            Err(e) => {
                last_err = format!("{url} 连接失败：{e}");
                continue;
            }
        };

        let expected_total = resp.content_length().unwrap_or(0);
        if expected_total > MAX_RUNTIME_FILE_BYTES {
            last_err = format!("{filename} 响应大小超出限制");
            continue;
        }
        let mut file = match tokio::fs::File::create(&tmp).await {
            Ok(f) => f,
            Err(e) => {
                last_err = format!("无法写入缓存文件：{e}");
                break;
            }
        };

        let mut stream = resp.bytes_stream();
        let mut received = 0u64;
        let mut last_emit = Instant::now();
        let mut stream_ok = true;
        while let Some(chunk_res) = stream.next().await {
            let chunk = match chunk_res {
                Ok(c) => c,
                Err(e) => {
                    last_err = format!("传输中断：{e}");
                    stream_ok = false;
                    break;
                }
            };
            received += chunk.len() as u64;
            if received > MAX_RUNTIME_FILE_BYTES {
                last_err = format!("{filename} 超过最大体积限制");
                stream_ok = false;
                break;
            }
            if let Err(e) = file.write_all(&chunk).await {
                last_err = format!("磁盘写入失败：{e}");
                stream_ok = false;
                break;
            }
            if last_emit.elapsed() >= Duration::from_millis(120) {
                last_emit = Instant::now();
                let _ = on_progress.send(json!({
                    "phase": "downloading",
                    "file": filename,
                    "index": index + 1,
                    "totalFiles": total_files,
                    "bytes": received,
                    "totalBytes": expected_total,
                    "mirror": url,
                }));
            }
        }
        if stream_ok {
            if let Err(e) = file.flush().await {
                last_err = format!("缓存刷新失败：{e}");
                stream_ok = false;
            }
        }
        drop(file);
        if !stream_ok {
            let _ = tokio::fs::remove_file(&tmp).await;
            continue;
        }
        if !validate_pyodide_file(filename, &tmp) {
            last_err = format!("{filename} 校验未通过");
            let _ = tokio::fs::remove_file(&tmp).await;
            continue;
        }
        if tokio::fs::rename(&tmp, &dest).await.is_err() {
            let _ = tokio::fs::remove_file(&dest).await;
            if let Err(e) = tokio::fs::rename(&tmp, &dest).await {
                let _ = tokio::fs::remove_file(&tmp).await;
                last_err = format!("无法落盘 {filename}：{e}");
                continue;
            }
        }
        let final_len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(received);
        let _ = on_progress.send(json!({
            "phase": "verified",
            "file": filename,
            "index": index + 1,
            "totalFiles": total_files,
            "bytes": final_len,
            "totalBytes": final_len,
        }));
        return Ok(());
    }
    let _ = tokio::fs::remove_file(&tmp).await;
    Err(format!("下载 {filename} 失败：{last_err}"))
}

#[tauri::command]
pub async fn sandbox_pyodide_status<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SandboxRuntimeState>,
) -> Result<Value, String> {
    let dir = pyodide_dir(&app)?;
    let (installed, _, _) = collect_file_statuses(&dir);
    let base_url = if installed {
        Some(ensure_server_started(&state, &dir).await?)
    } else {
        None
    };

    Ok(build_status_value(&dir, base_url))
}

#[tauri::command]
pub async fn sandbox_pyodide_install<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SandboxRuntimeState>,
    on_progress: Channel<Value>,
) -> Result<Value, String> {
    let _install_guard = state.install_lock.lock().await;
    let dir = pyodide_dir(&app)?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("无法创建 Python 缓存目录：{e}"))?;

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(120))
        .user_agent("YanSiSandbox/0.9.12")
        .build()
        .map_err(|e| format!("无法初始化下载客户端：{e}"))?;

    let total_files = PYODIDE_CORE_FILES.len();
    for (idx, &filename) in PYODIDE_CORE_FILES.iter().enumerate() {
        let dest = dir.join(filename);
        if validate_pyodide_file(filename, &dest) {
            let len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
            let _ = on_progress.send(json!({
                "phase": "cached",
                "file": filename,
                "index": idx + 1,
                "totalFiles": total_files,
                "bytes": len,
                "totalBytes": len,
            }));
            continue;
        }

        let tmp = dir.join(format!("{filename}.tmp"));
        let mut last_err = String::new();
        let mut downloaded_ok = false;

        for &mirror in PYODIDE_MIRRORS {
            let url = format!("{mirror}/{filename}");
            let _ = on_progress.send(json!({
                "phase": "downloading",
                "file": filename,
                "index": idx + 1,
                "totalFiles": total_files,
                "bytes": 0,
                "totalBytes": 0,
                "mirror": mirror,
            }));

            let resp = match client.get(&url).send().await {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    last_err = format!("{mirror} 返回 HTTP {}", r.status().as_u16());
                    continue;
                }
                Err(e) => {
                    last_err = format!("{mirror} 连接失败：{e}");
                    continue;
                }
            };

            let expected_total = resp.content_length().unwrap_or(0);
            if expected_total > MAX_RUNTIME_FILE_BYTES {
                last_err = format!("{filename} 响应大小超出限制");
                continue;
            }

            let mut file = match tokio::fs::File::create(&tmp).await {
                Ok(f) => f,
                Err(e) => {
                    last_err = format!("无法写入缓存文件：{e}");
                    break;
                }
            };

            let mut stream = resp.bytes_stream();
            let mut received = 0u64;
            let mut last_emit = Instant::now();
            let mut stream_ok = true;

            while let Some(chunk_res) = stream.next().await {
                let chunk = match chunk_res {
                    Ok(c) => c,
                    Err(e) => {
                        last_err = format!("{mirror} 传输中断：{e}");
                        stream_ok = false;
                        break;
                    }
                };
                received += chunk.len() as u64;
                if received > MAX_RUNTIME_FILE_BYTES {
                    last_err = format!("{filename} 超过最大体积限制");
                    stream_ok = false;
                    break;
                }
                if let Err(e) = file.write_all(&chunk).await {
                    last_err = format!("磁盘写入失败：{e}");
                    stream_ok = false;
                    break;
                }
                if last_emit.elapsed() >= Duration::from_millis(120) {
                    last_emit = Instant::now();
                    let _ = on_progress.send(json!({
                        "phase": "downloading",
                        "file": filename,
                        "index": idx + 1,
                        "totalFiles": total_files,
                        "bytes": received,
                        "totalBytes": expected_total,
                        "mirror": mirror,
                    }));
                }
            }

            if stream_ok {
                if let Err(e) = file.flush().await {
                    last_err = format!("缓存刷新失败：{e}");
                    stream_ok = false;
                }
            }
            drop(file);

            if !stream_ok {
                let _ = tokio::fs::remove_file(&tmp).await;
                continue;
            }

            if !validate_pyodide_file(filename, &tmp) {
                last_err = format!("{filename} 校验未通过（来自 {mirror}）");
                let _ = tokio::fs::remove_file(&tmp).await;
                continue;
            }

            if tokio::fs::rename(&tmp, &dest).await.is_err() {
                let _ = tokio::fs::remove_file(&dest).await;
                if let Err(e) = tokio::fs::rename(&tmp, &dest).await {
                    let _ = tokio::fs::remove_file(&tmp).await;
                    last_err = format!("无法落盘 {filename}：{e}");
                    continue;
                }
            }

            let final_len = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(received);
            let _ = on_progress.send(json!({
                "phase": "verified",
                "file": filename,
                "index": idx + 1,
                "totalFiles": total_files,
                "bytes": final_len,
                "totalBytes": final_len,
                "mirror": mirror,
            }));
            downloaded_ok = true;
            break;
        }

        if !downloaded_ok {
            let _ = tokio::fs::remove_file(&tmp).await;
            return Err(format!("下载本机 Python 核心文件 {filename} 失败：{last_err}"));
        }
    }

    let (installed, _, _) = collect_file_statuses(&dir);
    if !installed {
        return Err("Python 运行时文件完整性校验失败，请重试下载".into());
    }
    let base_url = ensure_server_started(&state, &dir).await?;
    Ok(build_status_value(&dir, Some(base_url)))
}

#[tauri::command]
pub async fn sandbox_pyodide_install_pack<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SandboxRuntimeState>,
    pack_id: String,
    on_progress: Channel<Value>,
) -> Result<Value, String> {
    let _install_guard = state.install_lock.lock().await;
    let dir = pyodide_dir(&app)?;
    let (core_installed, _, _) = collect_file_statuses(&dir);
    if !core_installed {
        return Err("请先下载本机 Python 3.12 核心引擎，再按需安装扩展包".into());
    }
    let artifacts = pack_artifacts(&dir, pack_id.trim())
        .ok_or_else(|| format!("未知扩展包：{pack_id}"))?;
    if artifacts.is_empty() {
        return Err("未能从 pyodide-lock.json 解析扩展包依赖，请刷新核心包".into());
    }

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(120))
        .user_agent("YanSiSandbox/0.9.14")
        .build()
        .map_err(|e| format!("无法初始化下载客户端：{e}"))?;

    let total_files = artifacts.len();
    for (idx, art) in artifacts.iter().enumerate() {
        download_validated_asset(&client, &dir, &art.filename, &art.urls, idx, total_files, &on_progress)
            .await?;
    }

    let base_url = ensure_server_started(&state, &dir).await?;
    Ok(build_status_value(&dir, Some(base_url)))
}

#[tauri::command]
pub async fn sandbox_pyodide_remove_pack<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SandboxRuntimeState>,
    pack_id: String,
) -> Result<Value, String> {
    let _install_guard = state.install_lock.lock().await;
    let dir = pyodide_dir(&app)?;
    let target_id = pack_id.trim();
    let target_files: HashSet<String> = pack_artifacts(&dir, target_id)
        .ok_or_else(|| format!("未知扩展包：{target_id}"))?
        .into_iter()
        .map(|a| a.filename)
        .collect();

    let mut keep_files: HashSet<String> = HashSet::new();
    for spec in PACK_SPECS {
        if spec.id == target_id {
            continue;
        }
        let arts = pack_artifacts(&dir, spec.id).unwrap_or_default();
        let all_here = !arts.is_empty()
            && arts
                .iter()
                .all(|a| validate_pyodide_file(&a.filename, &dir.join(&a.filename)));
        if all_here {
            for a in arts {
                keep_files.insert(a.filename);
            }
        }
    }

    for fname in target_files {
        if !keep_files.contains(&fname) {
            let _ = tokio::fs::remove_file(dir.join(&fname)).await;
        }
    }

    let (installed, _, _) = collect_file_statuses(&dir);
    let base_url = if installed {
        Some(ensure_server_started(&state, &dir).await?)
    } else {
        None
    };
    Ok(build_status_value(&dir, base_url))
}

#[tauri::command]
pub async fn sandbox_pyodide_clear<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, SandboxRuntimeState>,
) -> Result<Value, String> {
    let _install_guard = state.install_lock.lock().await;
    let dir = pyodide_dir(&app)?;
    if dir.exists() {
        tokio::fs::remove_dir_all(&dir)
            .await
            .map_err(|e| format!("清理 Python 缓存失败：{e}"))?;
    }
    *state.server.lock().await = None;
    Ok(build_status_value(&dir, None))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_file_checks_magic_bytes_and_sizes() {
        let tmp = std::env::temp_dir().join(format!("yansi_pyodide_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();

        let bad_wasm = tmp.join("pyodide.asm.wasm");
        let mut bad_buf = vec![0u8; 1_000_064];
        std::fs::write(&bad_wasm, &bad_buf).unwrap();
        assert!(!validate_pyodide_file("pyodide.asm.wasm", &bad_wasm));

        bad_buf[..4].copy_from_slice(b"\0asm");
        std::fs::write(&bad_wasm, &bad_buf).unwrap();
        assert!(validate_pyodide_file("pyodide.asm.wasm", &bad_wasm));

        let zip_path = tmp.join("python_stdlib.zip");
        let mut zip_buf = vec![0u8; 1_000_064];
        zip_buf[..4].copy_from_slice(b"PK\x03\x04");
        std::fs::write(&zip_path, &zip_buf).unwrap();
        assert!(validate_pyodide_file("python_stdlib.zip", &zip_path));

        let lock_path = tmp.join("pyodide-lock.json");
        let padding = "a".repeat(12_000);
        std::fs::write(&lock_path, format!("{{\"packages\": {{}}, \"pad\": \"{padding}\"}}")).unwrap();
        assert!(validate_pyodide_file("pyodide-lock.json", &lock_path));

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn loopback_router_enforces_token_and_filename_allowlist() {
        let tmp = std::env::temp_dir().join(format!("yansi_pyodide_srv_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let js_payload = format!("// pyodide {}\n", "x".repeat(12_000));
        std::fs::write(tmp.join("pyodide.js"), js_payload.as_bytes()).unwrap();
        std::fs::write(tmp.join("secret.txt"), b"top-secret").unwrap();

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = build_loopback_router(Arc::new(ServerContext {
            token: "tok123".into(),
            root_dir: tmp.clone(),
        }));
        let server_task = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let client = reqwest::Client::new();
        let resp_bad_tok = client
            .get(format!("http://127.0.0.1:{port}/wrong/pyodide.js"))
            .send()
            .await
            .unwrap();
        assert_eq!(resp_bad_tok.status().as_u16(), 403);

        let resp_non_allow = client
            .get(format!("http://127.0.0.1:{port}/tok123/secret.txt"))
            .send()
            .await
            .unwrap();
        assert_eq!(resp_non_allow.status().as_u16(), 404);

        let resp_ok = client
            .get(format!("http://127.0.0.1:{port}/tok123/pyodide.js"))
            .send()
            .await
            .unwrap();
        assert_eq!(resp_ok.status().as_u16(), 200);
        assert_eq!(
            resp_ok.headers().get("content-type").unwrap(),
            "application/javascript; charset=utf-8"
        );
        let body = resp_ok.bytes().await.unwrap();
        assert_eq!(body.len(), js_payload.len());

        server_task.abort();
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
