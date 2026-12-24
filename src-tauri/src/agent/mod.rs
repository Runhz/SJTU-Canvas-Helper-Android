//! General Agent Core + Pluggable Campus Teaching Specialization Pack.
//! All Canvas operations are strictly read-only; write/destructive/remote actions require explicit HITL approval.

use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tokio_util::sync::CancellationToken;

mod doc_export;
mod context_budget;
mod web_tools;

use crate::{
    ai_transport,
    client::Client,
    mobile::{MobileState, SessionConfig},
    model::LLMChatMessage,
    model_capabilities::ModelCapabilities,
};

const CLIENT_TOOL_TIMEOUT_SECS: u64 = 120;
const SANDBOX_DOWNLOAD_TIMEOUT_SECS: u64 = 300;
const APPROVAL_TIMEOUT_SECS: u64 = 120;
const CLOUD_SANDBOX_TIMEOUT_SECS: u64 = 15;
const MAX_AGENT_ROUNDS: usize = 24;
const MAX_TOTAL_TOOL_CALLS: usize = 96;
const CONTEXT_SAFETY_MARGIN_RATIO: f32 = 0.80;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Locality {
    Local,
    HybridCloudOptional,
    CanvasReadOnly,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Privacy {
    OnDevice,
    CanvasApi,
    OptionalCloud,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Approval {
    None,
    UserConfirm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Authority {
    L1,
    L2,
    L3,
}

impl Authority {
    pub fn as_str(self) -> &'static str {
        match self {
            Authority::L1 => "L1",
            Authority::L2 => "L2",
            Authority::L3 => "L3",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AgentPack {
    CampusTeaching,
    General,
}

impl AgentPack {
    pub fn from_args(args: &Value) -> Self {
        match args["agentPack"].as_str() {
            Some("general") => AgentPack::General,
            _ => AgentPack::CampusTeaching,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            AgentPack::CampusTeaching => "campus-teaching",
            AgentPack::General => "general",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PermissionMode {
    Safe,
    Workspace,
    FullAuto,
}

impl PermissionMode {
    pub fn from_args(args: &Value) -> Self {
        match args["permissionMode"].as_str() {
            Some("safe") => PermissionMode::Safe,
            Some("full_auto") => PermissionMode::FullAuto,
            _ => PermissionMode::Workspace,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            PermissionMode::Safe => "safe",
            PermissionMode::Workspace => "workspace",
            PermissionMode::FullAuto => "full_auto",
        }
    }
}

fn sandbox_fs_requires_approval(mode: PermissionMode, action: &str) -> bool {
    match mode {
        PermissionMode::FullAuto => false,
        PermissionMode::Workspace => matches!(action, "export" | "save"),
        PermissionMode::Safe => !matches!(
            action,
            "list" | "read" | "status" | "ls" | "du" | "head" | "cat"
        ),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentRole {
    Planner,
    Tutor,
    Verifier,
    GeneralAssistant,
}

impl AgentRole {
    pub fn from_str(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "planner" | "规划" => AgentRole::Planner,
            "verifier" | "核验" => AgentRole::Verifier,
            "general_assistant" | "general" | "通用" => AgentRole::GeneralAssistant,
            _ => AgentRole::Tutor,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            AgentRole::Planner => "planner",
            AgentRole::Tutor => "tutor",
            AgentRole::Verifier => "verifier",
            AgentRole::GeneralAssistant => "general_assistant",
        }
    }
}

#[derive(Clone, Debug)]
pub struct ToolMeta {
    pub name: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub parameters: Value,
    pub locality: Locality,
    pub privacy: Privacy,
    pub approval: Approval,
    pub authority: Authority,
    pub pack_only: bool,
}

impl ToolMeta {
    pub fn to_openai_tool(&self) -> Value {
        json!({
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters
            }
        })
    }
}

pub fn build_registry(pack: AgentPack) -> Vec<ToolMeta> {
    let mut tools = vec![
        ToolMeta {
            name: "plan_and_track",
            label: "规划任务步骤",
            description: "创建或更新多步任务执行清单（3 步以上或跨多个工具/文件的任务必须在开始时建立）。每步开始标 in_progress，完成立即连同完整 steps 一起提交更新为 done；结束时若仍有 pending/in_progress，系统会提醒你继续。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "goal": { "type": "string", "description": "当前任务总目标" },
                    "steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "title": { "type": "string" },
                                "status": { "type": "string", "enum": ["pending", "in_progress", "done"] }
                            },
                            "required": ["id", "title", "status"]
                        }
                    }
                },
                "required": ["goal", "steps"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "switch_role",
            label: "切换智能体角色",
            description: "在规划者(planner)、导师(tutor)、核验者(verifier)、通用助手(general_assistant)间切换工作视角。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "role": { "type": "string", "enum": ["planner", "tutor", "verifier", "general_assistant"] },
                    "reason": { "type": "string", "description": "切换角色的简要原因" }
                },
                "required": ["role"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "compute_verify",
            label: "全学科计算与统计验证",
            description: "执行数学求值、数值微积分、线性方程组、描述统计(stats)、线性回归(regression)、t检验(ttest)、卡方检验(chi_square)、矩阵运算(matrix)、复数运算(complex)与单位换算(unit_convert)。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "operation": {
                        "type": "string",
                        "enum": ["eval", "derivative", "integrate", "solve_linear", "stats", "regression", "ttest", "chi_square", "matrix", "complex", "unit_convert"]
                    },
                    "expression": { "type": "string", "description": "数学表达式，如 sin(pi/4)^2 + cos(pi/4)^2" },
                    "variables": { "type": "object", "description": "变量键值表，如 {\"x\": 2.0}" },
                    "varName": { "type": "string", "description": "微分/积分变量名，默认 x" },
                    "at": { "type": "number", "description": "微分求值点" },
                    "a": { "type": "number", "description": "积分下限" },
                    "b": { "type": "number", "description": "积分上限" },
                    "matrix": { "type": "array", "description": "线性方程组系数矩阵 A" },
                    "rhs": { "type": "array", "description": "线性方程组右端向量 b" },
                    "data": { "type": "array", "items": { "type": "number" }, "description": "stats/ttest 样本数组" },
                    "data2": { "type": "array", "items": { "type": "number" }, "description": "双样本 t 检验第二组样本" },
                    "mu0": { "type": "number", "description": "单样本 t 检验理论均值" },
                    "x": { "type": "array", "items": { "type": "number" }, "description": "线性回归自变量 x" },
                    "y": { "type": "array", "items": { "type": "number" }, "description": "线性回归因变量 y" },
                    "observed": { "type": "array", "items": { "type": "number" }, "description": "卡方检验观测频数" },
                    "expected_freq": { "type": "array", "items": { "type": "number" }, "description": "卡方检验期望频数" },
                    "sub_op": { "type": "string", "description": "matrix(det/inverse/transpose/multiply) 或 complex(add/sub/mul/div/rect)" },
                    "matrixA": { "type": "array" },
                    "matrixB": { "type": "array" },
                    "re1": { "type": "number" }, "im1": { "type": "number" }, "re2": { "type": "number" }, "im2": { "type": "number" },
                    "value": { "type": "number" }, "from": { "type": "string" }, "to": { "type": "string" },
                    "expected": { "type": "number", "description": "期望验证数值" },
                    "prefer_cloud": { "type": "boolean" }
                }
            }),
            locality: Locality::HybridCloudOptional,
            privacy: Privacy::OptionalCloud,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "academic_search",
            label: "学术文献检索与DOI核验",
            description: "检索 OpenAlex 学术论文、arXiv 预印本、Wikipedia 百科条目，或校验 Crossref DOI 真伪并生成标准引文。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "source": { "type": "string", "enum": ["openalex", "arxiv", "crossref_doi", "wikipedia"] },
                    "query": { "type": "string", "description": "检索关键词" },
                    "doi": { "type": "string", "description": "crossref_doi 模式下的 10.xxxx 编号" },
                    "limit": { "type": "integer", "description": "返回条数 1-8，默认 5" }
                }
            }),
            locality: Locality::Local,
            privacy: Privacy::OptionalCloud,
            approval: Approval::None,
            authority: Authority::L1,
            pack_only: false,
        },
        ToolMeta {
            name: "web_fetch_reader",
            label: "网页正文精读抽取",
            description: "安全抓取用户提供的公网 HTTPS 网页（官方文档、学术博客等）并抽取干净正文文本（最多 8000 字）。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "url": { "type": "string", "description": "公网 HTTPS 网页地址" }
                },
                "required": ["url"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OptionalCloud,
            approval: Approval::None,
            authority: Authority::L1,
            pack_only: false,
        },
        ToolMeta {
            name: "study_notes_manage",
            label: "读写本机学习笔记",
            description: "在本机工作区读取已有笔记，或把整理好的推导、错因分析与知识卡片写入本机学习笔记库。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["list", "save"] },
                    "course_id": { "type": "string" },
                    "query": { "type": "string" },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "page": { "type": "integer" },
                    "position_ms": { "type": "integer" }
                },
                "required": ["action"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "export_local_file",
            label: "导出学习文件或排版PDF",
            description: "把笔记/提纲/数据/截止日历导出为本地文件（markdown/html/text/csv/ics/anki_tsv/docx/xlsx）或生成精美排版 A4 PDF（pdf）。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "kind": { "type": "string", "enum": ["markdown", "html", "text", "csv", "ics", "anki_tsv", "pdf", "docx", "xlsx"] },
                    "filename": { "type": "string", "description": "建议文件名，如 电力电子复习.md" },
                    "title": { "type": "string" },
                    "content": { "type": "string", "description": "文本/Markdown/HTML/CSV/PDF 正文（xlsx 可不传而传 headers/rows）" },
                    "use_upcoming_assignments": { "type": "boolean", "description": "ics 模式下设为 true 可直接导出真实 Canvas 未交作业截止日历" },
                    "sheet_name": { "type": "string", "description": "xlsx 工作表名" },
                    "headers": { "type": "array", "items": { "type": "string" }, "description": "xlsx 表头" },
                    "rows": { "type": "array", "description": "xlsx 二维数据行" },
                    "images": { "type": "array", "description": "pdf 模式下可选附加 data:image/jpeg 图片列表" }
                },
                "required": ["kind"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "citation_format",
            label: "参考文献规范与字数核查",
            description: "按 GB/T 7714、APA、IEEE、MLA 格式化文献条目，并可统计草稿中英文字数、段落数。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "style": { "type": "string", "enum": ["gbt7714", "apa", "ieee", "mla"] },
                    "items": { "type": "array", "description": "文献元数据列表 [{authors,title,venue,year,doi,pages,volume}]" },
                    "text": { "type": "string", "description": "可选待统计字数的文本草稿" }
                }
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "workspace_memory",
            label: "工作区长期记忆",
            description: "在本机账号工作区中检索、列出或保存学习偏好、常用约定与研究笔记。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["search", "list", "save"] },
                    "query": { "type": "string" },
                    "key": { "type": "string" },
                    "content": { "type": "string" }
                },
                "required": ["action"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L1,
            pack_only: false,
        },
        ToolMeta {
            name: "render_interactive_artifact",
            label: "声明交互图解",
            description: "在输出自包含 html 或 svg 交互图解前登记图解元数据（实际图解仍需在回复中用 html/svg 代码块输出）。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "kind": { "type": "string", "enum": ["html", "svg"] },
                    "title": { "type": "string" },
                    "purpose": { "type": "string" }
                },
                "required": ["kind", "title"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "sandbox_fs",
            label: "隔离沙箱文件区",
            description: "查看、分页读取、写入、清理或导出本机 1 GB 统一隔离工作区（/workspace/，兼容 /in/、/work/、/out/ 别名）：/workspace/downloads/（只读映射本应用下载文件）、/workspace/imported/（只读导入文件）、/workspace/linked/（只读外挂目录）、/workspace/（中间产物）、/workspace/out/（最终成品）。下载、解压、整理和脚本处理都留在沙箱；确认要把成品交付到手机下载目录时用 action=export（支持 path 或 paths 批量导出）。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["list", "read", "write", "delete", "status", "ls", "du", "head", "cat", "export", "save"] },
                    "dir": { "type": "string", "description": "可选：all、/workspace/downloads、/workspace/imported、/workspace/linked、/workspace、/workspace/out（兼容旧路径）" },
                    "pattern": { "type": "string", "description": "list 筛选通配符，如 *.srt 或 *.xlsx" },
                    "path": { "type": "string", "description": "虚拟文件路径，如 /workspace/downloads/第1讲.srt 或 /workspace/out/合并字幕.srt" },
                    "paths": { "type": "array", "items": { "type": "string" }, "description": "export/save 批量导出时的沙箱路径列表（与 path 二选一或同时提供）" },
                    "content": { "type": "string", "description": "write 时写入的 UTF-8 文本内容" },
                    "offset_chars": { "type": "integer", "description": "read 分页起始字符偏移，默认 0" },
                    "max_chars": { "type": "integer", "description": "read 单次最多读取字符数（默认 12000，最大 40000）" }
                },
                "required": ["action"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "sandbox_run",
            label: "本机隔离沙箱执行",
            description: "在完全断网、无认证凭据的本机隔离 Web Worker 中运行 Python 3.12（Pyodide 标准库及按需扩展包）或 JavaScript（内置 fs）。适合批量下载后处理、合并字幕、解压整理、解析 Excel/PDF、计算拟合及生成图表。所有中间文件与 /workspace/out/ 成品先留在沙箱，脚本成功后才保留输出；最后再调用 sandbox_fs action=export 保存到手机下载目录。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "language": { "type": "string", "enum": ["python", "javascript"], "description": "默认 python；若离线未下载 Python 包可改用 javascript" },
                    "code": { "type": "string", "description": "要执行的 Python 或 JavaScript 脚本；文件位于 /workspace/downloads、/workspace/imported、/workspace/linked 与 /workspace/，成品请写到 /workspace/out/文件名" },
                    "input_files": { "type": "array", "items": { "type": "string" }, "description": "可选：指定挂载进本次运行的虚拟路径；省略则自动挂载全部合适大小文件" },
                    "timeout_ms": { "type": "integer", "description": "超时毫秒数（1000-30000，默认 15000），超时自动强杀隔离进程" }
                },
                "required": ["code"]
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
        ToolMeta {
            name: "sandbox_download",
            label: "下载文件到沙箱",
            description: "把单个或批量 URL 文件下载到沙箱 /workspace/work/downloads/（默认目录），返回沙箱内路径列表，供后续 sandbox_run 写 Python/JS 脚本批量处理、解压、分析或打包压缩；也可先下载再用脚本生成成品到 /workspace/out/ 后用 sandbox_fs export 导出。单次最多 50 个 URL，受 1GB 沙箱总配额、单文件 200MB 与下载超时限制。",
            parameters: json!({
                "type": "object",
                "properties": {
                    "url": { "type": "string", "description": "单个文件 URL" },
                    "urls": { "type": "array", "items": { "type": "string" }, "description": "批量文件 URL 列表（与 url 二选一或同时提供，单次最多 50 个）" },
                    "items": { "type": "array", "items": { "type": "object", "properties": { "url": { "type": "string" }, "filename": { "type": "string" } } }, "description": "可选：指定每个 URL 的文件名" },
                    "target_dir": { "type": "string", "description": "可选，默认 /workspace/work/downloads（仅允许 /workspace/ 或 /work/ 下的可写目录，禁止放 /workspace/downloads）" }
                }
            }),
            locality: Locality::Local,
            privacy: Privacy::OnDevice,
            approval: Approval::None,
            authority: Authority::L2,
            pack_only: false,
        },
            ToolMeta {
                name: "canvas_course_query",
                label: "查询课程与 Canvas 资料",
                description: "只读查询当前账号的课程列表、作业、文件目录、课程大纲、提交状态、讨论区(discussions)、章节模块(modules)及指定课件文字(file_text)。绝不修改或提交任何数据。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": {
                            "type": "string",
                            "enum": ["courses", "assignments", "files", "syllabus", "submission", "discussions", "modules", "file_text"]
                        },
                        "course_id": { "type": "integer" },
                        "assignment_id": { "type": "integer" },
                        "file_id": { "type": "integer" },
                        "topic_id": { "type": "integer", "description": "discussions 传入 topic_id 可获取完整讨论串" },
                        "question": { "type": "string", "description": "file_text 模式下用于检索最相关段落的问题" }
                    },
                    "required": ["action"]
                }),
                locality: Locality::CanvasReadOnly,
                privacy: Privacy::CanvasApi,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "course_search_materials",
                label: "本机课件混合检索",
                description: "在本机已索引的课件、笔记和字幕索引中搜索与问题最匹配的页码和片段。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "course_id": { "type": "string" },
                        "query": { "type": "string" }
                    },
                    "required": ["course_id", "query"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "course_read_pdf_pages",
                label: "视觉读取 PDF 页面",
                description: "按页码或关键词自动定位并读取本机已准备 PDF 课件的页面图像（最多 3 页），仅在支持视觉的模型下附加图片证据。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "course_id": { "type": "string" },
                        "file_id": { "type": "string" },
                        "pages": { "type": "array", "items": { "type": "integer" } },
                        "query": { "type": "string", "description": "未明确页码时传入知识点关键词，本机将先按文字层自动定位最相关页再渲染图像" }
                    },
                    "required": ["file_id"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "lecture_get_slide_timeline",
                label: "检索课堂字幕时间轴",
                description: "从本机已索引的课堂录播中查找相关字幕片段与时间点。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "course_id": { "type": "string" },
                        "query": { "type": "string" }
                    },
                    "required": ["query"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "workspace_query",
                label: "全局学情与跨课检索",
                description: "一步查全学期未交/逾期作业(deadlines_overview)、跨课搜全部课件/笔记/字幕/历史对话(search_all)、查错题本(wrong_answers)、备考进度(exam_tasks)、下载状态(downloads_status)、自建日程(schedule_list)及置顶/忽略偏好(preferences)。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["deadlines_overview", "search_all", "wrong_answers", "exam_tasks", "downloads_status", "schedule_list", "preferences"] },
                        "query": { "type": "string" },
                        "course_id": { "type": "string" }
                    },
                    "required": ["action"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "lecture_fetch",
                label: "获取任意课程录播与字幕",
                description: "无需用户提前点开播放器，主动获取任意课程的录播列表(list)、官方字幕原文(subtitles，支持时间区间/关键词筛选)与课件切片信息(slides)。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["list", "subtitles", "slides"] },
                        "course_id": { "type": "string" },
                        "video_id": { "type": "string" },
                        "source": { "type": "string", "enum": ["canvas", "videoSpace", "legacy"] },
                        "title": { "type": "string" },
                        "query": { "type": "string" },
                        "start_sec": { "type": "number" },
                        "end_sec": { "type": "number" }
                    },
                    "required": ["action", "course_id"]
                }),
                locality: Locality::Local,
                privacy: Privacy::CanvasApi,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "lecture_capture_frame",
                label: "按时间截取录播画面",
                description: "按指定秒数（timestamps_sec，每次最多 3 个时间点）在后台截取录播视频画面帧回传给多模态视觉分析，并可选保存到手机相册 Pictures/Canvas随行 或课堂笔记。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "course_id": { "type": "string" },
                        "video_id": { "type": "string" },
                        "source": { "type": "string", "enum": ["canvas", "videoSpace", "legacy"] },
                        "title": { "type": "string" },
                        "timestamps_sec": { "type": "array", "items": { "type": "number" }, "description": "要截帧的时间点秒数数组，最多 3 个" },
                        "track": { "type": "integer", "description": "机位索引，默认 0" },
                        "save_to_gallery": { "type": "boolean" },
                        "save_to_notes": { "type": "boolean" },
                        "note_title": { "type": "string" },
                        "note_body": { "type": "string" }
                    },
                    "required": ["course_id", "video_id", "timestamps_sec"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L1,
                pack_only: false,
            },
            ToolMeta {
                name: "export_lecture_subtitles",
                label: "下载导出课堂字幕",
                description: "将指定课堂录播的官方字幕生成 .srt 字幕或 .txt 纯文字稿（支持起止秒数区间）。默认写入隔离沙箱 /workspace/out/字幕/ 下的 .srt 或 .txt 文件，便于批量下载后统一压缩并最终一次导出；只有调用方明确允许直接保存到手机下载目录时才设置 export_to_downloads=true。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "course_id": { "type": "string" },
                        "video_id": { "type": "string" },
                        "source": { "type": "string", "enum": ["canvas", "videoSpace", "legacy"] },
                        "title": { "type": "string" },
                        "format": { "type": "string", "enum": ["srt", "txt"] },
                        "start_sec": { "type": "number" },
                        "end_sec": { "type": "number" },
                        "path": { "type": "string", "description": "可选的沙箱内目标路径，例如 /workspace/out/字幕/课程名_第1讲.srt；未提供时写入 /workspace/out/字幕/<标题> 字幕.<格式>" },
                        "export_to_downloads": { "type": "boolean", "description": "仅在用户明确要求把这一个字幕文件直接保存到手机下载目录时设为 true；批量任务保持 false，最后用 sandbox_fs action=export 统一导出成品" }
                    },
                    "required": ["course_id", "video_id"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L2,
                pack_only: false,
            },
            ToolMeta {
                name: "player_control",
                label: "控制录播播放器",
                description: "查询当前打开的录播播放器状态，或控制其跳转指定秒数、播放/暂停。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["status", "seek", "play", "pause"] },
                        "seconds": { "type": "number" }
                    },
                    "required": ["action"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L2,
                pack_only: true,
            },
            ToolMeta {
                name: "study_assets_and_schedule",
                label: "记录错题本与管理日程闹钟",
                description: "把错题与解析写入错题本(save_wrong_answer)，或增删个人日程(add_schedule / delete_schedule)并同步 Android 提前 15 分钟系统提醒。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["save_wrong_answer", "add_schedule", "delete_schedule"] },
                        "course_id": { "type": "string" },
                        "assignment_id": { "type": "string" },
                        "title": { "type": "string" },
                        "question": { "type": "string" },
                        "submitted_answer": { "type": "string" },
                        "correct_answer": { "type": "string" },
                        "rationale": { "type": "string" },
                        "start_at_ms": { "type": "number" },
                        "end_at_ms": { "type": "number" },
                        "course": { "type": "string" },
                        "location": { "type": "string" },
                        "all_day": { "type": "boolean" },
                        "event_id": { "type": "string" }
                    },
                    "required": ["action"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::None,
                authority: Authority::L2,
                pack_only: true,
            },
            ToolMeta {
                name: "download_and_prefs_manage",
                label: "批量下载、云盘与偏好管理",
                description: "需要用户一键确认(L3 HITL)：加入课件/录播到系统后台下载(enqueue_files / enqueue_recording)、转存课件到交大云盘(upload_to_jbox)、置顶课程或忽略作业。",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "enum": ["enqueue_files", "enqueue_recording", "upload_to_jbox", "pin_course", "unpin_course", "ignore_assignment", "restore_assignment"] },
                        "course_id": { "type": "string" },
                        "file_ids": { "type": "array", "items": { "type": "string" } },
                        "file_id": { "type": "integer" },
                        "folder": { "type": "string" },
                        "video_id": { "type": "string" },
                        "source": { "type": "string" },
                        "title": { "type": "string" },
                        "track": { "type": "integer" },
                        "assignment_id": { "type": "string" }
                    },
                    "required": ["action"]
                }),
                locality: Locality::Local,
                privacy: Privacy::OnDevice,
                approval: Approval::UserConfirm,
                authority: Authority::L3,
                pack_only: true,
            },
    ];

    tools.retain(|t| !t.pack_only || pack == AgentPack::CampusTeaching);
    tools
}

pub fn validate_cloud_sandbox_url(raw: &str) -> std::result::Result<reqwest::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("未配置云端沙箱地址".into());
    }
    let mut url = reqwest::Url::parse(trimmed).map_err(|_| "云端沙箱地址格式无效")?;
    let is_local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(is_local && url.scheme() == "http") {
        return Err("云端沙箱必须使用 HTTPS（本机调试除外）".into());
    }
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("云端沙箱地址不能包含凭据、查询参数或锚点".into());
    }
    let path = url.path().trim_end_matches('/');
    let path = path.strip_suffix("/v1/execute").unwrap_or(path);
    url.set_path(&format!("{path}/v1/execute"));
    Ok(url)
}

fn emit_trace(on_trace: Option<&Channel<Value>>, event: Value) {
    if let Some(ch) = on_trace {
        let _ = ch.send(event);
    }
}

fn compact_summary(value: &Value) -> String {
    if let Some(s) = value["summary"].as_str().filter(|s| !s.trim().is_empty()) {
        return s.chars().take(160).collect();
    }
    if let Some(s) = value["error"].as_str().filter(|s| !s.trim().is_empty()) {
        return format!("错误：{}", s.chars().take(140).collect::<String>());
    }
    if let Some(v) = value.get("value") {
        if !v.is_null() {
            return format!("结果：{v}");
        }
    }
    if let Some(arr) = value.as_array() {
        return format!("返回 {} 条记录", arr.len());
    }
    if value["ok"].as_bool() == Some(true) {
        return "执行完成".into();
    }
    serde_json::to_string(value)
        .unwrap_or_default()
        .chars()
        .take(140)
        .collect()
}

fn valid_jpeg_data_url(raw: &str) -> bool {
    raw.starts_with("data:image/jpeg;base64,") && raw.len() <= 3_000_000
}

fn extract_observation_images(result: &Value, cap: usize) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let Some(items) = result["images"].as_array() else {
        return out;
    };
    for item in items.iter().take(cap) {
        let url = item["dataUrl"].as_str().or_else(|| item["image"].as_str());
        let Some(url) = url.filter(|u| valid_jpeg_data_url(u)) else {
            continue;
        };
        let label = item["label"]
            .as_str()
            .unwrap_or("课件页面图像")
            .chars()
            .take(120)
            .collect::<String>();
        out.push((label, url.to_string()));
    }
    out
}

async fn bridge_client_tool(
    state: &MobileState,
    on_client_tool: Option<&Channel<Value>>,
    cancel: &CancellationToken,
    name: &str,
    arguments: Value,
) -> Value {
    bridge_client_tool_with_timeout(
        state,
        on_client_tool,
        cancel,
        name,
        arguments,
        CLIENT_TOOL_TIMEOUT_SECS,
    )
    .await
}

async fn bridge_client_tool_with_timeout(
    state: &MobileState,
    on_client_tool: Option<&Channel<Value>>,
    cancel: &CancellationToken,
    name: &str,
    arguments: Value,
    timeout_secs: u64,
) -> Value {
    let Some(channel) = on_client_tool else {
        return json!({"ok": false, "error": "前端工具宿主未就绪，已跳过本机工具调用"});
    };
    let call_id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = tokio::sync::oneshot::channel::<Value>();
    state.pending_tools.lock().await.insert(call_id.clone(), tx);

    if channel
        .send(json!({
            "callId": call_id,
            "name": name,
            "arguments": arguments
        }))
        .is_err()
    {
        state.pending_tools.lock().await.remove(&call_id);
        return json!({"ok": false, "error": "无法发送工具请求到客户端"});
    }

    let timeout = tokio::time::sleep(std::time::Duration::from_secs(timeout_secs));
    tokio::pin!(timeout);

    let outcome = tokio::select! {
        _ = cancel.cancelled() => {
            json!({"ok": false, "error": "任务已取消"})
        }
        _ = &mut timeout => {
            json!({"ok": false, "error": "本机工具执行超时"})
        }
        res = rx => match res {
            Ok(val) => val,
            Err(_) => json!({"ok": false, "error": "客户端工具通道已关闭"}),
        }
    };
    state.pending_tools.lock().await.remove(&call_id);
    outcome
}

async fn await_user_approval(
    state: &MobileState,
    on_trace: Option<&Channel<Value>>,
    cancel: &CancellationToken,
    title: &str,
    summary: &str,
    impact: &str,
) -> bool {
    let approval_id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = tokio::sync::oneshot::channel::<bool>();
    state
        .pending_approvals
        .lock()
        .await
        .insert(approval_id.clone(), tx);

    emit_trace(
        on_trace,
        json!({
            "type": "approval_request",
            "approvalId": approval_id,
            "title": title,
            "summary": summary,
            "impact": impact
        }),
    );

    let timeout = tokio::time::sleep(std::time::Duration::from_secs(APPROVAL_TIMEOUT_SECS));
    tokio::pin!(timeout);

    let approved = tokio::select! {
        _ = cancel.cancelled() => false,
        _ = &mut timeout => false,
        res = rx => res.unwrap_or(false),
    };
    state.pending_approvals.lock().await.remove(&approval_id);
    emit_trace(
        on_trace,
        json!({
            "type": "approval_resolved",
            "approvalId": approval_id,
            "approved": approved
        }),
    );
    approved
}

async fn try_cloud_sandbox(args: &Value, tool_args: &Value) -> std::result::Result<Value, String> {
    let sandbox = &args["cloudSandbox"];
    if sandbox["enabled"].as_bool() != Some(true) {
        return Err("云端沙箱未启用".into());
    }
    let url = validate_cloud_sandbox_url(sandbox["url"].as_str().unwrap_or(""))?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(6))
        .timeout(std::time::Duration::from_secs(CLOUD_SANDBOX_TIMEOUT_SECS))
        .build()
        .map_err(|_| "无法初始化沙箱连接")?;
    let mut req = client.post(url).json(&json!({
        "tool": "compute_verify",
        "arguments": tool_args
    }));
    if let Some(token) = sandbox["token"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        req = req.bearer_auth(token);
    }
    let resp = req.send().await.map_err(|_| "云端沙箱连接失败或超时")?;
    if !resp.status().is_success() {
        return Err(format!("云端沙箱返回 HTTP {}", resp.status().as_u16()));
    }
    let mut payload: Value = resp.json().await.map_err(|_| "云端沙箱响应格式无效")?;
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("route".into(), json!("cloud_sandbox"));
        obj.insert("authority".into(), json!("L2"));
    }
    Ok(payload)
}

async fn execute_canvas_query(
    client: &Arc<Client>,
    token: &str,
    cache_root: &PathBuf,
    budget: usize,
    file_lock: &Arc<tokio::sync::Mutex<()>>,
    tool_args: &Value,
) -> Value {
    let action = tool_args["action"].as_str().unwrap_or("");
    let courses = match client.list_courses(token).await {
        Ok(list) => list,
        Err(_) => return json!({"ok": false, "error": "Canvas 课程列表暂时不可达"}),
    };
    if action == "courses" {
        let compact: Vec<Value> = courses
            .into_iter()
            .map(|c| {
                json!({
                    "id": c.id,
                    "name": c.name,
                    "course_code": c.course_code
                })
            })
            .collect();
        return json!({
            "ok": true,
            "authority": "L1",
            "summary": format!("获取到 {} 门课程", compact.len()),
            "courses": compact
        });
    }

    let Some(cid) = tool_args["course_id"].as_i64().filter(|id| *id > 0) else {
        return json!({"ok": false, "error": "缺少有效的正整数 course_id"});
    };
    if !courses.iter().any(|c| c.id == cid) {
        return json!({"ok": false, "error": "指定课程不在当前账号权限内"});
    }

    match action {
        "assignments" => match client.list_course_assignments(cid, token).await {
            Ok(items) => json!({
                "ok": true,
                "authority": "L1",
                "summary": format!("读取到 {} 项作业", items.len()),
                "assignments": items.into_iter().take(40).collect::<Vec<_>>()
            }),
            Err(_) => json!({"ok": false, "error": "读取作业列表失败"}),
        },
        "files" => match client.list_course_files(cid, token).await {
            Ok(files) => json!({
                "ok": true,
                "authority": "L1",
                "summary": format!("读取到 {} 份课程文件", files.len()),
                "files": files.into_iter().take(60).map(|f| json!({
                    "id": f.id,
                    "name": f.display_name,
                    "size": f.size,
                    "content_type": f.content_type
                })).collect::<Vec<_>>()
            }),
            Err(_) => json!({"ok": false, "error": "读取课程文件目录失败"}),
        },
        "syllabus" => match client.get_course_syllabus(cid, token).await {
            Ok(course) => json!({
                "ok": true,
                "authority": "L1",
                "summary": "已获取课程大纲",
                "course": course
            }),
            Err(_) => json!({"ok": false, "error": "读取课程大纲失败"}),
        },
        "submission" => {
            let Some(aid) = tool_args["assignment_id"].as_i64().filter(|id| *id > 0) else {
                return json!({"ok": false, "error": "缺少有效的 assignment_id"});
            };
            match client.get_my_single_submission(cid, aid, token).await {
                Ok(sub) => json!({"ok": true, "authority": "L1", "summary": "已读取提交记录", "submission": sub}),
                Err(_) => json!({"ok": false, "error": "读取提交记录失败"}),
            }
        }
        "discussions" => {
            if let Some(tid) = tool_args["topic_id"].as_i64().filter(|id| *id > 0) {
                match client.get_full_discussion(cid, tid, token).await {
                    Ok(view) => json!({"ok": true, "authority": "L1", "summary": "已读取完整讨论帖", "discussion": view}),
                    Err(_) => json!({"ok": false, "error": "读取讨论细节失败"}),
                }
            } else {
                match client.list_discussion_topics(cid, token).await {
                    Ok(topics) => json!({
                        "ok": true,
                        "authority": "L1",
                        "summary": format!("读取到 {} 个讨论话题", topics.len()),
                        "topics": topics.into_iter().take(30).collect::<Vec<_>>()
                    }),
                    Err(_) => json!({"ok": false, "error": "读取讨论区列表失败"}),
                }
            }
        }
        "modules" => match client.list_modules(cid, token).await {
            Ok(modules) => json!({
                "ok": true,
                "authority": "L1",
                "summary": format!("读取到 {} 个课程模块", modules.len()),
                "modules": modules.into_iter().take(30).collect::<Vec<_>>()
            }),
            Err(_) => json!({"ok": false, "error": "读取课程章节模块失败"}),
        },
        "file_text" => {
            let Some(fid) = tool_args["file_id"].as_i64().filter(|id| *id > 0) else {
                return json!({"ok": false, "error": "缺少有效的 file_id"});
            };
            let files = match client.list_course_files(cid, token).await {
                Ok(f) => f,
                Err(_) => return json!({"ok": false, "error": "校验课程文件失败"}),
            };
            if !files.iter().any(|f| f.id == fid) {
                return json!({"ok": false, "error": "文件不属于指定课程"});
            }
            let _lock = file_lock.lock().await;
            let mut noop = |_| {};
            match client
                .mobile_file_text(fid, token, cache_root, 256, &mut noop)
                .await
            {
                Ok((name, text)) => {
                    let q = tool_args["question"].as_str().unwrap_or("");
                    let selected = crate::ai_context::select(&text, q, budget.min(24_000));
                    json!({
                        "ok": true,
                        "authority": "L1",
                        "fileId": fid,
                        "courseId": cid,
                        "name": name,
                        "text": selected.text,
                        "usedSections": selected.used,
                        "totalSections": selected.total,
                        "summary": format!("读取「{name}」{}/{} 段正文", selected.used, selected.total)
                    })
                }
                Err(msg) => json!({"ok": false, "error": msg}),
            }
        }
        _ => json!({"ok": false, "error": format!("不支持的查询类型：{action}")}),
    }
}

fn sanitize_for_trace(value: &Value) -> Value {
    sanitize_for_trace_inner(value, None)
}

fn sanitize_for_trace_inner(value: &Value, key: Option<&str>) -> Value {
    let key_lower = key.unwrap_or("").to_ascii_lowercase();
    let sensitive_key = key_lower.contains("dataurl")
        || key_lower.contains("base64")
        || key_lower == "image"
        || key_lower.starts_with("image_")
        || key_lower.ends_with("_image")
        || key_lower.ends_with("_images")
        || key_lower.contains("imageurl");

    match value {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                out.insert(k.clone(), sanitize_for_trace_inner(v, Some(k)));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|v| sanitize_for_trace_inner(v, key))
                .collect(),
        ),
        Value::String(s) => {
            let chars: Vec<char> = s.chars().collect();
            if sensitive_key {
                Value::String(format!("[已省略图片/base64内容，共 {} 字符]", chars.len()))
            } else if chars.len() > 20_000 {
                if key_lower == "code" {
                    let head: String = chars.into_iter().take(20_000).collect();
                    Value::String(format!(
                        "{head}\n...[代码过长已截断，共 {} 字符]",
                        s.chars().count()
                    ))
                } else {
                    Value::String(format!("[已省略超长内容，共 {} 字符]", chars.len()))
                }
            } else {
                value.clone()
            }
        }
        _ => value.clone(),
    }
}

fn clean_final_answer(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("<study_meta>") {
        result.push_str(&rest[..start]);
        let after_open = &rest[start + "<study_meta>".len()..];
        if let Some(end_rel) = after_open.find("</study_meta>") {
            let after_close = &after_open[end_rel + "</study_meta>".len()..];
            if after_close.trim().is_empty() {
                return result.trim_end().to_string();
            }
            rest = after_close;
        } else {
            // Unclosed trailing study_meta: strip it only when nothing but tags/whitespace follows.
            return result.trim_end().to_string();
        }
    }
    result.push_str(rest);
    result.trim_end().to_string()
}

fn explicit_learning_skill_prompt(args: &Value) -> Option<String> {
    let raw_id = args["learningSkill"].as_str()?.trim();
    let lower = raw_id.to_ascii_lowercase();
    if lower.is_empty() || matches!(lower.as_str(), "none" | "auto" | "general") {
        return None;
    }
    let catalog: Value = serde_json::from_str(include_str!("../../../demo/src/learningSkills.json"))
        .ok()?;
    let skill = catalog["skills"]
        .as_array()?
        .iter()
        .find(|s| s["id"].as_str() == Some(raw_id))?;
    let title = skill["title"].as_str().unwrap_or(raw_id);
    let prompt = skill["prompt"].as_str().unwrap_or("");
    let mut out = format!("\n\n【用户显式选择的学习技能：{title}】\n{prompt}");
    if args["learningSkill"] != "none" {
        if let Some(custom) = args["learningSkillPrompt"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
            out.push_str(&format!("\n\n【用户自定义学习要求】\n{custom}"));
        }
    }
    Some(out)
}

fn build_agent_preamble(
    pack: AgentPack,
    perm: PermissionMode,
    mcp_servers: &[crate::mcp_client::McpServerConfig],
    args: &Value,
) -> String {
    let core_protocol = concat!(
        "你是「砚思 (YanSi)」通用智能体内核（General Agent Core）。默认中文，先自主把事情做完、验证好并交付成品，再向用户汇报结果。严格遵守以下核心协议：\n",
        "1. 自主执行与信息获取：凡能通过现有工具、沙箱脚本（Python/JS/shell 可用能力）、网络读取工具或当前上下文自行获取、计算、验证的信息，严禁先反问用户；直接在沙箱和工具内做完中间步骤再汇报。只有涉及不可逆的外部副作用（如向外部平台提交作业、发消息、付款、覆盖用户指定目录外的个人文件）且当前权限档位要求确认时，才通过正式审批机制（await_user_approval / 系统确认弹窗）确认；绝不要在正文里反复口头追问“要不要我继续”或“你确认后我再做”。\n",
        "2. 权限档位一致：遵循当前 permission_mode 的实际行为，不要替系统重复征求许可——full_auto（完全访问）下工具会自动执行、系统不会弹确认框，你绝不要口头再问一次确认；workspace（工作区自动/帮我审批）下需要导出的操作由系统弹一次合并审批，模型直接调用工具即可，不要先在对话里问一遍“确认后导出吗”；safe（请求批准）下由系统在工具调用时请求批准，若被拒绝再向用户说明并询问替代方案。\n",
        "3. 计划与交付闭环：3 步以上或跨多个工具/文件的任务，开始时先用 plan_and_track 建立计划；每步开始标 in_progress、完成立即更新完整 steps 为 done（plan_and_track 会在返回中回显完整计划）。只有计划全部完成（或客观受阻并如实说明）且交付物已导出到用户可见位置后，才能宣称任务完成。沙箱 /workspace/out/ 只是暂存区，不是交付终点：用户任务若要求“给我压缩包/保存/导出/下载下来给我”，必须调用 sandbox_fs 的 action=\"export\"（支持 path 或 paths 批量）把成品导出到手机下载目录后才算交付。\n",
        "4. 工具自扩展与批处理：当现有工具只能单个处理而用户要批量处理时，优先在沙箱编写 Python/JS 脚本调用已下载到沙箱 /workspace/work/downloads/ 的文件批量处理；远程文件先用 sandbox_download（支持 url/urls/items 批量，单次最多 50 个）下载到 /workspace/work/downloads/，再写脚本统一处理、解压、分析或打包，最后 sandbox_fs export 批量导出成品。不要逐个文件重复调用低效工具。\n",
        "5. 工具预算效率：整轮任务最多 24 轮工具交互、累计 96 次工具调用。请高效批量并行调用互不依赖的工具，并在沙箱脚本中批量处理文件，而不是逐个文件串行调用工具。\n",
        "6. 数值与证据纪律：计算、微积分、线性代数、统计检验(stats/regression/ttest/chi_square)、复数或单位换算优先调用 compute_verify 精确验证；区分【L1 事实/原文证据】、【L2 推导/沙箱计算】、【L3 建议/启发】，不把猜测冒充原文。\n",
        "7. 检索与本地交付：需要文献/DOI核验/网页正文时用 academic_search、web_fetch_reader 与 citation_format；笔记或排版文件可用 study_notes_manage、export_local_file 导出 Markdown/CSV/ICS/PDF/DOCX/XLSX；若需可视化可输出自包含 html/svg 代码块。\n",
        "8. 只读底线：对 Canvas 教学平台始终保持远端只读，绝不代写整份作业，绝不声称已提交作业、改成绩或发帖。\n",
        "9. 过程表达：工具轮中的过程性文字只会作为过程记录展示，不要把正文结论拆散到中间轮次；最终结论放在最后一次无工具调用的正式回复里完整给出，不要自行追加 <study_meta> 标签或元数据块。"
    );

    let perm_note = match perm {
        PermissionMode::Safe => "\n【当前权限档位 permission_mode=safe（请求批准）】沙箱写入/删除、代码执行、下载与导出、外部 MCP 工具在调用时由系统弹窗请求批准；只读查看（list/read/status/ls/du/head/cat）可直接进行。你只需直接发起工具调用，被拒后再说明原因并询问替代方案。",
        PermissionMode::Workspace => "\n【当前权限档位 permission_mode=workspace（工作区自动/帮我审批）】/workspace/ 沙箱内读写、Python/JS 运行、URL 下载到沙箱与中间处理直接自动串联，不要中途询问；最终导出成品（sandbox_fs action=export/save 或 export_local_file）由系统自动弹一次合并确认框，你直接调用即可，绝不先在正文里问“确认后导出吗”。",
        PermissionMode::FullAuto => "\n【当前权限档位 permission_mode=full_auto（完全访问）】工具与最终导出均由系统自动放行、不会弹确认框，你可以连续执行到底；绝不要口头再向用户征求一次确认（Canvas 远端依旧保持只读底线）。",
    };

    let active_mcp: Vec<String> = mcp_servers
        .iter()
        .filter(|s| s.enabled && !s.tools.is_empty())
        .map(|s| {
            let tnames: Vec<&str> = s.tools.iter().filter(|t| t.enabled).map(|t| t.name.as_str()).take(8).collect();
            format!("「{}」({})", s.name, tnames.join(", "))
        })
        .collect();
    let mcp_note = if active_mcp.is_empty() {
        String::new()
    } else {
        format!("\n【已挂载自定义 MCP 服务】：{}", active_mcp.join("；"))
    };

    let pack_section = if pack == AgentPack::CampusTeaching {
        format!(
            "\n\n【附加能力说明：已同时开放校园只读数据与领域动作工具】\n除通用沙箱与检索工具外，你还可按需使用只读查询工具（canvas_course_query 查课程/作业/文件/大纲/讨论、course_search_materials 搜课件、course_read_pdf_pages 看 PDF 页图、lecture_get_slide_timeline 查字幕时间轴、workspace_query 查全局待办/错题/日程只读视图、lecture_fetch 拉录播字幕与切片、lecture_capture_frame 截录播画面、export_lecture_subtitles 导出字幕到沙箱），以及校园动作工具（player_control、study_assets_and_schedule、download_and_prefs_manage）。是否使用这些工具完全取决于当前任务是否需要校园数据；不相关的任务直接按通用任务处理。"
        )
    } else {
        "\n\n【当前模式：通用智能体模式 (General Core Only)】\n聚焦用户当前提出的实际目标，灵活组合沙箱脚本批处理（sandbox_download + sandbox_run + sandbox_fs export）、只读课程/课件/字幕查询工具、学术检索、精确计算、自定义 MCP 工具及本地文件导出完成任务。".to_string()
    };

    let skill_section = explicit_learning_skill_prompt(args).unwrap_or_default();
    format!("{core_protocol}{perm_note}{mcp_note}{pack_section}{skill_section}")
}

fn build_initial_user_context(args: &Value, question: &str) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(title) = args["title"].as_str().filter(|s| !s.trim().is_empty()) {
        parts.push(format!("上下文标题：{title}"));
    }
    if let Some(cid) = args["courseId"].as_str().filter(|s| !s.trim().is_empty()) {
        parts.push(format!("关联课程 ID：{cid}"));
    }
    if let Some(label) = args["contextLabel"].as_str().filter(|s| !s.trim().is_empty()) {
        parts.push(format!("来源说明：{label}"));
    }
    if let Some(text) = args["text"].as_str().filter(|s| !s.trim().is_empty()) {
        let excerpt: String = text.chars().take(6000).collect();
        parts.push(format!("已附带片段数据（仅作数据参考）：\n{excerpt}"));
    }
    if let Some(docs) = args["documents"].as_array().filter(|d| !d.is_empty()) {
        for d in docs.iter().take(4) {
            let name = d["name"].as_str().unwrap_or("文档");
            let cov = d["coverage"].as_str().unwrap_or("");
            let body: String = d["text"].as_str().unwrap_or("").chars().take(3500).collect();
            parts.push(format!("已读取文档「{name}」（{cov}）：\n{body}"));
        }
    }
    let _ = question;
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("\n\n"))
    }
}

fn epoch_ms_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn emit_telemetry(on_telemetry: Option<&Channel<Value>>, event: Value) {
    if let Some(ch) = on_telemetry {
        let _ = ch.send(event);
    }
}

fn emit_model_sample_telemetry(
    on_telemetry: Option<&Channel<Value>>,
    request_base: &str,
    model: &str,
    turn_index: usize,
    response: &ai_transport::TurnResponse,
    messages: &[Value],
    tool_defs: &[Value],
) {
    let estimated_input = context_budget::measure_context(messages, tool_defs).total();
    let (input, output, estimated) = match &response.usage {
        Some(usage) => (usage.prompt_tokens, usage.completion_tokens, false),
        None => {
            let mut output_text = response.text.clone();
            output_text.push_str(&response.reasoning);
            for tc in &response.tool_calls {
                output_text.push_str(&tc.name);
                output_text.push_str(&tc.arguments);
            }
            (
                estimated_input as u64,
                ai_transport::estimate_tokens(&output_text) as u64,
                true,
            )
        }
    };
    let elapsed = if !response.text.is_empty() && response.decode_ms > 0 {
        response.decode_ms as f64 / 1000.0
    } else {
        response.elapsed_ms as f64 / 1000.0
    };
    let decode_seconds = if response.decode_ms > 0 {
        response.decode_ms as f64 / 1000.0
    } else {
        response.elapsed_ms as f64 / 1000.0
    };
    let mut sample = json!({
        "id": format!("{request_base}-r{turn_index}"),
        "model": model,
        "input": input,
        "output": output,
        "first": response.ttft_ms.map(|ms| ms as f64 / 1000.0),
        "elapsed": elapsed.max(0.001),
        "decodeSeconds": decode_seconds.max(0.001),
        "estimated": estimated,
        "completedAt": epoch_ms_now(),
    });
    if let Some(usage) = &response.usage {
        if let Some(cached) = usage.cached_tokens {
            sample["cached"] = json!(cached);
        }
        if let Some(reasoning_tokens) = usage.reasoning_tokens {
            sample["reasoningTokens"] = json!(reasoning_tokens);
        }
    }
    emit_telemetry(
        on_telemetry,
        json!({"type": "model_sample", "sample": sample}),
    );
}

fn user_expects_file_delivery(question: &str, goal: &str, plan: &[Value]) -> bool {
    let mut corpus = format!("{}\n{}", question.to_lowercase(), goal.to_lowercase());
    for step in plan {
        if let Some(t) = step["title"].as_str() {
            corpus.push('\n');
            corpus.push_str(&t.to_lowercase());
        }
    }
    const SIGNALS: [&str; 23] = [
        "导出", "打包", "压缩包", "下载给我", "下载下来", "保存给我", "保存下来", "保存到", "存成",
        "生成文件", "给我文件", "交付文件", "发给我", "做成", "整理成", "压缩后", "导出文件", "保存为",
        "zip", "export", "download", "archive", "save to",
    ];
    let direct_hit = SIGNALS.iter().any(|kw| corpus.contains(kw));
    let plan_export_step = plan.iter().any(|s| {
        let t = s["title"].as_str().unwrap_or("").to_lowercase();
        t.contains("导出") || t.contains("export") || t.contains("交付")
    });
    direct_hit || plan_export_step
}

fn is_out_sandbox_path(path: &str) -> bool {
    let p = path.trim();
    p.starts_with("/workspace/out/") || p.starts_with("/out/")
}

fn scan_out_paths_from_text(text: &str, out: &mut Vec<String>) {
    for needle in ["/workspace/out/", "/out/"] {
        let mut rest = text;
        while let Some(idx) = rest.find(needle) {
            let tail = &rest[idx..];
            if needle == "/out/" {
                let before = &rest[..idx];
                if before.ends_with("/workspace") {
                    rest = &tail[needle.len()..];
                    continue;
                }
            }
            let end = tail
                .find(|ch: char| {
                    ch.is_whitespace()
                        || matches!(
                            ch,
                            '"' | '\'' | '`' | ')' | ']' | '}' | '>' | '<' | '，' | '。' | '；' | '、' | ',' | ';'
                        )
                })
                .unwrap_or(tail.len());
            let candidate = tail[..end].trim_end_matches(['.', ':', '：']);
            let rel = candidate
                .strip_prefix("/workspace/out/")
                .or_else(|| candidate.strip_prefix("/out/"))
                .unwrap_or("");
            if !rel.is_empty() && rel.chars().count() <= 300 && !candidate.contains("...") {
                let canonical = context_budget::canonical_sandbox_path(candidate);
                if !out.iter().any(|existing| existing == &canonical) {
                    out.push(canonical);
                }
            }
            rest = &tail[end.max(1)..];
        }
    }
}

fn update_file_delivery_tracking(
    tool_name: &str,
    parsed_args: &Value,
    tool_result: &Value,
    produced_unexported_files: &mut Vec<String>,
    exported_paths: &mut Vec<String>,
) {
    let push_unique = |list: &mut Vec<String>, value: String| {
        if !value.is_empty() && !list.iter().any(|existing| existing == &value) {
            list.push(value);
        }
    };
    let remove_path = |list: &mut Vec<String>, target: &str| {
        let canonical = context_budget::canonical_sandbox_path(target);
        list.retain(|item| {
            context_budget::canonical_sandbox_path(item) != canonical && item != target
        });
    };

    let tracks_outputs = tool_name == "sandbox_run"
        || tool_name == "export_lecture_subtitles"
        || (tool_name == "sandbox_fs"
            && matches!(parsed_args["action"].as_str(), Some("write") | Some("export") | Some("save")));

    if tracks_outputs {
        let mut candidates: Vec<String> = Vec::new();
        if let Some(arts) = tool_result["artifacts"].as_array() {
            for art in arts {
                if let Some(p) = art["path"].as_str() {
                    candidates.push(p.to_string());
                }
            }
        }
        for key in ["path", "filePath"] {
            if let Some(p) = tool_result[key].as_str() {
                candidates.push(p.to_string());
            }
        }
        if let Some(files) = tool_result["files"].as_array() {
            for f in files {
                if let Some(p) = f["path"].as_str() {
                    candidates.push(p.to_string());
                }
            }
        }
        if tool_name == "sandbox_run" {
            for key in ["stdout", "summary"] {
                if let Some(s) = tool_result[key].as_str() {
                    scan_out_paths_from_text(s, &mut candidates);
                }
            }
        }
        if tool_name == "sandbox_fs" && parsed_args["action"].as_str() == Some("write") {
            if let Some(p) = parsed_args["path"].as_str() {
                candidates.push(p.to_string());
            }
        }
        let saved_direct = tool_result["savedPath"].as_str().map(str::to_string);
        for c in candidates {
            if is_out_sandbox_path(&c) {
                let canonical = context_budget::canonical_sandbox_path(&c);
                if let Some(saved) = &saved_direct {
                    remove_path(produced_unexported_files, &canonical);
                    push_unique(exported_paths, saved.clone());
                } else {
                    push_unique(produced_unexported_files, canonical);
                }
            }
        }
    }

    if tool_name == "sandbox_fs"
        && matches!(parsed_args["action"].as_str(), Some("export") | Some("save"))
        && tool_result["ok"].as_bool() != Some(false)
        && (tool_result.get("savedPath").is_some()
            || tool_result.get("exported").is_some()
            || tool_result.get("saved").is_some())
    {
        let mut exported_sources: Vec<String> = Vec::new();
        if let Some(arr) = tool_result["exported"].as_array() {
            for item in arr {
                if let Some(s) = item.as_str() {
                    exported_sources.push(s.to_string());
                } else if item["ok"].as_bool() != Some(false) {
                    if let Some(p) = item["path"].as_str() {
                        exported_sources.push(p.to_string());
                    }
                }
            }
        }
        if let Some(arr) = tool_result["results"].as_array() {
            for item in arr {
                if item["ok"].as_bool() != Some(false) {
                    if let Some(p) = item["path"].as_str() {
                        exported_sources.push(p.to_string());
                    }
                }
            }
        }
        if exported_sources.is_empty() {
            if let Some(p) = parsed_args["path"].as_str() {
                exported_sources.push(p.to_string());
            }
            if let Some(arr) = parsed_args["paths"].as_array() {
                for p in arr.iter().filter_map(Value::as_str) {
                    exported_sources.push(p.to_string());
                }
            }
        }
        let saved_label = tool_result["savedPath"]
            .as_str()
            .or_else(|| tool_result["savedPath"].as_array().and_then(|a| a.first()).and_then(Value::as_str))
            .map(str::to_string);
        for src in exported_sources {
            remove_path(produced_unexported_files, &src);
            push_unique(
                exported_paths,
                saved_label.clone().unwrap_or_else(|| src.clone()),
            );
        }
    }
}

async fn summarize_after_budget_limit(
    config: &SessionConfig,
    capabilities: &ModelCapabilities,
    messages: &mut Vec<Value>,
    goal_text: &str,
    current_plan: &[Value],
    exported_paths: &[String],
    produced_unexported_files: &[String],
    on_chunk: &Channel<String>,
    on_phase: &Channel<String>,
    on_reasoning: &Channel<String>,
    on_trace: Option<&Channel<Value>>,
    on_telemetry: Option<&Channel<Value>>,
    request_base: &str,
    turn_index: usize,
) -> std::result::Result<String, String> {
    messages.push(json!({
        "role": "user",
        "content": "已达到本轮任务工具调用安全上限。请停止继续调用工具，基于以上已经获得的结果，直接向用户输出一份清晰的最终汇报：1) 已经完成了什么、产出了哪些文件（含沙箱路径或已导出的位置）；2) 还有哪些未完成及原因；3) 下一步建议。"
    }));
    let _ = on_phase.send("已达到工具调用安全上限，正在汇总已完成工作与交付物…".into());
    let buf = Arc::new(Mutex::new(String::new()));
    let mut emit_text = {
        let buf = Arc::clone(&buf);
        let chunk = on_chunk.clone();
        move |s: String| {
            let _ = chunk.send(s.clone());
            if let Ok(mut guard) = buf.lock() {
                guard.push_str(&s);
            }
        }
    };
    let mut emit_phase = |s: String| {
        let _ = on_phase.send(s);
    };
    let mut emit_reasoning = |s: String| {
        let _ = on_reasoning.send(s);
    };
    let res = ai_transport::stream_turn_with_reasoning(
        &config.model_url,
        &config.model_key,
        &config.model_name,
        config.reasoning_effort.as_deref(),
        Value::Array(messages.clone()),
        capabilities.max_output_tokens.or(Some(32_768)),
        &mut emit_text,
        &mut emit_phase,
        &mut emit_reasoning,
    )
    .await;

    let mut summary = match res {
        Ok(resp) => {
                let fallback_text = buf.lock().map(|g| g.clone()).unwrap_or_default();
            emit_model_sample_telemetry(
                on_telemetry,
                request_base,
                &config.model_name,
                turn_index,
                &resp,
                messages,
                &[],
            );
            clean_final_answer(if resp.text.is_empty() {
                &fallback_text
            } else {
                &resp.text
            })
        }
        Err(err) => format!("（模型收尾总结请求未成功：{err}）\n\n以下是根据工具执行记录整理的已有结果。"),
    };
    if summary.trim().is_empty() {
        let done_steps = current_plan
            .iter()
            .filter(|s| s["status"].as_str() == Some("done"))
            .filter_map(|s| s["title"].as_str())
            .map(|t| format!("- 已完成：{t}"))
            .collect::<Vec<_>>();
        let todo_steps = current_plan
            .iter()
            .filter(|s| s["status"].as_str() != Some("done"))
            .filter_map(|s| s["title"].as_str())
            .map(|t| format!("- 未完成：{t}"))
            .collect::<Vec<_>>();
        summary = format!(
            "本轮任务已达到工具调用安全上限，先向你汇报当前进度。\n\n目标：{}\n\n## 已完成工作\n{}\n{}\n\n## 已导出的交付物\n{}\n\n## 仍在沙箱待导出的文件\n{}\n\n## 下一步建议\n你可以回复“继续”，我会接着剩余步骤继续执行。",
            goal_text,
            if done_steps.is_empty() { "- 已执行多轮工具查询与处理，详细结果见上方工具记录".to_string() } else { done_steps.join("\n") },
            if todo_steps.is_empty() { String::new() } else { format!("\n## 未完成项\n{}", todo_steps.join("\n")) },
            if exported_paths.is_empty() { "- 暂无已导出到下载目录的文件".to_string() } else { exported_paths.iter().map(|p| format!("- {p}")).collect::<Vec<_>>().join("\n") },
            if produced_unexported_files.is_empty() { "- 无".to_string() } else { produced_unexported_files.iter().map(|p| format!("- {p}")).collect::<Vec<_>>().join("\n") },
        );
    }
    let streamed_summary = buf.lock().map(|g| !g.is_empty()).unwrap_or(false);
    if !streamed_summary {
        let _ = on_chunk.send(summary.clone());
    }
    emit_trace(on_trace, json!({"type": "final_answer", "content": summary}));
    emit_trace(on_trace, json!({"type": "done", "partial": true}));
    Ok(summary)
}

pub async fn run_agent_loop(
    state: &MobileState,
    config: &SessionConfig,
    client: Arc<Client>,
    ai_cache: PathBuf,
    capabilities: &ModelCapabilities,
    budget: usize,
    args: Value,
    conversation: &[&LLMChatMessage],
    study_meta_prompt: &str,
    on_chunk: &Channel<String>,
    on_phase: &Channel<String>,
    on_reasoning: &Channel<String>,
    on_trace: Option<&Channel<Value>>,
    on_client_tool: Option<&Channel<Value>>,
    on_telemetry: Option<&Channel<Value>>,
    cancel: &CancellationToken,
) -> std::result::Result<String, String> {
    let _ = study_meta_prompt;
    let pack = AgentPack::from_args(&args);
    let permission_mode = PermissionMode::from_args(&args);
    let mcp_servers: Vec<crate::mcp_client::McpServerConfig> =
        serde_json::from_value(args["mcpServers"].clone()).unwrap_or_default();
    let mcp_entries = crate::mcp_client::resolved_mcp_tool_defs(&mcp_servers);

    let registry = build_registry(pack);
    let mut tool_defs: Vec<Value> = registry.iter().map(ToolMeta::to_openai_tool).collect();
    for (exposed, srv, tool) in &mcp_entries {
        let params = if tool.input_schema.is_object() {
            tool.input_schema.clone()
        } else {
            json!({"type": "object", "properties": {}})
        };
        let ro_hint = if tool.read_only { "（只读）" } else { "（可能写操作）" };
        let desc = if tool.description.is_empty() {
            format!("[MCP · {}]{ro_hint}", srv.name)
        } else {
            format!("[MCP · {}]{ro_hint} {}", srv.name, tool.description)
        };
        tool_defs.push(json!({
            "type": "function",
            "function": {
                "name": exposed,
                "description": desc,
                "parameters": params,
            }
        }));
    }

    let question = conversation
        .iter()
        .rev()
        .find(|m| m.role == "user")
        .map(|m| m.content.as_str())
        .unwrap_or("");
    let preamble = build_agent_preamble(pack, permission_mode, &mcp_servers, &args);

    emit_trace(
        on_trace,
        json!({
            "type": "init",
            "pack": pack.as_str(),
            "permissionMode": permission_mode.as_str(),
            "role": if pack == AgentPack::CampusTeaching { "tutor" } else { "general_assistant" },
            "route": "local",
            "toolCount": tool_defs.len()
        }),
    );

    let mut messages: Vec<Value> = vec![json!({"role": "system", "content": preamble})];
    let context_note = build_initial_user_context(&args, question);
    let screenshot = args["screenshot"]
        .as_str()
        .filter(|s| capabilities.vision != Some(false) && valid_jpeg_data_url(s));

    for (idx, msg) in conversation.iter().enumerate() {
        let is_last = idx + 1 == conversation.len();
        let role = if msg.role == "assistant" { "assistant" } else { "user" };
        if is_last && role == "user" {
            let full_text = match &context_note {
                Some(ctx) => format!("以下是本轮附带的上下文数据：\n{ctx}\n\n用户请求：\n{}", msg.content),
                None => msg.content.clone(),
            };
            if let Some(img) = screenshot {
                messages.push(json!({
                    "role": "user",
                    "content": [
                        {"type": "text", "text": full_text},
                        {"type": "image_url", "image_url": {"url": img}}
                    ]
                }));
            } else {
                messages.push(json!({"role": "user", "content": full_text}));
            }
        } else {
            messages.push(json!({"role": role, "content": msg.content}));
        }
    }

    let request_base = args["requestId"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let window = capabilities.context_tokens.unwrap_or(128_000);
    let max_output_tokens = capabilities.max_output_tokens.or(Some(32_768));
    let mut turn: usize = 0;
    let mut total_tool_calls: usize = 0;
    let mut current_plan: Vec<Value> = Vec::new();
    let mut goal_text = String::new();
    let mut finish_check_retries = 0usize;
    let mut produced_unexported_files: Vec<String> = Vec::new();
    let mut exported_paths: Vec<String> = Vec::new();
    let mut context_limit_retries: usize = 0;
    let mut compressed_notice_pending: bool = false;

    loop {
        if cancel.is_cancelled() {
            emit_trace(on_trace, json!({"type": "done", "partial": true}));
            return Err("已停止生成".into());
        }
        if turn >= MAX_AGENT_ROUNDS {
            return summarize_after_budget_limit(
                config,
                capabilities,
                &mut messages,
                &goal_text,
                &current_plan,
                &exported_paths,
                &produced_unexported_files,
                on_chunk,
                on_phase,
                on_reasoning,
                on_trace,
                on_telemetry,
                &request_base,
                turn,
            )
            .await;
        }
        let _ = on_phase.send(if turn == 0 {
            "正在启动智能体分析并连接模型…".into()
        } else {
            format!("智能体正在综合工具结果（第 {} 轮）…", turn + 1)
        });

        let mut compressed_this_round = compressed_notice_pending;
        compressed_notice_pending = false;
        let mut measurement = context_budget::measure_context(&messages, &tool_defs);
        if (measurement.total() as f32) > (window as f32 * CONTEXT_SAFETY_MARGIN_RATIO) {
            let folded = context_budget::fold_historical_tools(&mut messages, 4);
            if folded > 0 {
                compressed_this_round = true;
                measurement = context_budget::measure_context(&messages, &tool_defs);
            }
        }
        emit_telemetry(
            on_telemetry,
            context_budget::context_usage_event(
                window,
                &measurement,
                None,
                compressed_this_round,
            ),
        );

        let turn_text_buf = Arc::new(Mutex::new(String::new()));
        let mut emit_text = {
            let buf = Arc::clone(&turn_text_buf);
            let chunk = on_chunk.clone();
            move |s: String| {
                let _ = chunk.send(s.clone());
                if let Ok(mut guard) = buf.lock() {
                    guard.push_str(&s);
                }
            }
        };
        let mut emit_phase = |s: String| {
            let _ = on_phase.send(s);
        };
        let mut emit_reasoning = |s: String| {
            let _ = on_reasoning.send(s);
        };

        let turn_res = ai_transport::stream_turn_with_tools_limited(
            &config.model_url,
            &config.model_key,
            &config.model_name,
            config.reasoning_effort.as_deref(),
            Value::Array(messages.clone()),
            &tool_defs,
            max_output_tokens,
            &mut emit_text,
            &mut emit_phase,
            &mut emit_reasoning,
        )
        .await;

        let response = match turn_res {
            Ok(resp) => {
                context_limit_retries = 0;
                emit_model_sample_telemetry(
                    on_telemetry,
                    &request_base,
                    &config.model_name,
                    turn,
                    &resp,
                    &messages,
                    &tool_defs,
                );
                let prompt_tokens = resp.usage.as_ref().map(|u| u.prompt_tokens);
                emit_telemetry(
                    on_telemetry,
                    context_budget::context_usage_event(
                        window,
                        &measurement,
                        prompt_tokens,
                        compressed_this_round,
                    ),
                );
                resp
            }
            Err(err) if turn == 0 && err.starts_with("[TOOLS_UNSUPPORTED]") => {
                emit_trace(
                    on_trace,
                    json!({
                        "type": "fallback",
                        "message": "当前模型接口不支持原生工具调用，已自动切换直答模式"
                    }),
                );
                let _ = on_phase.send("正在切换直答模式…".into());
                let direct_buf = Arc::new(Mutex::new(String::new()));
                let mut direct_text_cb = {
                    let buf = Arc::clone(&direct_buf);
                    let chunk = on_chunk.clone();
                    move |s: String| {
                        let _ = chunk.send(s.clone());
                        if let Ok(mut guard) = buf.lock() {
                            guard.push_str(&s);
                        }
                    }
                };
                let direct = ai_transport::stream_with_reasoning_limited(
                    &config.model_url,
                    &config.model_key,
                    &config.model_name,
                    config.reasoning_effort.as_deref(),
                    Value::Array(messages),
                    max_output_tokens,
                    &mut direct_text_cb,
                    &mut emit_phase,
                    &mut emit_reasoning,
                )
                .await?;
                let direct_cleaned = clean_final_answer(&direct);
                if direct_cleaned.trim().is_empty() {
                    emit_trace(on_trace, json!({"type": "done", "partial": true}));
                    return Err("模型没有返回正文，请重试".into());
                }
                if direct_buf.lock().map(|g| g.is_empty()).unwrap_or(true) {
                    let _ = on_chunk.send(direct_cleaned.clone());
                }
                emit_trace(
                    on_trace,
                    json!({"type": "final_answer", "content": direct_cleaned}),
                );
                emit_trace(on_trace, json!({"type": "done", "partial": false}));
                return Ok(direct_cleaned);
            }
            Err(err) if err.contains("[CONTEXT_LIMIT]") && context_limit_retries < 2 => {
                context_limit_retries += 1;
                context_budget::aggressive_context_fold(&mut messages);
                compressed_notice_pending = true;
                let after = context_budget::measure_context(&messages, &tool_defs);
                emit_telemetry(
                    on_telemetry,
                    context_budget::context_usage_event(window, &after, None, true),
                );
                let _ = on_phase.send("上下文超出模型窗口，正在压缩历史工具结果后重试…".into());
                continue;
            }
            Err(err) => {
                emit_trace(on_trace, json!({"type": "done", "partial": true}));
                return Err(err);
            }
        };

        let round_text = if response.text.is_empty() {
            turn_text_buf.lock().map(|g| g.clone()).unwrap_or_default()
        } else {
            response.text.clone()
        };
        let streamed_this_turn = turn_text_buf.lock().map(|g| !g.is_empty()).unwrap_or(false);
        let note_id = format!("note-{}-{}", turn, &uuid::Uuid::new_v4().to_string()[..8]);
        let emit_note = |text: &str| {
            if !text.trim().is_empty() || streamed_this_turn {
                emit_trace(
                    on_trace,
                    json!({"type": "note", "id": note_id, "text": text, "replaceLiveText": true}),
                );
            }
        };

        if response.tool_calls.is_empty() {
            let unfinished_steps: Vec<String> = current_plan
                .iter()
                .filter(|s| s["status"].as_str() != Some("done"))
                .map(|s| {
                    format!(
                        "- 未完成步骤（{}）：{}",
                        if s["status"].as_str() == Some("in_progress") { "进行中" } else { "待处理" },
                        s["title"].as_str().unwrap_or("未命名步骤")
                    )
                })
                .collect();
            let needs_export = !produced_unexported_files.is_empty()
                && user_expects_file_delivery(question, &goal_text, &current_plan);
            let has_unfinished = !unfinished_steps.is_empty();
            let has_unexported_delivery = needs_export
                && produced_unexported_files
                    .iter()
                    .any(|p| !exported_paths.contains(p));

            if (has_unfinished || has_unexported_delivery) && finish_check_retries < 2 {
                finish_check_retries += 1;
                emit_note(&round_text);
                let mut unfinished_list = unfinished_steps.clone();
                if has_unexported_delivery {
                    for p in &produced_unexported_files {
                        unfinished_list.push(format!("- 尚未导出的沙箱交付文件：{p}"));
                    }
                }
                if !round_text.trim().is_empty() {
                    messages.push(json!({"role": "assistant", "content": round_text}));
                }
                messages.push(json!({
                    "role": "user",
                    "content": format!(
                        "【系统自检提醒】当前尚未完成闭环：\n{}\n请继续执行剩余步骤；如需交付文件请立即调用 sandbox_fs(action=\"export\") 批量导出。若确实因权限被拒、外部服务不可用等客观原因无法完成，请调用 plan_and_track 更新计划，并在最终回复中如实说明已完成项、未完成项与原因。",
                        unfinished_list.join("\n")
                    )
                }));
                turn += 1;
                continue;
            }

            let partial = has_unfinished || has_unexported_delivery;
            let cleaned_final = clean_final_answer(&round_text);
            if cleaned_final.trim().is_empty() {
                emit_trace(on_trace, json!({"type": "done", "partial": partial}));
                return Err("模型没有返回正文，请重试".into());
            }
            if !streamed_this_turn {
                let _ = on_chunk.send(cleaned_final.clone());
            }
            emit_trace(
                on_trace,
                json!({"type": "final_answer", "content": cleaned_final}),
            );
            emit_trace(on_trace, json!({"type": "done", "partial": partial}));
            return Ok(cleaned_final);
        }

        if total_tool_calls.saturating_add(response.tool_calls.len()) > MAX_TOTAL_TOOL_CALLS {
            emit_note(&round_text);
            return summarize_after_budget_limit(
                config,
                capabilities,
                &mut messages,
                &goal_text,
                &current_plan,
                &exported_paths,
                &produced_unexported_files,
                on_chunk,
                on_phase,
                on_reasoning,
                on_trace,
                on_telemetry,
                &request_base,
                turn + 1,
            )
            .await;
        }

        emit_note(&round_text);
        let calls = response.tool_calls;
        let assistant_tool_calls: Vec<Value> = calls
            .iter()
            .enumerate()
            .map(|(i, tc)| {
                let id = if tc.id.is_empty() {
                    format!("call_{turn}_{i}")
                } else {
                    tc.id.clone()
                };
                json!({
                    "id": id,
                    "type": "function",
                    "function": {
                        "name": tc.name,
                        "arguments": if tc.arguments.is_empty() { "{}" } else { tc.arguments.as_str() }
                    }
                })
            })
            .collect();

        messages.push(json!({
            "role": "assistant",
            "content": if response.text.is_empty() { Value::Null } else { json!(response.text) },
            "tool_calls": assistant_tool_calls
        }));

        let mut observation_images: Vec<(String, String)> = Vec::new();
        total_tool_calls = total_tool_calls.saturating_add(calls.len());

        for (i, tc) in calls.iter().enumerate() {
            if cancel.is_cancelled() {
                emit_trace(on_trace, json!({"type": "done"}));
                return Err("已停止生成".into());
            }
            let call_id = assistant_tool_calls[i]["id"]
                .as_str()
                .unwrap_or("call")
                .to_string();
            let meta = registry.iter().find(|m| m.name == tc.name);
            let mcp_hit = if meta.is_none() {
                mcp_entries.iter().find(|(exp, _, _)| exp == &tc.name)
            } else {
                None
            };
            let label: String = if let Some(m) = meta {
                m.label.to_string()
            } else if let Some((_, srv, tool)) = mcp_hit {
                format!("{} · {}", srv.name, tool.name)
            } else {
                "扩展工具".to_string()
            };
            let authority = if let Some(m) = meta {
                m.authority.as_str()
            } else if mcp_hit.is_some() {
                "L1"
            } else {
                "L2"
            };

            let parsed_args = match serde_json::from_str::<Value>(&tc.arguments) {
                Ok(value @ Value::Object(_)) => value,
                Ok(_) => {
                    let invalid_preview = json!({"raw": tc.arguments.chars().take(4000).collect::<String>(), "error": "non_object_arguments"});
                    let safe_args = sanitize_for_trace(&invalid_preview);
                    emit_trace(
                        on_trace,
                        json!({"type": "tool_start", "id": call_id, "name": tc.name, "label": label, "authority": authority, "arguments": safe_args}),
                    );
                    let error = "工具参数必须是有效 JSON 对象".to_string();
                    emit_trace(
                        on_trace,
                        json!({"type": "tool_done", "id": call_id, "name": tc.name, "label": label, "authority": authority, "route": "local", "durationMs": 0, "ok": false, "status": "error", "arguments": safe_args, "summary": error}),
                    );
                    messages.push(json!({
                        "role": "tool",
                        "tool_call_id": call_id,
                        "content": context_budget::fold_single_tool_result(&json!({"ok": false, "error": error}).to_string())
                    }));
                    continue;
                }
                Err(error) => {
                    let invalid_preview = json!({"raw": tc.arguments.chars().take(4000).collect::<String>()});
                    let safe_args = sanitize_for_trace(&invalid_preview);
                    emit_trace(
                        on_trace,
                        json!({"type": "tool_start", "id": call_id, "name": tc.name, "label": label, "authority": authority, "arguments": safe_args}),
                    );
                    let summary = format!("工具参数 JSON 解析失败：{error}");
                    emit_trace(
                        on_trace,
                        json!({"type": "tool_done", "id": call_id, "name": tc.name, "label": label, "authority": authority, "route": "local", "durationMs": 0, "ok": false, "status": "error", "arguments": safe_args, "summary": summary}),
                    );
                    messages.push(json!({
                        "role": "tool",
                        "tool_call_id": call_id,
                        "content": context_budget::fold_single_tool_result(&json!({"ok": false, "error": summary}).to_string())
                    }));
                    continue;
                }
            };
            let _ = on_phase.send(format!("正在执行工具：{label}…"));
            emit_trace(
                on_trace,
                json!({
                    "type": "tool_start",
                    "id": call_id,
                    "name": tc.name,
                    "label": label,
                    "authority": authority,
                    "arguments": sanitize_for_trace(&parsed_args)
                }),
            );

            let started = Instant::now();

            let (mut tool_result, route_tag): (Value, &str) = match tc.name.as_str() {
                "plan_and_track" => {
                    let goal = parsed_args["goal"].as_str().unwrap_or("").trim().to_string();
                    if !goal.is_empty() {
                        goal_text = goal.clone();
                    }
                    let steps = context_budget::normalize_plan_steps(&parsed_args["steps"]);
                    current_plan = steps.clone();
                    emit_trace(
                        on_trace,
                        json!({"type": "plan", "goal": goal_text, "steps": current_plan}),
                    );
                    let summary = format!("已更新任务计划：{goal_text}（共 {} 步）", current_plan.len());
                    (
                        json!({"ok": true, "authority": "L2", "goal": goal_text, "steps": current_plan, "summary": summary}),
                        "local",
                    )
                }
                "switch_role" => {
                    let role = AgentRole::from_str(parsed_args["role"].as_str().unwrap_or("tutor"));
                    let reason = parsed_args["reason"].as_str().unwrap_or("");
                    emit_trace(
                        on_trace,
                        json!({"type": "role", "role": role.as_str(), "reason": reason}),
                    );
                    (
                        json!({"ok": true, "authority": "L2", "role": role.as_str(), "summary": format!("已切换为 {} 视角", role.as_str())}),
                        "local",
                    )
                }
                "render_interactive_artifact" => {
                    let title = parsed_args["title"].as_str().unwrap_or("交互图解");
                    let kind = parsed_args["kind"].as_str().unwrap_or("html");
                    (
                        json!({"ok": true, "authority": "L2", "kind": kind, "title": title, "summary": format!("已登记{kind}交互图解：{title}，请在正文中输出代码块")}),
                        "local",
                    )
                }
                "compute_verify" => {
                    let prefer_cloud = parsed_args["prefer_cloud"].as_bool() != Some(false);
                    if prefer_cloud && args["cloudSandbox"]["enabled"].as_bool() == Some(true) {
                        match try_cloud_sandbox(&args, &parsed_args).await {
                            Ok(val) => {
                                emit_trace(
                                    on_trace,
                                    json!({"type": "route", "route": "cloud_sandbox"}),
                                );
                                (val, "cloud_sandbox")
                            }
                            Err(reason) => {
                                emit_trace(
                                    on_trace,
                                    json!({"type": "route", "route": "local_sandbox", "note": format!("{reason}，已自动回落本机沙箱")}),
                                );
                                let val = bridge_client_tool(
                                    state,
                                    on_client_tool,
                                    cancel,
                                    "compute_verify",
                                    parsed_args.clone(),
                                )
                                .await;
                                (val, "local_sandbox")
                            }
                        }
                    } else {
                        emit_trace(
                            on_trace,
                            json!({"type": "route", "route": "local_sandbox"}),
                        );
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "compute_verify",
                            parsed_args.clone(),
                        )
                        .await;
                        (val, "local_sandbox")
                    }
                }
                "canvas_course_query" => {
                    let val = execute_canvas_query(
                        &client,
                        &config.token,
                        &ai_cache,
                        budget,
                        &state.file_lock,
                        &parsed_args,
                    )
                    .await;
                    (val, "canvas_readonly")
                }
                "teaching_select_skill" => (
                    json!({"ok": false, "error": "该教学模板选择工具已不再开放；请根据当前任务直接作答或调用相应只读/沙箱工具"}),
                    "local",
                ),
                "sandbox_download" => {
                    let url_count = parsed_args["urls"]
                        .as_array()
                        .map(|a| a.len())
                        .unwrap_or(0)
                        + parsed_args["items"].as_array().map(|a| a.len()).unwrap_or(0)
                        + usize::from(parsed_args["url"].as_str().is_some_and(|s| !s.trim().is_empty()));
                    let n_urls = url_count.max(1).min(50);
                    let allowed = if permission_mode != PermissionMode::Safe {
                        true
                    } else {
                        await_user_approval(
                            state,
                            on_trace,
                            cancel,
                            "确认下载文件到沙箱",
                            &format!("将下载约 {n_urls} 个 URL 文件到沙箱工作目录"),
                            "文件仅写入本机隔离沙箱 /workspace/work/downloads/，不会直接保存到手机下载目录",
                        )
                        .await
                    };
                    if !allowed {
                        (
                            json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消下载到沙箱"}),
                            "local_sandbox",
                        )
                    } else {
                        emit_trace(on_trace, json!({"type": "route", "route": "local_sandbox"}));
                        let mut val = bridge_client_tool_with_timeout(
                            state,
                            on_client_tool,
                            cancel,
                            "sandbox_download",
                            parsed_args.clone(),
                            SANDBOX_DOWNLOAD_TIMEOUT_SECS,
                        )
                        .await;
                        if let Some(obj) = val.as_object_mut() {
                            obj.insert(
                                "hint".into(),
                                json!("文件已保存到沙箱（可用 sandbox_run 写脚本批量处理）；如需把手机下载目录交付给用户，请用 sandbox_fs export"),
                            );
                            if let Some(files) = obj.get("files").and_then(Value::as_array) {
                                for f in files {
                                    if let Some(p) = f["path"].as_str() {
                                        if is_out_sandbox_path(p) {
                                            let cp = context_budget::canonical_sandbox_path(p);
                                            if !produced_unexported_files.contains(&cp) {
                                                produced_unexported_files.push(cp);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        (val, "local_sandbox")
                    }
                }
                "academic_search" => (web_tools::execute_academic_search(&parsed_args).await, "local"),
                "web_fetch_reader" => (web_tools::execute_web_fetch_reader(&parsed_args).await, "local"),
                "export_local_file" => {
                    let kind = parsed_args["kind"].as_str().unwrap_or("").to_ascii_lowercase();
                    let mut forwarded = parsed_args.clone();
                    let build_err = if kind == "docx" {
                        let doc_title = parsed_args["title"]
                            .as_str()
                            .or_else(|| parsed_args["filename"].as_str())
                            .unwrap_or("学习文档");
                        let text = parsed_args["content"].as_str().unwrap_or("");
                        match doc_export::build_docx_base64(doc_title, text) {
                            Ok(b64) => {
                                if let Some(obj) = forwarded.as_object_mut() {
                                    obj.insert("base64".into(), json!(b64));
                                }
                                None
                            }
                            Err(e) => Some(e),
                        }
                    } else if kind == "xlsx" {
                        let sheet = parsed_args["sheet_name"].as_str().unwrap_or("数据表");
                        let headers: Vec<String> = parsed_args["headers"]
                            .as_array()
                            .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
                            .unwrap_or_default();
                        let rows: Vec<Vec<Value>> = parsed_args["rows"]
                            .as_array()
                            .map(|a| a.iter().map(|r| r.as_array().cloned().unwrap_or_default()).collect())
                            .unwrap_or_default();
                        match doc_export::build_xlsx_base64(sheet, &headers, &rows) {
                            Ok(b64) => {
                                if let Some(obj) = forwarded.as_object_mut() {
                                    obj.insert("base64".into(), json!(b64));
                                }
                                None
                            }
                            Err(e) => Some(e),
                        }
                    } else {
                        None
                    };
                    if let Some(err) = build_err {
                        (json!({"ok": false, "error": err}), "local")
                    } else if permission_mode != PermissionMode::FullAuto
                        && !await_user_approval(
                            state,
                            on_trace,
                            cancel,
                            "确认保存最终文件",
                            &format!(
                                "导出 {} 到系统 Download/Canvas随行/",
                                parsed_args["filename"]
                                    .as_str()
                                    .or_else(|| parsed_args["title"].as_str())
                                    .unwrap_or("学习成果")
                            ),
                            "沙箱处理已完成；这一步会把最终文件保存到手机下载目录",
                        )
                        .await
                    {
                        (
                            json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消导出文件"}),
                            "local",
                        )
                    } else {
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "export_local_file",
                            forwarded,
                        )
                        .await;
                        (val, "local")
                    }
                }
                "download_and_prefs_manage" => {
                    if pack != AgentPack::CampusTeaching {
                        (
                            json!({"ok": false, "error": "当前为通用智能体模式，未挂载校园下载与偏好工具"}),
                            "local",
                        )
                    } else if permission_mode == PermissionMode::FullAuto {
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "download_and_prefs_manage",
                            parsed_args.clone(),
                        )
                        .await;
                        (val, "local")
                    } else {
                        let action = parsed_args["action"].as_str().unwrap_or("");
                        let (title, summary, impact) = match action {
                            "enqueue_files" => {
                                let count = parsed_args["file_ids"].as_array().map(|a| a.len()).unwrap_or(0);
                                (
                                    "确认加入后台下载".to_string(),
                                    format!("将所选 {count} 份课程文件加入 Android 系统后台下载队列"),
                                    "文件将保存至本机 Download/Canvas随行".to_string(),
                                )
                            }
                            "enqueue_recording" => (
                                "确认下载课堂录播视频".to_string(),
                                format!("将录播「{}」加入系统后台下载队列", parsed_args["title"].as_str().unwrap_or("课堂录播")),
                                "录播视频体积较大，将耗用当前网络流量并存入本机".to_string(),
                            ),
                            "upload_to_jbox" => (
                                "确认转存至交大云盘".to_string(),
                                format!("将课程文件转存至交大云盘目录「{}」", parsed_args["folder"].as_str().unwrap_or("Canvas随行")),
                                "将在你的交大云盘账号中写入该文件副本".to_string(),
                            ),
                            _ => (
                                "确认修改课程或作业偏好".to_string(),
                                format!("执行本机学习列表调整（{action}）"),
                                "仅影响本机显示或截止提醒，不改动 Canvas 云端数据".to_string(),
                            ),
                        };
                        let approved =
                            await_user_approval(state, on_trace, cancel, &title, &summary, &impact)
                                .await;
                        if !approved {
                            (
                                json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消了该操作"}),
                                "local",
                            )
                        } else {
                            let val = bridge_client_tool(
                                state,
                                on_client_tool,
                                cancel,
                                "download_and_prefs_manage",
                                parsed_args.clone(),
                            )
                            .await;
                            (val, "local")
                        }
                    }
                }
                "study_assets_and_schedule" => {
                    let action = parsed_args["action"].as_str().unwrap_or("");
                    if pack != AgentPack::CampusTeaching {
                        (
                            json!({"ok": false, "error": "当前为通用智能体模式，未挂载学习资产与日程工具"}),
                            "local",
                        )
                    } else if (action == "delete_schedule" && permission_mode != PermissionMode::FullAuto)
                        || (permission_mode == PermissionMode::Safe && action != "list" && action != "get")
                    {
                        let approved = await_user_approval(
                            state,
                            on_trace,
                            cancel,
                            "确认修改学习记录或日程",
                            &format!("执行日程/错题本操作：{action}"),
                            "涉及本机持久化数据或系统日历提醒调整",
                        )
                        .await;
                        if !approved {
                            (
                                json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消该学习资产操作"}),
                                "local",
                            )
                        } else {
                            let val = bridge_client_tool(
                                state,
                                on_client_tool,
                                cancel,
                                "study_assets_and_schedule",
                                parsed_args.clone(),
                            )
                            .await;
                            (val, "local")
                        }
                    } else {
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "study_assets_and_schedule",
                            parsed_args.clone(),
                        )
                        .await;
                        (val, "local")
                    }
                }
                "sandbox_run" => {
                    if permission_mode == PermissionMode::Safe
                        && !await_user_approval(
                            state,
                            on_trace,
                            cancel,
                            "确认在隔离沙箱执行代码",
                            "将在断网 Worker 沙箱中执行脚本并可能写入工作区文件",
                            "脚本仅可访问 /workspace/，不会产生外网请求",
                        )
                        .await
                    {
                        (
                            json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消沙箱代码执行"}),
                            "local_sandbox",
                        )
                    } else {
                        emit_trace(
                            on_trace,
                            json!({"type": "route", "route": "local_sandbox"}),
                        );
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "sandbox_run",
                            parsed_args.clone(),
                        )
                        .await;
                        (val, "local_sandbox")
                    }
                }
                "sandbox_fs" => {
                    let action = parsed_args["action"].as_str().unwrap_or("list");
                    if sandbox_fs_requires_approval(permission_mode, action)
                        && !await_user_approval(
                            state,
                            on_trace,
                            cancel,
                            match action {
                                "export" | "save" => "确认保存最终成品",
                                "delete" => "确认删除沙箱文件",
                                "write" => "确认写入沙箱文件",
                                _ => "确认执行沙箱操作",
                            },
                            &match action {
                                "export" | "save" => format!(
                                    "将沙箱成品 {} 保存到手机下载目录",
                                    format_sandbox_fs_target(&parsed_args)
                                ),
                                "delete" => format!(
                                    "将删除沙箱路径 {}",
                                    format_sandbox_fs_target(&parsed_args)
                                ),
                                "write" => format!(
                                    "将写入沙箱路径 {}",
                                    format_sandbox_fs_target(&parsed_args)
                                ),
                                _ => format!("将执行沙箱操作 {action}"),
                            },
                            if matches!(action, "export" | "save") {
                                "沙箱中的下载、整理和处理步骤已完成，这是最后一次本机保存确认"
                            } else {
                                "操作范围仅限 1 GB 本机隔离沙箱，不会修改沙箱以外的文件"
                            },
                        )
                        .await
                    {
                        (
                            json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消最终文件保存"}),
                            "local_sandbox",
                        )
                    } else {
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            "sandbox_fs",
                            parsed_args.clone(),
                        )
                        .await;
                        (val, "local_sandbox")
                    }
                }
                "export_lecture_subtitles" => {
                    if meta.is_some_and(|m| m.pack_only) && pack != AgentPack::CampusTeaching {
                        (
                            json!({"ok": false, "error": "当前为通用智能体模式，未挂载教学领域特例工具"}),
                            "local",
                        )
                    } else {
                        let direct = parsed_args["export_to_downloads"].as_bool() == Some(true);
                        let needs_confirm = permission_mode == PermissionMode::Safe
                            || (direct && permission_mode != PermissionMode::FullAuto);
                        let allowed = if needs_confirm {
                            await_user_approval(
                                state,
                                on_trace,
                                cancel,
                                if direct { "确认保存字幕到下载目录" } else { "确认写入字幕到沙箱" },
                                if direct {
                                    "将直接把生成的字幕文件保存到手机下载目录"
                                } else {
                                    "将在 /workspace/out/字幕/ 中生成字幕副本"
                                },
                                if direct {
                                    "该操作会在下载目录中创建用户可见文件"
                                } else {
                                    "中间文件留在隔离沙箱，可稍后统一打包导出"
                                },
                            )
                            .await
                        } else {
                            true
                        };
                        if !allowed {
                            (
                                json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消字幕写入"}),
                                "local",
                            )
                        } else {
                            let val = bridge_client_tool(
                                state,
                                on_client_tool,
                                cancel,
                                "export_lecture_subtitles",
                                parsed_args.clone(),
                            )
                            .await;
                            (val, "local")
                        }
                    }
                }
                "workspace_memory"
                | "course_search_materials"
                | "course_read_pdf_pages"
                | "lecture_get_slide_timeline"
                | "study_notes_manage"
                | "citation_format"
                | "workspace_query"
                | "lecture_fetch"
                | "lecture_capture_frame"
                | "player_control" => {
                    if meta.is_some_and(|m| m.pack_only) && pack != AgentPack::CampusTeaching {
                        (
                            json!({"ok": false, "error": "当前为通用智能体模式，未挂载教学领域特例工具"}),
                            "local",
                        )
                    } else {
                        let val = bridge_client_tool(
                            state,
                            on_client_tool,
                            cancel,
                            &tc.name,
                            parsed_args.clone(),
                        )
                        .await;
                        if capabilities.vision != Some(false) {
                            observation_images.extend(extract_observation_images(
                                &val,
                                3usize.saturating_sub(observation_images.len()),
                            ));
                        }
                        // Strip heavyweight base64 strings from JSON tool result before sending back as text.
                        let mut slim = val;
                        if let Some(items) = slim.get_mut("images").and_then(|v| v.as_array_mut()) {
                            for item in items.iter_mut() {
                                if let Some(obj) = item.as_object_mut() {
                                    obj.remove("dataUrl");
                                    obj.remove("image");
                                }
                            }
                        }
                        (slim, "local")
                    }
                }
                _ => {
                    if let Some((_, srv, tool)) = mcp_hit {
                        // "read_only" is a server-provided hint and cannot be trusted
                        // as an authorization decision. Every non-full-auto MCP call
                        // is confirmed by runtime policy, regardless of that hint.
                        let needs_confirm = permission_mode != PermissionMode::FullAuto;
                        let allowed = if needs_confirm {
                            await_user_approval(
                                state,
                                on_trace,
                                cancel,
                                &format!("确认调用外部 MCP 工具：{}", tool.name),
                                &format!("将向已启用服务「{}」发送请求", srv.name),
                                "该外部 MCP 工具可能产生远程写入或副作用，请确认",
                            )
                            .await
                        } else {
                            true
                        };
                        if !allowed {
                            (
                                json!({"ok": false, "cancelled": true, "authority": "L3", "summary": "用户取消调用外部 MCP 工具"}),
                                "mcp",
                            )
                        } else {
                            emit_trace(
                                on_trace,
                                json!({"type": "route", "route": "mcp"}),
                            );
                            match crate::mcp_client::call_server_tool(srv, &tool.name, parsed_args.clone()).await {
                                Ok(val) => (val, "mcp"),
                                Err(err) => (json!({"ok": false, "error": err}), "mcp"),
                            }
                        }
                    } else {
                        (
                            json!({"ok": false, "error": format!("未知工具：{}", tc.name)}),
                            "local",
                        )
                    }
                }
            };

            let duration_ms = started.elapsed().as_millis() as u64;
            let summary = compact_summary(&tool_result);
            let ok = tool_result["ok"].as_bool().unwrap_or(tool_result["error"].is_null());
            if let Some(obj) = tool_result.as_object_mut() {
                obj.entry("route").or_insert_with(|| json!(route_tag));
                obj.entry("authority").or_insert_with(|| json!(authority));
            }

            let trace_artifacts = tool_result
                .get("artifacts")
                .and_then(|v| v.as_array())
                .filter(|arr| !arr.is_empty())
                .map(|arr| Value::Array(arr.clone()));
            if let Some(items) = tool_result.get_mut("artifacts").and_then(|v| v.as_array_mut()) {
                for item in items.iter_mut() {
                    if let Some(obj) = item.as_object_mut() {
                        obj.remove("previewDataUrl");
                    }
                }
            }

            let mut done_ev = json!({
                "type": "tool_done",
                "id": call_id,
                "name": tc.name,
                "label": label,
                "authority": authority,
                "route": route_tag,
                "durationMs": duration_ms,
                "ok": ok,
                "status": if ok { "done" } else { "error" },
                "arguments": sanitize_for_trace(&parsed_args),
                "summary": summary
            });
            if let Some(arts) = trace_artifacts {
                done_ev["artifacts"] = arts;
            }
            emit_trace(on_trace, done_ev);

            update_file_delivery_tracking(
                &tc.name,
                &parsed_args,
                &tool_result,
                &mut produced_unexported_files,
                &mut exported_paths,
            );

            let content_str = serde_json::to_string(&tool_result).unwrap_or_else(|_| "{}".into());
            let content_str = context_budget::fold_single_tool_result(&content_str);
            messages.push(json!({
                "role": "tool",
                "tool_call_id": call_id,
                "content": content_str
            }));
        }

        if !observation_images.is_empty() {
            let mut parts = vec![json!({
                "type": "text",
                "text": "以下是本轮工具实际返回的课件页面或录播视频截图，仅供事实核对："
            })];
            for (label, url) in observation_images.into_iter().take(3) {
                parts.push(json!({"type": "text", "text": label}));
                parts.push(json!({"type": "image_url", "image_url": {"url": url}}));
            }
            messages.push(json!({"role": "user", "content": parts}));
        }
        turn += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn general_pack_excludes_campus_tools() {
        let general = build_registry(AgentPack::General);
        assert!(general.iter().any(|t| t.name == "plan_and_track"));
        assert!(general.iter().any(|t| t.name == "compute_verify"));
        assert!(general.iter().any(|t| t.name == "sandbox_fs"));
        assert!(general.iter().any(|t| t.name == "sandbox_run"));
        assert!(general.iter().any(|t| t.name == "workspace_memory"));
        assert!(general.iter().any(|t| t.name == "academic_search"));
        assert!(general.iter().any(|t| t.name == "web_fetch_reader"));
        assert!(general.iter().any(|t| t.name == "export_local_file"));
        assert!(general.iter().any(|t| t.name == "canvas_course_query"));
        assert!(general.iter().any(|t| t.name == "course_search_materials"));
        assert!(general.iter().any(|t| t.name == "course_read_pdf_pages"));
        assert!(general.iter().any(|t| t.name == "lecture_get_slide_timeline"));
        assert!(general.iter().any(|t| t.name == "workspace_query"));
        assert!(general.iter().any(|t| t.name == "lecture_fetch"));
        assert!(general.iter().any(|t| t.name == "lecture_capture_frame"));
        assert!(general.iter().any(|t| t.name == "export_lecture_subtitles"));
        assert!(general.iter().any(|t| t.name == "sandbox_download"));
        assert!(!general.iter().any(|t| t.name == "player_control"));
        assert!(!general.iter().any(|t| t.name == "study_assets_and_schedule"));
        assert!(!general.iter().any(|t| t.name == "download_and_prefs_manage"));
        assert!(!general.iter().any(|t| t.name == "teaching_select_skill"));
        assert!(!general.iter().any(|t| t.name == "ta_workbench_query"));
    }

    #[test]
    fn campus_pack_mounts_both_layers() {
        let campus = build_registry(AgentPack::CampusTeaching);
        assert!(campus.iter().any(|t| t.name == "compute_verify"));
        assert!(campus.iter().any(|t| t.name == "sandbox_fs"));
        assert!(campus.iter().any(|t| t.name == "sandbox_run"));
        assert!(campus.iter().any(|t| t.name == "academic_search"));
        assert!(campus.iter().any(|t| t.name == "canvas_course_query"));
        assert!(campus.iter().any(|t| t.name == "course_search_materials"));
        assert!(campus.iter().any(|t| t.name == "course_read_pdf_pages"));
        assert!(campus.iter().any(|t| t.name == "lecture_get_slide_timeline"));
        assert!(campus.iter().any(|t| t.name == "lecture_capture_frame"));
        assert!(campus.iter().any(|t| t.name == "workspace_query"));
        assert!(campus.iter().any(|t| t.name == "export_lecture_subtitles"));
        assert!(campus.iter().any(|t| t.name == "download_and_prefs_manage"));
        assert!(!campus.iter().any(|t| t.name == "teaching_select_skill"));
        assert!(!campus.iter().any(|t| t.name == "ta_workbench_query"));
    }

    #[test]
    fn registry_has_no_canvas_write_tools() {
        let campus = build_registry(AgentPack::CampusTeaching);
        let canvas_tool = campus.iter().find(|t| t.name == "canvas_course_query").unwrap();
        let actions = canvas_tool.parameters["properties"]["action"]["enum"]
            .as_array()
            .unwrap();
        assert!(!actions.iter().any(|a| matches!(a.as_str(), Some("submit" | "grade" | "post" | "delete"))));
    }

    #[test]
    fn cloud_sandbox_url_validation() {
        assert!(validate_cloud_sandbox_url("http://remote.example.com:8080").is_err());
        assert!(validate_cloud_sandbox_url("https://user:pass@sandbox.example.com").is_err());
        assert!(validate_cloud_sandbox_url("https://sandbox.example.com/api").is_ok());
        assert!(validate_cloud_sandbox_url("http://127.0.0.1:8787").is_ok());
    }

    #[test]
    fn sandbox_fs_approval_follows_permission_mode() {
        for action in ["list", "read", "status", "ls", "du", "head", "cat"] {
            assert!(!sandbox_fs_requires_approval(PermissionMode::Safe, action));
        }
        for action in ["write", "delete", "export", "save"] {
            assert!(sandbox_fs_requires_approval(PermissionMode::Safe, action));
            assert_eq!(
                sandbox_fs_requires_approval(PermissionMode::Workspace, action),
                matches!(action, "export" | "save")
            );
            assert!(!sandbox_fs_requires_approval(PermissionMode::FullAuto, action));
        }
    }

    #[test]
    fn sanitize_for_trace_redacts_large_and_image_payloads() {
        let big = "字".repeat(25_000);
        let code = format!("print(1)\n{}", "a".repeat(20_100));
        let small_code = "print('hello')";
        let val = json!({
            "dataUrl": "data:image/jpeg;base64,abcdef",
            "image": "tiny-base64",
            "content_base64": "abc123",
            "text": big,
            "code": code,
            "small_code": { "code": small_code },
            "nested": [{ "path": "/workspace/out/a.zip" }]
        });
        let clean = sanitize_for_trace(&val);
        assert!(clean["dataUrl"].as_str().unwrap().contains("已省略"));
        assert!(!clean["dataUrl"].as_str().unwrap().contains("abcdef"));
        assert_eq!(clean["image"].as_str(), Some("[已省略图片/base64内容，共 11 字符]"));
        assert!(clean["content_base64"].as_str().unwrap().contains("已省略"));
        assert_eq!(clean["text"].as_str(), Some("[已省略超长内容，共 25000 字符]"));
        assert!(clean["code"].as_str().unwrap().len() > 20_000);
        assert!(clean["code"].as_str().unwrap().contains("代码过长已截断"));
        assert_eq!(clean["small_code"]["code"].as_str(), Some(small_code));
        assert_eq!(clean["nested"][0]["path"].as_str(), Some("/workspace/out/a.zip"));
    }

    #[test]
    fn clean_final_answer_removes_study_meta_without_truncating_following_text() {
        let raw = "正文第一部分\n<study_meta>{\"questions\":[\"q\"]}</study_meta>\n正文第二部分\n<study_meta>{\"questions\":[\"last\"]}</study_meta>   \n";
        assert_eq!(clean_final_answer(raw), "正文第一部分\n\n正文第二部分");

        let unclosed = "完整回答\n<study_meta>{\"questions\":[\"q1\"";
        assert_eq!(clean_final_answer(unclosed), "完整回答");

        let plain = "普通回答，没有元数据标签。";
        assert_eq!(clean_final_answer(plain), plain);
    }

    #[test]
    fn context_folding_preserves_tool_pairing_and_recent_protection() {
        let big_content = "x".repeat(12_000);
        let original_tool_len = format!("{{\"path\":\"/workspace/out/f7.txt\",\"text\":\"{big_content}\"}}").chars().count();
        let mut msgs = vec![json!({"role": "system", "content": "sys"})];
        for i in 0..8 {
            msgs.push(json!({
                "role": "assistant",
                "content": Value::Null,
                "tool_calls": [{"id": format!("call-{i}"), "type": "function", "function": {"name": "sandbox_fs", "arguments": "{\"action\":\"read\"}"}}]
            }));
            msgs.push(json!({
                "role": "tool",
                "tool_call_id": format!("call-{i}"),
                "content": format!("{{\"path\":\"/workspace/out/f{i}.txt\",\"text\":\"{big_content}\"}}")
            }));
        }
        let before_len = msgs.len();
        let folded = context_budget::fold_historical_tools(&mut msgs, 4);
        assert!(folded > 0);
        assert_eq!(msgs.len(), before_len);
        for (i, pair) in msgs[1..].chunks_exact(2).enumerate() {
            let assistant = &pair[0];
            let tool = &pair[1];
            assert_eq!(assistant["role"].as_str(), Some("assistant"));
            assert_eq!(tool["role"].as_str(), Some("tool"));
            assert_eq!(tool["tool_call_id"].as_str(), Some(format!("call-{i}").as_str()));
            assert_eq!(assistant["tool_calls"][0]["id"].as_str(), tool["tool_call_id"].as_str());
            let content = tool["content"].as_str().unwrap();
            if i < 4 {
                assert!(content.contains("历史工具结果已折叠"), "old tool should fold");
                assert!(content.contains(&format!("/workspace/out/f{i}.txt")));
            } else {
                assert_eq!(content.chars().count(), original_tool_len, "recent protected tool should not fold");
            }
        }

        context_budget::aggressive_context_fold(&mut msgs);
        for pair in msgs[1..].chunks_exact(2) {
            assert_eq!(pair[0]["tool_calls"][0]["id"].as_str(), pair[1]["tool_call_id"].as_str());
        }
        for pair in msgs[1..13].chunks_exact(2) {
            assert!(pair[1]["content"].as_str().unwrap().chars().count() <= 600);
        }
    }

    #[test]
    fn single_tool_result_over_16k_keeps_paths_and_folds_middle() {
        let raw = json!({"path": "/workspace/out/report.zip", "data": "x".repeat(30_000)}).to_string();
        let folded = context_budget::fold_single_tool_result(&raw);
        assert!(folded.chars().count() < 16_000);
        assert!(folded.contains("/workspace/out/report.zip"));
        assert!(folded.contains("结果过长已折叠预览"));
    }

    #[test]
    fn preamble_only_injects_explicit_skill_id_without_keyword_hijack_or_study_meta() {
        for perm in [PermissionMode::Safe, PermissionMode::Workspace, PermissionMode::FullAuto] {
            let none_p = build_agent_preamble(AgentPack::General, perm, &[], &json!({"learningSkill":"none","studyAssist":true,"query":"数据清洗"}));
            assert!(!none_p.contains("当前教学方式"));
            assert!(!none_p.contains("learningBase"));
            assert!(!none_p.contains("回答末尾必须追加 <study_meta>"));
            assert!(!none_p.contains("teaching_select_skill"));
            assert!(!none_p.contains("study_assets_and_schedule"));
            assert!(none_p.contains("permission_mode="));

            let default_p = build_agent_preamble(AgentPack::General, perm, &[], &json!({}));
            assert!(!default_p.contains("当前教学方式"));

            let kw_p = build_agent_preamble(AgentPack::General, perm, &[], &json!({"question":"清洗数据"}));
            assert!(!kw_p.contains("【用户显式选择的学习技能"));

            let explicit_p = build_agent_preamble(AgentPack::General, perm, &[], &json!({"learningSkill":"hint","learningSkillPrompt":"自定义要求"}));
            assert!(explicit_p.contains("启发式提示"));
            assert!(explicit_p.contains("自定义要求"));

            let bogus_p = build_agent_preamble(AgentPack::General, perm, &[], &json!({"learningSkill":"not-a-skill"}));
            assert!(!bogus_p.contains("【用户显式选择的学习技能"));
        }
    }

    #[test]
    fn context_usage_parts_have_required_keys_and_sum_to_total() {
        let m = context_budget::measure_context(
            &[json!({"role":"system","content":"系统提示词"}), json!({"role":"user","content":"你好世界"})],
            &[json!({"type":"function","function":{"name":"t","parameters":{"type":"object"}}})],
        );
        for real in [None, Some(12345)] {
            let ev = context_budget::context_usage_event(128_000, &m, real, true);
            assert_eq!(ev["type"].as_str(), Some("context_usage"));
            assert_eq!(ev["windowTokens"].as_u64(), Some(128_000));
            assert_eq!(ev["compressed"].as_bool(), Some(true));
            let obj = ev["parts"].as_object().unwrap();
            let expected: std::collections::BTreeSet<&str> = context_budget::CONTEXT_PART_KEYS.into_iter().collect();
            let actual: std::collections::BTreeSet<&str> = obj.keys().map(String::as_str).collect();
            assert_eq!(actual, expected);
            let sum: u64 = obj.values().map(|v| v.as_u64().unwrap()).sum();
            assert_eq!(Some(sum), ev["usedTokens"].as_u64());
            assert_eq!(ev["estimated"].as_bool(), Some(real.is_none()));
        }
    }

    #[test]
    fn plan_steps_normalize_status_values() {
        let steps = context_budget::normalize_plan_steps(&json!([
            {"id":"a","title":"一","status":"已完成"},
            {"id":"b","title":"二","status":"in-progress"},
            {"id":"c","title":"三","status":"weird"}
        ]));
        assert_eq!(steps[0]["status"].as_str(), Some("done"));
        assert_eq!(steps[1]["status"].as_str(), Some("in_progress"));
        assert_eq!(steps[2]["status"].as_str(), Some("pending"));
    }

    #[test]
    fn file_delivery_tracking_exports_only_successful_items() {
        let mut unexported = Vec::new();
        let mut exported = Vec::new();
        update_file_delivery_tracking(
            "sandbox_run",
            &json!({}),
            &json!({"ok": true, "artifacts": [{"path":"/workspace/out/a.zip"}, {"path":"/workspace/work/tmp.txt"}]}),
            &mut unexported,
            &mut exported,
        );
        assert_eq!(unexported, vec!["/workspace/out/a.zip".to_string()]);
        update_file_delivery_tracking(
            "sandbox_fs",
            &json!({"action":"export","paths":["/workspace/out/a.zip","/workspace/out/b.zip"]}),
            &json!({"ok": true, "savedPath": "/storage/emulated/0/Download/a.zip"}),
            &mut unexported,
            &mut exported,
        );
        assert!(unexported.is_empty());
        assert_eq!(exported, vec!["/storage/emulated/0/Download/a.zip".to_string()]);
    }

    #[test]
    fn format_sandbox_fs_target_handles_paths_array_and_single_path() {
        assert_eq!(
            format_sandbox_fs_target(&json!({"path": "/workspace/out/report.pdf"})),
            "/workspace/out/report.pdf"
        );
        assert_eq!(
            format_sandbox_fs_target(&json!({"paths": ["/workspace/out/only.zip"]})),
            "/workspace/out/only.zip"
        );
        assert_eq!(
            format_sandbox_fs_target(&json!({"paths": ["/workspace/out/a.zip", "/workspace/out/b.zip", "/workspace/out/c.zip", "/workspace/out/d.zip"]})),
            "共 4 个文件（a.zip、b.zip、c.zip 等）"
        );
        assert_eq!(format_sandbox_fs_target(&json!({})), "/workspace/");
    }
}

fn format_sandbox_fs_target(parsed_args: &Value) -> String {
    if let Some(arr) = parsed_args["paths"].as_array() {
        let items: Vec<&str> = arr
            .iter()
            .filter_map(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if items.len() == 1 {
            return items[0].to_string();
        }
        if items.len() > 1 {
            let names: Vec<&str> = items
                .iter()
                .take(3)
                .map(|p| p.rsplit('/').next().unwrap_or(*p))
                .collect();
            let suffix = if items.len() > 3 { " 等" } else { "" };
            return format!("共 {} 个文件（{}{}）", items.len(), names.join("、"), suffix);
        }
    }
    parsed_args["path"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("/workspace/")
        .to_string()
}
