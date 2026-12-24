//! Minimal SSRF-safe Streamable HTTP / SSE MCP (Model Context Protocol) client for custom external tools.

use std::collections::HashSet;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const MCP_CONNECT_TIMEOUT_SECS: u64 = 10;
const MCP_CALL_TIMEOUT_SECS: u64 = 30;
const MAX_MCP_RESPONSE_BYTES: usize = 512 * 1024;
const MAX_MCP_RESULT_CHARS: usize = 48_000;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolDef {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub input_schema: Value,
    #[serde(default)]
    pub read_only: bool,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub auth_header: String,
    #[serde(default)]
    pub token: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub tools: Vec<McpToolDef>,
}

fn default_true() -> bool {
    true
}

fn is_non_loopback_private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            if v4.is_loopback() {
                return false;
            }
            v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || v4.is_multicast()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            if v6.is_loopback() {
                return false;
            }
            v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
        }
    }
}

pub fn validate_mcp_url(raw: &str) -> Result<reqwest::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 800 {
        return Err("MCP 服务地址为空或过长".into());
    }
    let url = reqwest::Url::parse(trimmed).map_err(|_| "MCP 服务地址格式无效".to_string())?;
    let host = url
        .host_str()
        .map(str::to_ascii_lowercase)
        .ok_or_else(|| "MCP 服务地址缺少主机名".to_string())?;
    let is_loopback = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]" | "::1");
    if url.scheme() != "https" && !(is_loopback && url.scheme() == "http") {
        return Err("MCP 服务地址必须使用 HTTPS（本机 127.0.0.1 / localhost 调试除外）".into());
    }
    if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
        return Err("MCP 服务地址不能包含账号密码或片段标识".into());
    }
    let bare_host = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare_host.parse::<IpAddr>() {
        if is_non_loopback_private_ip(ip) {
            return Err("出于安全考虑，MCP 服务禁止指向局域网私有 IP（仅允许公网 HTTPS 或本机回环）".into());
        }
    } else if !is_loopback && !host.contains('.') {
        return Err("MCP 公网域名格式不完整".into());
    }
    Ok(url)
}

pub fn parse_json_or_sse_response(content_type: &str, bytes: &[u8]) -> Result<Value, String> {
    if bytes.is_empty() {
        return Err("MCP 服务返回空响应".into());
    }
    let text = String::from_utf8_lossy(bytes);
    let trimmed = text.trim_start();
    if content_type.to_ascii_lowercase().contains("text/event-stream")
        || trimmed.starts_with("data:")
        || trimmed.starts_with("event:")
    {
        let mut last_json: Option<Value> = None;
        let mut event_data_lines: Vec<&str> = Vec::new();
        for line in text.lines() {
            let line = line.trim_end_matches('\r');
            if line.is_empty() {
                if !event_data_lines.is_empty() {
                    let joined = event_data_lines.join("\n");
                    if let Ok(v) = serde_json::from_str::<Value>(joined.trim()) {
                        last_json = Some(v);
                    }
                    event_data_lines.clear();
                }
                continue;
            }
            if let Some(rest) = line.strip_prefix("data:") {
                event_data_lines.push(rest.trim_start());
            }
        }
        if !event_data_lines.is_empty() {
            let joined = event_data_lines.join("\n");
            if let Ok(v) = serde_json::from_str::<Value>(joined.trim()) {
                last_json = Some(v);
            }
        }
        return last_json.ok_or_else(|| "未能从 MCP SSE 响应中解析有效 JSON-RPC 消息".to_string());
    }
    serde_json::from_slice::<Value>(bytes).map_err(|e| format!("MCP 响应 JSON 解析失败：{e}"))
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(MCP_CONNECT_TIMEOUT_SECS))
        .timeout(Duration::from_secs(MCP_CALL_TIMEOUT_SECS))
        .user_agent("YanSiMcpClient/0.9.14")
        .build()
        .map_err(|e| format!("无法初始化 MCP HTTP 客户端：{e}"))
}

fn build_headers(cfg: &McpServerConfig, session_id: Option<&str>) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/json, text/event-stream"),
    );
    let token = cfg.token.trim();
    if !token.is_empty() {
        let header_name = cfg.auth_header.trim();
        if header_name.is_empty() || header_name.eq_ignore_ascii_case("Authorization") {
            let val = if token.to_ascii_lowercase().starts_with("bearer ") {
                token.to_string()
            } else {
                format!("Bearer {token}")
            };
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&val).map_err(|_| "MCP 鉴权令牌包含非法字符".to_string())?,
            );
        } else {
            let hn = HeaderName::from_bytes(header_name.as_bytes())
                .map_err(|_| "MCP 自定义鉴权 Header 名称无效".to_string())?;
            let hv = HeaderValue::from_str(token)
                .map_err(|_| "MCP 鉴权令牌包含非法字符".to_string())?;
            headers.insert(hn, hv);
        }
    }
    if let Some(sid) = session_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(hv) = HeaderValue::from_str(sid) {
            headers.insert(HeaderName::from_static("mcp-session-id"), hv);
        }
    }
    Ok(headers)
}

async fn send_rpc(
    client: &reqwest::Client,
    url: &reqwest::Url,
    cfg: &McpServerConfig,
    session_id: Option<&str>,
    body: Value,
) -> Result<(Option<String>, Value), String> {
    let headers = build_headers(cfg, session_id)?;
    let resp = client
        .post(url.clone())
        .headers(headers)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("连接 MCP 服务失败：{e}"))?;

    let status = resp.status();
    let next_sid = resp
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let content_type = resp
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    let raw_bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取 MCP 响应失败：{e}"))?;
    if raw_bytes.len() > MAX_MCP_RESPONSE_BYTES {
        return Err("MCP 响应体超出 512 KB 安全限制".into());
    }
    if !status.is_success() {
        let preview = String::from_utf8_lossy(&raw_bytes).chars().take(200).collect::<String>();
        return Err(format!("MCP 服务返回 HTTP {}: {}", status.as_u16(), preview));
    }

    let parsed = parse_json_or_sse_response(&content_type, &raw_bytes)?;
    if let Some(err) = parsed.get("error").filter(|v| !v.is_null()) {
        let msg = err["message"].as_str().unwrap_or("MCP JSON-RPC 调用错误");
        return Err(format!("MCP 错误：{msg}"));
    }
    Ok((next_sid, parsed))
}

async fn initialize_session(
    client: &reqwest::Client,
    url: &reqwest::Url,
    cfg: &McpServerConfig,
) -> Result<(Option<String>, Value), String> {
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "YanSi-Android", "version": "0.9.14" }
        }
    });
    let (sid, resp) = send_rpc(client, url, cfg, None, init_req).await?;
    let server_info = resp["result"]["serverInfo"].clone();
    // Best-effort notifications/initialized per MCP HTTP spec.
    if let Ok(headers) = build_headers(cfg, sid.as_deref()) {
        let _ = client
            .post(url.clone())
            .headers(headers)
            .json(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"}))
            .send()
            .await;
    }
    Ok((sid, server_info))
}

fn infer_read_only(tool_val: &Value) -> bool {
    if let Some(hint) = tool_val["annotations"]["readOnlyHint"].as_bool() {
        return hint;
    }
    let name = tool_val["name"].as_str().unwrap_or("").to_ascii_lowercase();
    name.starts_with("get_")
        || name.starts_with("list_")
        || name.starts_with("read_")
        || name.starts_with("search_")
        || name.starts_with("query_")
        || name.starts_with("fetch_")
}

pub fn sanitize_mcp_ident(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            out.push(ch);
        } else {
            out.push('_');
        }
        if out.len() >= 28 {
            break;
        }
    }
    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        "item".into()
    } else {
        trimmed
    }
}

pub fn resolved_mcp_tool_defs(servers: &[McpServerConfig]) -> Vec<(String, McpServerConfig, McpToolDef)> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for srv in servers {
        if !srv.enabled || validate_mcp_url(&srv.url).is_err() {
            continue;
        }
        let srv_slug = sanitize_mcp_ident(if srv.id.is_empty() { &srv.name } else { &srv.id });
        for tool in &srv.tools {
            if !tool.enabled || tool.name.trim().is_empty() {
                continue;
            }
            let tool_slug = sanitize_mcp_ident(&tool.name);
            let mut exposed = format!("mcp_{srv_slug}__{tool_slug}");
            if exposed.len() > 60 {
                exposed.truncate(60);
            }
            if !seen.insert(exposed.clone()) {
                continue;
            }
            out.push((exposed, srv.clone(), tool.clone()));
        }
    }
    out
}

pub async fn discover_server_tools(cfg: &McpServerConfig) -> Result<Value, String> {
    let url = validate_mcp_url(&cfg.url)?;
    let client = build_http_client()?;
    let started = Instant::now();
    let (sid, server_info) = initialize_session(&client, &url, cfg).await?;
    let list_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });
    let (_, list_resp) = send_rpc(&client, &url, cfg, sid.as_deref(), list_req).await?;
    let raw_tools = list_resp["result"]["tools"]
        .as_array()
        .ok_or_else(|| "MCP 服务未返回有效 tools 数组".to_string())?;

    let mut tools = Vec::with_capacity(raw_tools.len().min(64));
    for item in raw_tools.iter().take(64) {
        let name = item["name"].as_str().unwrap_or("").trim();
        if name.is_empty() {
            continue;
        }
        let schema = if item["inputSchema"].is_object() {
            item["inputSchema"].clone()
        } else {
            json!({"type": "object", "properties": {}})
        };
        tools.push(json!({
            "name": name,
            "description": item["description"].as_str().unwrap_or(""),
            "inputSchema": schema,
            "readOnly": infer_read_only(item),
            "enabled": true,
        }));
    }

    let latency_ms = started.elapsed().as_millis().max(1) as u64;
    Ok(json!({
        "ok": true,
        "latencyMs": latency_ms,
        "serverInfo": server_info,
        "tools": tools,
        "message": format!("已连接 MCP 服务（{latency_ms} ms），发现 {} 个工具", tools.len()),
    }))
}

pub async fn call_server_tool(
    cfg: &McpServerConfig,
    tool_name: &str,
    arguments: Value,
) -> Result<Value, String> {
    let url = validate_mcp_url(&cfg.url)?;
    let client = build_http_client()?;
    let (sid, _) = initialize_session(&client, &url, cfg).await?;
    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": if arguments.is_object() { arguments } else { json!({}) }
        }
    });
    let (_, call_resp) = send_rpc(&client, &url, cfg, sid.as_deref(), call_req).await?;
    let result = &call_resp["result"];
    let is_error = result["isError"].as_bool() == Some(true);

    let mut parts: Vec<String> = Vec::new();
    if let Some(arr) = result["content"].as_array() {
        for block in arr.iter().take(20) {
            match block["type"].as_str().unwrap_or("") {
                "text" => {
                    if let Some(txt) = block["text"].as_str() {
                        parts.push(txt.to_string());
                    }
                }
                "resource" => {
                    if let Some(txt) = block["resource"]["text"].as_str() {
                        parts.push(txt.to_string());
                    } else if let Some(uri) = block["resource"]["uri"].as_str() {
                        parts.push(format!("[resource: {uri}]"));
                    }
                }
                "image" => parts.push("[MCP 返回图像内容]".into()),
                other if !other.is_empty() => parts.push(format!("[{other}]")),
                _ => {}
            }
        }
    } else if !result.is_null() {
        parts.push(result.to_string());
    }

    let joined: String = parts.join("\n").chars().take(MAX_MCP_RESULT_CHARS).collect();
    let preview: String = joined.chars().take(140).collect();
    Ok(json!({
        "ok": !is_error,
        "isError": is_error,
        "authority": "L1",
        "server": cfg.name,
        "tool": tool_name,
        "content": joined,
        "summary": if is_error {
            format!("MCP 工具 {} 执行报错：{}", tool_name, preview)
        } else {
            format!("MCP({}) {} 返回：{}", cfg.name, tool_name, if preview.is_empty() { "已完成" } else { &preview })
        }
    }))
}

#[tauri::command]
pub async fn mcp_test_server(config: Value) -> Result<Value, String> {
    let cfg: McpServerConfig =
        serde_json::from_value(config).map_err(|_| "MCP 服务配置参数无效".to_string())?;
    discover_server_tools(&cfg).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_mcp_url_enforces_https_except_loopback() {
        assert!(validate_mcp_url("https://mcp.example.com/sse").is_ok());
        assert!(validate_mcp_url("http://127.0.0.1:8080/mcp").is_ok());
        assert!(validate_mcp_url("http://localhost:3000/mcp").is_ok());
        assert!(validate_mcp_url("http://remote.example.com/mcp").is_err());
        assert!(validate_mcp_url("https://192.168.1.50/mcp").is_err());
        assert!(validate_mcp_url("https://user:pass@mcp.example.com/mcp").is_err());
    }

    #[test]
    fn parse_sse_and_json_responses() {
        let sse = b"event: message\ndata: {\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{\"tools\":[]}}\n\n";
        let parsed = parse_json_or_sse_response("text/event-stream", sse).unwrap();
        assert!(parsed["result"]["tools"].is_array());

        let plain = b"{\"jsonrpc\":\"2.0\",\"id\":2,\"result\":{\"ok\":true}}";
        let p2 = parse_json_or_sse_response("application/json", plain).unwrap();
        assert_eq!(p2["result"]["ok"], true);
    }
}
