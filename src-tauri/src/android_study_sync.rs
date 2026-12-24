//! Android-only bridge. Canvas receives an opaque, bounded ciphertext per device, never local credentials in the payload.
use crate::mobile::{MobileState, Session, MAIN_CAMPUS};
use reqwest::{Client, Method, Response, StatusCode};
use serde_json::{json, Value};
use std::{collections::BTreeMap, time::Duration};
use tauri::State;

const NAMESPACE: &str = "edu.sjtu.canvas-suixing.android.study-sync.v1";
const MAX_SLOT: usize = 256 * 1024;
const MAX_TOTAL: usize = 1536 * 1024;
const MAX_DEVICES: usize = 12;
const IDENTITY: &str = "/api/v1/users/self";
const DEVICES: &str = "/api/v1/users/self/custom_data/devices";
const SYNC_KEY: &str = "/api/v1/users/self/custom_data/sync_key";

fn device_id(value: &str) -> bool {
    value.len() == 32 && value.bytes().all(hex)
}

fn hex(b: u8) -> bool {
    b.is_ascii_digit() || (b'a'..=b'f').contains(&b)
}

fn sync_code(value: &str) -> bool {
    value.len() == 68
        && value.starts_with("AS1-")
        && value.as_bytes()[4..].iter().copied().all(hex)
}

fn envelope(value: &str) -> bool {
    if value.len() > MAX_SLOT { return false; }
    let mut parts = value.split('.');
    let (Some("1"), Some(iv), Some(cipher), None) = (parts.next(), parts.next(), parts.next(), parts.next()) else { return false; };
    iv.len() == 24 && iv.bytes().all(hex) && cipher.len() >= 24 && cipher.len() % 4 == 0
        && cipher.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
}

async fn read_json(mut response: Response, max: usize) -> Result<Value, String> {
    let invalid = || "Canvas 同步响应格式无效".to_string();
    if response.content_length().is_some_and(|n| n > max as u64) {
        return Err("Canvas 同步数据超过安全大小限制".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| invalid())? {
        if chunk.len() > max - body.len() { return Err("Canvas 同步数据超过安全大小限制".into()); }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| invalid())
}

fn request_error(status: StatusCode) -> String {
    match status.as_u16() {
        401 | 403 => "Canvas 拒绝了同步访问，请检查令牌与账号权限".into(),
        409 => "Canvas 同步写入发生冲突，请重试".into(),
        413 => "Canvas 拒绝了过大的同步数据".into(),
        429 => "Canvas 请求过多，请稍后重试".into(),
        code => format!("Canvas 同步接口未能完成请求（{code}）"),
    }
}

fn send_error(_: reqwest::Error) -> String {
    "无法连接本部 Canvas 同步接口，请检查网络后重试".to_string()
}

async fn verify_canvas_session<'a>(
    state: &'a State<'_, MobileState>,
    account_id: &str,
    identity_id: &str,
) -> Result<(Client, String, tokio::sync::RwLockReadGuard<'a, Option<Session>>), String> {
    if account_id.is_empty() || account_id.len() > 512 || identity_id.parse::<u64>().ok()
        .filter(|&id| id > 0).map(|id| id.to_string()).as_deref() != Some(identity_id) {
        return Err("请先联网验证当前 Canvas 账号".into());
    }
    // A switch/logout cannot replace this session while this request is in flight.
    let session = state.session.read().await;
    let token = session.as_ref().filter(|s| s.config.account_id == account_id)
        .map(|s| s.config.token.clone())
        .ok_or("Canvas 账号已切换或尚未验证，请重新打开同步")?;
    let client = Client::builder().redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15)).build().map_err(|_| "无法初始化 Canvas 同步")?;
    // Always verify against Canvas itself. A remembered profile ID is not proof of identity.
    let me = client.get(format!("{MAIN_CAMPUS}{IDENTITY}")).bearer_auth(&token)
        .send().await.map_err(send_error)?;
    if !me.status().is_success() { return Err(request_error(me.status())); }
    let id = read_json(me, 32 * 1024).await?["id"].as_u64().map(|id| id.to_string());
    if id.as_deref() != Some(identity_id) { return Err("Canvas 账号不匹配，未读取或发布同步数据".into()); }
    Ok((client, token, session))
}

#[tauri::command]
pub async fn android_study_sync(
    state: State<'_, MobileState>, account_id: String, identity_id: String,
    device: Option<String>, ciphertext: Option<String>,
) -> Result<Value, String> {
    let publish = match (device.as_deref(), ciphertext.as_deref()) {
        (None, None) => None,
        (Some(id), Some(data)) if device_id(id) && envelope(data) => Some((id, data)),
        _ => return Err("无效或过大的 Android 同步数据".into()),
    };
    let (client, token, _session) = verify_canvas_session(&state, &account_id, &identity_id).await?;

    let Some((device, data)) = publish else {
        let response = client.get(format!("{MAIN_CAMPUS}{DEVICES}")).query(&[("ns", NAMESPACE)])
            .bearer_auth(&token).send().await.map_err(send_error)?;
        let status = response.status();
        // Canvas documents status 400 for absent custom data. Do not turn arbitrary errors into an empty cloud.
        if status == StatusCode::BAD_REQUEST {
            let body = read_json(response, 8 * 1024).await?;
            if body["message"] == "no data for scope" { return Ok(json!({})); }
            return Err(request_error(status));
        }
        if !status.is_success() { return Err(request_error(status)); }
        let body = read_json(response, MAX_TOTAL).await?;
        if body.get("data").is_some_and(Value::is_null) { return Ok(json!({})); }
        let entries = body["data"].as_object().filter(|entries| entries.len() <= MAX_DEVICES)
            .ok_or("Canvas 同步设备数量超限或数据格式无效")?;
        let mut slots = BTreeMap::new();
        for (id, value) in entries {
            let data = value.as_str().filter(|data| envelope(data)).ok_or("Canvas 同步数据格式无效")?;
            if !device_id(id) { return Err("Canvas 同步设备标识无效".into()); }
            slots.insert(id, data);
        }
        return Ok(json!(slots));
    };

    // Only our device's slot is written. Canvas locks the namespace row during scoped updates.
    let response = client.request(Method::PUT, format!("{MAIN_CAMPUS}{DEVICES}/{device}"))
        .bearer_auth(&token).json(&json!({"ns": NAMESPACE, "data": data})).send().await.map_err(send_error)?;
    if !response.status().is_success() { return Err(request_error(response.status())); }
    if read_json(response, MAX_SLOT + 128).await?["data"] != data {
        return Err("Canvas 未确认收到完整同步数据，请重试".into());
    }
    Ok(Value::Null)
}

#[tauri::command]
pub async fn android_study_sync_key(
    state: State<'_, MobileState>, account_id: String, identity_id: String, code: Option<String>,
) -> Result<Value, String> {
    if let Some(ref candidate) = code {
        if !sync_code(candidate) {
            return Err("无效的同账号同步密钥".into());
        }
    }
    let (client, token, _session) = verify_canvas_session(&state, &account_id, &identity_id).await?;
    let response = client.get(format!("{MAIN_CAMPUS}{SYNC_KEY}")).query(&[("ns", NAMESPACE)])
        .bearer_auth(&token).send().await.map_err(send_error)?;
    let status = response.status();
    let existing = if status == StatusCode::BAD_REQUEST {
        let body = read_json(response, 8 * 1024).await?;
        if body["message"] == "no data for scope" { None } else { return Err(request_error(status)); }
    } else {
        if !status.is_success() { return Err(request_error(status)); }
        let body = read_json(response, 8 * 1024).await?;
        match body.get("data") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) if sync_code(s) => Some(s.clone()),
            Some(_) => return Err("Canvas 同步密钥格式无效".into()),
        }
    };
    if let Some(found) = existing {
        return Ok(Value::String(found));
    }
    let Some(candidate) = code else {
        return Ok(Value::Null);
    };
    let response = client.request(Method::PUT, format!("{MAIN_CAMPUS}{SYNC_KEY}"))
        .bearer_auth(&token).json(&json!({"ns": NAMESPACE, "data": candidate})).send().await.map_err(send_error)?;
    if !response.status().is_success() { return Err(request_error(response.status())); }
    if read_json(response, 8 * 1024).await?["data"] != candidate {
        return Err("Canvas 未确认保存同账号同步密钥，请重试".into());
    }
    Ok(Value::String(candidate))
}
