<div align="center">
  <img src="demo/public/app-icon.svg" width="92" alt="砚思（原 Canvas 随行）图标" />
  <h1>砚思 YanSi（原 Canvas 随行）</h1>
  <p>课程随身，待办有序</p>
  <p>面向上海交通大学本部的 Android 手机／平板学习空间与 AI 伴学助手</p>
  <p><strong>1.0.10 最新版 · Android 10+ · ARM64 &amp; x86_64 · MIT</strong></p>
</div>

**砚思 YanSi**（原名 **Canvas 随行**）将作业截止日期、课程资料、PPT/PDF 课件伴学精讲、课堂录播与 AI 智能体问答放在同一个学习空间。项目基于 [SJTU-Canvas-Helper](https://github.com/Okabe-Rintarou-0/SJTU-Canvas-Helper) 3.0.13 移植，采用 Tauri 2、React、Rust 与 Kotlin 构建。非学校官方客户端，仅支持交大本部 `oc.sjtu.edu.cn`。

本仓库由 [Runhz](https://github.com/Runhz) 独立维护，是面向 **Android 手机与平板** 的移植 fork，与上游作者无隶属关系。Windows／桌面版请前往[原项目](https://github.com/Okabe-Rintarou-0/SJTU-Canvas-Helper)；安卓端问题与建议请在[本仓库 Issue](https://github.com/Runhz/SJTU-Canvas-Helper-Android/issues)反馈。`android` 分支独立演进，完整保留上游版权、MIT 许可与历史记录。

## 下载与升级

- **最新版本**：[**1.0.10（GitHub Latest）**](https://github.com/Runhz/SJTU-Canvas-Helper-Android/releases/tag/android-v1.0.10)
- **安装包**：`YanSi-Mobile-1.0.10.apk`（含 `arm64-v8a` 与 `x86_64`，附 `SHA256SUMS.txt`）
- **系统要求**：Android 10（API 29）及以上
- **升级与并存说明**：
  - **1.0.x 用户可直接覆盖安装**：包名 `com.canvas.sjtu.mobile.independent`，与 1.0.8 / 1.0.9 使用同一发布签名证书（SHA-256 `0a732270d3afd9d2477d56f4a55271414188b3cdccb4a97bbcd1ed5d98066101`），覆盖升级后本机账号、下载资料、对话记录、笔记与课件精讲缓存完整保留。
  - **与旧版 0.8.x 独立并存**：旧版「Canvas 随行」包名为 `com.canvas.sjtu.mobile`，两者互不覆盖。
  - 历史版本（包括 [0.8.13](https://github.com/Runhz/SJTU-Canvas-Helper-Android/releases/tag/android-v0.8.13) 与 [0.5.4](https://github.com/Runhz/SJTU-Canvas-Helper-Android/releases/tag/android-v0.5.4)）仍可在 [Releases](https://github.com/Runhz/SJTU-Canvas-Helper-Android/releases) 查看。

## 界面预览

以下为较早版本（0.8.13）浏览器演示截图（示例数据，不代表真实 Canvas 内容）；**1.0.10** 在此基础上升级了暖纸墨色视觉体系、3D 水墨鹤步进度场景与全新 **PPT/PDF 课件伴学精讲工作台**。

| 手机 · 学习总览 | 平板 · 学习总览 |
| --- | --- |
| ![手机学习总览](docs/screenshots/phone-dashboard-0.8.13.png) | ![平板学习总览](docs/screenshots/tablet-dashboard-0.8.13.png) |

| 平板 · 课堂录播 | 平板 · 文件与 AI |
| --- | --- |
| ![平板课堂录播](docs/screenshots/tablet-classroom-0.8.13.png) | ![平板文件与 AI 两栏](docs/screenshots/tablet-files-ai-0.8.13.png) |

## 核心功能

### 课件伴学精讲（1.0.10 新增）

- **默认 0 Token 纯预览**：打开任意 PDF / PPTX / DOCX / Markdown / TXT 课件仍保持原样预览，不自动触发 AI 请求；工具栏点击 **「砚思精讲」**（已有缓存时显示 `继续精讲 · X/Y`）才进入伴学工作台，且自动卸载底层原生预览视图避免遮挡。
- **三段式省 Token 后台生成**：本地分页提取（0 Token）→ 手动点击 **「生成章节大纲」**（轻量目录清单，带 JSON 容错）→ 手动挑选具体章节 **「精讲本章」**（后台流式生成，完成后全局弹窗提醒，可随时停止），所有结果按文件版本永久缓存在本机。
- **4 种精讲风格与学习进度**：内置 `通俗直觉 / 发明家推导 / 考前速通 / 严谨公式` 四种风格，支持随时切换重讲与 `未开始 / 学习中 / 已完成 / 需复习` 进度标记。
- **双向联动阅读与框选追问**：
  - 精讲正文中的 `[P#]`、`[第 N 页]` 自动渲染为可点击页码胶囊，点击后左侧课件立即定位并闪烁高亮。
  - **PDF 原生逐页渲染**（内存 LRU 缓存 8 页并静默预加载下一页），支持缩放与直接拖动框选公式／图表，松手弹出 **「问砚思」／「标注」**（复用 `ImageCropper`）。
  - **PPTX 与文档**提供统一的 16:10 暖纸幻灯片卡片，支持一键发起本页支线追问或返回原版画面截屏。
  - **平板横屏左右分屏**（零重绘三点拖条调整比例）；**手机窄屏上下堆叠**并支持一键折叠课件。
- **直接复用真实「砚思」支线追问**：右侧双 Tab（`同步精讲` / `砚思追问`）直接内嵌真实的 `<AiChat embedded />`，自动注入当前页原文、章节摘要／精讲摘录与框选截图；支线以标准会话保存在历史记录中（标记为 `课件支线`），支持一键转到砚思主界面继续，并打通任务中心实时查看与停止。
- **一键沉淀知识**：精讲底部支持 **「存为本页笔记」**（直写 `StudyNotes`）与 **「记入错题/易错点」**（内联表单预填要点，直写课程错题本）。

### 砚思 AI 智能体与多轮伴学

- **流式对话与公式排版**：支持 Markdown、GFM 表格、LaTeX 三线表预览、KaTeX 公式、代码复制与交互图解（HTML/SVG）。
- **目标计划与思考分离**：独立的 `AgentPlanCard` 将目标与步骤进度展示在折叠思考面板外，思考文本默认折叠、可按需展开。
- **上下文自动压缩与前情摘要**：长对话自动压缩早期历史并保留关键结论；对话、草稿、模型选择与来源上下文按账号隔离保存。
- **14 种学习 Skill 与工具扩展**：包含解释当前、发明家推导、总结本堂、理解检查、交互图解与自由提问等 Skill；支持本机／云端 Python 沙箱数值核验、自定义 MCP 工具与跨课程资料检索。

### 总览与精准作业提醒

- **双 3D 进度场景**：支持「水墨鹤步」与「玻璃水池」切换，总览页回到前台稳定保留 3D 画面，切页与分屏往返不再丢失场景。
- **作业截止管理**：截止时间排序、提交状态、要求与附件预览下载、筛选与搜索、忽略与撤销、ICS 日历快照导出。
- **自定义截止时间核销**：针对平台年份填写有误或存在待核对覆盖的作业，本机修改自定义截止时间后立即解除「截止日期待核对」，重同步与后台提醒 Worker 均保留本机覆盖。

### 课堂录播、笔记错题与平板体验

- **平板横屏体验优化**：左侧悬浮圆角导航栏在软键盘弹起时稳固贴边，不再跳动遮挡输入框；分屏中间三点拖条改为 `requestAnimationFrame` 直接驱动 CSS 变量，拖动顺滑；修复气泡菜单与抽屉双击收起时的闪烁跳动；优化已发送消息的行内编辑卡片与思考态三球动效。
- **课堂录播与笔记**：圆角内嵌／全屏播放器、倍速与长按加速、字幕跟随、课件切片联动、截图提问、时间轴笔记、全局检索与课程错题本。

## 隐私与使用边界

- 登录凭据、Token 与模型 Key 加密保存在本机，不上传至本仓库作者的任何服务器；调用 AI 时，仅将你当前选中的文本或截图发送给你自行配置的模型服务。
- 详见 [隐私说明](PRIVACY.md) 与 [安全说明](SECURITY.md)。请勿在 Issue 中粘贴 Token、Cookie、API Key 或私人课程内容。
- 本客户端不包含成绩、讨论、人员名单、助教操作等平台功能；所有外部网络请求仅访问你授权的学校服务与自配模型接口。

## 本地预览与开发

需要 Node.js 22+（推荐 24）：

```sh
npm ci --prefix demo
npm --prefix demo run dev
```

常用检查命令：

```sh
npm --prefix demo test
npm --prefix demo run build
npm --prefix demo run test:encoding
node tools/check-public-source.mjs
```

| 目录 | 职责 |
| --- | --- |
| `demo/src` | Android / 浏览器响应式界面、课件伴学精讲（`DeckStudyStudio`）、AI 对话内核与前端测试 |
| `src-tauri/src` | Rust 原生层：交大本部接口、文件解析、AI 流式传输与智能体工具 |
| `src-tauri/gen/android` | Kotlin 原生层：登录、系统下载与文件、播放器、后台提醒 Worker |
| `tools/ai-core-tests` | Rust AI 核心测试（上下文、解析器与流式传输） |
| `docs/upstream` | 上游桌面版说明与历史文档 |

Android 构建详见 [构建指南](docs/BUILDING.md)，参与贡献请见 [贡献指南](CONTRIBUTING.md)。

## 许可与致谢

感谢上游 [SJTU-Canvas-Helper](https://github.com/Okabe-Rintarou-0/SJTU-Canvas-Helper) 作者与全体贡献者。原始版权与 MIT 许可完整保留于 [LICENSE](LICENSE)，基线与第三方许可说明见 [UPSTREAM.md](UPSTREAM.md) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。课件伴学精讲的工作流思路借鉴自开源项目 [ForkLearn](https://github.com/Ytha2005/ForkLearn)。
