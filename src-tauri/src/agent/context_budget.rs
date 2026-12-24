use serde_json::{json, Value};

use crate::ai_transport;

const PART_KEYS: [&str; 7] = [
    "system",
    "messages",
    "schemas",
    "calls",
    "results",
    "images",
    "overhead",
];

pub(super) const CONTEXT_PART_KEYS: [&str; 7] = PART_KEYS;

#[derive(Clone, Debug, Default)]
pub(super) struct ContextMeasurement {
    pub parts: [usize; 7],
}

impl ContextMeasurement {
    pub fn total(&self) -> usize {
        self.parts.iter().sum()
    }
}

fn head_str(text: &str, max_chars: usize) -> &str {
    match text.char_indices().nth(max_chars) {
        Some((idx, _)) => &text[..idx],
        None => text,
    }
}

fn tail_str(text: &str, max_chars: usize) -> &str {
    let total = text.chars().count();
    if total <= max_chars {
        return text;
    }
    let start = text
        .char_indices()
        .nth(total - max_chars)
        .map(|(idx, _)| idx)
        .unwrap_or(0);
    &text[start..]
}

fn content_text_parts(content: &Value) -> (String, usize) {
    match content {
        Value::String(s) => (s.clone(), 0),
        Value::Array(items) => {
            let mut text = String::new();
            let mut images = 0usize;
            for item in items {
                if let Some(t) = item["text"].as_str() {
                    if !text.is_empty() {
                        text.push('\n');
                    }
                    text.push_str(t);
                }
                if item["type"].as_str() == Some("image_url") || item.get("image_url").is_some() {
                    images += 1;
                }
            }
            (text, images)
        }
        _ => (String::new(), 0),
    }
}

pub(super) fn measure_context(messages: &[Value], tool_defs: &[Value]) -> ContextMeasurement {
    let mut m = ContextMeasurement::default();
    for msg in messages {
        let role = msg["role"].as_str().unwrap_or("");
        let (text, images) = content_text_parts(&msg["content"]);
        m.parts[5] += images * 1500;
        m.parts[6] += 4;
        let text_tokens = ai_transport::estimate_tokens(&text);
        match role {
            "system" => m.parts[0] += text_tokens,
            "tool" => m.parts[4] += text_tokens,
            _ => m.parts[1] += text_tokens,
        }
        if let Some(calls) = msg["tool_calls"].as_array() {
            m.parts[6] += calls.len() * 6;
            for call in calls {
                if let Some(name) = call["function"]["name"].as_str() {
                    m.parts[3] += ai_transport::estimate_tokens(name);
                }
                if let Some(args) = call["function"]["arguments"].as_str() {
                    m.parts[3] += ai_transport::estimate_tokens(args);
                }
            }
        }
    }
    for def in tool_defs {
        if let Ok(raw) = serde_json::to_string(def) {
            m.parts[2] += ai_transport::estimate_tokens(&raw);
        }
    }
    m
}

pub(super) fn context_usage_event(
    window: usize,
    measurement: &ContextMeasurement,
    real_prompt_tokens: Option<u64>,
    compressed: bool,
) -> Value {
    let mut values: [u64; 7] = std::array::from_fn(|i| measurement.parts[i] as u64);
    let (used, estimated) = match real_prompt_tokens.filter(|p| *p > 0) {
        Some(prompt) => {
            let raw_total = measurement.total().max(1) as u128;
            let mut sum = 0u64;
            for v in values.iter_mut() {
                *v = ((prompt as u128).saturating_mul(*v as u128) / raw_total) as u64;
                sum = sum.saturating_add(*v);
            }
            let max_idx = values
                .iter()
                .enumerate()
                .max_by_key(|(_, v)| **v)
                .map(|(i, _)| i)
                .unwrap_or(1);
            if prompt >= sum {
                values[max_idx] = values[max_idx].saturating_add(prompt - sum);
            }
            (prompt, false)
        }
        None => (measurement.total() as u64, true),
    };
    let mut parts = serde_json::Map::new();
    for (key, value) in PART_KEYS.iter().zip(values.iter()) {
        parts.insert((*key).to_string(), json!(value));
    }
    json!({
        "type": "context_usage",
        "usedTokens": used,
        "windowTokens": window,
        "estimated": estimated,
        "compressed": compressed,
        "parts": Value::Object(parts),
    })
}

fn extract_path_hints(raw: &str, value: Option<&Value>) -> Vec<String> {
    let mut paths: Vec<String> = Vec::new();
    let mut push_path = |s: &str| {
        let trimmed = s.trim();
        if !trimmed.is_empty() && trimmed.len() <= 1000 && !paths.iter().any(|p| p == trimmed) {
            paths.push(trimmed.to_string());
        }
    };
    if let Some(v) = value {
        for key in ["fullResultPath", "savedPath", "path", "filePath"] {
            if let Some(s) = v.get(key).and_then(Value::as_str) {
                push_path(s);
            }
        }
        if let Some(files) = v.get("files").and_then(Value::as_array) {
            for f in files.iter().take(20) {
                if let Some(s) = f.get("path").and_then(Value::as_str) {
                    push_path(s);
                }
            }
        }
    }
    if value.is_none() {
        for line in raw.lines() {
            let trimmed = line.trim().trim_matches('"').trim_end_matches(',');
            if (trimmed.starts_with("/workspace/") || trimmed.starts_with("/out/"))
                && !trimmed.contains(' ')
                && trimmed.len() <= 400
            {
                push_path(trimmed);
            }
        }
    }
    paths
}

pub(super) fn fold_single_tool_result(raw: &str) -> String {
    let total_chars = raw.chars().count();
    if total_chars <= 16_000 {
        return raw.to_string();
    }
    let parsed = serde_json::from_str::<Value>(raw).ok();
    let paths = extract_path_hints(raw, parsed.as_ref());
    let path_line = if paths.is_empty() {
        String::new()
    } else {
        format!("\n[保留完整路径] {}", paths.join(" ; "))
    };
    let marker = format!(
        "\n...[结果过长已折叠预览，完整长度 {total_chars} 字符；若工具返回了 fullResultPath 请用 sandbox_fs read 分页读取，或用 sandbox_run 在沙箱内处理该文件]...\n"
    );
    format!(
        "{}{}{}{}",
        head_str(raw, 12_000),
        marker,
        tail_str(raw, 3_000),
        path_line
    )
}

fn protected_start_index(messages: &[Value], keep_rounds: usize) -> usize {
    let assistant_indices: Vec<usize> = messages
        .iter()
        .enumerate()
        .filter_map(|(i, m)| (m["role"].as_str() == Some("assistant")).then_some(i))
        .collect();
    if assistant_indices.len() <= keep_rounds {
        messages.len()
    } else {
        assistant_indices[assistant_indices.len() - keep_rounds]
    }
}

fn fold_tool_text(raw: &str, head: usize, tail: usize, budget_chars: usize, aggressive: bool) -> String {
    let total = raw.chars().count();
    let parsed = serde_json::from_str::<Value>(raw).ok();
    let paths = extract_path_hints(raw, parsed.as_ref());
    let path_suffix = if paths.is_empty() {
        String::new()
    } else {
        format!("；相关路径：{}", paths.join(", "))
    };
    if aggressive {
        let note = format!("\n...[历史工具结果已折叠，原长度 {total} 字符{path_suffix}]");
        let available = budget_chars.saturating_sub(note.chars().count());
        return format!("{}{}", head_str(raw, available), note);
    }
    format!(
        "{}\n...[历史工具结果已折叠，原长度 {total} 字符；如需重读可重新调用该只读工具或用沙箱脚本处理]{}{}",
        head_str(raw, head),
        path_suffix,
        tail_str(raw, tail)
    )
}

fn fold_user_value(content: &Value) -> Option<Value> {
    match content {
        Value::String(s) if s.chars().count() > 6000 => {
            let total = s.chars().count();
            Some(Value::String(format!(
                "{}\n...[早期历史文本过长已截断，原长度 {total} 字符]...\n{}",
                head_str(s, 1500),
                tail_str(s, 1500)
            )))
        }
        Value::Array(parts) => {
            let mut changed = false;
            let mut next = Vec::with_capacity(parts.len());
            for part in parts {
                let mut item = part.clone();
                if part["type"].as_str() == Some("text") {
                    if let Some(t) = part["text"].as_str().filter(|t| t.chars().count() > 6000) {
                        let total = t.chars().count();
                        item["text"] = json!(format!(
                            "{}\n...[早期历史文本过长已截断，原长度 {total} 字符]...\n{}",
                            head_str(t, 1500),
                            tail_str(t, 1500)
                        ));
                        changed = true;
                    }
                }
                next.push(item);
            }
            if changed {
                Some(Value::Array(next))
            } else {
                None
            }
        }
        _ => None,
    }
}

pub(super) fn fold_historical_tools(messages: &mut [Value], keep_rounds: usize) -> usize {
    let cutoff = protected_start_index(messages, keep_rounds);
    let mut folded = 0usize;
    for msg in messages.iter_mut().take(cutoff) {
        if msg["role"].as_str() == Some("tool") {
            if let Some(raw) = msg["content"].as_str() {
                if raw.chars().count() > 2500 {
                    let next = fold_tool_text(raw, 800, 200, 1400, false);
                    msg["content"] = Value::String(next);
                    folded += 1;
                }
            }
        }
    }
    folded
}

pub(super) fn aggressive_context_fold(messages: &mut [Value]) -> usize {
    let cutoff = protected_start_index(messages, 2);
    let mut changed = 0usize;
    for (idx, msg) in messages.iter_mut().enumerate() {
        let role = msg["role"].as_str().unwrap_or("");
        if idx < cutoff && role == "tool" {
            if let Some(raw) = msg["content"].as_str() {
                let next = fold_tool_text(raw, 420, 0, 580, true);
                if next != raw {
                    msg["content"] = Value::String(next);
                    changed += 1;
                }
            }
        } else if idx > 0 && idx < cutoff && role == "user" {
            if let Some(next) = fold_user_value(&msg["content"]) {
                msg["content"] = next;
                changed += 1;
            }
        }
    }
    changed
}

pub(super) fn normalize_plan_steps(raw: &Value) -> Vec<Value> {
    let Some(items) = raw.as_array() else {
        return Vec::new();
    };
    items
        .iter()
        .take(50)
        .enumerate()
        .map(|(idx, item)| {
            let id = item["id"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("step-{}", idx + 1));
            let title = item["title"]
                .as_str()
                .or_else(|| item["name"].as_str())
                .unwrap_or("未命名步骤")
                .trim()
                .to_string();
            let raw_status = item["status"]
                .as_str()
                .unwrap_or("pending")
                .trim()
                .to_ascii_lowercase();
            let status = match raw_status.as_str() {
                "done" | "completed" | "complete" | "已完成" | "完成" | "已做完" => "done",
                "in_progress" | "in-progress" | "running" | "进行中" | "执行中" => "in_progress",
                _ => "pending",
            };
            json!({"id": id, "title": title, "status": status})
        })
        .collect()
}

pub(super) fn canonical_sandbox_path(path: &str) -> String {
    let trimmed = path.trim().trim_end_matches('/');
    if trimmed == "/out" {
        return "/workspace/out".to_string();
    }
    if let Some(rest) = trimmed.strip_prefix("/out/") {
        return format!("/workspace/out/{rest}");
    }
    trimmed.to_string()
}
