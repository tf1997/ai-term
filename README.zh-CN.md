<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-hero-zh-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-hero-zh-light.svg">
      <img src="docs/assets/readme-hero-zh-dark.svg" width="1200" alt="AI Term — 面向真实服务器操作的现代 AI SSH 桌面工作台">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/tf1997/ai-term/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/tf1997/ai-term?display_name=tag&style=flat-square&label=release&labelColor=0d1015&color=10b981"></a>
  <a href="https://github.com/tf1997/ai-term/actions/workflows/release.yml"><img alt="构建状态" src="https://img.shields.io/github/actions/workflow/status/tf1997/ai-term/release.yml?style=flat-square&label=build&labelColor=0d1015&color=334844"></a>
  <a href="https://github.com/tf1997/ai-term/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/tf1997/ai-term?style=flat-square&label=stars&labelColor=0d1015&color=333c4d"></a>
  <img alt="支持平台" src="https://img.shields.io/badge/platforms-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-475060?style=flat-square&labelColor=0d1015">
  <img alt="技术栈" src="https://img.shields.io/badge/stack-Rust%20%C2%B7%20Tauri%20%C2%B7%20Vue%203.5%20%C2%B7%20xterm.js-334844?style=flat-square&labelColor=0d1015">
  <a href="LICENSE"><img alt="Apache 2.0 许可证" src="https://img.shields.io/badge/license-Apache--2.0-475060?style=flat-square&labelColor=0d1015"></a>
</p>

<p align="center">
  <a href="README.md">English</a>
  &nbsp;|&nbsp;
  <b>简体中文</b>
</p>

<p align="center">
  <a href="#安装发行版"><b>下载安装</b></a>
  &nbsp;&middot;&nbsp;
  <a href="#产品导览">产品导览</a>
  &nbsp;&middot;&nbsp;
  <a href="#核心能力">核心能力</a>
  &nbsp;&middot;&nbsp;
  <a href="#双主题一致性">双主题</a>
  &nbsp;&middot;&nbsp;
  <a href="#安全模型">安全模型</a>
  &nbsp;&middot;&nbsp;
  <a href="#核心工作流">核心工作流</a>
  &nbsp;&middot;&nbsp;
  <a href="#系统架构">系统架构</a>
  &nbsp;&middot;&nbsp;
  <a href="#从源码构建">源码构建</a>
</p>

<br>

**AI Term** 始终将真实的实时终端置于服务器运维的核心。连接管理、WebGL2 多标签 SSH 会话、可控 AI Agent 协作、操作录制脚本与并排 SFTP 全部收拢在一个冷静克制、高信息密度的原生桌面工作台内——绝不把终端变成套壳聊天框。

对话与 Agent 模式严格基于你显式选择的上下文工作：分析日志报错、以精确 `+N / -N` 前后 Diff 检查并修改远程配置文件、起草可审阅命令，并将实际排障操作一键沉淀为可复用脚本。完整命令文本、目标主机与风险等级全程可见，所有变更执行始终处于操作员的明确掌控之下。

> [!IMPORTANT]
> AI Term 仍处于积极迭代阶段。在生产环境执行前，请先在测试或预发环境充分验证 SSH、SFTP 及 AI 辅助变更。

<br>

## 产品导览

<p align="center">
  <img src="docs/assets/ai-term-tour.webp" width="1200" alt="AI Term 真实桌面界面动态演示，依次展示暗黑模式 SSH 与 AI Agent、操作录制脚本工作台、并排 SFTP 文件传输以及纯白浅色主题">
</p>

<table width="100%">
  <thead>
    <tr>
      <th width="25%" align="left">01 &middot; 实时 SSH 与 AI Agent</th>
      <th width="25%" align="left">02 &middot; 脚本录制工作台</th>
      <th width="25%" align="left">03 &middot; 并排 SFTP 传输</th>
      <th width="25%" align="left">04 &middot; 浅色主题完全一致</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td valign="top">在 xterm.js 5.5 WebGL2 终端实时排障，右侧同步展示折叠的 Agent 步骤日志、精确远程文件 Diff 与可审阅命令卡片。</td>
      <td valign="top">录制终端命令与输出并生成语法高亮运维脚本，执行前自动标注待补占位符与高危命令提醒，支持一键运行。</td>
      <td valign="top">本地与远程目录双栏对照，自动感知当前活跃 SSH 会话的目标服务器与工作目录，零切换完成传输与编辑。</td>
      <td valign="top"><strong>Pure Airy White（浅色）</strong> 与 <strong>Layered Obsidian Slate（暗黑）</strong> 共享 100% 相同的布局几何、间距与字体体系。</td>
    </tr>
  </tbody>
</table>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## 核心能力

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-pillars-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-pillars-zh-light.svg">
    <img src="docs/assets/readme-pillars-zh-dark.svg" width="1200" alt="AI Term 六大核心能力：WebGL2 终端与堡垒机 SSH、可控 AI 对话与 Agent、AST 命令风控与权限分级、远程文件精确前后 Diff、操作录制 + AI 脚本工作台、并排 SFTP 与远程编辑">
  </picture>
</p>

## 双主题一致性

<p align="center">
  <img src="docs/assets/ai-term-overview.png" width="1200" alt="AI Term 深邃黑曜石暗色主题与纯净通透浅色主题双主题对比展示">
</p>

直接截取自当前 Vue 3.5 桌面客户端的 **Layered Obsidian Slate（深邃黑曜石暗色）** 与 **Pure Airy White（纯净通透浅色）**。两套主题由统一的三层 CSS Token 架构驱动，无任何按主题重复的布局覆写，全部采用自定义桌面弹窗与下拉控件、冷静灰蓝主操作按钮、克制的翡翠绿微点缀，并针对 macOS、Windows 与 Linux 做了原生字体排印调优。

| 主题 | 层级表面色板 | 主操作色 | 品牌微点缀 |
| --- | --- | --- | --- |
| **Layered Obsidian Slate**（暗黑） | `#0a0c10` 画布 &rarr; `#0d1015` 外框 &rarr; `#131720` 面板 &rarr; `#1c222d` 浮层 | 冷静灰蓝 `#333c4d` | 翡翠绿 `#10b981` / `#34d399` |
| **Pure Airy White**（浅色） | `#ffffff` 纯白画布与面板 &middot; `#f8f9fb` 轻雾外框 &middot; `#f1f3f6` 轨道 | 冷静灰蓝 `#475060` | 翡翠绿 `#10b981` / `#0f8a5f` |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## 安全模型

AI Term 严格区分 **操作效率** 与 **静默风险**。默认 Agent 会话保留 AST 命令风控与逐项操作审批；当你需要在特定排障或修复任务中免除中途确认打断时，可在阅读风险提示后为单次新建任务显式开启 **完全权限**，同时后端核心硬护栏依然全程强制生效。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-safety-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-safety-zh-light.svg">
    <img src="docs/assets/readme-safety-zh-dark.svg" width="1200" alt="AI Term 双模式执行安全管道：对比默认权限审批模式与单任务完全权限模式，以及 Rust 后端五项常驻安全护栏">
  </picture>
</p>

| 权限模式 | 命令与工具策略 | 作用域 | Rust 后端常驻硬护栏 |
| --- | --- | --- | --- |
| **默认权限** *（默认）* | 基于 `tree-sitter-bash` 的复合命令 AST 风险识别；支持单次批准或保存前缀 **始终允许** 规则（可在 **设置 &gt; Agent** 管理），敏感与高危命令始终要求显式确认。 | 所有会话的默认安全基线 | 后端目标主机/会话绑定、自动过期授权租约、传输通道校验、远程文件版本冲突检查、完整命令与目标展示、可追溯执行记录。 |
| **完全权限** *（按需开启）* | 显式确认风险提示后，该任务可直接执行终端命令、远程文件工具与独立 SSH 子任务，不再中途弹出策略审批。 | 严格限定于 **下一次单个新建 Agent 任务** | 与默认模式共享全部底层硬护栏——绝不静默终止运行中的命令，也不隐藏真实操作文本、目标主机与变更 Diff。 |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## 核心工作流

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <h3>SSH 与堡垒机连接</h3>
      <ul>
        <li><strong>WebGL2 多标签终端</strong>：基于 <code>xterm.js 5.5</code> 与 <code>OSC 133</code> Shell 集成，自动过滤内部探测输出，保留干净可选中的原始终端流。</li>
        <li><strong>统一堡垒机连接模型</strong>：支持直连主机、跳板堡垒机、网关域名与交互式跳转菜单，网关层与目标层凭据独立配置（密码或 SSH 密钥）。</li>
        <li><strong>流畅的标签编排</strong>：支持搜索已打开终端、滚轮/箭头横向滚动拥挤标签栏、拖拽排序（完整保留运行中的 Agent 与同步输入状态），以及退出会话内 <code>Ctrl+R</code> 原地重连。</li>
        <li><strong>多标签同步输入</strong>：自由勾选广播目标并支持一键停止，未就绪的暂停目标保持清晰状态标注。</li>
        <li><strong>常用快捷命令栏</strong>与按连接隔离的本地命令历史持久化。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>AI 助手与可控 Agent 模式</h3>
      <ul>
        <li><strong>灵活接入模型服务</strong>：支持 OpenAI 兼容接口、自定义 HTTP 服务及本地 Ollama 类接口，每个配置均可独立设定超时时间。</li>
        <li><strong>统一模型与推理强度选择器</strong>：在对话与 Agent 输入栏统一选型，支持按会话保存推理强度（<code>low</code>、<code>medium</code>、<code>high</code>、<code>xhigh</code>、<em>跟随配置</em> 或 <em>服务默认</em>）。</li>
        <li><strong>按需显式附加上下文</strong>：仅将你手动选中的终端文本、近期输出快照、命令历史与单主机知识库发送给模型。</li>
        <li><strong>透明可控的 Agent 执行</strong>：折叠展示思考与工作步骤、常驻阶段耗时指示、检查点、后台绑定会话（接管期间显示显式护盾提示）及长对话自动压缩。</li>
        <li><strong>远程文件精确 Diff</strong>（<code>+N / -N</code>）与任务级文件变更汇总，支持停止等待长耗时命令或中断后带上下文继续。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>操作录制 + AI 脚本工作台</h3>
      <ul>
        <li><strong>真实会话操作录制</strong>：从当前活跃终端直接录制命令与输出窗口。</li>
        <li><strong>多种脚本创建方式</strong>：可从录制记录、空白草稿、Agent 任务记录（<em>整理为脚本</em>）或本地脚本库中的现有脚本快速生成。</li>
        <li><strong>专属脚本精修环境</strong>：支持 Bash、PowerShell、CMD 与 Shell 语法高亮、未保存状态追踪、重命名、复制、运行与删除，并附带绑定到当前脚本的独立 AI 修改对话线程。</li>
        <li><strong>执行前风控检查</strong>：自动标注 TODO、未替换占位符以及高危命令警告（如 <code>sudo</code> 与破坏性模式）。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>并排 SFTP 与远程文件编辑</h3>
      <ul>
        <li><strong>双栏本地/远程目录树</strong>：自动跟随当前活跃 SSH 终端切换目标主机与工作目录。</li>
        <li><strong>远程文本在线编辑</strong>：直接在工作台内查看与保存远程服务器配置文件，无需来回下载上传。</li>
        <li><strong>完整传输遥测控制</strong>：支持文件与目录的上传下载，实时显示体积、速率、进度条、预计剩余时间（ETA）、目标路径与任务取消。</li>
        <li><strong>堡垒机高适应路由</strong>：支持原生 SFTP、网关路由 SFTP，以及针对受限堡垒机环境的终端降级文件传输。</li>
        <li><strong>按需诊断透明</strong>：内部终端探测默认隐藏；排查协议问题时可在设置中开启 <a href="docs/terminal-debug-mode.md">调试模式</a> 查看原始输出。</li>
      </ul>
    </td>
  </tr>
</table>

<details>
<summary><b>常用快捷键与桌面交互细节</b></summary>

<br>

| 快捷键 / 交互 | 行为说明 |
| --- | --- |
| `Ctrl+R` *（在已退出或连接失败的终端内）* | 在当前标签页原地重新发起 SSH 重连（正常连接中的 Shell 保持原生历史搜索行为）。 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 按顺序快速切换已打开的终端标签页。 |
| 水平拖拽标签页 | 自由调整标签顺序，同时无损保留活跃 Agent、终端状态与同步输入勾选（按 `Esc` 取消拖拽）。 |
| 中键点击标签 / 右键菜单 | 关闭当前标签、关闭其他标签或关闭右侧标签（始终保留至少一个终端标签）。 |
| 左侧导航栏主题切换按钮 | 一键在 **Layered Obsidian Slate** 与 **Pure Airy White** 间切换，本地持久化记忆。 |

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## 系统架构

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-arch-zh-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-arch-zh-light.svg">
    <img src="docs/assets/readme-arch-zh-dark.svg" width="1200" alt="AI Term 系统架构蓝图：连接 Vue 3.5 严格 DDD 前端工作区、Tauri v1 Rust 原生核心引擎与本地隐私边界">
  </picture>
</p>

- **前端（`frontend/src/`）**：采用 Vue 3.5、TypeScript、Vite 5 与 xterm.js 5.5，按严格 DDD 划分为六个限界业务域（`terminal`、`connections`、`ai`、`transfer`、`scripts`、`settings`），仅通过 `index.ts`、`types.ts`、`views.ts` 暴露公共接口，并搭配 `shared/` 基础原语与规范的三层 CSS Token 架构。
- **后端（`src-tauri/`）**：采用 Rust + Tauri v1，负责 PTY / SSH / 堡垒机会话编排（`portable-pty`、`ssh2`、OpenSSH）、原生与网关 SFTP 传输、`tree-sitter-bash` AST 命令风险策略与租约、AI HTTP/SSE 流式通信，以及本地 SQLite 与系统凭据托管。

<details>
<summary><b>本地校验与测试套件（前端 + Rust 后端）</b></summary>

```bash
# 前端构建、UI 设计规范契约校验与 DDD 架构边界测试
npm --prefix frontend run test:ui
npm --prefix frontend run test:architecture
npm --prefix frontend run build

# 各业务域单元测试
npm --prefix frontend run test:ai
npm --prefix frontend run test:transfer
npm --prefix frontend run test:scripts
npm --prefix frontend run test:settings
npm --prefix frontend run test:terminal-debug

# Rust 代码格式、编译检查与后端测试
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

</details>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

## 安装发行版

前往 [GitHub Releases](https://github.com/tf1997/ai-term/releases/latest) 下载对应平台的预编译安装包 *（当前最新版本：**`v0.5.2`**）*：

| 平台 | 架构 / 形态 | 发行包文件名 |
| --- | --- | --- |
| **macOS** | Universal（Apple Silicon + Intel 通用） | `ai-term-v0.5.2-macos-universal.dmg` |
| **Windows** | x64 安装版 / 绿色便携版 | `ai-term-v0.5.2-windows-x64-installer.msi` &middot; `ai-term-v0.5.2-windows-x64-portable.zip` |
| **Ubuntu / Debian** | amd64 | `ai-term-v0.5.2-ubuntu-amd64.deb` |
| **Alpine / musl Linux** | x64 | `ai-term-v0.5.2-linux-x64-musl.tar.gz` |

> [!NOTE]
> Linux musl 版本仍需动态链接 Tauri 依赖的 GTK 与 WebKitGTK 运行时库（例如在 Alpine 上需安装 `gtk+3.0`、`webkit2gtk`、`librsvg` 与 `libayatana-appindicator`）。

## 从源码构建

### 环境要求

- **Node.js** `20+`
- **Rust** `stable`（`>= 1.90`）
- 对应操作系统的 **Tauri v1** 系统依赖
- `PATH` 中可用的 **OpenSSH** 客户端工具：`ssh` 与 `sftp`

### 编译并运行桌面客户端

```bash
git clone https://github.com/tf1997/ai-term.git
cd ai-term/frontend
npm install
npm run test:ui
npm run build

cd ../src-tauri
cargo run
```

> [!TIP]
> Tauri 桌面端会直接加载 `frontend/dist`，运行 `cargo run` 前请先构建前端。如果需要在浏览器中快速迭代 UI 同时连接 **真实 Rust 后端**（真实 SQLite、PTY、SSH 与 SFTP，经由 Dev Bridge）：
>
> ```bash
> npm --prefix frontend run dev:bridge
> ```
>
> 如果只需无后端的纯前端界面预览：
>
> ```bash
> npm --prefix frontend run dev
> ```

## 隐私与数据边界

| 边界维度 | AI Term 的处理方式 |
| --- | --- |
| **本地优先持久化** | 连接配置、命令历史、AI 对话、主机知识与脚本全部保存在本地 SQLite——无任何云端同步或遥测上报。 |
| **设备端凭据托管** | SSH 密码与 AI API Key 始终留在你的设备上：**macOS** 使用系统钥匙串（Keychain），**Windows** 使用凭据管理器（Credential Manager），**Linux** 保存在本地 `ai-term.sqlite3` 中，不依赖 `secret-tool` 或桌面密钥环。 |
| **AI 接口与上下文范围** | 支持填写 API 根地址（如 `https://provider.example/v1`）或完整 Chat Completions 地址；仅将用户显式选择并附加的上下文发送至所配置的模型服务。发送敏感服务器输出前，请先确认对应模型服务商的隐私与留存策略。 |
| **流式超时与中断恢复** | 每条 AI 配置默认超时为 `0` 秒（应用层不限超时）。设为正整数后，流式请求限制首包与后续分片的空闲等待时长，非流式请求按总耗时计时。手动停止或流式中断时，已接收内容会连同报错信息作为未完成回复保留，且自动禁用可执行命令按钮。 |

## 版本状态与参与贡献

- **当前版本**：`v0.5.2` — 推送版本标签会自动触发 `.github/workflows/release.yml` 构建全平台安装包并按提交归类变更日志（可在 `.github/release-notes/<tag>.md` 编写面向用户的重点说明）。发版时请保持 `src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 与 `AboutDialog.vue` 版本号一致。
- **参与贡献**：欢迎提交 Issue 与聚焦的 Pull Request。反馈终端或文件传输问题时，请附上操作系统、连接模式、OpenSSH 版本以及脱敏后的复现步骤。架构边界、UI 设计 Token 与校验流程请参阅 [AGENTS.md](AGENTS.md)。
- **开源协议**：基于 [Apache License 2.0](LICENSE) 开源。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-divider-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-divider-light.svg">
    <img src="docs/assets/readme-divider-dark.svg" width="1200" alt="">
  </picture>
</p>

<p align="center">
  <sub>如果 <b>AI Term</b> 契合你的日常服务器运维工作流，欢迎点一颗 Star，并告诉我们下一个希望重点打磨的 SSH、堡垒机或 SFTP 场景。</sub>
</p>
