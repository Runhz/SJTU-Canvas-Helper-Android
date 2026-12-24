//! Small OpenAI-compatible transport shared by file/material chat, multi-turn tool-calling, and model discovery.
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub type Result<T> = std::result::Result<T, String>;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Clone, Debug, Default)]
pub struct TurnResponse {
    pub text: String,
    pub reasoning: String,
    pub tool_calls: Vec<ToolCall>,
    pub finish_reason: Option<String>,
    pub usage: Option<ModelUsage>,
    pub ttft_ms: Option<u64>,
    pub first_text_ms: Option<u64>,
    pub elapsed_ms: u64,
    pub decode_ms: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub cached_tokens: Option<u64>,
    pub reasoning_tokens: Option<u64>,
}

impl ModelUsage {
    fn from_value(value: &Value) -> Option<Self> {
        if !value.is_object() {
            return None;
        }
        let prompt = value["prompt_tokens"]
            .as_u64()
            .or_else(|| value["input_tokens"].as_u64())
            .unwrap_or(0);
        let completion = value["completion_tokens"]
            .as_u64()
            .or_else(|| value["output_tokens"].as_u64())
            .unwrap_or(0);
        let total = value["total_tokens"].as_u64().unwrap_or(prompt + completion);
        if prompt == 0 && completion == 0 && total == 0 {
            return None;
        }
        let cached = value["prompt_tokens_details"]["cached_tokens"]
            .as_u64()
            .or_else(|| value["input_tokens_details"]["cached_tokens"].as_u64())
            .or_else(|| value["cached_tokens"].as_u64())
            .or_else(|| value["prompt_cache_hit_tokens"].as_u64());
        let reasoning = value["completion_tokens_details"]["reasoning_tokens"]
            .as_u64()
            .or_else(|| value["output_tokens_details"]["reasoning_tokens"].as_u64())
            .or_else(|| value["reasoning_tokens"].as_u64());
        Some(Self {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: total.max(prompt + completion),
            cached_tokens: cached,
            reasoning_tokens: reasoning,
        })
    }

    fn merge(&mut self, other: &Self) {
        self.prompt_tokens = self.prompt_tokens.saturating_add(other.prompt_tokens);
        self.completion_tokens = self.completion_tokens.saturating_add(other.completion_tokens);
        self.total_tokens = self.total_tokens.saturating_add(other.total_tokens);
        if let Some(c) = other.cached_tokens {
            self.cached_tokens = Some(self.cached_tokens.unwrap_or(0).saturating_add(c));
        }
        if let Some(r) = other.reasoning_tokens {
            self.reasoning_tokens = Some(self.reasoning_tokens.unwrap_or(0).saturating_add(r));
        }
    }
}

/// CJK-aware token estimate used when a provider omits usage or before a request is sent.
pub fn estimate_tokens(text: &str) -> usize {
    let mut ascii = 0usize;
    let mut non_ascii = 0usize;
    for ch in text.chars() {
        if ch.is_ascii() {
            ascii += 1;
        } else {
            non_ascii += 1;
        }
    }
    (ascii / 4) + non_ascii
}

pub fn endpoint(base: &str, operation: &str) -> Result<String> {
    let mut url = reqwest::Url::parse(base.trim()).map_err(|_| "模型服务地址无效")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(local && url.scheme() == "http") {
        return Err("模型服务需要 HTTPS 地址".into());
    }
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("服务地址不能包含账号、Key、查询参数或片段".into());
    }
    let path = url.path().trim_end_matches('/');
    let path = path
        .strip_suffix("/chat/completions")
        .or_else(|| path.strip_suffix("/models"))
        .unwrap_or(path);
    url.set_path(&format!("{path}/{operation}"));
    Ok(url.into())
}

fn http() -> Result<reqwest::Client> {
    static SHARED: std::sync::OnceLock<std::result::Result<reqwest::Client, String>> = std::sync::OnceLock::new();
    SHARED
        .get_or_init(|| {
            reqwest::Client::builder()
                .dns_resolver(std::sync::Arc::new(crate::client::net_dns::Ipv4PreferredResolver))
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(std::time::Duration::from_secs(15))
                .timeout(std::time::Duration::from_secs(300))
                .pool_idle_timeout(std::time::Duration::from_secs(90))
                .pool_max_idle_per_host(8)
                .tcp_keepalive(std::time::Duration::from_secs(30))
                .build()
                .map_err(|_| "无法创建模型连接".to_string())
        })
        .clone()
}

fn status_message(status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        401 | 403 => "模型服务拒绝鉴权，请核对 API Key 和模型权限".into(),
        404 => "模型接口或模型名称不存在，请检查服务地址和模型列表".into(),
        413 => "[CONTEXT_LIMIT] 请求超过模型容量".into(),
        429 => "模型服务限流或额度不足，请稍后重试".into(),
        400 | 422 => "模型拒绝请求，请检查模型名称、上下文长度以及服务是否兼容 Chat Completions".into(),
        _ => format!("模型服务返回 HTTP {}", status.as_u16()),
    }
}

pub async fn models(base: &str, key: &str) -> Result<Vec<String>> {
    let list = model_metadata(base, key).await?;
    let mut ids: Vec<_> = list
        .iter()
        .filter_map(|v| v["id"].as_str().or_else(|| v.as_str()))
        .filter(|s| !s.is_empty() && s.len() < 256)
        .map(str::to_owned)
        .collect();
    ids.sort();
    ids.dedup();
    if ids.is_empty() {
        return Err("服务返回空模型列表，可手动输入模型名".into());
    }
    Ok(ids)
}

pub async fn model_metadata(base: &str, key: &str) -> Result<Vec<Value>> {
    let response = http()?
        .get(endpoint(base, "models")?)
        .bearer_auth(key.trim())
        .send()
        .await
        .map_err(|_| "获取模型列表失败，请检查网络和服务地址")?;
    if !response.status().is_success() {
        return Err(status_message(response.status()));
    }
    if response.content_length().is_some_and(|n| n > 4 * 1024 * 1024) {
        return Err("模型列表响应过大".into());
    }
    let body: Value = response
        .json()
        .await
        .map_err(|_| "模型服务未返回兼容的列表，可手动输入模型名")?;
    let list = body["data"]
        .as_array()
        .or_else(|| body["models"].as_array())
        .ok_or("服务不支持模型列表，可手动输入模型名")?;
    Ok(list.clone())
}

#[derive(Default)]
pub struct SseDecoder {
    pending: Vec<u8>,
    data: Vec<String>,
    pub done: bool,
}

impl SseDecoder {
    pub fn push(&mut self, bytes: &[u8]) -> Result<Vec<Value>> {
        self.pending.extend_from_slice(bytes);
        if self.pending.len() > 4 * 1024 * 1024 {
            return Err("模型流式响应块过大".into());
        }
        let mut output = Vec::new();
        while let Some(end) = self.pending.iter().position(|b| *b == b'\n') {
            let line = self.pending.drain(..=end).collect::<Vec<_>>();
            let line = std::str::from_utf8(&line)
                .map_err(|_| "模型流式响应编码无效")?
                .trim_end_matches(['\n', '\r']);
            if line.is_empty() {
                if let Some(value) = self.flush()? {
                    output.push(value);
                }
            } else if let Some(s) = line.strip_prefix("data:") {
                self.data.push(s.strip_prefix(' ').unwrap_or(s).to_string());
            }
        }
        Ok(output)
    }

    fn flush(&mut self) -> Result<Option<Value>> {
        let data = std::mem::take(&mut self.data).join("\n");
        if data.trim() == "[DONE]" {
            self.done = true;
            return Ok(None);
        }
        if data.trim().is_empty() {
            return Ok(None);
        }
        serde_json::from_str(&data)
            .map(Some)
            .map_err(|_| "模型流式数据格式不兼容".to_string())
    }

    pub fn finish(&mut self) -> Result<Vec<Value>> {
        let mut output = self.push(b"\n\n")?;
        if let Some(v) = self.flush()? {
            output.push(v);
        }
        Ok(output)
    }
}

fn content(value: &Value) -> String {
    if let Some(s) = value.as_str() {
        s.to_owned()
    } else {
        value
            .as_array()
            .map(|a| a.iter().filter_map(|v| v["text"].as_str()).collect())
            .unwrap_or_default()
    }
}

#[derive(Default)]
struct CompletionEnd {
    reason: Option<String>,
}

impl CompletionEnd {
    fn observe(&mut self, value: &Value) {
        if let Some(reason) = value["choices"][0]["finish_reason"].as_str() {
            self.reason = Some(reason.to_owned());
        }
    }

    fn validate(&self, done: bool, has_tool_calls: bool) -> Result<()> {
        match self.reason.as_deref() {
            Some("content_filter") => Err("回答被模型服务提前结束，已有内容已保留".into()),
            Some("stop") | Some("tool_calls") | Some("function_call") | Some("length") => Ok(()),
            _ if done || has_tool_calls => Ok(()),
            _ => Err("[INCOMPLETE] 回答连接提前结束，已有内容已保留，可继续生成".into()),
        }
    }
}

fn parse_allowed_output_limit(message: &str, current: usize) -> usize {
    let keywords = ["less than", "maximum", "max", "at most", "up to", "<=", "limit"];
    for kw in keywords {
        if let Some(pos) = message.find(kw) {
            let tail = &message[pos + kw.len()..];
            let digits: String = tail
                .chars()
                .skip_while(|c| !c.is_ascii_digit())
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if let Ok(n) = digits.parse::<usize>() {
                if (256..=1_048_576).contains(&n) {
                    return n.saturating_sub(1).max(512).min(current.saturating_sub(1).max(512));
                }
            }
        }
    }
    (current / 2).max(1024)
}

fn accumulate_tool_calls(acc: &mut Vec<ToolCall>, value: &Value) {
    let Some(items) = value.as_array() else {
        return;
    };
    for (fallback_idx, item) in items.iter().enumerate() {
        let idx = item["index"]
            .as_u64()
            .map(|n| n as usize)
            .unwrap_or(fallback_idx)
            .min(16);
        while acc.len() <= idx {
            acc.push(ToolCall::default());
        }
        let slot = &mut acc[idx];
        if let Some(id) = item["id"].as_str().filter(|s| !s.is_empty()) {
            slot.id = id.to_owned();
        }
        if let Some(name) = item["function"]["name"].as_str() {
            slot.name.push_str(name);
        }
        if let Some(args) = item["function"]["arguments"].as_str() {
            slot.arguments.push_str(args);
        }
    }
}

pub async fn stream(
    base: &str,
    key: &str,
    model: &str,
    messages: Value,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
) -> Result<String> {
    stream_with_reasoning(base, key, model, None, messages, on_text, on_phase, &mut |_| {}).await
}

fn reasoning_text(value: &Value) -> String {
    let text = content(&value["reasoning_content"]);
    if !text.is_empty() {
        return text;
    }
    let text = content(&value["reasoning"]);
    if !text.is_empty() {
        return text;
    }
    value["reasoning_details"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter(|v| v["type"].as_str() != Some("reasoning.encrypted"))
                .filter_map(|v| v["text"].as_str().or_else(|| v["summary"].as_str()))
                .collect::<Vec<_>>()
                .join("\n")
        })
        .unwrap_or_default()
}

pub async fn stream_with_reasoning(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<String> {
    stream_chat_internal(base, key, model, effort, messages, None, None, on_text, on_phase, on_reasoning)
        .await
        .map(|r| r.text)
}

pub async fn stream_turn_with_reasoning(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    max_output_tokens: Option<usize>,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<TurnResponse> {
    stream_chat_internal(base, key, model, effort, messages, None, max_output_tokens, on_text, on_phase, on_reasoning).await
}

pub async fn stream_with_reasoning_limited(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    max_output_tokens: Option<usize>,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<String> {
    stream_chat_internal(base, key, model, effort, messages, None, max_output_tokens, on_text, on_phase, on_reasoning)
        .await
        .map(|r| r.text)
}

pub async fn stream_turn_with_tools(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    tools: &[Value],
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<TurnResponse> {
    stream_turn_with_tools_limited(base, key, model, effort, messages, tools, None, on_text, on_phase, on_reasoning).await
}

pub async fn stream_turn_with_tools_limited(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    tools: &[Value],
    max_output_tokens: Option<usize>,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<TurnResponse> {
    let opt = if tools.is_empty() { None } else { Some(Value::Array(tools.to_vec())) };
    stream_chat_internal(base, key, model, effort, messages, opt.as_ref(), max_output_tokens, on_text, on_phase, on_reasoning).await
}

async fn stream_chat_internal(
    base: &str,
    key: &str,
    model: &str,
    effort: Option<&str>,
    messages: Value,
    tools: Option<&Value>,
    max_output_tokens: Option<usize>,
    on_text: &mut (dyn FnMut(String) + Send),
    on_phase: &mut (dyn FnMut(String) + Send),
    on_reasoning: &mut (dyn FnMut(String) + Send),
) -> Result<TurnResponse> {
    if key.trim().is_empty() || model.trim().is_empty() {
        return Err("请先配置模型名称和 API Key".into());
    }
    on_phase("正在连接模型服务…".into());
    let modern = model.to_ascii_lowercase();
    let mut limit_name = if modern.contains("mimo")
        || modern.starts_with("gpt-5")
        || modern.starts_with("gpt-6")
        || modern.starts_with("o1")
        || modern.starts_with("o3")
        || modern.starts_with("o4")
    {
        "max_completion_tokens"
    } else {
        "max_tokens"
    };
    let mut requested_limit = max_output_tokens.map(|n| n.clamp(512, 262_144));
    let mut include_usage = true;
    let base_messages = messages.clone();
    let mut work_messages = messages;
    let mut total_text = String::new();
    let mut total_reasoning = String::new();
    let mut total_usage: Option<ModelUsage> = None;
    let mut overall_ttft_ms: Option<u64> = None;
    let mut overall_first_text_ms: Option<u64> = None;
    let mut total_decode_ms: u64 = 0;
    let mut total_elapsed_ms: u64 = 0;
    let mut continuations = 0usize;
    let mut final_finish_reason: Option<String> = None;
    let mut final_tool_calls: Vec<ToolCall> = Vec::new();

    loop {
    let mut attempt = 0;
    let round_started = std::time::Instant::now();
    let response = loop {
        let mut body = json!({"model": model, "messages": work_messages, "stream": true});
        if let Some(limit) = requested_limit {
            body[limit_name] = json!(limit);
        }
        if include_usage {
            body["stream_options"] = json!({"include_usage": true});
        }
        if let Some(level @ ("low" | "medium" | "high" | "xhigh")) = effort {
            body["reasoning_effort"] = json!(level);
        }
        if let Some(t) = tools {
            body["tools"] = t.clone();
            body["tool_choice"] = json!("auto");
        }
        let response = http()?
            .post(endpoint(base, "chat/completions")?)
            .bearer_auth(key.trim())
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .json(&body)
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "模型连接超时，请重试"
                } else {
                    "无法连接模型服务，请检查网络与地址"
                }
            })?;
        if matches!(response.status().as_u16(), 400 | 422) && attempt < 3 {
            let status = response.status();
            let err_body: Value = response.json().await.unwrap_or_default();
            let message = err_body["error"]["message"]
                .as_str()
                .or_else(|| err_body["message"].as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if include_usage
                && (message.contains("stream_options") || message.contains("include_usage"))
                && ["unsupported", "not support", "unknown", "unrecognized", "invalid", "not allowed", "extra"]
                    .iter()
                    .any(|s| message.contains(s))
            {
                include_usage = false;
                attempt += 1;
                continue;
            }
            if requested_limit.is_some()
                && message.contains(limit_name)
                && ["must be", "less than", "exceeds", "too large", "maximum", "at most", "range"]
                    .iter()
                    .any(|s| message.contains(s))
            {
                requested_limit = requested_limit.map(|n| parse_allowed_output_limit(&message, n));
                if let Some(limit) = requested_limit {
                    on_phase(format!("服务端限制单次输出上限已调整为 {limit}，正在继续…"));
                }
                attempt += 1;
                continue;
            }
            if message.contains(limit_name)
                && ["unsupported", "not supported", "unknown", "unrecognized", "not allowed"]
                    .iter()
                    .any(|s| message.contains(s))
            {
                limit_name = if limit_name == "max_tokens" {
                    "max_completion_tokens"
                } else {
                    "max_tokens"
                };
                attempt += 1;
                continue;
            }
            if tools.is_some()
                && (message.contains("tool") || message.contains("function"))
                && ["unsupported", "not support", "unknown", "unrecognized", "invalid"]
                    .iter()
                    .any(|s| message.contains(s))
            {
                return Err("[TOOLS_UNSUPPORTED] 当前模型接口不支持工具调用".into());
            }
            if message.contains("context") || message.contains("too many tokens") {
                return Err("[CONTEXT_LIMIT] 资料超过模型容量".into());
            }
            if message.contains("image")
                && (message.contains("not support")
                    || message.contains("unsupported")
                    || message.contains("invalid content"))
            {
                return Err("当前模型或服务不接受图片，请切换支持图片的模型".into());
            }
            return Err(status_message(status));
        }
        break response;
    };

    if !response.status().is_success() {
        let status = response.status();
        if matches!(status.as_u16(), 400 | 413 | 422) {
            let err_body: Value = response.json().await.unwrap_or_default();
            let code = err_body["error"]["code"]
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase();
            let message = err_body["error"]["message"]
                .as_str()
                .unwrap_or("")
                .to_ascii_lowercase();
            if status.as_u16() == 413
                || code.contains("context_length")
                || message.contains("maximum context")
                || message.contains("context length")
                || message.contains("too many tokens")
            {
                return Err("[CONTEXT_LIMIT] 资料超过模型容量".into());
            }
            if message.contains("image")
                && (message.contains("not support")
                    || message.contains("unsupported")
                    || message.contains("invalid content"))
            {
                return Err("当前模型或服务不接受图片，请切换支持图片的模型".into());
            }
        }
        return Err(status_message(status));
    }

    let is_json = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|s| s.to_str().ok())
        .is_some_and(|s| s.contains("application/json"));

    let mut tool_calls: Vec<ToolCall> = Vec::new();
    let mut reasoning_acc = String::new();
    let mut round_usage: Option<ModelUsage> = None;
    let mut round_ttft_ms: Option<u64> = None;
    let mut round_first_text_ms: Option<u64> = None;
    let mut first_token_at: Option<std::time::Instant> = None;
    if is_json {
        on_phase("服务返回普通响应，正在等待完整内容…".into());
        let body: Value = response.json().await.map_err(|_| "模型响应解析失败")?;
        round_usage = ModelUsage::from_value(&body["usage"]);
        round_ttft_ms = Some(round_started.elapsed().as_millis() as u64);
        let thinking = reasoning_text(&body["choices"][0]["message"]);
        if !thinking.is_empty() {
            reasoning_acc.push_str(&thinking);
            on_reasoning(thinking);
        }
        accumulate_tool_calls(&mut tool_calls, &body["choices"][0]["message"]["tool_calls"]);
        let text = if let Some(choice_msg) = body["choices"][0].get("message") {
            content(&choice_msg["content"])
        } else {
            content(&body["choices"][0]["text"])
        };
        tool_calls.retain(|c| !c.name.is_empty());
        let reason = body["choices"][0]["finish_reason"].as_str().map(str::to_owned);
        if text.is_empty() && tool_calls.is_empty() && reason.as_deref() != Some("length") {
            return Err("模型没有返回正文".into());
        }
        if !text.is_empty() {
            round_first_text_ms = round_ttft_ms;
            on_text(text.clone());
        }
        round_started.elapsed();
        let decode_ms = round_first_text_ms.map(|t| (round_started.elapsed().as_millis() as u64).saturating_sub(t)).unwrap_or(0);
        total_elapsed_ms = total_elapsed_ms.saturating_add(round_started.elapsed().as_millis() as u64);
        total_decode_ms = total_decode_ms.saturating_add(decode_ms);
        if overall_ttft_ms.is_none() {
            overall_ttft_ms = round_ttft_ms;
        }
        if overall_first_text_ms.is_none() {
            overall_first_text_ms = round_first_text_ms.map(|t| overall_ttft_ms.unwrap_or(0) + t);
        }
        if let Some(u) = &round_usage {
            match &mut total_usage {
                Some(acc) => acc.merge(u),
                None => total_usage = Some(u.clone()),
            }
        }
        total_text.push_str(&text);
        if total_reasoning.is_empty() {
            total_reasoning.push_str(&reasoning_acc);
        } else {
            total_reasoning.push_str("\n\n");
            total_reasoning.push_str(&reasoning_acc);
        }
        final_tool_calls = tool_calls;
        final_finish_reason = reason;
    } else {
        let mut decoder = SseDecoder::default();
        let mut body = response.bytes_stream();
        let mut full = String::new();
        let mut end = CompletionEnd::default();
        let mut consume = |v: Value| -> Result<()> {
            if v.get("error").is_some() {
                return Err("模型在生成中返回错误，请检查服务额度或上下文设置".into());
            }
            if let Some(u) = ModelUsage::from_value(&v["usage"]) {
                round_usage = Some(u);
            }
            end.observe(&v);
            let delta = &v["choices"][0]["delta"];
            let thinking = reasoning_text(delta);
            let text = content(&delta["content"]);
            if (!thinking.is_empty() || !text.is_empty()) && round_ttft_ms.is_none() {
                round_ttft_ms = Some(round_started.elapsed().as_millis() as u64);
                first_token_at = Some(std::time::Instant::now());
            }
            if !thinking.is_empty() {
                on_phase("模型正在思考…".into());
                reasoning_acc.push_str(&thinking);
                on_reasoning(thinking);
            }
            accumulate_tool_calls(&mut tool_calls, &delta["tool_calls"]);
            if !text.is_empty() {
                if round_first_text_ms.is_none() {
                    round_first_text_ms = Some(round_started.elapsed().as_millis() as u64);
                }
                on_phase("正在回答…".into());
                full.push_str(&text);
                on_text(text);
            }
            Ok(())
        };
        while let Some(bytes) = body.next().await {
            for event in decoder.push(&bytes.map_err(|_| "回答连接中断，已收到的内容已保留")?)? {
                consume(event)?;
            }
            if decoder.done {
                break;
            }
        }
        for event in decoder.finish()? {
            consume(event)?;
        }
        tool_calls.retain(|c| !c.name.is_empty());
        end.validate(decoder.done, !tool_calls.is_empty())?;
        if full.trim().is_empty() && tool_calls.is_empty() && end.reason.as_deref() != Some("length") {
            return Err("模型没有返回正文，请检查该模型是否支持此接口".into());
        }
        let round_decode_ms = first_token_at.map(|t| t.elapsed().as_millis() as u64).unwrap_or(0);
        total_elapsed_ms = total_elapsed_ms.saturating_add(round_started.elapsed().as_millis() as u64);
        total_decode_ms = total_decode_ms.saturating_add(round_decode_ms);
        if overall_ttft_ms.is_none() {
            overall_ttft_ms = round_ttft_ms;
        }
        if overall_first_text_ms.is_none() {
            overall_first_text_ms = round_first_text_ms.map(|t| overall_ttft_ms.unwrap_or(0) + t);
        }
        if let Some(u) = &round_usage {
            match &mut total_usage {
                Some(acc) => acc.merge(u),
                None => total_usage = Some(u.clone()),
            }
        }
        total_text.push_str(&full);
        total_reasoning.push_str(&reasoning_acc);
        final_tool_calls = tool_calls;
        final_finish_reason = end.reason;
    }

    let valid_tools = !final_tool_calls.is_empty()
        && final_tool_calls.iter().all(|tc| !tc.name.is_empty() && serde_json::from_str::<Value>(&tc.arguments).is_ok());
    if final_finish_reason.as_deref() == Some("length") && continuations < 3 && !valid_tools {
        continuations += 1;
        if let Some(mut arr) = base_messages.as_array().cloned() {
            // Append the conversation prefix used in this round (system/history already in base or work).
            arr = work_messages.as_array().cloned().unwrap_or(arr);
            if !total_text.is_empty() {
                arr.push(json!({"role": "assistant", "content": total_text}));
            }
            arr.push(json!({
                "role": "user",
                "content": "上次输出因长度上限中断，请从最后一个字无缝继续，不要重复已写内容，不要解释。"
            }));
            work_messages = Value::Array(arr);
            if continuations == 1 {
                on_phase("输出较长，正在自动续写剩余内容…".into());
            }
            continue;
        }
    }

    if final_finish_reason.as_deref() == Some("length") && !total_text.trim().is_empty() {
        on_phase("已达到服务最大单次输出长度，已保留全部已生成内容".into());
    }
    return Ok(TurnResponse {
        text: total_text,
        reasoning: total_reasoning,
        tool_calls: if valid_tools { final_tool_calls } else { Vec::new() },
        finish_reason: final_finish_reason,
        usage: total_usage,
        ttft_ms: overall_ttft_ms,
        first_text_ms: overall_first_text_ms,
        elapsed_ms: total_elapsed_ms,
        decode_ms: total_decode_ms,
    });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reasoning_is_provider_text_only_and_never_encrypted_payload() {
        assert_eq!(reasoning_text(&json!({"reasoning_content":"实际思考"})), "实际思考");
        assert_eq!(
            reasoning_text(&json!({"reasoning_details":[{"type":"reasoning.encrypted","text":"SECRET"},{"type":"reasoning.summary","summary":"可见摘要"}]})),
            "可见摘要"
        );
        assert_eq!(reasoning_text(&json!({"content":"只有答案"})), "");
    }

    #[test]
    fn distinguishes_length_and_missing_terminal_from_complete() {
        let mut end = CompletionEnd::default();
        assert!(end.validate(false, false).unwrap_err().contains("[INCOMPLETE]"));
        end.observe(&json!({"choices":[{"finish_reason":"length"}]}));
        assert!(end.validate(true, false).is_ok());
        end.observe(&json!({"choices":[{"finish_reason":"stop"}]}));
        assert!(end.validate(false, false).is_ok());
        end.observe(&json!({"choices":[{"finish_reason":"tool_calls"}]}));
        assert!(end.validate(false, true).is_ok());
    }

    #[test]
    fn usage_parses_cache_and_reasoning_details() {
        let u = ModelUsage::from_value(&json!({
            "prompt_tokens": 1200, "completion_tokens": 340, "total_tokens": 1540,
            "prompt_tokens_details": {"cached_tokens": 800},
            "completion_tokens_details": {"reasoning_tokens": 120}
        })).unwrap();
        assert_eq!(u.prompt_tokens, 1200);
        assert_eq!(u.cached_tokens, Some(800));
        assert_eq!(u.reasoning_tokens, Some(120));
        assert!(ModelUsage::from_value(&Value::Null).is_none());
    }

    #[test]
    fn parses_provider_output_cap_precisely() {
        assert_eq!(parse_allowed_output_limit("max_tokens must be less than 8192", 32768), 8191);
        assert_eq!(parse_allowed_output_limit("maximum is 16384 tokens", 65536), 16383);
        assert_eq!(parse_allowed_output_limit("invalid value", 32000), 16000);
    }

    #[test]
    fn decodes_split_chinese_and_terminal_without_losing_the_tail() {
        let input = "data: {\"choices\":[{\"delta\":{\"content\":\"完整中文尾句。\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
        for step in 1..16 {
            let mut decoder = SseDecoder::default();
            let mut events = Vec::new();
            for chunk in input.as_bytes().chunks(step) {
                events.extend(decoder.push(chunk).unwrap());
            }
            events.extend(decoder.finish().unwrap());
            assert!(decoder.done);
            assert_eq!(content(&events[0]["choices"][0]["delta"]["content"]), "完整中文尾句。");
        }
    }

    #[test]
    fn reassembles_streaming_tool_calls_across_chunks() {
        let mut acc = Vec::new();
        accumulate_tool_calls(
            &mut acc,
            &json!([{"index":0,"id":"call_1","function":{"name":"compute_","arguments":"{\"expression\":"}}]),
        );
        accumulate_tool_calls(
            &mut acc,
            &json!([{"index":0,"function":{"name":"verify","arguments":"\"2+3*4\"}"}}, {"index":1,"id":"call_2","function":{"name":"plan_and_track","arguments":"{}"}}]),
        );
        assert_eq!(acc.len(), 2);
        assert_eq!(acc[0].id, "call_1");
        assert_eq!(acc[0].name, "compute_verify");
        assert_eq!(acc[0].arguments, "{\"expression\":\"2+3*4\"}");
        assert_eq!(acc[1].name, "plan_and_track");
    }
}
