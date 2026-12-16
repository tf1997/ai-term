# AI Agent 模式开发文档

> 当前实现状态（2026-08-31）：阶段 1、阶段 1.5 和阶段 2 已完成；敏感路径安全门、风险确认弹窗、命令/输出放大查看、横向滚动和设置侧栏响应式布局已落地。阶段 3 文件工具仍未开始，真实模型网关与远端终端验收仍待执行。

## 1. 背景

AI Term 当前的 AI 助手是单轮问答式的:模型基于终端快照、命令历史和会话上下文生成回答,可执行命令以代码块形式呈现,由用户逐条点击执行(`extractPrimaryShellCommand` / `executeGeneratedCommand`,`frontend/src/components/AiPanel.vue`)。模型无法感知命令的执行结果,多步排障任务需要用户在"执行 → 复制输出 → 追问"之间手工搬运。

Agent 模式的目标是打通这个闭环:模型通过 tool call 提出命令,应用在用户审批后于当前终端执行,把输出与退出码自动喂回模型,模型据此决定下一步,循环直到任务完成。用户在普通对话与 Agent 之间显式选择模式。

已具备的基础(本设计直接复用,不重复建设):

- **命令边界与退出码**:shell integration 语义标记状态机(`ShellIntegrationTracker`,`frontend/src/lib/shellIntegration.ts`)提供 `onCommandStart` / `onCommandFinished`(含退出码)、cwd 与输入锚点 marker。见 `docs/shell-integration-development.md`。
- **程序化执行入口**:`TerminalPane.executeCommand` 带就绪检查(`commandExecutionReadiness`),AppShell 已有多目标重试分发(`executeCommandOnTerminalIds`)。
- **风险引擎**:`analyzeScriptRisks`(`frontend/src/lib/scriptRisk.ts`)与 AI 风险解释流程;敏感命令检测 `isSensitiveCommand`(`frontend/src/lib/commandPrivacy.ts`)。
- **模型调用基础设施**:OpenAI 兼容流式请求、SSE 解析、取消令牌(`AiCancelToken`)、错误归一化、HTML 响应拒绝(`src-tauri/src/domain/ai/chat.rs`);Tauri 事件通道与任务注册(`chat_with_ai_provider_stream`,`src-tauri/src/app/commands.rs`)。
- **会话持久化与压缩**:`ai_conversation_messages` 存储、`compress_conversation_context` 压缩、`ensure_column` 迁移套路(`src-tauri/src/domain/storage/sqlite.rs`)。

## 2. 目标

### 2.1 行为目标

- AI 面板 composer 提供模式选择(普通对话 / Agent),模式为会话级属性并持久化;同一会话内两种模式的消息共享历史。
- Agent 模式下,模型循环提出 `run_command`,每步以步骤卡片呈现命令、理由、风险标记,经用户执行/跳过后把输出与退出码回传模型。模型完成任务时总结；需要用户补充必要信息、选择方案或确认任务范围时调用 `ask_user` 暂停。没有固定命令步数上限，用户仍可随时停止。

### 本次完全权限（可选）

Agent composer 提供可选的「完全权限」档位。用户勾选并确认风险后，仅对本次新建 Agent 任务生效：终端命令、文件读写和独立 SSH 任务跳过 AI Term 的风险分析与逐条审批，由一次性后端授权票据绑定当前终端会话和连接路由；任务结束、停止、用户输入、重连、路由变化或授权过期后立即失效。命令造成的 shell 上下文变化（如工作目录变化）不会自动撤销本任务授权。授权票据不进入检查点、历史消息或模型上下文，恢复任务与失败重试不会继承它。

该档位仅建议用于可丢弃的测试服务器。文件读取/写入与独立 SSH 工具不再等待人工审批，但各自的路径、版本、目标、凭据范围、结果核对和一次性引用校验仍保留；终端传输格式、目标绑定和控制字符等基础派发校验仍保留。
- 默认档位下,通过只读判定的命令可自动执行(见 6.4):来源为内置只读命令集(设置开关,默认开)与用户在审批卡片上逐条「总是允许」累积的允许列表;风险与敏感命令始终人工审批。用户也可为一次新建 Agent 任务选择「完全权限」,经风险警告确认后跳过终端命令、文件读写和独立 SSH 任务的逐条审批;该授权由后端一次性票据绑定当前目标,任务结束或目标变化即失效。
- 命令始终在任务启动时的当前终端可见地执行(不开隐藏 shell),与产品"执行可审查、用户可控"原则一致。
- 停止按钮随时可中断:中断模型请求(复用取消令牌)且不再派发后续命令;已发出的命令不强行终止,任务收尾后释放终端接管。
- 普通对话模式行为与现状完全一致。

### 2.2 兼容目标

- 现有 `chat_with_ai_provider_stream` 请求路径、消息渲染、命令点击执行零改动;Agent 为并行新增路径。
- 旧版本数据可打开:agent 消息的最终总结写入现有 `text` 字段,结构化步骤放新增列,旧版本降级为纯文本显示。
- 不支持 function calling 的网关:报错信息明确指向"该模型/网关不支持工具调用",指引切回普通对话;不做静默降级。
- 未收到 shell integration 标记的终端(阶段 1):Agent 模式不可用并说明原因;阶段 2 提供哨兵兜底。

## 3. 非目标(本期)

- 多终端并行执行的 agent 任务(仅作用于当前活动终端)。
- 脱离可查看终端的隐藏 shell 执行。切换会话时，Agent 仍在原终端继续执行，见 §6.6。
- 除 `run_command` 和 `ask_user` 之外的工具(SFTP 读写、脚本生成联动等,阶段 3)。
- SSH 远端 shell integration 自动注入(沿用 shell integration 文档的阶段 3 策略)。
- 交互式全屏程序(vim / top)的自动驾驶:检测到疑似交互等待即交还用户。
- 文本协议降级(让模型输出约定 JSON 代替原生 tool call)。

## 4. 总体架构

### 4.1 双模式划分原则

普通对话与 Agent 在**请求构造、循环控制、消息渲染**三层分叉,在 **HTTP/SSE 基础设施、上下文构建、风险引擎、持久化**四层共享:

```
                    ┌─ 普通对话:sendMessage → chat_with_ai_provider_stream(不动)
composer(模式选择)─┤
                    └─ Agent:runAgentTask(agentLoop.ts)
                          │ 每轮
                          ▼
                      ai_agent_turn_stream(新 Tauri 命令)
                          │ 复用 send_openai_compatible_stream_request / 取消令牌 / 错误解析
                          ▼
                      文本/推理 delta 走事件通道;tool_calls 随命令返回值带回
```

### 4.2 Agent 任务数据流

```
用户输入任务(agent 模式)
  → agentLoop:调 ai_agent_turn_stream(goal + 已有轮次 + 终端上下文)
  → 模型返回 text/reasoning(流式)+ tool_calls
      ├─ tool_calls 为空 → 任务完成,text 即总结
      ├─ 含 ask_user → 保存问题,释放终端,等待用户回复后携带历史继续
      └─ 含 run_command
           → 风险/敏感检查 + 自动执行判定(6.4)
                ├─ 自动放行 → 直接执行(卡片标注「自动执行」)
                └─ 需人工 → 步骤卡片(待审批),用户[执行]
           → TerminalPane.runCommandAndCapture
                 → executeCommand 写入 PTY(终端可见)
                 → OSC 133;C 处布防捕获,133;D 收 → {output, exitCode}
           → 用户[跳过] → 构造 skipped 工具结果
           → 工具结果追加进轮次,回到循环顶部
  本次循环终止条件:tool_calls 为空 | ask_user | 用户停止 | 模型请求失败
```

### 4.3 Agent 循环状态机(前端)

```
idle ──提交任务──▶ calling-model ──text only──▶ done
                      │  ▲
              tool_call│  │工具结果回传
                      ▼  │
              awaiting-approval ──执行──▶ executing ──D/超时──▶ (回 calling-model)
                      │
                      └──跳过──▶ (回 calling-model)

calling-model ──ask_user──▶ waiting-input（释放终端，等待下一条用户回复）
任意状态 ──用户停止──▶ stopped
任意状态 ──错误──▶ error
executing ──超时──▶ awaiting-user(继续等待 | 停止任务)
```

自动执行判定通过的步骤跳过 `awaiting-approval`,直接进入 `executing`(判定规则见 6.4)。

## 5. 后端设计

新增 `src-tauri/src/domain/ai/agent.rs`,在 `domain/ai/mod.rs` 注册。`chat.rs` 仅做两处非破坏调整:把 `send_openai_compatible_stream_request`、`ai_http_client`、`parse_model_error`、`reject_html_response`、`build_context_bundle`、`truncate_for_prompt` 等改为 `pub(crate)` 供 agent 模块复用;其余不动。

### 5.1 工具定义

阶段 1 只有一个工具,随 payload 发送:

```json
{
  "type": "function",
  "function": {
    "name": "run_command",
    "description": "在用户当前终端执行一条 shell 命令并返回输出与退出码。命令会展示给用户审批后才执行。一次只提出一条命令;优先只读检查;危险操作必须先用只读命令确认目标。",
    "parameters": {
      "type": "object",
      "properties": {
        "command": { "type": "string", "description": "完整的单条 shell 命令" },
        "reason":  { "type": "string", "description": "为什么执行这条命令(一句话,展示给用户)" }
      },
      "required": ["command"]
    }
  }
}
```

`tool_choice` 用 `"auto"`。不使用 parallel tool calls:payload 带 `"parallel_tool_calls": false`(不支持该参数的网关会忽略;若模型仍一次返回多个 tool call,循环按顺序逐个审批执行)。

### 5.2 请求与轮次类型

```rust
#[serde(rename_all = "camelCase")]
pub struct AiAgentTurnRequest {
    pub config: AiProviderConfig,
    pub api_key: String,
    /// 用户任务描述(整个任务期间不变)
    pub goal: String,
    /// 本任务内已发生的轮次,按序
    pub turns: Vec<AiAgentTurn>,
    pub terminal_snapshot: String,
    pub command_history: Vec<String>,
    /// 会话内普通对话历史与压缩摘要,作为背景(复用 chat 的结构)
    pub conversation_messages: Vec<AiConversationTurn>,
    pub conversation_summary: Option<String>,
}

#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AiAgentTurn {
    /// 模型上一轮输出:文本 + 工具调用
    Assistant { text: String, tool_calls: Vec<AiToolCall> },
    /// 某个工具调用的结果(执行输出 / 跳过 / 超时说明)
    ToolResult { tool_call_id: String, content: String },
}

#[serde(rename_all = "camelCase")]
pub struct AiToolCall {
    pub id: String,
    pub name: String,
    /// 原样透传的 JSON 字符串,前端负责解析 command/reason
    pub arguments: String,
}

#[serde(rename_all = "camelCase")]
pub struct AiAgentTurnResponse {
    pub text: String,
    /// 空数组 = 模型认为任务完成
    pub tool_calls: Vec<AiToolCall>,
    pub context_compressed: bool,
    pub context_chars: usize,
}
```

轮次由前端维护并整体随每轮请求上传(与现有 chat 的无状态设计一致,后端不保存任务状态)。

### 5.3 payload 构造

messages 组装顺序:

1. `system`:agent 系统提示词(见 5.4)+ 会话摘要注入(复用 chat 的做法)。
2. 会话背景:`conversation_messages`(经现有 `conversation_messages_for_payload` 同等裁剪)。
3. `user`:任务描述 + 终端上下文(复用 `build_context_bundle` 产出的当前终端内容 / 关键摘要 / 历史命令,格式同 `build_user_context_prompt`)。
4. 任务轮次展开:
   - `Assistant` → `{"role":"assistant","content":text,"tool_calls":[{"id","type":"function","function":{"name","arguments"}}]}`(text 为空时 content 置 `null`)。
   - `ToolResult` → `{"role":"tool","tool_call_id":id,"content":content}`。

约束:OpenAI 协议要求每个 `tool` 消息紧跟在包含对应 `tool_call_id` 的 assistant 消息之后,前端保证轮次顺序,后端构造时校验(缺失结果的 tool call 补一条 `{"status":"skipped"}`,防止个别网关 400)。

### 5.4 agent 系统提示词(草案)

```
你是 AI Term 的终端操作 Agent,通过 run_command 工具在用户当前终端执行命令来完成用户任务。
规则:
1. 一次只调用一个工具;run_command 的输出和退出码用于决定下一步，需要用户提供必要信息或选择方案时调用 ask_user 并暂停。
2. 优先只读检查命令;任何有破坏性的操作(删除、覆盖、重启、服务变更)之前,必须先用只读命令确认目标存在且正确,并在 reason 里说明依据。
3. 命令必须完整可直接执行,不使用交互式编辑器(vim/nano)和分页器(如 less;用 cat/head/tail 替代),长输出主动加过滤或行数限制。
4. 用户可能跳过你的命令,工具结果会标注 skipped;此时换一种方式或询问用户,不要原样重发。
5. 任务完成或问题已充分回答时输出结论；受阻时换方法，需要用户帮助则用 ask_user 说明进度和具体问题，等待回复。
6. 始终以最新工具结果和终端内容为准,不要臆造未验证的状态。
```

自定义 `system_prompt`(`AiProviderConfig`)拼接在前,与 chat 的 `build_system_prompt` 行为一致。

普通对话与 Agent 共用内置命令格式规则：禁止生成或执行 heredoc（`<<EOF`、`<<'EOF'`、`<<-EOF` 等），包括通过 `bash -c` / `sh -c` 间接使用；多行内容改用正确转义的 `printf` 或 `python -c`。规则由后端自动加入系统提示词，无需用户填写自定义提示词。

### 5.5 流式 tool_calls 解析

扩展点在 agent 模块内,不修改 chat 的 `parse_sse_event_deltas`:

- 文本增量:沿用 `choices/0/delta/content` 等指针,通过 `on_delta` 回调外发(前端体验与 chat 一致)。
- 推理增量:兼容 `reasoning_content`、`reasoning`、`analysis`、`thinking` 字段,通过独立事件仅供 Agent 卡片展示；不写入 `AiAgentTurn.Assistant.text`、对话摘要或下一轮请求上下文。
- 工具调用增量:`choices/0/delta/tool_calls` 是数组,元素形如 `{index, id?, type?, function:{name?, arguments?}}`。按 `index` 维护累积表:`id`/`name`/`arguments` 均支持分片；重复发送完整字段时去重。兼容流末尾补发完整 `choices/0/message/tool_calls`、对象形式 `arguments` 和缺失调用 ID 的网关。
- SSE 事件按规范合并同一事件内的多个 `data:` 行，忽略空数据事件，并兼容 LF / CRLF / CR 分隔。
- 结束判定:流结束后累积表非空即视为有 tool call(不依赖 `finish_reason`,部分网关不回传);`arguments` 在后端仅做非空校验,JSON 解析留给前端以便把格式错误呈现在步骤卡片上重试。
- 非流式兜底:与 chat 相同,SSE 无增量时把完整响应按 `choices/0/message/tool_calls` 提取。
- 取消:沿用 `AiCancelToken` 检查点。

单元测试覆盖:分片拼接、乱序 index、单 delta 完整调用、text 与 tool_calls 混合、`[DONE]` 前无 finish_reason。

### 5.6 Tauri 命令与事件

新增 `#[tauri::command] ai_agent_turn_stream(request_id, request, app, state) -> Result<AiAgentTurnResponse, String>`,实现完全套用 `chat_with_ai_provider_stream` 的模板(`src-tauri/src/app/commands.rs:481`):`state.register_task` 注册取消令牌、文本 delta 经 `ai_chat_stream_event_name(request_id)` 通道 `emit_all`、结束发 `Done`/`Error`。

事件类型增加 `Reasoning`;它与 `Chunk` 分开传输，tool_calls 仍通过命令返回值 `AiAgentTurnResponse` 带回(每轮请求天然有一次 await,无需增量推送工具调用)。

`lib.rs` 的 `invoke_handler` 注册新命令;`frontend/src/lib/tauri.ts` 增加 `aiAgentTurnStream(requestId, request)` 包装,事件监听复用现有 `onAiChatStream`。

### 5.7 网关兼容

- 请求带 `tools` 后返回 4xx 且错误文案含 tools/function 关键字时,`parse_model_error` 结果前置一句提示:"当前模型或网关可能不支持工具调用(Agent 模式),请更换模型或切回普通对话。"
- 模型不调用工具而在正文里输出命令:视为任务完成,正文原样显示(其中代码块仍可点击执行,与 chat 一致),不做二次解析。

## 6. 前端设计

### 6.1 模式选择器

- 位置:`AiPanel.vue` 的 `.assistant-compose` 内,textarea 下方新增一行紧凑工具条:左侧分段控件「对话 | Agent」,右侧沿用现有发送/停止按钮(从 textarea 右侧移入该行)。
- 状态:`WorkspaceSession` 新增 `aiMode?: 'chat' | 'agent'`(默认 `'chat'`),随 `save_workspace_session` 持久化;切换即保存。AiPanel 通过现有 session props/emits 读写。
- 规则:任务运行期间(`agentRun.status` 非终态)分段控件与 composer 禁用;composer placeholder 随模式变化(对话:现状文案;Agent:「描述要完成的任务,AI 将提出命令并在你确认后执行」)。
- 无可用标记的终端(见 6.2 前置条件)切到 Agent 时,composer 上方显示不可用说明,发送禁用。

### 6.2 执行与捕获原语 `runCommandAndCapture`

TerminalPane 新增并 `defineExpose`:

```ts
interface AgentCommandResult {
  status: 'completed' | 'timeout' | 'dispatch-failed'
  output: string        // 截断后的命令输出(不含命令回显行与下一个提示符)
  exitCode?: number
  durationMs: number
  truncated: boolean
}

runCommandAndCapture(command: string, options: { timeoutMs: number; maxOutputChars: number }): Promise<AgentCommandResult>
```

实现要点:

- **前置条件**:`shellIntegrationAttachment?.tracker.sawMarkers === true` 且 `commandExecutionReadiness() === 'ready'`,否则返回 `dispatch-failed` 并附原因(AppShell 层面在任务开始前也做一次整体检查)。
- **派发**:走现有 `executeCommand(command)`(保持就绪检查、命令历史记录、`source: 'command'` 语义)。
- **输出捕获**:为 tracker 增加一次性布防 API `armCommandCapture()`:在下一个 `OSC 133;C` 处 `registerMarker()` 记录输出起始行,`OSC 133;D` 时读取 `[C 行, 当前光标行)` 区间的缓冲文本(复用 `ShellIntegrationHost.rowText`,含折行拼接),连同退出码经扩展后的 `onCommandFinished` 结果返回。仅 agent 派发的命令布防,零成本于日常使用。
- **截断**:超过 `maxOutputChars`(默认 4000 字符)保留头 500 + 尾 3500,中间插入省略说明(与 `compress_terminal_snapshot` 同思路,保住报错通常在尾部的特性)。
- **marker 失效兜底**:输出超过 scrollback 导致起始 marker 被回收时,退化为取当前缓冲尾部 `maxOutputChars` 并标注"输出过长,仅保留末尾"。
- **超时**:默认 120s。超时不杀命令(这是用户的活动终端),Promise 以 `timeout` 结果返回,输出为已捕获的尾部内容;循环层转入 `awaiting-user`。
- **命令对应关系校验**:Agent 接管终端期间拦截手动输入；布防时仍记录派发文本，`onCommandFinished.command` 不匹配时标注 `commandMismatch`。该标志只表示无法将捕获结果对应到本次派发，不证明用户输入过命令；Shell 上报或屏幕文本重建也可能导致不一致。循环停止后续操作、保留观察到的输出，并把本次执行结果标为未知，不借用另一条命令的退出码，也不自动重放。Zsh 语法错误等路径可能未发送 C 就直接返回提示符；无 C 的 D、执行后缺 D 的新提示符或缺退出码均以 `completionUnconfirmed` 立即结束等待，明确显示“Shell 已返回提示符”，不拖到超时。
- **写入失败回传**:PTY 写入队列的异步失败同时通知 Agent 捕获句柄,立即形成 `dispatch-failed`,不再只弹 toast 后等待命令超时。
- **会话失效**:终端关闭或重连时立即结算活动捕获并清理排队写入；同一终端只允许一个 Agent 捕获,防止哨兵扫描器互相覆盖。
- **探针可取消**:首次哨兵探针期间停止任务时,探针可自行结束,但真实命令不会在探针完成后延迟派发。

### 6.3 Agent 循环编排器 `lib/agentLoop.ts`

纯逻辑模块,依赖全部注入,便于单测:

```ts
interface AgentLoopDeps {
  callModel(turns: AiAgentTurn[], signal: { cancelled: boolean }): Promise<AiAgentTurnResponse>
  runCommand(command: string, opts: RunOptions): Promise<AgentCommandResult>
  classifyForAutoExec(command: string): { eligible: boolean; matched?: string; suggestedPattern: string }
  requestApproval(step: AgentStepProposal): Promise<'execute' | 'execute-and-allow' | 'skip' | 'stop'>
  onStateChange(run: AgentRunState): void
}

interface AgentStep {
  id: string                     // tool_call_id
  command: string
  reason: string
  risks: ScriptRiskMatch[]
  sensitive: boolean
  autoApproved?: boolean         // 自动执行标注
  status: 'pending' | 'running' | 'completed' | 'skipped' | 'timeout' | 'failed'
  output?: string
  exitCode?: number
  durationMs?: number
}

interface AgentRunState {
  status: 'calling-model' | 'awaiting-approval' | 'executing' | 'awaiting-user' | 'waiting-input' | 'done' | 'stopped' | 'error'
  steps: AgentStep[]
  finalText: string
}
```

工具结果回传给模型的 content 统一为 JSON 文本:

- 执行完成:`{"exitCode":0,"durationMs":1240,"truncated":false,"output":"..."}`
- 跳过:`{"status":"skipped_by_user"}`
- 超时:`{"status":"timeout","waitedMs":120000,"partialOutput":"..."}`(仅当用户选择"停止任务"后不再回传;选择"继续等待"则重新计时)

arguments JSON 解析失败:该 tool call 以 `{"status":"invalid_arguments","error":"..."}` 回传,模型自行修正;连续 2 次解析失败则终止任务并报错。

任务推进不再按固定步数中断。`ask_user` 接收非空 `question`，将问题写入 `finalText` 并以 `waiting-input` 结算本次循环，释放终端和输入状态；下一条回复携带同会话的任务目标、问题和执行记录。若同一响应同时给出问题和命令，优先提问，不执行这一批命令。无效问题参数沿用两次连续协议错误保护。

跨任务背景由历史消息正文和 `agentSteps` 一起构建，包含命令、执行状态、退出码、结果片段和停止原因。恢复会话与切回普通对话使用同一序列化逻辑。长记录遵守会话单条 3k 字符预算，并保留末步命令和结果的对应关系；敏感步骤内容和展示推理不进入补充记录。详见 `ai-context-token-usage.md`。

### 6.4 审批策略与自动执行

每个 `run_command` 依次过四道判定,顺序固定——硬门槛在前,允许列表永远越不过风险门:

```
1. isSensitiveCommand 或敏感路径命中 ─▶ 人工审批(不提供「总是允许」按钮)
2. analyzeScriptRisks 高风险 ──▶ 人工审批 + 二次确认
3. analyzeScriptRisks 中风险 ──▶ 人工审批
4. 自动执行判定通过 ───────────▶ 自动执行,卡片标注「自动执行 · 只读/已允许」
5. 其余 ───────────────────────▶ 人工审批
```

**自动执行判定**由新模块 `lib/agentAutoApprove.ts` 实现(纯函数,可单测):

```ts
classifyForAutoExec(
  command: string,
  sources: { userPatterns: string[]; includeBuiltin: boolean }
): AgentAutoExecClassification
```

命令按引号感知的词法规则拆分为管道段与 `;` / `&&` / `||` / 后台 `&` 链式段(`agentAutoApprove.ts` 内自包含实现——`scriptExecution.ts` 的扫描面向注释剥离,不产出 token 边界与重定向信息,复用反而耦合),**每一段独立通过**才可自动执行。单段判定:

- **匹配来源**:内置只读命令集(`includeBuiltin` 为真时)∪ 用户允许列表。
- **匹配粒度**:默认首 token;子命令型工具(`git`、`docker`、`kubectl`、`systemctl`、`ip`、`journalctl` 等)取两 token——「总是允许」允许的是 `git status`,而不是整个 `git`。条目按 token 前缀匹配:条目全部 token 与命令段前缀一致即命中。
- **包装剥离**:前缀环境变量赋值(`FOO=bar cmd`)剥离后取 token;`timeout <n> cmd` 与 `command cmd` 视为透明包装,判定内层命令。
- **一票否决**(任一命中即需人工,允许列表无效):
  - `sudo` 前缀;
  - 输出重定向 `>` / `>>`(`>/dev/null`、`2>&1`、`2>/dev/null` 除外);
  - 命令替换 `$(...)` / 反引号,及进程替换 `<(...)` / `>(...)`;
  - 可改变实际执行代码的环境变量前缀(`PATH=`、`LD_PRELOAD=`、`DYLD_*` 等);
  - 交互式历史展开(`ls !!`);
  - 条目声明的禁用参数与后继 token 白名单(见下);
  - 无法可靠解析的结构(未闭合引号、heredoc)。

**内置只读命令集**(设置开关「自动执行只读检查命令」,默认开):以 `lib/agentAutoApprove.ts` 的 `BUILTIN_READONLY_COMMANDS` 为准(43 条,设置中心完整枚举展示)。单 token:`ls cat head stat file wc du df free uptime w who whoami id uname hostname date printenv env which type ps pgrep ss lsof grep rg`;两 token:`systemctl status|is-active|list-units|list-timers`、`docker ps|images|inspect|logs`、`kubectl get|describe|top|logs`、`git status|log|diff|show|branch`、`ip addr|route|link`;及带禁用参数的 `tail`、`find`、`journalctl`。命令参数还会经过 `pathPrivacy.ts` 的敏感路径门。

每个条目可声明禁用参数与后继 token 白名单,实现比早期草案更严:

- 常驻/跟随:`tail -f/-F`、`docker logs -f`、`kubectl logs -f`、`journalctl -f/--follow`
- 破坏性子命令:`find -delete/-exec/-execdir/-ok/-okdir/-fls/-fprint/-fprint0/-fprintf`、`git branch -d/-D/-m/-M/-c/-C/--delete/--move/--copy/--set-upstream-to`(并拒绝裸参数,`git branch <名>` 是建分支)、`journalctl --vacuum*/--rotate/--flush`、`ss -K/--kill`、`date -s/--set`
- 可执行任意命令的入口:`env` 与 `hostname` 限纯选项(`env rm -rf /` 会执行 rm;裸参数的 hostname 是设主机名)、`rg --pre`(逐文件执行外部命令)
- 写文件:`git log/diff/show --output`
- `ip addr|route|link` 用后继 token 白名单限 `show|list|ls|get`,挡住 `ip addr add`

分页/常驻类命令(`less`、`more`、`top`、`watch`)与有网络副作用的 `curl`/`wget` 即使只读也不进内置集(会挂住循环,交给超时兜底不如直接不放行)。

**用户允许列表(「总是允许」,Claude Code 式权限记录)**:待审批卡片在命令**无风险命中且非敏感**时,额外提供「总是允许 `<suggestedPattern>`」按钮;点击即把该 pattern 写入允许列表并执行当前步骤。点击本身就是显式授权,不设额外开关;每次执行仍重新走完整判定顺序,因此列表条目不可能放行日后新增风险规则命中的命令。

- **条目语义**:token 前缀模式——条目的全部 token 与命令的前缀 token 完全一致即命中(`git status` 命中 `git status --porcelain`,不命中 `git stash`),等价于 Claude Code 的 `Bash(git status:*)`。按钮建议值取首 token 或子命令工具的两 token;手动添加时允许更长前缀(如 `systemctl status nginx`)。
- **记录**:每条记录来源命令(点击「总是允许」时的完整命令)、添加时间、命中次数与最近命中时间,持久化到 SQLite(见 7)。
- **查看与管理**(设置中心 Agent 区块,对标 Claude Code 的 `/permissions`;入口为“设置 → Agent 模式 → 总是允许列表”):
  - 允许列表:逐条展示 pattern、来源、统计;可删除单条、清空全部;
  - 手动添加:输入框 + 同源校验(拒绝 `sudo` 前缀、含重定向/命令替换等一票否决结构的 pattern);
  - 内置只读集:完整枚举展示(只读,不可编辑),随开关整体启停——用户能确切看到"开了这个开关到底会自动执行什么"。
- **执行留痕**:自动执行的步骤本身已有两处记录——会话里的步骤卡片(含 payload 持久化)与命令历史(含退出码),无需额外审计通道。

**可见性与刹车**:自动执行的步骤卡片完整保留(命令/输出/退出码)并带标注;composer 区域显示自动执行状态 chip;用户可随时停止，模型需要用户决策时主动提问并暂停。

**人工审批细节**:卡片按钮为 [执行] [总是允许 `<pattern>`](符合条件时)[跳过] [停止任务];风险或敏感命令显示“查看风险”,打开风险确认弹窗后可逐行查看、调用 AI 分析,再选择确认执行/跳过/停止。命令不可编辑(保持模型请求与执行一致;用户想改就跳过并在下一条消息里说明)。停止:置取消令牌(复用 `cancelTask`)、拒绝待审批步骤、循环收尾为 `stopped`。

### 6.5 消息模型与渲染

一次 agent 任务 = 一条 assistant 消息,步骤内嵌:

```ts
interface AiMessage {
  // …现有字段不变
  mode?: 'chat' | 'agent'
  agentSteps?: AgentStep[]
  agentStatus?: 'running' | 'done' | 'stopped' | 'error'
}
```

- 渲染:assistant 消息体内按序渲染步骤卡片(状态、命令、风险 chips、可放大查看的命令/输出、横向滚动、退出码与耗时),最后是 finalText 的 Markdown(复用 `AiMarkdownMessage`)。普通 AI 结果卡片复用同一容器节奏,复制按钮位于输出栏。
- 运行中的实时更新沿用现有 `updateMessage` 事件流(节流策略参考 chat 的 80ms 合并)。
- `text` 字段始终写入最终总结(运行中为空),保证旧版本与压缩逻辑可用。
- 会话压缩:`compress_conversation_context` 的输入把 agent 消息展开为"文本 + 每步一行(命令/退出码/一句话结果)"的纯文本,不需要后端感知步骤结构。
- 错误按 `model / tool / protocol` 分类。只有模型流中断才把已收到文本标为“不完整回复”；工具派发失败不会误标模型说明。
- 重试按错误来源分流:存在 `failed` 工具步骤时按钮显示“重试命令”,先重新执行原命令,成功后才把新结果交给模型；再次失败不请求模型。模型或协议错误仍重新请求模型。`timeout` 不直接重跑,因为原命令可能仍在终端执行。

### 6.6 AppShell 接线

- AppShell 向 AiPanel 传入 `agentCommandRunner: (terminalId, command, opts) => AgentCommandHandle` prop,按任务绑定 ID 定位终端并调用其 `runCommandAndCapture`;终端不可用时返回 `dispatch-failed`。每个终端 ID 使用稳定的 Vue ref 回调,父组件因终端输出重渲染不会误删实例。
- 任务与终端绑定:任务开始时同时锁定 `terminalId` 和 `connectionGeneration`,期间用户切换活动终端不改变执行目标；原标签关闭或同标签重连后拒绝继续派发,防止旧任务命令进入新会话。
- 任务运行期间接管绑定终端:该终端拦截人工键盘、粘贴、快捷命令、脚本和普通派发,并禁止关闭标签；Agent 捕获器使用内部授权继续写入。用户仍可切换到其他终端执行命令，任务进入 done/stopped/error 后释放接管。
- 模型配置、API Key、终端快照、命令历史、会话背景和允许列表在任务启动时生成独立快照。切换终端、会话或配置不会污染运行中的模型轮次。
- 每个已访问会话由 `AiSessionPanels` 保留独立的 `AiPanel` 运行实例。新建/切换会话、切换终端或收起侧栏不停止任务；消息、审批、计时与停止操作各自归属原会话。探针准备阶段也计入 busy 状态。
- Agent 会话从启动时绑定终端，任务结束后在 Agent 模式下保留该绑定。切回会话或点击查看终端会定位原终端；切换到普通对话后可以跟随当前终端。实际重连会停止旧任务，禁止向新连接继续派发。
- 新建会话沿用当前模式；当前终端正被 Agent 接管时，自动用相同连接配置新开终端。多个 Agent 可在各自终端并行运行，终端接管集合同时保护所有运行中的终端，并阻止会话之间抢占或释放对方终端。
- 会话列表显示运行中、准备中或待确认状态及绑定终端。运行中的会话禁止删除，需先切回该会话停止任务。应用退出时停止内存中的运行实例，重启仍走检查点恢复流程。
- 回归：`npm run test:ai`、`npm run test:ai-background-browser`。后者运行真实 AppShell/AiPanel/xterm，使用模拟 IPC 验证同主机新终端、并行审批、执行中切换、后台完成、输出隔离及独立停止。
- 消息持久化沿用 AppShell 现有的 `save_ai_conversation_message` 调用点,payload 额外保存 `terminalConnectionGeneration`,重启应用后仍能阻止旧错误消息向重连后的终端重试。

## 7. 持久化与迁移

沿用 `ensure_column` 增量迁移(`src-tauri/src/domain/storage/sqlite.rs`):

| 表 | 新列 | 定义 | 用途 |
| --- | --- | --- | --- |
| `workspace_sessions` | `ai_mode` | `TEXT NOT NULL DEFAULT 'chat'` | 会话模式 |
| `ai_conversation_messages` | `payload_json` | `TEXT NOT NULL DEFAULT ''` | agent 消息的 `{mode, agentSteps, agentStatus, terminalConnectionGeneration}` 序列化 |

新增表 `agent_command_allowlist(pattern TEXT PRIMARY KEY NOT NULL, source_command TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT, use_count INTEGER NOT NULL DEFAULT 0)` 及配套 `list / save / delete / touch(命中计数)` Tauri 命令,建表风格参照 `update_scripts` 的 `CREATE TABLE IF NOT EXISTS`;「内置只读集」开关等轻量偏好沿用现有前端设置持久化方式(与主题偏好一致)。

- `AiConversationMessage` 模型、`save/list` 映射、`tauri.ts` 类型同步增改;`payload_json` 为空按纯 chat 消息处理。
- 敏感命令(`isSensitiveCommand` 或 `pathPrivacy.ts` 命中)的步骤在持久化时把 `output` 置为 `“[敏感命令输出未存储]”`,命令文本保留(与命令历史现行为一致);发送给模型的内容不受影响,但在 reason 卡片上提示用户。
- 步骤输出本身已截断(≤4000 字符),单条消息 payload 上限约 10 步 × 4KB,可接受;`prune_ai_conversation_messages` 现有条数上限继续生效。

## 8. 上下文预算

每轮 agent 请求的组成与上限:

| 部分 | 上限 | 机制 |
| --- | --- | --- |
| 终端快照 + 命令历史 | 12k 字符 | 复用 `MAX_CONTEXT_CHARS` / `build_context_bundle` |
| 会话背景消息 + 摘要 | 8k + 2k 字符 | 复用 chat 现有裁剪与压缩 |
| 任务轮次(新增) | 80k 字符(前端 24k 软预算) | 新常量 `MAX_AGENT_TURN_CHARS`:超限时从最早轮次开始,把 `ToolResult.content` 压缩为 `{"exitCode":N,"note":"输出已省略"}`,`Assistant.text` 截断;最近 6 轮完整保留 |

轮次压缩在前端 agentLoop 内做(前端拥有轮次全量,后端保持无状态),后端对超限请求兜底 `bail!` 明确报错而非静默截断。

## 9. 安全与可控性

- **默认普通对话**;Agent 需按会话显式切换。
- **分级审批**(6.4):敏感/风险命令始终人工(风险确认弹窗 + AI 风险解释);自动执行仅限通过只读判定的命令,来源是默认开启的内置集与用户逐条显式添加的允许列表;判定顺序保证允许列表永远越不过风险门。`sudo`、敏感路径、写重定向、命令替换、不可解析结构一律人工。
- **推进与暂停**由任务进展决定，无固定步数上限。提示词要求避免重复无进展的检查，必要时用 `ask_user` 请求用户帮助；手动停止、命令审批、超时询问和协议错误保护继续生效。
- **执行透明**:命令写入用户可见终端,输出留在终端里,与手敲无异;AI 面板只是镜像摘要。
- **停止语义**:停止只中断"模型继续决策与派发",不 kill 正在跑的命令——终端是用户的,由用户决定 Ctrl+C。文案明确这一点。
- **禁用面**:交互式命令由系统提示词约束 + 超时兜底;`risk_policy`(`AiProviderConfig`)文本继续拼入系统提示词。

## 10. 分阶段实施计划

### 10.1 阶段 1:MVP(本期)

后端(可与前端并行):

| # | 任务 | 涉及 |
| --- | --- | --- |
| B1 | `agent.rs`:类型、payload 构造、工具定义、系统提示词、轮次校验 | `domain/ai/agent.rs`、`chat.rs` 可见性调整 |
| B2 | SSE tool_calls 累积解析 + 非流式兜底 + 单测(5.5 列举的用例) | `agent.rs` |
| B3 | `ai_agent_turn_stream` 命令 + 注册 + 网关不支持工具的错误提示 | `commands.rs`、`lib.rs` |
| B4 | 迁移:`ai_mode`、`payload_json` 及模型/映射 + 单测 | `sqlite.rs`、`models.rs`、`tests/` |
| B5 | `agent_command_allowlist` 表 + list/save/delete 命令 + 单测 | `sqlite.rs`、`commands.rs` |

前端:

| # | 任务 | 涉及 |
| --- | --- | --- |
| F1 | tracker `armCommandCapture` + 输出区间读取 + 假 host 单测 | `lib/shellIntegration.ts` |
| F2 | `runCommandAndCapture`(超时/截断/marker 失效/命令不匹配)+ expose | `TerminalPane.vue` |
| F3 | `lib/agentLoop.ts` 状态机 + 全依赖注入单测(审批/跳过/停止/超时/主动提问/长任务/参数损坏) | 新文件 |
| F4 | 模式选择器 + 会话持久化 + placeholder/禁用规则 | `AiPanel.vue`、`AppShell.vue`、`types/workspace.ts` |
| F5 | 步骤卡片渲染 + 审批按钮 + 高风险二次确认 + 停止 | `AiPanel.vue`(或拆 `AgentStepCard.vue`) |
| F6 | AppShell 接线:`agentCommandRunner`、任务-终端绑定、消息 payload 持久化 | `AppShell.vue`、`lib/tauri.ts` |
| F7 | `agentAutoApprove.ts` 判定器(词法拆分/两 token/一票否决)+ 单测 | 新文件,复用 `scriptExecution.ts` 词法 |
| F8 | 「总是允许」按钮、自动执行路径与标注、设置中心 Agent 区块(内置集开关与内容枚举 + 允许列表查看/删除/清空/手动添加/使用统计) | `AiPanel.vue`、`SettingsSidebar.vue` |

依赖关系:F3 只依赖类型定义,可先行;F5 依赖 F3 的状态结构;F2 依赖 F1;B3 依赖 B1/B2;F7 独立可先行;F8 依赖 F3/F5/F7/B5。

验收标准:

1. 本地 zsh/bash 终端,Agent 模式下发出"看看磁盘哪个目录最占空间"类任务,模型至少完成两步(如 `df -h` → `du -sh`),每步经人工确认,输出与退出码正确回传,最终输出总结。
2. 跳过某步后模型换策略继续;停止后不再派发命令且状态为 stopped。
3. 高风险命令(如 `rm -rf`)卡片出现风险 chips 且需二次确认。
4. 无 shell integration 标记的会话,Agent 选项给出不可用说明。
5. 重启应用后:会话模式保留,agent 消息的步骤时间线完整还原。
6. 普通对话模式回归:与改造前行为一致(现有测试全绿)。
7. 不支持 tools 的网关得到明确报错与切换建议。
8. 自动执行:开启内置只读集后 `df -h` 类命令自动执行且卡片带标注;点击「总是允许 `docker logs`」后,后续 `docker logs` 步骤自动执行且重启应用仍生效;设置中心能看到该条目的来源命令与命中统计,删除后恢复人工审批;`cat a > b`、`sudo cat x`、含 `$( )` 的命令均不自动执行;`rm -rf` 仍需二次确认。

### 10.2 阶段 1.5:自主探索能力(①–④ 已实施,⑤ 待评估)

阶段 1 跑通后的实测结论:Agent 往往只执行一条命令就给结论,不具备 Claude Code 那样的连续自主探索。诊断出五处成因,均非循环机制缺陷,而是提示词与预算参数把它按成了"一问一答"。用户已确认自主档位为 **「只读自动 + 写操作审批」**:只读检查命令连续自动执行,写入/风险/敏感命令仍逐条人工审批——探索顺畅,同时守住产品的"执行可审查"底线。

| # | 成因 | 现状 | 方案 |
| --- | --- | --- | --- |
| 1 | 提示词无"持续推进"指令 | `build_agent_system_prompt` 规则 1「一次只调用一次」+ 规则 5「任务完成…直接输出结论」,全篇无验证/取证要求 | 重写为"工作方式":自主推进、不停在第一个看似合理的结果、能用命令查到的不要问用户,证据不足时继续查;保留全部安全条款,并说明只读命令会自动执行、危险命令会停下等审批 |
| 2 | **上下文预算过小(最硬的伤)** | 旧轮次预算 24k 字符,单命令输出上限 4k → **6 条命令即撑满**,`compressAgentTurns` 开始把早期 toolResult 整体替换为「输出已省略」,只保护最近 3 轮;后端超限直接 bail | 后端 `MAX_AGENT_TURN_CHARS` 24k → 80k;前端 `DEFAULT_MAX_TURN_CHARS` 保持 24k 软预算(低于后端,保证前端先压缩而非后端报错);`PROTECTED_RECENT_TURNS` 3 → 6;压缩策略改为保留退出码 + 输出尾部片段,而非整体丢弃 |
| 3 | 步数上限过低 | 最初默认 10 步，随后提高到 25 步 | 现已取消固定上限，由模型选择继续、完成或调用 `ask_user` 等待用户回复 |
| 4 | 默认每条命令都要人工审批 | `agentAutoExecReadonly` 默认 `false`,连 `ls`/`ps` 都要点一次「执行」——这是"只会执行一个命令"的直接体感来源 | 默认改为 `true`(内置只读集生效)。既有用户的本地设置无该字段,合并时自动取新默认值 |
| 5 | 无计划跟踪 | 单一 `run_command` 工具,长任务容易丢方向 | 新增 `update_plan` 工具(steps + current),运行态存入 `AgentRunState`,在步骤卡片上方渲染紧凑清单。**优先级最低**,1–4 落地并验证后再评估 |

实施顺序:1 → 2 → 3 → 4(行为杠杆由大到小,每步可独立验证),5 视效果决定是否需要。

风险与回归关注点:

- 后端硬上限提高到 80k,前端仍以 24k 软预算优先压缩旧证据;单次请求 token 仍可能上升,需在实测中确认成本与网关上限(部分网关对单请求有硬上限,超限报错文案已有 5.7 兜底)。
- 自动执行默认开启后,首次使用的用户会看到命令自动跑起来;设置中心 Agent 区块已完整枚举内置只读集,开关可一键关闭。
- 提示词改动需回归:危险命令仍先做只读确认、skipped 后不原样重发。

### 10.3 阶段 2:无标记兜底与体验强化

- ~~无标记终端哨兵兜底~~ **已实施**(见下 10.3.1)。这是 Agent 模式能否用于远端 SSH 的前提 —— 此前仅本地 zsh/bash 自动注入 OSC 133,远端 SSH 基本用不上 Agent。
- ~~超时体验:卡片倒计时、"继续等待"重置、疑似交互等待的启发提示(输出静默且无 D)~~ **已实施**(见下 10.3.2)。
- ~~每任务步数上限、超时进入设置~~ **历史实现**；现已移除步数设置，仅保留命令超时(见下 10.3.2)。
- 允许列表支持按连接维度细分(可选,未做)。

#### 10.3.1 哨兵兜底(已实施)

派发命令被包装为:

```
printf '\n__AI_TERM_%s__\n' <nonce>B; <原命令>; printf '\n__AI_TERM_%s__:%d\n' <nonce>E $?
```

**关键性质:nonce 作为 `%s` 参数传入,而非写死在格式串里。** 组装后的标记 `__AI_TERM_<nonce>B__` 只可能出现在 `printf` 真正执行后的输出中;shell 对命令行的回显、`history`、`ps` 撞见我们自己这条进程,看到的都是含 `%s` 的字面文本,永远匹配不上。哨兵方案最主要的失败模式(回显串扰)由此结构性消失,不需要"跳过第一次出现"之类的脆弱启发式。结束标记额外要求冒号后是数字,字面的 `%d` 同样匹配不上,构成第二道保险。

前导 `\n` 保证标记独占一行(原命令输出不以换行结尾时仍成立)。`$?` 在参数展开时求值,此刻正是原命令的退出码。

- **能力探针**:首次需要哨兵时派发 `printf …; (exit 7); printf …`,8s 内收到结束标记且退出码恰为 7 才启用。这一条同时验证 `printf` 可用、`$?` 语义正确、标记能原样往返;fish / PowerShell / cmd 自然探针失败,**不需要猜 shell 方言**。结果按 sessionId 缓存,重连即失效。
- **启用方式**:探针通过即自动启用,无用户开关。有 OSC 133 标记时仍走原路径,哨兵不介入。
- **结构安全守卫**:`isSuffixSafeForSentinel` 复用 `agentAutoApprove.ts` 的引号感知扫描器,拒绝无法安全追加 `; printf` 的命令(未闭合引号、heredoc、结尾为 `&` / `|` / `&&` / 续行反斜杠),返回 `dispatch-failed` 并说明原因,模型会换写法重试。
- **无串扰检测**:结束标记只可能由我们派发的那一行产生,用户中途手敲的命令伪造不了,因此哨兵路径不设 `commandMismatch`。
- **命令历史记干净命令**:`executeCommand` 增加 `historyCommand` 替身参数,派发包装命令、历史记原命令。

已知限制(未在本期解决):

- 远端 `set -e` 时原命令失败会让 shell 先退出,收不到结束标记 → 走超时。交互式 shell 极少设。
- 终端极窄(< ~25 列)时标记行可能被换行截断。
- PowerShell / cmd 需另行设计(探针会正确报不可用)。
- 终端里回显的是包装后的长命令,与步骤卡片上的干净命令不一致 —— 哨兵方案的固有代价。用户看到的仍是真实执行的内容,只是更长。

#### 10.3.2 超时体验与任务预算设置(已实施)

**提前结束等待与中断**：终端命令运行期间立即提供「停止等待」和「中断并继续」，不必等到超时。「停止等待」结束 AI 任务并保留已有输出，不终止命令；「中断并继续」只向当前捕获绑定的终端发送一次 Ctrl+C，继续观察真实结束结果，收到后带着已有输出和用户中断说明交回模型。如果 5 秒内仍未确认结束，则停止后续操作，提示查看终端。已完成、已取消、已重连的捕获句柄不能再发送中断；独立 SSH 任务维持原有的「停止观察」语义。

**持续监听提示**：`tail -f/-F`、`journalctl -f`、容器日志 follow 等命令显示持续监听提示。模型提示词优先推荐有限行数查询；需要监听时使用明确时限。超时确认期间仍监听命令结果，命令结束后自动撤掉旧提示并继续，不再要求多点一次「继续等待」。

**中断后继续原任务**：「中断并继续」会在发送 Ctrl+C 前冻结 `interruption`（用户发起、累计等待毫秒数、未观察到新输出的毫秒数、是否有输出、是否仍在输出）。确认结束后将 `interrupted_by_user`、上述现场、退出码和已有输出作为工具结果交给模型，明确用户没有取消原任务，应调整方法，避免原样重跑。界面显示「已中断」及等待摘要；此类结果即使退出码被兜底为 0，也不能直接算作检查通过。中断现场会进入检查点，恢复任务及压缩旧输出时保留。没有新输出只是观察结果，不宣称进程已经卡死。

**倒计时与"继续等待"重置**:循环侧为运行中的步骤维护 `AgentStep.deadlineAt`(下一次超时询问的时刻),派发时置为 `now + commandTimeoutMs`,用户选「继续等待」时重新置为 `now + commandTimeoutMs` 并 `notify()` —— 计时重置这件事此前只发生在 `setTimeout` 里,界面上看不出来,现在直接体现为倒计时归位。步骤结算(completed / timeout / failed / stopped)时清除该字段,因此不会进入持久化的 `payloadJson`。

时钟由 `AiPanel` 统一驱动:一个 1 秒 ticker 只在 `agentRunActive` 期间跳动,经 `nowMs` prop 注入每张卡片。卡片不持有定时器,维持既有的"只呈现、不持状态"分工。

**超时启发提示**：执行期间按 `outputSampleIntervalMs`（默认 2s）轮询 `peekOutput()` 的内容，记录最后一次变化的时刻；即使截断后的输出长度不变，内容更新仍算活动。派发瞬间采一次基线，避免把静默的旧输出误判成刚刚增长。步骤详情更新输出尾部，超时时组装 `AgentTimeoutInfo` 交给卡片；累计等待时间使用实际经过的时间，包含用户查看超时提示的时间：

| 字段 | 含义 |
| --- | --- |
| `waitedMs` / `silentMs` | 累计等待时长 / 距最后一次输出增长的时长 |
| `outputGrowing` | `silentMs <= outputSampleIntervalMs`,即命令仍在产出 |
| `likelyInteractive` | 静默 **且** `looksLikeInteractivePrompt(尾部)` 命中 |
| `partialOutput` | 已捕获输出的尾部 500 字符,直接展示在超时块里 |
| `hint` | 由 `describeTimeoutHint` 生成的一句解释 |

`looksLikeInteractivePrompt` 的前提是**输出不以换行结尾**(提示符停在行内不换行,正常输出会换行),在此之上匹配密码/口令、`[y/N]`、`(yes/no)`,并兜底接受以 `:` `?` `>` 收尾的最后一行。三种文案分别对应"仍在输出""疑似等待输入""可能卡住",后两者都附带停止语义说明(继续等待不重启命令、停止不 kill 命令),与 9 的约定一致。

用户在超时后选择停止时,`partialOutput` 写入 `step.output` —— 此前超时步骤的卡片上只剩一条命令,已捕获的内容白白丢掉。

**组合命令的自动执行**：`command-policy-v2` 在完整命令被允许时返回语法树中的实际命令节点，前端逐条应用内置只读集和用户允许前缀。`||`、`&&`、管道和括号分组本身不构成风险，例如 `(grep error app.log || true) | head -n 20` 可自动执行。任一分支有写入、动态替换、未知语义或分析不完整，整条命令仍需审查；不可用一个安全分支覆盖其他分支。普通 `tail` 已纳入后端策略，`pwd`、`true`、`false`、`:`、`echo`、普通 `printf` 纳入前端只读集，printf 赋值等风险仍受拦截。

**命令超时设置**:`agentCommandTimeoutSec`(15–600,默认 120)由设置中心「命令等待」配置，并经 `AppShell → WorkspacePanel → AiPanel` 传入循环。取值在加载、编辑和保存入口统一夹取。旧版 `agentStepLimit` 已从设置模型、界面与运行参数移除，旧存储值会被忽略。

### 10.3.3 UI 体验强化（已实施）

- Agent 风险/敏感命令统一打开风险确认弹窗,支持逐行风险标记、AI 风险分析以及确认执行、跳过命令、停止任务。
- 待确认卡片展开和对话可视高度变化时保持滚动到底部，不把布局变化或延迟的滚动事件误判为用户上翻；用户主动查看历史后保留其位置。「查看待确认步骤」直接定位操作区并聚焦可用按钮，兼容窄栏和界面缩放，只滚动对话列表。
- 命令和输出区域均提供横向滚动与放大查看;放大弹窗为只读,拖拽选择文本后不会因遮罩层点击误关闭。
- 普通 AI 结果卡片采用与 Agent 步骤一致的容器节奏,结果标签保持轻量,复制按钮放在输出栏。
- 设置侧栏改为固定 Tab 导航 + 独立滚动内容;窄宽自动切换图标 Tab,Agent 允许列表位于“设置 → Agent 模式 → 总是允许列表”,浅色主题补齐可见性。

### 10.4 阶段 3:工具扩展

- `read_file` / `list_directory`(走 SFTP 通道,只读,受同一审批策略)。
- `write_file` 带 diff 预览审批。
- 任务完成后一键"沉淀为脚本"(对接现有 update_scripts / 脚本风险检查)。
- SSH 远端 integration 注入(对齐 shell integration 文档阶段 3)。

## 11. 测试策略

- **Rust 单测**(`agent.rs` 内 `#[cfg(test)]`,风格同 `chat.rs`):payload 含 tools 与轮次展开顺序;tool 消息配对校验;SSE 分片累积各用例;非流式提取;错误提示注入;轮次超限 bail。
- **迁移测试**(`tests/`,参考 `sqlite_ai_configs.rs`):新列默认值、旧库升级、payload 往返。
- **前端单测**:agentLoop 全路径(假依赖);tracker 捕获(假 `ShellIntegrationHost`,含折行、marker 失效);输出截断函数;`agentAutoApprove` 判定器(管道/链式逐段、两 token 粒度、sudo/重定向/命令替换否决、条目禁用参数、`timeout` 包装剥离、未闭合引号)。
- **手动矩阵**:

| 场景 | 覆盖 |
| --- | --- |
| 本地 zsh / bash | 主路径、多步任务、退出码非 0 分支 |
| SSH(远端有 OSC 133) | 主路径同上 |
| SSH(远端无标记) | Agent 不可用提示(阶段 1)/ 哨兵(阶段 2) |
| 长输出命令(`cat` 大文件) | 截断、marker 失效兜底 |
| 交互式命令(`sleep 300`、`vim`) | 超时 → awaiting-user → 停止/继续 |
| 运行中断开连接 / 关闭终端 | 任务 error 终止,无悬挂 Promise |
| 取消时机竞态 | 模型请求中停止、审批中停止、执行中停止 |
| 自动执行开启的混合任务 | 只读步自动执行、写操作步落人工、「总是允许」重启后仍生效 |
| 不支持 tools 的网关 | 错误文案 |

## 12. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 网关不支持 function calling | 明确报错 + 切回对话建议(5.7);不做静默降级 |
| 命令完成检测在无标记会话不可用 | 阶段 1 显式不可用;阶段 2 哨兵兜底 |
| 交互式/长命令挂住循环 | 系统提示词禁用 + 超时转 awaiting-user;不自动 kill |
| 输出洪泛(`tail -f`) | 捕获截断 + 超时;停止按钮始终可用 |
| 模型循环不收敛 | 提示词要求停止重复无进展的检查，必要时主动提问；保留手动停止和 skipped 语义 |
| 用户手动输入与 agent 命令串扰 | 命令文本匹配校验(6.2),不匹配即交还用户 |
| 步骤输出含敏感信息落库 | 敏感命令输出不落库(7);上下文仍受既有隐私策略约束 |
| 允许列表被过度泛化(如放行整个 `git`) | 两 token 粒度 + 一票否决规则与风险门前置于列表匹配 + 设置中心可审查删除 |
| 轮次上下文膨胀 | 三层预算与轮次压缩(8) |
