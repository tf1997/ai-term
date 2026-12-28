import { createApp, h, nextTick, reactive } from 'vue'
import AiPanel from '../../src/domains/ai/presentation/components/AiPanel.vue'
import AgentStepCard from '../../src/domains/ai/presentation/components/messages/AgentStepCard.vue'
import { hydrateAiMessagePayload } from '../../src/domains/ai/domain/workspaceSessions'
import { installAiRuntimeFixture } from './ai-runtime.fixture.mjs'
import '../../src/app/styles/index.css'

const now = '2026-09-12T12:00:00.000Z'
const command = 'Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID, VolumeName, FileSystem, Size, FreeSpace'
const longCommand = [
  "echo '=== 1. pid 12290 是什么进程 ==='",
  'ps -p 12290 -o pid,user,etime,args --width 200 | cut -c1-200',
  "echo '=== 2. 本机 ZK 四字命令 ruok ==='",
  "(echo ruok; sleep 1) | timeout 5 nc 127.0.0.1 2181 || echo 'ruok 无响应或失败'",
  "echo '=== 3. srvr 状态 Leader/Follower ==='",
  "(echo srvr; sleep 1) | timeout 5 nc 127.0.0.1 2181 | head -15",
  "echo '=== 4. ZooKeeper 与 ClickHouse 监听端口 ==='",
  "ss -lntp | awk 'NR == 1 || /:2181|:8123|:9000/'",
  "echo '=== 5. 最后输出行，必须可查看和完整复制 ==='"
].join('\n')
const targetLabel = 'ag.hirain.com · tengfei.chu@ag.hirain.com'
const longReason = '确认 2181 端口进程身份，并用 ruok/srvr 检查本机 ZooKeeper 是否正常服务，核对 Leader/Follower 状态以及 ClickHouse 连接情况'
const longOutput = Array.from({ length: 48 }, (_, i) => `2026-09-${String(i % 12 + 1).padStart(2, '0')} 16:32:15  ${String(1000 + i).padEnd(6)} System  ${'Long diagnostic output preserving terminal columns. '.repeat(4)}`).join('\n')
const base = { connectionId: 'local', workspaceSessionId: 'fixture-session', terminalId: 'fixture-terminal', terminalConnectionGeneration: 1, createdAt: now }
const assistant = (id, text, values = {}) => ({ ...base, id, role: 'assistant', text, ...values })
const user = (id, text) => ({ ...base, id, role: 'user', text })
const step = (id, values = {}) => ({ id, command, reason: 'Inspect local disk capacity', risks: [], sensitive: false, status: 'completed', executionPhase: 'finished', output: 'DeviceID  Size          FreeSpace\nC:        512000000000  204800000000', exitCode: 0, durationMs: 482, ...values })

const messages = [
  user('question-hello', 'hello'),
  assistant('hello', 'Hello.', { usage: { inputTokens: 32800, cachedInputTokens: 24400, outputTokens: 1200, reasoningTokens: 450, totalTokens: 34150, requests: 4 } }),
  user('question-502', 'Inspect disk capacity'),
  assistant('error-502', 'HTTP 502 Bad Gateway: upstream model gateway unavailable. Request id: fixture-502', { error: true, errorKind: 'model', command: longCommand }),
  user('question-completed', 'Inspect local disk capacity'),
  assistant('completed', 'Disk inspection completed.', { mode: 'agent', agentStatus: 'done', agentSteps: [step('completed-step')] }),
  user('question-dispatch', 'Inspect another disk'),
  assistant('dispatch-failed', '命令派发失败:Shell 尚未返回可执行提示符', { error: true, errorKind: 'tool', mode: 'agent', agentStatus: 'error', agentSteps: [step('dispatch-step', { status: 'failed', executionPhase: 'not-started', failureReason: 'Shell 尚未返回可执行提示符', output: undefined, exitCode: undefined, durationMs: undefined })] }),
  user('question-long', 'Collect diagnostic output'),
  assistant('long-output', 'Collected diagnostic output.', { mode: 'agent', agentStatus: 'done', agentSteps: [step('long-step', { reason: longReason, command: longCommand, output: longOutput })] }),
  user('question-nonzero', 'Check missing path'),
  assistant('nonzero', 'The command reported an error.', { mode: 'agent', agentStatus: 'done', agentSteps: [step('nonzero-step', { exitCode: 1, output: 'Cannot find path D:\\missing because it does not exist.' })] }),
  user('question-stopped', 'Stop collecting output'),
  assistant('stopped', '', { mode: 'agent', agentStatus: 'stopped', stopReason: '已停止观察，命令可能仍在终端运行', agentSteps: [step('stopped-step', { status: 'running', executionPhase: 'running', output: undefined, exitCode: undefined })] }),
  user('question-pending', 'Inspect current system state'),
  assistant('pending', '', { mode: 'agent', agentStatus: 'running', agentSteps: [step('pending-step', { status: 'pending', executionPhase: 'not-started', output: undefined, exitCode: undefined, durationMs: undefined })] }),
  user('question-stream', 'Explain the result'),
  assistant('streaming', 'Streaming fixture response.', { streaming: true })
]

const state = reactive({
  width: 554,
  zoom: 1,
  theme: 'light',
  approvalPreview: false,
  panelVersion: 0,
  props: {
    ...base,
    workspaceSessions: [{ id: base.workspaceSessionId, connectionId: 'local', name: 'Terminal assistant', summary: '', aiMode: 'chat', createdAt: now, updatedAt: now }],
    connectionLabels: { local: targetLabel },
    executionTargetLabel: targetLabel,
    executionTargetTitle: targetLabel,
    executionTargetConnectionIds: ['local'],
    selectedConfigId: 'fixture-config',
    config: { id: 'fixture-config', provider: 'open-ai-compatible', baseUrl: 'https://fixture.invalid/v1', model: 'gpt-5.5', apiKey: 'fixture-only', apiKeyRef: '', contextPolicy: 'active-command-output', systemPrompt: '', riskPolicy: 'confirm-dangerous', timeoutSeconds: 30 },
    apiKey: 'fixture-only',
    terminalSnapshot: 'PS D:\\workspace> ',
    commandHistory: [],
    messages: structuredClone(messages),
    agentAvailabilityCheck: () => '',
    agentAvailabilityConfirm: async () => '',
    fullAccessConfirmation: async () => { events.push({ type: 'full-access-confirmation' }); return true }
  }
})

const copied = []
const events = []
const runtime = installAiRuntimeFixture(state.props)
const fullAccessTarget = { sessionId: base.terminalId, sessionInstance: 'fixture', profileId: base.connectionId, routeVersion: 0, contextVersion: 1, context: { shell: 'bash', user: '1000', workingDirectory: '/workspace', environmentScope: 'fixture' } }
let fullAccessLeaseId = 0
state.props.agentCommandPolicy = {
  target: async () => fullAccessTarget,
  beginFullAccess: async () => {
    const grant = { ticket: `fixture-lease-${++fullAccessLeaseId}`, target: fullAccessTarget }
    events.push({ type: 'full-access-begin', ticket: grant.ticket })
    return grant
  },
  endFullAccess: async grant => { events.push({ type: 'full-access-end', ticket: grant.ticket }) },
  prepare: async () => { throw Error('Unexpected default intent') },
  prepareFullAccess: async () => { throw Error('No command expected in permission persistence check') },
  approve: async () => {},
  cancel: async () => {}
}
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied.push(value) } } })
const style = document.createElement('style')
style.textContent = `body { min-width: 0; background: #ddd; } #fixture { min-width: 0; } .ai-browser-fixture.app-shell { display: block; min-width: 0; min-height: 0; height: 850px; overflow: hidden; margin: 12px; padding: 0; } .ai-browser-fixture > .assistant-panel { height: 100%; width: 100%; min-width: 0; }`
document.head.append(style)

createApp({
  render() {
    if (state.approvalPreview) {
      return h('main', { class: 'app-shell theme-' + state.theme + ' ai-browser-fixture', style: { width: state.width + 'px', zoom: state.zoom } }, [
        h('section', { class: 'assistant-panel ai-chat-panel', style: { padding: '16px', boxSizing: 'border-box', overflow: 'auto' } }, [
          h(AgentStepCard, {
            step: step('approval-preview', { reason: longReason, command: longCommand, status: 'pending', executionPhase: 'not-started', output: undefined, exitCode: undefined, durationMs: undefined }),
            awaitingApproval: true,
            targetLabel
          })
        ])
      ])
    }
    return h('main', { class: `app-shell theme-${state.theme} ai-browser-fixture`, style: { width: `${state.width}px`, zoom: state.zoom } }, [h(AiPanel, {
      key: state.panelVersion,
      ...state.props,
      onSetSessionMode: (id, mode) => { state.props.workspaceSessions[0].aiMode = mode; events.push({ type: 'mode', mode }) },
      onSetSessionReasoningEffort: (id, effort) => { state.props.workspaceSessions[0].reasoningEffort = effort; events.push({ type: 'reasoning', effort }) },
      onSelectConfig: id => { state.props.selectedConfigId = id; state.props.config = state.props.configs?.find(config => config.id === id) ?? state.props.config; events.push({ type: 'config', id }) },
      onAppendMessage: message => state.props.messages.push(message),
      onUpdateMessage: message => { const index = state.props.messages.findIndex(item => item.id === message.id); if (index >= 0) state.props.messages[index] = message },
      onExecuteCommand: value => events.push({ type: 'execute', value })
    })])
  }
}).mount('#fixture')

window.aiFixture = {
  state,
  copied,
  events,
  runtime,
  messages,
  async configure(value) { Object.assign(state, value); await nextTick(); await new Promise(requestAnimationFrame) },
  async update(id, values) { Object.assign(state.props.messages.find(item => item.id === id), values); await nextTick(); await new Promise(requestAnimationFrame) },
  async reset() { state.props.messages = structuredClone(messages); await nextTick(); await new Promise(requestAnimationFrame) },
  async beginRuntime(mode, values = {}) {
    runtime.reset()
    state.approvalPreview = false
    state.panelVersion++
    state.props.workspaceSessions[0].aiMode = mode
    Object.assign(state.props, { agentAllowlistPatterns: [], agentBuiltinReadonlyEnabled: false, agentCommandTimeoutMs: 120000, ...values })
    state.props.messages = structuredClone(messages.slice(0, 8))
    await nextTick(); await new Promise(requestAnimationFrame)
  },
  installSshTasks() {
    const origin = { sessionId: 'fixture-terminal', sessionInstance: 'fixture', profileId: 'ssh-profile', routeVersion: 0, contextVersion: 1, context: { shell: 'bash', user: '1000', workingDirectory: '/interactive', environmentScope: 'container' } }
    const target = { profileId: 'ssh-profile', user: 'deploy', host: 'ssh.fixture.invalid', port: 22, gateway: 'gateway.fixture.invalid' }
    const records = { starts: 0, approvals: 0, stops: 0 }
    state.props.sshTasks = {
      prepare: async (_terminal, _generation, request) => ({ reference: { id: 'ssh-task', origin, policyVersion: 'test' }, request, target, effectiveEnvironment: { PATH: '/usr/local/bin:/usr/bin:/bin', ...request.environment }, analysis: { decision: 'ask', analysisStatus: 'complete', risks: [], unknownReasons: [], highestSeverity: null, policyVersion: 'test' }, expiresInMs: 300000 }),
      approve: async () => { records.approvals++ },
      start: async (_terminal, _generation, intent, update) => {
        records.starts++
        const initial = { reference: intent.reference, target, status: 'running', sequence: 1, stdout: 'streamed stdout', stderr: 'streamed stderr', outputBytes: 30, truncated: false, exitCode: null, exitSignal: null, exitEvidence: null, reason: null, startedAt: Date.now(), finishedAt: null }
        update(initial)
        let resolve
        const result = new Promise(done => { resolve = done })
        records.finish = (values = {}) => { const final = { ...initial, status: 'completed', sequence: 2, exitCode: 0, exitEvidence: 'shell-trailer-and-channel-close', finishedAt: Date.now(), ...values }; update(final); resolve(final) }
        return { result, cancel() { records.stops++; records.finish({ status: 'unknown', exitCode: null, exitEvidence: null, reason: '已停止观察，远端任务可能仍在运行' }) } }
      },
      cancel: async () => {}
    }
    window.aiFixture.sshRecords = records
  },
  installFileTools(sensitive = false) {
    const records = { reads: 0, approvals: 0 }
    const target = { sessionId: 'fixture-terminal', sessionInstance: 'fixture', profileId: 'local', routeVersion: 0, contextVersion: 1, context: { shell: 'bash', user: '1000', workingDirectory: '/workspace', environmentScope: 'fixture' } }
    state.props.agentFileTools = {
      prepare: async (_terminal, _generation, request) => ({ reference: { id: 'file-operation', target }, request, provider: 'current-terminal', resolvedPath: request.path, revision: 'metadata:fixture', sensitive }),
      approve: async () => { records.approvals++ },
      execute: async (_terminal, _generation, operation) => {
        records.reads++
        return { tool: 'read_file', provider: 'current-terminal', target, path: operation.request.path, resolvedPath: operation.request.path, revision: operation.revision, sensitive, environmentScope: 'a'.repeat(64), content: sensitive ? 'FIXTURE_PRIVATE_FILE_VALUE' : 'first\r\nsecond', metadata: { kind: 'file', size: 13, modifiedNs: null, identity: null }, start: { byte: 0, line: 1, midLine: false }, end: { byte: 13, line: 2, midLine: true }, eof: true, complete: true, changedDuringRead: false, truncation: null, nextCursor: null, scannedBytes: 13 }
      },
      cancel: async () => {}
    }
    window.aiFixture.fileRecords = records
  },
  installFileEdits(options = {}) {
    const guid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const target = { sessionId: 'fixture-terminal', sessionInstance: 'fixture', profileId: 'local', routeVersion: 0, contextVersion: 1, context: { shell: 'bash', user: '1000', workingDirectory: '/workspace', environmentScope: 'fixture' } }
    const records = { reads: 0, approvals: 0, writes: 0, latestBaselines: [], contents: {}, changes: {} }
    const baselines = new Map()
    let serial = 100
    const paths = ['/workspace/config-one.txt', '/workspace/config-two.txt', '/workspace/config-three.txt']
    for (const path of paths) records.contents[path] = options.sensitive ? 'EDIT_PRIVATE_BEFORE\r\n' : 'before\r\n'
    const makeProposal = (baselineId, after, restoreOf = null) => {
      const base = baselines.get(baselineId)
      if (!base) throw { kind: 'version-changed', message: '基线失效' }
      return { reference: { id: guid(++serial), target }, provider: 'current-terminal', writeStrategy: after === null ? 'delete' : base.before === null ? 'create-exclusive' : 'atomic-replace', path: base.path, resolvedPath: base.path, environmentScope: 'a'.repeat(64), revision: 'metadata:fixture', before: base.before, after, sensitive: Boolean(options.sensitive), reviewHash: 'review-' + serial, restoreOf, restoreAttributes: null }
    }
    state.props.agentFileTools = {
      prepare: async (_terminal, _generation, request) => ({ reference: { id: 'file-operation', target }, request, provider: 'current-terminal', resolvedPath: request.path, revision: 'metadata:fixture', sensitive: Boolean(options.sensitive) }),
      approve: async () => {}, cancel: async () => {},
      execute: async (_terminal, _generation, operation) => {
        const path = operation.request.path, content = records.contents[path] ?? ''
        const baselineId = guid(++records.reads)
        baselines.set(baselineId, { path, before: content }); records.latestBaselines.push(baselineId)
        return { tool: 'read_file', provider: 'current-terminal', target, path, resolvedPath: path, revision: 'metadata:fixture', baselineId, sensitive: Boolean(options.sensitive), environmentScope: 'a'.repeat(64), content, metadata: { kind: 'file', size: content.length, modifiedNs: null, identity: null }, start: { byte: 0, line: 1, midLine: false }, end: { byte: content.length, line: 2, midLine: false }, eof: true, complete: true, changedDuringRead: false, truncation: null, nextCursor: null, scannedBytes: content.length }
      },
      edits: {
        prepare: async (_terminal, _generation, request) => {
          const before = baselines.get(request.baselineId)?.before
          const after = request.change.action === 'delete' ? null : request.change.action === 'replace' ? request.change.content : request.change.replacements.reduce((text, edit) => text.replace(edit.oldText, edit.newText), before)
          return makeProposal(request.baselineId, after)
        },
        prepareRestore: async (_terminal, _generation, request) => {
          const change = records.changes[request.changeId], base = baselines.get(request.baselineId)
          if (!change || base.before !== change.after) throw { kind: 'version-changed', message: '文件已被外部修改，恢复存在冲突' }
          return makeProposal(request.baselineId, change.before, request.changeId)
        },
        approve: async () => { records.approvals++ }, cancel: async () => {},
        execute: async (_terminal, _generation, proposal) => {
          records.writes++
          const status = records.writes === options.failure ? options.failureStatus ?? 'conflict' : 'applied'
          if (status === 'applied') records.contents[proposal.path] = proposal.after
          const change = { id: proposal.reference.id, target, provider: proposal.provider, writeStrategy: proposal.writeStrategy, path: proposal.path, resolvedPath: proposal.path, environmentScope: proposal.environmentScope, before: proposal.before, after: proposal.after, sensitive: proposal.sensitive, restoreOf: proposal.restoreOf, createdAt: Date.now(), outcome: { status, revision: 'metadata:after', contentHash: 'verified', beforeAttributes: { mode: 420, uid: 1000, gid: 1000 }, afterAttributes: { mode: 420, uid: 1000, gid: 1000 }, error: status === 'applied' ? null : { kind: 'version-changed', message: status === 'conflict' ? '文件已变化，未覆盖' : '写入回执丢失，结果未知' } } }
          records.changes[change.id] = change
          return change
        },
        getChange: async id => records.changes[id] ?? null,
        listChanges: async () => Object.values(records.changes)
      }
    }
    window.aiFixture.editRecords = records
  },
  async reopen() {
    state.props.messages = state.props.messages.map(message => {
      const { id, connectionId, workspaceSessionId, terminalId, role, text, command, error, payloadJson, createdAt } = message
      return hydrateAiMessagePayload({ id, connectionId, workspaceSessionId, terminalId, role, text, command, error, payloadJson, createdAt })
    })
    state.panelVersion++
    await nextTick(); await new Promise(requestAnimationFrame)
  }
}
await document.fonts.ready
window.aiFixtureReady = true
