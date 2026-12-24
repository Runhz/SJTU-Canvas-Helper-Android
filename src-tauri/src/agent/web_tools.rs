//! Academic search (OpenAlex / arXiv / Crossref DOI / Wikipedia) and SSRF-safe public HTTPS webpage reader.

use std::net::IpAddr;
use std::time::Duration;

use regex::Regex;
use reqwest::redirect::Policy;
use serde_json::{json, Value};

const HTTP_TIMEOUT_SECS: u64 = 12;
const MAX_WEB_BYTES: usize = 512 * 1024;
const USER_AGENT: &str = "YanSiStudyAgent/0.9.9 (mailto:yansi@sjtu.edu.cn)";

fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || v4.is_multicast()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
        }
    }
}

pub fn validate_public_https_url(raw: &str) -> std::result::Result<reqwest::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 1000 {
        return Err("网址为空或过长".into());
    }
    let url = reqwest::Url::parse(trimmed).map_err(|_| "网址格式无效".to_string())?;
    if url.scheme() != "https" {
        return Err("仅支持安全的 HTTPS 公网网址".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("网址不能包含账号密码".into());
    }
    let host = url
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .ok_or_else(|| "网址缺少主机名".to_string())?;
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".arpa")
    {
        return Err("不允许访问本地或内网地址".into());
    }
    if let Ok(ip) = host.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err("不允许访问内网或回环 IP 地址".into());
        }
    }
    Ok(url)
}

fn build_http_client() -> std::result::Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .redirect(Policy::limited(3))
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
        .build()
        .map_err(|_| "无法初始化网络请求客户端".to_string())
}

fn build_reader_client() -> std::result::Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        // Redirects are followed manually so every hop is revalidated for SSRF.
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
        .build()
        .map_err(|_| "无法初始化网页读取客户端".to_string())
}

async fn ensure_public_resolution(url: &reqwest::Url) -> std::result::Result<(), String> {
    let host = url
        .host_str()
        .ok_or_else(|| "网址缺少主机名".to_string())?
        .trim_start_matches('[')
        .trim_end_matches(']');
    if let Ok(ip) = host.parse::<IpAddr>() {
        return if is_forbidden_ip(ip) {
            Err("不允许访问内网或回环 IP 地址".into())
        } else {
            Ok(())
        };
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let mut resolved = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| "无法解析目标网站域名".to_string())?;
    let mut found = false;
    for addr in resolved.by_ref() {
        found = true;
        if is_forbidden_ip(addr.ip()) {
            return Err("目标域名解析到内网或回环地址，已阻止访问".into());
        }
    }
    if !found {
        return Err("目标网站没有可用地址".into());
    }
    Ok(())
}

fn decode_html_entities(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

pub fn extract_html_readable_text(html: &str, max_chars: usize) -> (String, String) {
    let title_re = Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap();
    let title = title_re
        .captures(html)
        .and_then(|c| c.get(1))
        .map(|m| decode_html_entities(m.as_str()).split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();

    let strip_blocks = Regex::new(r"(?is)<(script|style|noscript|svg|nav|header|footer|aside)[^>]*>.*?</(?:script|style|noscript|svg|nav|header|footer|aside)>").unwrap();
    let no_scripts = strip_blocks.replace_all(html, " ");
    let block_breaks = Regex::new(r"(?i)</?(p|div|h[1-6]|li|tr|blockquote|section|article|br)[^>]*>").unwrap();
    let with_breaks = block_breaks.replace_all(&no_scripts, "\n");
    let tag_re = Regex::new(r"(?is)<[^>]+>").unwrap();
    let stripped = decode_html_entities(&tag_re.replace_all(&with_breaks, " "));

    let lines: Vec<String> = stripped
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|l| !l.is_empty())
        .collect();
    let text = lines.join("\n").chars().take(max_chars).collect();
    (title, text)
}

pub fn format_gbt7714(authors: &[String], title: &str, venue: &str, year: &str, doi: &str) -> String {
    let author_str = if authors.is_empty() {
        "佚名".to_string()
    } else if authors.len() > 3 {
        format!("{}, 等", authors[..3].join(", "))
    } else {
        authors.join(", ")
    };
    let mut parts = vec![format!("{author_str}. {title}[J].")];
    if !venue.is_empty() {
        parts.push(format!(" {venue},"));
    }
    if !year.is_empty() {
        parts.push(format!(" {year}."));
    }
    if !doi.is_empty() {
        parts.push(format!(" DOI:{doi}."));
    }
    parts.concat()
}

pub fn format_apa(authors: &[String], title: &str, venue: &str, year: &str, doi: &str) -> String {
    let author_str = if authors.is_empty() {
        "Unknown".to_string()
    } else if authors.len() > 5 {
        format!("{} et al.", authors[..3].join(", "))
    } else {
        authors.join(", ")
    };
    let y = if year.is_empty() { "n.d." } else { year };
    let mut out = format!("{author_str} ({y}). {title}.");
    if !venue.is_empty() {
        out.push_str(&format!(" {venue}."));
    }
    if !doi.is_empty() {
        out.push_str(&format!(" https://doi.org/{doi}"));
    }
    out
}

fn reconstruct_openalex_abstract(inv: &Value) -> String {
    let Some(map) = inv.as_object() else {
        return String::new();
    };
    let mut pairs: Vec<(usize, &str)> = Vec::new();
    for (word, positions) in map {
        if let Some(arr) = positions.as_array() {
            for pos in arr {
                if let Some(idx) = pos.as_u64() {
                    if idx < 250 {
                        pairs.push((idx as usize, word.as_str()));
                    }
                }
            }
        }
    }
    pairs.sort_by_key(|(idx, _)| *idx);
    pairs.into_iter().map(|(_, w)| w).collect::<Vec<_>>().join(" ").chars().take(420).collect()
}

fn extract_xml_tag(block: &str, tag: &str) -> String {
    let pattern = format!(r"(?is)<{tag}[^>]*>(.*?)</{tag}>");
    let Ok(re) = Regex::new(&pattern) else {
        return String::new();
    };
    re.captures(block)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default()
}

pub async fn execute_academic_search(args: &Value) -> Value {
    let source = args["source"].as_str().unwrap_or("openalex").trim().to_ascii_lowercase();
    let limit = args["limit"].as_u64().unwrap_or(5).clamp(1, 8) as usize;
    let client = match build_http_client() {
        Ok(c) => c,
        Err(e) => return json!({"ok": false, "error": e}),
    };

    if source == "crossref_doi" {
        let raw_doi = args["doi"].as_str().or_else(|| args["query"].as_str()).unwrap_or("").trim();
        let doi = raw_doi
            .trim_start_matches("https://doi.org/")
            .trim_start_matches("http://doi.org/")
            .trim_start_matches("doi:")
            .trim();
        if doi.is_empty() || !doi.starts_with("10.") {
            return json!({"ok": false, "error": "请提供有效的 10.xxxx 格式 DOI 编号"});
        }
        let url = format!("https://api.crossref.org/works/{}", urlencoding::encode(doi));
        let Ok(resp) = client.get(&url).send().await else {
            return json!({"ok": false, "error": "Crossref DOI 服务暂时不可达"});
        };
        if resp.status().as_u16() == 404 {
            return json!({"ok": true, "verified": false, "doi": doi, "summary": format!("未在 Crossref 查到 DOI {doi}，该文献疑似不存在或编号有误")});
        }
        let Ok(body) = resp.json::<Value>().await else {
            return json!({"ok": false, "error": "Crossref 响应解析失败"});
        };
        let msg = &body["message"];
        let title = msg["title"][0].as_str().unwrap_or("").to_string();
        let authors: Vec<String> = msg["author"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| {
                        let given = a["given"].as_str().unwrap_or("");
                        let family = a["family"].as_str().unwrap_or("");
                        let full = format!("{given} {family}").trim().to_string();
                        if full.is_empty() { None } else { Some(full) }
                    })
                    .take(6)
                    .collect()
            })
            .unwrap_or_default();
        let venue = msg["container-title"][0].as_str().unwrap_or("").to_string();
        let year = msg["published-print"]["date-parts"][0][0]
            .as_i64()
            .or_else(|| msg["published-online"]["date-parts"][0][0].as_i64())
            .or_else(|| msg["issued"]["date-parts"][0][0].as_i64())
            .map(|y| y.to_string())
            .unwrap_or_default();
        let gbt7714 = format_gbt7714(&authors, &title, &venue, &year, doi);
        let apa = format_apa(&authors, &title, &venue, &year, doi);
        return json!({
            "ok": true,
            "authority": "L1",
            "verified": true,
            "doi": doi,
            "title": title,
            "authors": authors,
            "venue": venue,
            "year": year,
            "gbt7714": gbt7714,
            "apa": apa,
            "summary": format!("DOI 核验通过：{title}（{year}）")
        });
    }

    let query = args["query"].as_str().unwrap_or("").trim();
    if query.is_empty() {
        return json!({"ok": false, "error": "缺少检索关键词 query"});
    }

    match source.as_str() {
        "arxiv" => {
            let url = format!(
                "https://export.arxiv.org/api/query?search_query=all:{}&max_results={limit}",
                urlencoding::encode(query)
            );
            let Ok(resp) = client.get(&url).send().await else {
                return json!({"ok": false, "error": "arXiv 服务暂时不可达"});
            };
            let Ok(xml) = resp.text().await else {
                return json!({"ok": false, "error": "读取 arXiv 返回内容失败"});
            };
            let entry_re = Regex::new(r"(?is)<entry>(.*?)</entry>").unwrap();
            let author_re = Regex::new(r"(?is)<author>\s*<name>(.*?)</name>").unwrap();
            let items: Vec<Value> = entry_re
                .captures_iter(&xml)
                .take(limit)
                .map(|cap| {
                    let block = &cap[1];
                    let id = extract_xml_tag(block, "id");
                    let pdf_url = id.replace("/abs/", "/pdf/");
                    let title = extract_xml_tag(block, "title");
                    let published = extract_xml_tag(block, "published").chars().take(4).collect::<String>();
                    let summary: String = extract_xml_tag(block, "summary").chars().take(360).collect();
                    let authors: Vec<String> = author_re
                        .captures_iter(block)
                        .take(5)
                        .map(|a| a[1].trim().to_string())
                        .collect();
                    json!({
                        "title": title,
                        "authors": authors,
                        "year": published,
                        "url": id,
                        "pdf_url": pdf_url,
                        "summary": summary
                    })
                })
                .collect();
            json!({
                "ok": true,
                "authority": "L1",
                "source": "arxiv",
                "items": items,
                "summary": format!("在 arXiv 检索到 {} 篇预印本论文", items.len())
            })
        }
        "wikipedia" => {
            let lang = if query.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)) {
                "zh"
            } else {
                "en"
            };
            let url = format!(
                "https://{lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&format=json&utf8=1&srlimit={limit}",
                urlencoding::encode(query)
            );
            let Ok(resp) = client.get(&url).send().await else {
                return json!({"ok": false, "error": "Wikipedia 服务暂时不可达"});
            };
            let Ok(body) = resp.json::<Value>().await else {
                return json!({"ok": false, "error": "Wikipedia 返回格式无效"});
            };
            let tag_re = Regex::new(r"(?is)<[^>]+>").unwrap();
            let items: Vec<Value> = body["query"]["search"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .take(limit)
                        .map(|row| {
                            let title = row["title"].as_str().unwrap_or("");
                            let raw_snip = row["snippet"].as_str().unwrap_or("");
                            let snippet = decode_html_entities(&tag_re.replace_all(raw_snip, ""));
                            json!({
                                "title": title,
                                "snippet": snippet,
                                "url": format!("https://{lang}.wikipedia.org/wiki/{}", urlencoding::encode(&title.replace(' ', "_")))
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            json!({
                "ok": true,
                "authority": "L1",
                "source": format!("{lang}.wikipedia"),
                "items": items,
                "summary": format!("在 Wikipedia 检索到 {} 个词条", items.len())
            })
        }
        _ => {
            let url = format!(
                "https://api.openalex.org/works?search={}&per-page={limit}&mailto=yansi@sjtu.edu.cn",
                urlencoding::encode(query)
            );
            let openalex_res = match client.get(&url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    match resp.json::<Value>().await {
                        Ok(body) => {
                            let items: Vec<Value> = body["results"]
                                .as_array()
                                .map(|arr| {
                                    arr.iter()
                                        .take(limit)
                                        .map(|w| {
                                            let title = w["title"].as_str().unwrap_or("无标题").to_string();
                                            let year = w["publication_year"].as_i64().map(|y| y.to_string()).unwrap_or_default();
                                            let venue = w["primary_location"]["source"]["display_name"].as_str().unwrap_or("").to_string();
                                            let doi = w["doi"]
                                                .as_str()
                                                .unwrap_or("")
                                                .trim_start_matches("https://doi.org/")
                                                .to_string();
                                            let authors: Vec<String> = w["authorships"]
                                                .as_array()
                                                .map(|list| {
                                                    list.iter()
                                                        .filter_map(|a| a["author"]["display_name"].as_str().map(str::to_string))
                                                        .take(5)
                                                        .collect()
                                                })
                                                .unwrap_or_default();
                                            let cited = w["cited_by_count"].as_u64().unwrap_or(0);
                                            let oa_url = w["open_access"]["oa_url"].as_str().unwrap_or("").to_string();
                                            let abs = reconstruct_openalex_abstract(&w["abstract_inverted_index"]);
                                            let gbt7714 = format_gbt7714(&authors, &title, &venue, &year, &doi);
                                            let apa = format_apa(&authors, &title, &venue, &year, &doi);
                                            json!({
                                                "title": title,
                                                "authors": authors,
                                                "year": year,
                                                "venue": venue,
                                                "cited_by_count": cited,
                                                "doi": doi,
                                                "oa_url": oa_url,
                                                "abstract_snippet": abs,
                                                "gbt7714": gbt7714,
                                                "apa": apa
                                            })
                                        })
                                        .collect()
                                })
                                .unwrap_or_default();
                            Ok(json!({
                                "ok": true,
                                "authority": "L1",
                                "source": "openalex",
                                "items": items,
                                "summary": format!("在 OpenAlex 检索到 {} 篇学术文献", items.len())
                            }))
                        }
                        Err(_) => Err("OpenAlex 响应解析失败".to_string()),
                    }
                }
                Ok(resp) => Err(format!("OpenAlex 返回状态 {}", resp.status().as_u16())),
                Err(_) => Err("OpenAlex 学术检索暂时不可达".to_string()),
            };
            match openalex_res {
                Ok(val) => val,
                Err(openalex_err) => search_crossref_works(&client, query, limit, &openalex_err).await,
            }
        }
    }
}

async fn search_crossref_works(client: &reqwest::Client, query: &str, limit: usize, fallback_reason: &str) -> Value {
    let url = format!(
        "https://api.crossref.org/works?query={}&rows={limit}&mailto=yansi@sjtu.edu.cn",
        urlencoding::encode(query)
    );
    let Ok(resp) = client.get(&url).send().await else {
        return json!({"ok": false, "error": format!("{fallback_reason}，且 Crossref 备选检索不可达")});
    };
    if !resp.status().is_success() {
        return json!({"ok": false, "error": format!("{fallback_reason}，Crossref 返回状态 {}", resp.status().as_u16())});
    }
    let Ok(body) = resp.json::<Value>().await else {
        return json!({"ok": false, "error": format!("{fallback_reason}，Crossref 响应解析失败")});
    };
    let items: Vec<Value> = body["message"]["items"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .take(limit)
                .map(|w| {
                    let title = w["title"][0].as_str().unwrap_or("无标题").to_string();
                    let venue = w["container-title"][0].as_str().unwrap_or("").to_string();
                    let doi = w["DOI"].as_str().unwrap_or("").to_string();
                    let year = w["published-print"]["date-parts"][0][0]
                        .as_i64()
                        .or_else(|| w["published-online"]["date-parts"][0][0].as_i64())
                        .or_else(|| w["issued"]["date-parts"][0][0].as_i64())
                        .map(|y| y.to_string())
                        .unwrap_or_default();
                    let authors: Vec<String> = w["author"]
                        .as_array()
                        .map(|list| {
                            list.iter()
                                .filter_map(|a| {
                                    let given = a["given"].as_str().unwrap_or("");
                                    let family = a["family"].as_str().unwrap_or("");
                                    let full = format!("{given} {family}").trim().to_string();
                                    if full.is_empty() { None } else { Some(full) }
                                })
                                .take(5)
                                .collect()
                        })
                        .unwrap_or_default();
                    let cited = w["is-referenced-by-count"].as_u64().unwrap_or(0);
                    let url_str = w["URL"].as_str().unwrap_or("").to_string();
                    let gbt7714 = format_gbt7714(&authors, &title, &venue, &year, &doi);
                    let apa = format_apa(&authors, &title, &venue, &year, &doi);
                    json!({
                        "title": title,
                        "authors": authors,
                        "year": year,
                        "venue": venue,
                        "cited_by_count": cited,
                        "doi": doi,
                        "url": url_str,
                        "gbt7714": gbt7714,
                        "apa": apa
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    json!({
        "ok": true,
        "authority": "L1",
        "source": "crossref",
        "fallback_from": "openalex",
        "fallback_reason": fallback_reason,
        "items": items,
        "summary": format!("OpenAlex 暂不可用（{fallback_reason}），已自动切换 Crossref 检索到 {} 篇学术文献", items.len())
    })
}

pub async fn execute_web_fetch_reader(args: &Value) -> Value {
    let raw_url = args["url"].as_str().unwrap_or("");
    let mut current = match validate_public_https_url(raw_url) {
        Ok(u) => u,
        Err(e) => return json!({"ok": false, "error": e}),
    };
    let client = match build_reader_client() {
        Ok(c) => c,
        Err(e) => return json!({"ok": false, "error": e}),
    };
    let mut response = None;
    for hop in 0..4 {
        if let Err(e) = ensure_public_resolution(&current).await {
            return json!({"ok": false, "error": e});
        }
        let resp = match client.get(current.clone()).send().await {
            Ok(r) => r,
            Err(_) => return json!({"ok": false, "error": "网页读取失败或连接超时"}),
        };
        if resp.status().is_redirection() {
            let Some(location) = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()) else {
                return json!({"ok": false, "error": "网页跳转缺少有效目标"});
            };
            current = match current.join(location).ok().and_then(|u| validate_public_https_url(u.as_str()).ok()) {
                Some(next) => next,
                None => return json!({"ok": false, "error": "跳转目标不安全或格式无效"}),
            };
            if hop == 3 {
                return json!({"ok": false, "error": "网页跳转次数过多"});
            }
            continue;
        }
        response = Some(resp);
        break;
    }
    let Some(resp) = response else {
        return json!({"ok": false, "error": "网页读取失败"});
    };
    if !resp.status().is_success() {
        return json!({"ok": false, "error": format!("网页返回 HTTP {}", resp.status().as_u16())});
    }
    let final_url = current.to_string();
    let mut resp = resp;
    let mut bytes = Vec::with_capacity(64 * 1024);
    let mut truncated = false;
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                let remaining = MAX_WEB_BYTES.saturating_sub(bytes.len());
                if chunk.len() > remaining {
                    bytes.extend_from_slice(&chunk[..remaining]);
                    truncated = true;
                    break;
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(_) => return json!({"ok": false, "error": "读取网页正文失败"}),
        }
    }
    let bounded = bytes.as_slice();
    let html = String::from_utf8_lossy(bounded);
    let (title, text) = extract_html_readable_text(&html, 8000);
    if text.trim().is_empty() {
        return json!({"ok": false, "error": "未能从该网页提取到有效正文（可能是纯脚本渲染页）"});
    }
    json!({
        "ok": true,
        "authority": "L1",
        "url": final_url,
        "title": title,
        "text": text,
        "truncated": truncated,
        "summary": format!("已精读网页「{}」（{} 字）", if title.is_empty() { &final_url } else { &title }, text.chars().count())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_ssrf_and_non_https_urls() {
        assert!(validate_public_https_url("http://example.com").is_err());
        assert!(validate_public_https_url("https://localhost/admin").is_err());
        assert!(validate_public_https_url("https://127.0.0.1/status").is_err());
        assert!(validate_public_https_url("https://192.168.1.10/").is_err());
        assert!(validate_public_https_url("https://10.0.0.1/").is_err());
        assert!(validate_public_https_url("https://[::1]/").is_err());
        assert!(validate_public_https_url("https://arxiv.org/abs/2401.00001").is_ok());
    }

    #[test]
    fn extracts_clean_readable_html_and_formats_citations() {
        let sample = "<html><head><title>Test Paper</title><style>body{color:red}</style></head><body><nav>Menu</nav><main><h1>Intro</h1><p>Hello &amp; world.</p></main><script>alert(1)</script></body></html>";
        let (title, text) = extract_html_readable_text(sample, 1000);
        assert_eq!(title, "Test Paper");
        assert!(text.contains("Intro"));
        assert!(text.contains("Hello & world."));
        assert!(!text.contains("alert(1)"));
        assert!(!text.contains("Menu"));

        let gbt = format_gbt7714(
            &["Zhang San".into(), "Li Si".into()],
            "Deep Control",
            "Automatica",
            "2025",
            "10.1000/test",
        );
        assert!(gbt.contains("Zhang San, Li Si. Deep Control[J]. Automatica, 2025. DOI:10.1000/test."));
    }
}
