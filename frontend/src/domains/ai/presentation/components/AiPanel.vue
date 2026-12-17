<script setup lang="ts">
import HostKnowledgePanel from './HostKnowledgePanel.vue'
import { useHostKnowledge } from '../../application/useHostKnowledge'
import AgentTaskScript from './messages/AgentTaskScript.vue'
import type { TaskScriptSource, TaskScriptDraft } from '../../../scripts/types'
import { completedAgentCheckpointForMessage } from '../../infrastructure/agentCheckpoints'
import { loadTaskScriptSource } from '../../application/loadTaskScriptSource'

import SshTaskContext from './messages/SshTaskContext.vue'
import AgentTaskProgress from './messages/AgentTaskProgress.vue'
import AgentTaskReply from './messages/AgentTaskReply.vue'
import AgentInterruptedRuns from './messages/AgentInterruptedRuns.vue'
import AgentRecoveryReview from './messages/AgentRecoveryReview.vue'
import { useAgentSession } from '../../application/useAgentSession'
import { useAiChat } from '../../application/useAiChat'
import { useAiAnswerState } from '../../application/useAiAnswerState'
import { useAiConversationContext } from '../../application/useAiConversationContext'
import { useAiTerminalContext } from '../../application/useAiTerminalContext'
import { MAX_AI_COMMAND_HISTORY, formatSelectedLineRange, createMessage, formatAiError, isSensitiveAgentCommand, formatSessionDisplayTitle } from '../../domain/aiConversation'
import type { AiPanelProps, AiPanelEvents } from '../../domain/aiPanel'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { AiMessage, WorkspaceSession } from '../../domain/conversation'
import type { AiMessageUsage } from '../../domain/tokenUsage'
import { formatMessageUsageLabel, formatMessageUsageTitle, mergeMessageUsage } from '../../domain/tokenUsage'



import { isSensitiveCommand } from '../../../../shared/security/commandPrivacy'



import type { AiPanelMode } from '../../domain/agent'
import { analyzeScriptRisks } from '../../../../shared/security/scriptRisk'
import { commandPolicyRisks, reviewIntentFromRisks } from '../../../../shared/security/commandPolicyPresentation'
import { CommandPolicyReview } from '../../../terminal/views'
import type { CommandReviewItem, CommandRiskExplainer } from '../../../terminal/index'
import { explainCommandRisk } from '../../application/explainCommandRisk'

import { aiStreamPartialText } from '../../domain/aiStreamError'

import AiMarkdownMessage from './messages/AiMarkdownMessage.vue'
import AiReasoning from './messages/AiReasoning.vue'
import AiErrorNotice from './messages/AiErrorNotice.vue'
import AgentStepCard from './messages/AgentStepCard.vue'
import AgentTimeline from './messages/AgentTimeline.vue'
import AgentWorkLog from './messages/AgentWorkLog.vue'
import AgentFileChanges from './messages/AgentFileChanges.vue'
import { hasCompletedAgentWork } from '../../domain/agentWorkLog'
import AiMessageItem from './messages/AiMessageItem.vue'
import AiComposerSelect from './messages/AiComposerSelect.vue'
import { normalizeTerminalContextMode } from '../../domain/terminalContext'
import UiIcon from '../../../../shared/ui/UiIcon.vue'
import { normalizeReasoningEffort, reasoningEffortLabel, reasoningEffortOptions, sessionReasoningConfig } from '../../domain/reasoningEffort'


const LONG_MESSAGE_CHARS = 1400
const LONG_MESSAGE_LINES = 18

const props = withDefaults(defineProps<AiPanelProps>(), { active: true })

const emit = defineEmits<AiPanelEvents>()
const activeSession = computed(() => props.workspaceSessions.find(session => session.id === props.workspaceSessionId))
const requestConfig = computed(() => sessionReasoningConfig(props.config, activeSession.value?.reasoningEffort))
const sessionReasoningOptions = computed(() => [
  { value: 'inherit', label: `跟随配置 · ${reasoningEffortLabel(props.config.reasoningEffort)}` },
  ...reasoningEffortOptions
])
const sessionReasoningLabel = computed(() => reasoningEffortLabel(requestConfig.value.reasoningEffort) + (activeSession.value?.reasoningEffort == null ? ' · 配置' : ''))
const sessionReasoningTitle = computed(() => `推理强度：${sessionReasoningLabel.value}${activeSession.value?.reasoningEffort == null ? '（跟随配置默认值）' : '（当前会话）'}`)
function selectReasoningEffort(value: string) {
  if (composerBusy.value || !props.workspaceSessionId) return
  emit('setSessionReasoningEffort', props.workspaceSessionId, value === 'inherit' ? null : normalizeReasoningEffort(value))
}
const { terminalContextMode, terminalContext } = useAiTerminalContext(props)
const hostKnowledge = useHostKnowledge(props, () => terminalContextMode.value)

// A terminal's unsent context must never become another session's question.
const composerDrafts = ref<Record<string, string>>({})
const composerContextKey = computed(() => JSON.stringify([props.workspaceSessionId, props.connectionId, props.terminalId]))
const askText = computed({
  get: () => composerDrafts.value[composerContextKey.value] ?? '',
  set: (value: string) => { composerDrafts.value[composerContextKey.value] = value }
})
const answerState = useAiAnswerState()
const { isAsking, currentAssistantMessageId, answerElapsedSeconds, stopAnswerTimer, messageAnswerDuration, formatAnswerDuration } = answerState
const conversationContext = useAiConversationContext(props, emit)
const { currentRequestId, stopRequested, runChatTurn, stopCurrentAnswer } = useAiChat({ props, emit, answerState, conversationContext, terminalContextMode: () => terminalContextMode.value, hostKnowledgeContext: hostKnowledge.context, requestConfig: () => requestConfig.value })
const { aiCommandHistory, conversationContextParts, maybeGenerateSessionTitle, maybeCompactConversation } = conversationContext
const collapsedMessages = ref<Record<string, boolean>>({})
const messageList = ref<HTMLElement | null>(null)
const followingLatest = ref(true)
const hasNewContent = ref(false)
const messageContent = ref<HTMLElement | null>(null)
let contentResizeObserver: ResizeObserver | undefined
let lastMessageScrollTop = 0
let messageScrollFrame: number | undefined
const historyPopover = ref<HTMLElement | null>(null)
const historyButton = ref<HTMLButtonElement | null>(null)
const composerInput = ref<HTMLTextAreaElement | null>(null)
const fullAccessNextRun = ref(false)
const fullAccessConfirming = ref(false)
const agentPermissionOptions = [
  { value: 'default', label: '默认权限', description: '保留风险检查与操作审批' },
  { value: 'full-access', label: '完全权限', description: '本次任务自动执行命令、文件读写与独立 SSH 操作' }
]
let fullAccessConfirmationPending: Promise<boolean | null> | undefined
function clearFullAccessSelection() {
  fullAccessNextRun.value = false
  fullAccessConfirming.value = false
  fullAccessConfirmationPending = undefined
}
async function selectAgentPermission(value: string) {
  if (composerBusy.value || fullAccessConfirming.value) return
  if (value === 'default') {
    clearFullAccessSelection()
    return
  }
  if (value !== 'full-access' || fullAccessNextRun.value) return
  fullAccessNextRun.value = true
  let resolvePending!: (value: boolean | null) => void
  const pending = new Promise<boolean | null>((resolve) => { resolvePending = resolve })
  fullAccessConfirmationPending = pending
  fullAccessConfirming.value = true
  Promise.resolve(props.fullAccessConfirmation?.() ?? null).then(resolvePending, () => resolvePending(null))
  const confirmed = await pending
  if (fullAccessConfirmationPending === pending) {
    fullAccessConfirmationPending = undefined
    fullAccessConfirming.value = false
    if (confirmed !== true) fullAccessNextRun.value = false
  }
}
const historyOpen = ref(false)
const sessionSearch = ref('')
const contextOpen = ref(false)
const renamingSession = ref<WorkspaceSession | null>(null)
const sessionNameDraft = ref('')
const pendingAiCommandExecution = ref('')
const pendingAiCommandSourceConnectionId = ref('')
const pendingAgentRiskReview = ref(false)
const taskScriptSource = ref<TaskScriptSource | null>(null)
const taskScriptMessageId = ref('')
const taskScriptLoading = ref(false)
const taskScriptError = ref('')
let taskScriptEpoch = 0
watch(() => [props.connectionId, props.workspaceSessionId], () => {
  taskScriptEpoch++; taskScriptSource.value = null; taskScriptMessageId.value = ''; taskScriptLoading.value = false; taskScriptError.value = ''
})
async function prepareTaskScript(message: AiMessage) {
  if (taskScriptLoading.value) return
  const epoch = ++taskScriptEpoch
  taskScriptMessageId.value = message.id; taskScriptLoading.value = true; taskScriptError.value = ''; taskScriptSource.value = null
  try {
    const record = await completedAgentCheckpointForMessage(message.connectionId, message.workspaceSessionId, message.id)
    if (!record) throw new Error('此历史任务没有完整的成功步骤记录，可参考历史内容手动整理脚本。')
    if (epoch !== taskScriptEpoch) return
    const source = await loadTaskScriptSource(record, props.agentFileTools?.edits?.getChange)
    if (epoch === taskScriptEpoch) taskScriptSource.value = source
  } catch (error) { if (epoch === taskScriptEpoch) taskScriptError.value = error instanceof Error ? error.message : String(error) }
  finally { if (epoch === taskScriptEpoch) taskScriptLoading.value = false }
}
onBeforeUnmount(() => { taskScriptEpoch++ })
function openTaskScript(draft: TaskScriptDraft) { emit('createScriptDraft', draft); taskScriptSource.value = null; taskScriptMessageId.value = '' }

const { replyToAgentTask, startAgentRecovery, agentPendingRecovery, agentRecoverySaving, resolveAgentRecovery, interruptedAgentRuns, checkpointLoadError, agentSessionGrantCount, revokeSessionCommandGrants, agentTaskPending, agentRun, agentRunMessageId, agentModeNotice, agentPreparing, agentHighRiskArmed, agentApprovalSaving, agentPendingApproval, agentPendingIntent, agentPendingTimeout, agentNowMs, agentRunActive, stopAgentRun, interruptAgentCommand, agentStatusFromRun, proposalHasHighRisk, resolveAgentApproval, resolveAgentTimeout, isAwaitingApprovalStep, isAwaitingTimeoutStep, agentRunStatusLabel, messageHasAgentBody, persistableAgentSteps, ensureAgentReady, currentAgentTarget, prepareAgentAction, startAgentTask, startFileRestore, runAgentTurn, agentTargetIsCurrent, cancelAgentPreparation } = useAgentSession({
  props, emit, askText, pendingAgentRiskReview, answerState, conversationContext,
  requestConfig: () => requestConfig.value,
  hostKnowledgeContext: hostKnowledge.context,
  canSendMessage: () => canSendMessage.value,
  composerBusy: () => composerBusy.value,
  fullAccessConfirmation: async () => {
    if (fullAccessConfirmationPending && await fullAccessConfirmationPending !== true) return false
    const enabled = fullAccessNextRun.value
    // The warning is acknowledged when the toggle is enabled; consume the
    // toggle as soon as a new task claims it so it cannot authorize another
    // task after completion or cancellation.
    if (enabled) fullAccessNextRun.value = false
    return enabled ? true : false
  },
  clearFullAccessSelection,
  selectedTerminalContext: () => selectedTerminalContext.value,
  terminalContextMode: () => terminalContextMode.value,
  scrollMessagesToLatest, closeAiCommandRiskConfirm
})
const aiCommandExecutionNotice = ref('')
const aiCommandExecutionNoticeTitle = ref('')
let aiCommandNoticeTimer: number | undefined

const pendingAiCommandRisks = computed(() => pendingAgentRiskReview.value && agentPendingApproval.value ? agentPendingApproval.value.proposal.risks : analyzeScriptRisks(pendingAiCommandExecution.value))
const aiCommandRiskConfirmOpen = computed(() => pendingAiCommandExecution.value.trim().length > 0)
const pendingAiCommandCrossConnection = computed(() => {
  return executionTargetsDifferFromSource(pendingAiCommandSourceConnectionId.value)
})
const agentRiskReviewOpen = computed(() => pendingAgentRiskReview.value && Boolean(agentPendingApproval.value))
/** Chat commands and Agent steps are confirmed in the shared command review dialog. */
const commandReviewItems = computed<CommandReviewItem[]>(() => {
  if (!aiCommandRiskConfirmOpen.value) return []
  const pending = agentRiskReviewOpen.value ? agentPendingApproval.value : null
  if (pending) {
    const { proposal } = pending
    const intent = agentPendingIntent.value?.source === proposal.command ? agentPendingIntent.value
      : reviewIntentFromRisks(proposal.id, proposal.command, proposal.risks, proposal.sshRequest ? { shell: 'posix', workingDirectory: proposal.sshRequest.workingDirectory, user: proposal.sshTarget?.user ?? null } : {})
    return [{ intent, label: props.executionTargetLabel, sensitive: proposal.sensitive, hideTarget: Boolean(proposal.sshRequest && proposal.sshTarget) }]
  }
  const command = pendingAiCommandExecution.value
  return [{ intent: reviewIntentFromRisks('ai-command', command, pendingAiCommandRisks.value), label: props.executionTargetLabel, sensitive: isSensitiveAgentCommand(command) }]
})
const commandReviewNote = computed(() => !agentRiskReviewOpen.value && pendingAiCommandCrossConnection.value
  ? `命令来源：${connectionLabel(pendingAiCommandSourceConnectionId.value)}；当前目标：${props.executionTargetLabel}。来源连接与执行目标不同，请核对。` : undefined)
const commandReviewHint = computed(() => agentRiskReviewOpen.value
  ? agentPendingApproval.value?.proposal.sshRequest ? '确认后在上述登录目标启动独立 SSH 任务' : '确认后继续 Agent 任务，并在任务绑定的终端执行'
  : `确认后发送到：${props.executionTargetLabel}`)

const hasUsableConfig = computed(() => {
  return Boolean(props.config.baseUrl.trim() && props.config.model.trim() && (props.config.apiKey?.trim() || props.apiKey.trim()))
})
const canSendMessage = computed(() => hasUsableConfig.value && Boolean(props.workspaceSessionId))

const panelMode = computed<AiPanelMode>(() => (activeSession.value?.aiMode === 'agent' ? 'agent' : 'chat'))
watch(() => panelMode.value, (mode) => { if (mode !== 'agent') clearFullAccessSelection() })
watch(() => [props.connectionId, props.workspaceSessionId, props.terminalId, props.terminalConnectionGeneration] as const, clearFullAccessSelection)
const composerBusy = computed(() => agentPreparing.value || isAsking.value || agentRunActive.value)
const activeAnswer = computed(() => props.messages.find(message => message.id === currentAssistantMessageId.value))
const needsAgentDecision = computed(() => Boolean(agentPendingApproval.value || agentPendingTimeout.value || agentPendingRecovery.value) && !agentApprovalSaving.value)
const composerFlow = computed(() => {
  if (!composerBusy.value) return 'idle'
  if (needsAgentDecision.value) return 'waiting'
  if (agentRunActive.value && agentRun.value?.status === 'executing') {
    // Reuse the command card's risk classification; motion never classifies commands.
    const step = agentRun.value.steps.find(step => step.status === 'running')
    if (step?.sensitive || step?.risks.some(risk => risk.severity === 'high')) return 'danger'
    if (step?.risks.length) return 'warning'
    return 'executing'
  }
  if (!agentPreparing.value && !agentRunActive.value && activeAnswer.value?.text) return 'responding'
  return 'thinking'
})
const activityLabel = computed(() => {
  if (agentPendingRecovery.value) return agentRecoverySaving.value ? '正在确认恢复结果' : '等待恢复核对'
  if (agentPreparing.value) return '正在检查终端'
  if (agentApprovalSaving.value) return '正在保存授权'
  if (agentPendingApproval.value) return agentPendingApproval.value.proposal.fileEdits ? '等待确认文件差异' : agentPendingApproval.value.proposal.fileRequest ? '等待读取确认' : '等待确认命令'
  if (agentPendingTimeout.value) return '等待超时处理'
  if (agentRunActive.value) {
    if (agentRun.value?.recovery?.phase === 'inspecting' && agentRun.value?.status !== 'executing') return '正在核对中断任务'
    if (agentRun.value?.status === 'executing') return agentRun.value.steps.slice(-1)[0]?.fileRequest ? '正在读取文件' : '正在执行命令'
    return agentRun.value?.steps.length ? '正在分析执行结果' : '正在规划任务'
  }
  return activeAnswer.value?.text ? '正在回复' : '正在思考'
})
watch(() => [composerBusy.value, agentPreparing.value, needsAgentDecision.value, activityLabel.value, panelMode.value, props.terminalId, props.executionTargetLabel] as const, () => {
  emit('activityChange', {
    sessionId: props.workspaceSessionId, terminalId: props.terminalId, mode: panelMode.value,
    terminalLabel: props.executionTargetLabel,
    status: !composerBusy.value ? 'idle' : agentPreparing.value ? 'preparing' : needsAgentDecision.value ? 'waiting-approval' : 'running',
    label: composerBusy.value ? activityLabel.value : ''
  })
}, { immediate: true, flush: 'sync' })
function sessionActivityLabel(sessionId: string) {
  const activity = props.sessionActivities?.[sessionId]
  return activity && activity.status !== 'idle'
    ? ({ preparing: '准备中', running: '运行中', 'waiting-approval': '待确认', 'waiting-input': '等待回复' })[activity.status] : ''
}
const activityStepLabel = computed(() => {
  const steps = agentRun.value?.steps
  if (!agentRunActive.value || !steps?.length) return ''
  const current = steps.findIndex(step => step.status === 'running' || step.status === 'pending')
  return current >= 0 ? `第 ${current + 1} 步` : `已执行 ${steps.filter(step => step.status === 'completed').length} 步`
})

const composerPlaceholder = computed(() => {
  if (!props.workspaceSessionId) return '正在载入全局 AI 会话...'
  if (!hasUsableConfig.value) return '选择或配置模型'
  if (panelMode.value === 'agent') {
    const latest = props.messages.filter(message => message.workspaceSessionId === props.workspaceSessionId).slice(-1)[0]
    return latest?.agentStatus === 'waiting-input' ? '回复上方问题，继续任务...' : '描述任务目标...'
  }
  return '输入问题'
})

const activeSessionTitle = computed(() => formatSessionDisplayTitle(activeSession.value?.name))
const currentConnectionLabel = computed(() => connectionLabel(props.connectionId))

const selectedTerminalContext = computed(() => {
  const selection = terminalContext.value.selection
  if (!selection?.text.trim()) return undefined
  return selection
})

const aiConfigLabel = computed(() => `配置：${props.selectedConfigId || props.config.id || '未选择'}${props.config.model.trim() ? ` · 模型：${props.config.model.trim()}` : ''}`)
const aiEligibleHistoryCount = computed(() => props.commandHistory.filter((entry) => !isSensitiveCommand(entry.command)).length)
const aiContextHistoryCount = computed(() => terminalContextMode.value === 'auto' ? Math.min(aiEligibleHistoryCount.value, MAX_AI_COMMAND_HISTORY) : 0)
const terminalContextChars = computed(() => terminalContext.value.terminalSnapshot.length + (selectedTerminalContext.value?.text.length ?? 0))
const terminalContextTitle = computed(() => {
  if (terminalContextMode.value === 'none') return '终端上下文：不附带'
  if (terminalContextMode.value === 'selection') return `终端上下文：仅选中内容${selectedTerminalContext.value ? '' : '（未选中内容）'}`
  return '终端上下文：自动附带'
})
const configOptions = computed(() => props.configs?.length ? props.configs : [props.config])
const composerConfigOptions = computed(() => configOptions.value.map(option => ({
  value: option.id,
  label: option.model.trim() || option.id,
  description: `配置：${option.id}`
})))
const terminalContextOptions = [
  { value: 'auto', label: '自动附带', description: '终端内容、命令历史和选中内容' },
  { value: 'selection', label: '仅选中内容', description: '只发送终端中选中的文字' },
  { value: 'none', label: '不附带', description: '不发送终端内容或命令历史' }
]
const contextSummaryLabel = computed(() => {
  const selected = selectedTerminalContext.value ? ` · 选中 ${formatCharacterCount(selectedTerminalContext.value.text.length)}` : ''
  return `${currentConnectionLabel.value} · 终端内容 ${formatCharacterCount(terminalContext.value.terminalSnapshot.length)} · ${aiContextHistoryCount.value} 条命令${selected}`
})
const contextStatusLabel = computed(() => {
  if (!props.contextStatus) return '未压缩'
  const chars = formatCharacterCount(props.contextStatus.chars)
  return props.contextStatus.compressed ? `已压缩至 ${chars}` : `完整上下文 ${chars}`
})
// 本会话累计用量:只把网关上报过用量的消息加起来,看不到的不估算
const sessionUsage = computed(() => props.messages.reduce<AiMessageUsage | undefined>(
  (total, message) => mergeMessageUsage(total, message.usage),
  undefined
))

const compactedConversationCount = computed(() => {
  const { summary, eligibleCount, unsummarized } = conversationContextParts(props.workspaceSessionId)
  if (!summary) return 0
  return Math.max(0, eligibleCount - unsummarized.length)
})

const filteredSessions = computed(() => {
  const keyword = sessionSearch.value.trim().toLowerCase()
  const sessions = props.workspaceSessions.length
    ? props.workspaceSessions
    : [
        {
          id: props.workspaceSessionId,
          connectionId: props.connectionId,
          name: activeSessionTitle.value,
          summary: '',
          createdAt: '',
          updatedAt: ''
        }
      ]
  if (!keyword) return sessions
  return sessions.filter((session) => {
    return `${session.name} ${session.summary} ${sessionSourceLabel(session)}`.toLowerCase().includes(keyword)
  })
})

function connectionLabel(connectionId: string) {
  return props.connectionLabels[connectionId] || connectionId || '未知连接'
}

function messageSourceLabel(message: AiMessage) {
  return connectionLabel(message.connectionId)
}

function sessionSourceLabel(session: WorkspaceSession) {
  return connectionLabel(session.connectionId)
}

function executionTargetsDifferFromSource(sourceConnectionId: string) {
  if (!sourceConnectionId) return false
  const targetConnectionIds = props.executionTargetConnectionIds.length
    ? props.executionTargetConnectionIds
    : [props.connectionId]
  return targetConnectionIds.some((connectionId) => connectionId !== sourceConnectionId)
}

function formatCharacterCount(count: number) {
  return `${Math.max(0, count).toLocaleString('zh-CN')} 字符`
}

async function sendMessage() {
  const text = askText.value.trim()
  if (!text || !canSendMessage.value) return
  if (panelMode.value === 'agent') return
  const requestTerminalId = props.terminalId
  const requestConnectionId = props.connectionId
  const requestWorkspaceSessionId = props.workspaceSessionId
  const selectedContext = selectedTerminalContext.value
  const userMessageText = selectedContext
    ? `${text}\n\n选中终端内容：${formatSelectedLineRange(selectedContext)}（已加入上下文）`
    : text
  const userMessage = createMessage(requestConnectionId, requestWorkspaceSessionId, requestTerminalId, 'user', userMessageText)
  emit('appendMessage', userMessage)
  const assistantMessage = createMessage(requestConnectionId, requestWorkspaceSessionId, requestTerminalId, 'assistant', '', '', false, true)
  emit('appendMessage', assistantMessage)
  askText.value = ''
  scrollMessagesToLatest()
  await runChatTurn(assistantMessage, text, selectedContext, userMessage.id)
}

function stopActiveAiWork() {
  if (agentPreparing.value) cancelAgentPreparation()
  if (agentRunActive.value || agentTaskPending()) stopAgentRun()
  else if (isAsking.value) stopCurrentAnswer()
}

function selectPanelMode(mode: AiPanelMode) {
  if (mode === panelMode.value || composerBusy.value || !props.workspaceSessionId) return
  agentModeNotice.value = mode === 'agent' ? (props.agentAvailabilityCheck?.() ?? '') : ''
  emit('setSessionMode', props.workspaceSessionId, mode)
  // 无语义标记的终端要跑一次哨兵探针才能给出结论;结果回来再更新提示
  if (mode === 'agent' && !agentModeNotice.value && props.agentAvailabilityConfirm) {
    const confirmedFor = props.workspaceSessionId
    void props.agentAvailabilityConfirm()
      .then((notice) => {
        if (panelMode.value === 'agent' && props.workspaceSessionId === confirmedFor) {
          agentModeNotice.value = notice
        }
      })
      .catch((error) => {
        if (panelMode.value === 'agent' && props.workspaceSessionId === confirmedFor) {
          agentModeNotice.value = `Agent 启动检查失败:${formatAiError(error)}`
        }
      })
  }
}

function composerPrimaryAction() {
  if (composerBusy.value) return stopActiveAiWork()
  if (panelMode.value === 'agent') return void startAgentTask()
  return void sendMessage()
}

/** 用户消息里附带的选中范围备注,重试时要剥掉才能拿回原始提问。 */
const SELECTED_CONTEXT_NOTE = /\n\n选中终端内容：[^\n]*（已加入上下文）$/

/** 找到某条助手消息对应的提问(它上面最近的一条用户消息)。 */
function pairedUserMessage(message: AiMessage) {
  const index = props.messages.findIndex((item) => item.id === message.id)
  if (index < 0) return undefined
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const candidate = props.messages[cursor]
    if (candidate.role === 'user' && candidate.text.trim()) return candidate
  }
  return undefined
}

/** 重试按钮不可用时的原因;返回空串表示可以重试。 */
function retryBlockedReason(message: AiMessage) {
  if (!message.error) return '这条消息没有失败'
  if (message.agentSteps?.some(step => step.commandRedacted && step.status === 'failed')) return '历史命令已脱敏，请核对现场后重新发起任务'
  if (message.agentSteps?.some(step => step.checkpointHistory)) return '请通过中断任务入口核对后继续，历史操作不能直接重试'
  if (message.agentSteps?.some(step => step.fileEdits && step.status === 'failed')) return '文件修改需要重新读取并生成差异，不能直接重试'
  if (message.agentSteps?.some(step => step.toolName === 'run_ssh_task' && step.status === 'failed' && step.executionPhase !== 'not-started')) return '独立任务结果未知，请先核验远端状态后发起新任务'
  if (composerBusy.value) return '当前还有请求在进行,稍后再试'
  if (!canSendMessage.value) return '当前没有可用的 AI 配置'
  if (message.workspaceSessionId !== props.workspaceSessionId) return '该消息不属于当前会话'
  if (message.connectionId !== props.connectionId) return '已切换到其它连接,请切回原连接后重试'
  if (message.terminalId !== props.terminalId) return '已切换到其它终端,请切回任务原终端后重试'
  if (
    message.mode === 'agent' &&
    message.terminalConnectionGeneration !== undefined &&
    message.terminalConnectionGeneration !== props.terminalConnectionGeneration
  ) {
    return '原终端已经重新连接,为避免重复或误执行命令,请重新发起任务'
  }
  if (!pairedUserMessage(message)) return '找不到对应的提问,无法重试'
  return ''
}

function canRetryMessage(message: AiMessage) {
  return retryBlockedReason(message) === ''
}

function failedAgentStep(message: AiMessage) {
  if (message.mode !== 'agent') return undefined
  const steps = message.agentSteps ?? []
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    if (steps[index].status === 'failed') return steps[index]
  }
  return undefined
}

function retryButtonLabel(message: AiMessage) {
  return failedAgentStep(message) ? '重试命令' : '重试请求'
}

function retryButtonTitle(message: AiMessage) {
  const step = failedAgentStep(message)
  return step
    ? `重新执行失败命令：${step.command}`
    : '用同一个问题重新请求，替换这条失败回复'
}

/**
 * 原地重试:复用同一条助手消息重新发起请求,成功后直接替换掉错误卡片,
 * 不会在对话里追加一条重复的提问。
 */
async function retryMessage(message: AiMessage) {
  if (!canRetryMessage(message)) return
  clearFullAccessSelection()
  const userMessage = pairedUserMessage(message)
  if (!userMessage) return
  const question = userMessage.text.replace(SELECTED_CONTEXT_NOTE, '').trim()
  if (!question) return
  const agentMode = message.mode === 'agent'
  if (agentMode) {
    const target = currentAgentTarget()
    const prepared = await prepareAgentAction(target)
    if (prepared.cancelled) return
    if (prepared.blocked) {
      agentModeNotice.value = prepared.blocked
      return
    }
    agentModeNotice.value = ''
  }

  // 先把消息打回进行中:streaming 的更新只改内存不落库,重试的终态会覆盖原来的错误行
  // Agent 模式:工具执行失败时先重跑失败命令;模型请求失败时才重新请求模型
  const retryStep = agentMode ? failedAgentStep(message) : undefined
  const completedSteps = agentMode && message.agentSteps
    ? message.agentSteps.filter(s => s.status === 'completed' || s.status === 'skipped')
    : []
  const pending: AiMessage = {
    ...message,
    text: '',
    command: '',
    error: false,
    errorKind: undefined,
    stopReason: undefined,
    streaming: true,
    agentSteps: agentMode ? completedSteps : undefined,
    agentStatus: agentMode ? 'running' : undefined,
    payloadJson: undefined,
    reasoning: undefined
  }
  emit('updateMessage', pending)
  scrollMessagesToLatest()

  // 选中内容是实时的:仍然选中就沿用,已经取消则本次不带终端片段
  const selectedContext = selectedTerminalContext.value
  if (agentMode) await runAgentTurn(pending, question, selectedContext, userMessage.id, retryStep, true)
  else await runChatTurn(pending, question, selectedContext, userMessage.id)
}

function handleComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  if (event.isComposing) return
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault()
    if (composerBusy.value) return
    if (panelMode.value === 'agent') void startAgentTask()
    else void sendMessage()
  }
}

function focusComposer() {
  historyOpen.value = false
  if (!canSendMessage.value || props.active === false) return
  void nextTick(() => {
    if (props.active !== false) composerInput.value?.focus()
  })
}

function scrollMessagesToLatest() {
  followingLatest.value = true
  hasNewContent.value = false
  lastMessageScrollTop = messageList.value?.scrollTop ?? 0
  followMessageContent()
}

function handleMessageScroll() {
  const list = messageList.value
  if (!list || props.active === false) return
  const maxScrollTop = Math.max(0, list.scrollHeight - list.clientHeight)
  if (maxScrollTop - list.scrollTop < 48) followingLatest.value = true
  // Layout growth and delayed programmatic scroll events must not cancel follow.
  // Ignore upward clamping when content shrinks; detach only when scrolling back.
  else if (list.scrollTop < Math.min(lastMessageScrollTop, maxScrollTop) - 1) followingLatest.value = false
  lastMessageScrollTop = list.scrollTop
  if (followingLatest.value) hasNewContent.value = false
}

function followMessageContent() {
  void nextTick(() => {
    if (!messageList.value || messageScrollFrame !== undefined) return
    messageScrollFrame = requestAnimationFrame(() => {
      messageScrollFrame = undefined
      const list = messageList.value
      if (!list || !followingLatest.value || props.active === false) return
      list.scrollTop = list.scrollHeight
      lastMessageScrollTop = list.scrollTop
    })
  })
}

function revealMessageElement(element: HTMLElement) {
  const list = messageList.value
  if (!list) return
  // Scroll only the message list, accounting for the app's UI zoom.
  const viewport = list.getBoundingClientRect()
  const scale = viewport.height / list.offsetHeight || 1
  const bounds = element.getBoundingClientRect()
  const top = (bounds.top - viewport.top) / scale - list.clientTop
  const bottom = (bounds.bottom - viewport.top) / scale - list.clientTop
  if (top < 12) list.scrollTop += top - 12
  else if (bottom > list.clientHeight - 12) list.scrollTop += bottom - list.clientHeight + 12
  lastMessageScrollTop = list.scrollTop
  followingLatest.value = list.scrollHeight - list.scrollTop - list.clientHeight < 48
  if (followingLatest.value) hasNewContent.value = false
}

function resizeComposer() {
  const input = composerInput.value
  if (!input) return
  input.style.height = 'auto'
  input.style.height = `${Math.min(144, Math.max(56, input.scrollHeight))}px`
}

function revealActiveStep() {
  if (agentPendingRecovery.value) {
    const review = messageList.value?.querySelector<HTMLElement>('.agent-recovery-review')
    const input = review?.querySelector<HTMLElement>('select, input')
    if (review) revealMessageElement(input ?? review)
    input?.focus({ preventScroll: true })
    return
  }
  const stepId = agentPendingApproval.value?.proposal.id || agentPendingTimeout.value?.step.id
  const step = Array.from(messageList.value?.querySelectorAll<HTMLElement>('[data-step-id]') ?? [])
    .find(element => element.dataset.stepId === stepId)
  if (!step) return scrollMessagesToLatest()
  const decision = step.querySelector<HTMLElement>('.tool-step-decision, .file-tool-actions, .file-edit-actions')
  const button = decision?.querySelector<HTMLButtonElement>('button:not(:disabled)')
  revealMessageElement(decision ?? step)
  if (button) { revealMessageElement(button); button.focus({ preventScroll: true }) }
}

async function revealAgentFileStep(message: AiMessage, stepId: string) {
  const turn = Array.from(messageList.value?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])
    .find(element => element.dataset.messageId === message.id)
  const worked = turn?.querySelector<HTMLButtonElement>('.agent-work-toggle')
  if (worked?.getAttribute('aria-expanded') === 'false') worked.click()
  await nextTick()
  const step = Array.from(turn?.querySelectorAll<HTMLElement>('[data-step-id]') ?? []).find(element => element.dataset.stepId === stepId)
  const group = step?.closest<HTMLDetailsElement>('.agent-completed-group')
  if (group) group.open = true
  const toggle = step?.querySelector<HTMLButtonElement>('.tool-step-toggle, .file-edit-heading')
  if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
  await nextTick()
  step?.scrollIntoView({ block: 'center', behavior: 'instant' })
  const details = step?.querySelector<HTMLButtonElement>('.tool-step-details')
  const focusTarget = details ?? toggle
  focusTarget?.focus({ preventScroll: true })
  details?.click()
}

function stepOwnsError(message: AiMessage) {
  return Boolean(message.error && failedAgentStep(message) && (!message.errorKind || message.errorKind === 'tool'))
}

function taskSummary(message: AiMessage) {
  if (hasCompletedAgentWork(message)) return ''
  if (!message.agentStatus || message.agentStatus === 'running') return ''
  if (!message.agentSteps?.length && message.agentStatus === 'done') return ''
  const label = message.agentStatus === 'waiting-input' ? '等待你的回复'
    : message.agentStatus === 'done' ? '任务已结束' : message.agentStatus === 'stopped' ? '任务已停止' : '任务中断'
  return `${label}${message.agentSteps?.length ? ` · ${message.agentSteps.length} 个步骤` : ''}`
}

const explainPendingAiCommandRisk: CommandRiskExplainer = (item, onText) => explainCommandRisk({
  config: props.config,
  apiKey: props.apiKey,
  requestId: `${props.connectionId}-${props.workspaceSessionId}-${props.terminalId}-risk-${Date.now()}`,
  command: item.intent.source,
  risks: commandPolicyRisks(item.intent),
  terminalSnapshot: terminalContext.value.terminalSnapshot,
  commandHistory: terminalContextMode.value === 'auto' ? aiCommandHistory() : []
}, onText).catch((error) => { throw new Error(formatAiError(error)) })

function shouldCollapseMessage(message: AiMessage) {
  return message.text.length > LONG_MESSAGE_CHARS || message.text.split('\n').length > LONG_MESSAGE_LINES
}

function isMessageCollapsed(message: AiMessage) {
  return shouldCollapseMessage(message) && Boolean(collapsedMessages.value[message.id])
}

function isMessageExpanded(message: AiMessage) {
  return !isMessageCollapsed(message)
}

function toggleMessage(messageId: string) {
  collapsedMessages.value = {
    ...collapsedMessages.value,
    [messageId]: !collapsedMessages.value[messageId]
  }
}

async function executeGeneratedCommand(command: string, message?: AiMessage) {
  const value = command.trim()
  if (!value) return
  if (props.applicationCommandExecutor) {
    try {
      if (await props.applicationCommandExecutor(value, 'command', message?.connectionId || props.connectionId)) showAiCommandNotice('已发送', '命令已发送到确认的目标终端。')
    } catch (error) { showAiCommandNotice('命令执行未完成', String(error)) }
    return
  }
  const risks = analyzeScriptRisks(value)
  const sourceConnectionId = message?.connectionId || props.connectionId
  if (risks.length > 0 || isSensitiveAgentCommand(value) || executionTargetsDifferFromSource(sourceConnectionId)) {
    pendingAiCommandExecution.value = value
    pendingAiCommandSourceConnectionId.value = sourceConnectionId
    clearAiCommandNotice()
    return
  }
  emit('executeCommand', value)
  showAiCommandNotice('已安全发送', `未检测到风险命令，已发送到${props.executionTargetLabel}。`)
}

function openAgentRiskReview() {
  const pending = agentPendingApproval.value
  if (!pending || (!pending.proposal.risks.length && !pending.proposal.sensitive)) return
  pendingAgentRiskReview.value = true
  pendingAiCommandExecution.value = pending.proposal.command
  pendingAiCommandSourceConnectionId.value = props.messages.find((message) => message.id === agentRunMessageId.value)?.connectionId || props.connectionId
  clearAiCommandNotice()
}

function skipAgentRiskReview() {
  if (!agentRiskReviewOpen.value) return
  resolveAgentApproval('skip')
  closeAiCommandRiskConfirm()
}

function stopAgentRiskReview() {
  if (!agentRiskReviewOpen.value) return
  resolveAgentApproval('stop')
  closeAiCommandRiskConfirm()
}

function confirmPendingAiCommandExecution() {
  const command = pendingAiCommandExecution.value.trim()
  if (!command) return
  if (agentRiskReviewOpen.value) {
    resolveAgentApproval('execute', true)
    closeAiCommandRiskConfirm()
    return
  }
  emit('executeCommand', command)
  showAiCommandNotice('已确认发送', `已确认来源、风险与目标，命令已发送到${props.executionTargetLabel}。`)
  closeAiCommandRiskConfirm()
}

function showAiCommandNotice(label: string, title: string) {
  aiCommandExecutionNotice.value = label
  aiCommandExecutionNoticeTitle.value = title
  if (aiCommandNoticeTimer) window.clearTimeout(aiCommandNoticeTimer)
  aiCommandNoticeTimer = window.setTimeout(() => {
    clearAiCommandNotice()
  }, 2600)
}

function clearAiCommandNotice() {
  aiCommandExecutionNotice.value = ''
  aiCommandExecutionNoticeTitle.value = ''
  if (aiCommandNoticeTimer) {
    window.clearTimeout(aiCommandNoticeTimer)
    aiCommandNoticeTimer = undefined
  }
}

function closeAiCommandRiskConfirm() {
  pendingAiCommandExecution.value = ''
  pendingAiCommandSourceConnectionId.value = ''
  pendingAgentRiskReview.value = false
}
function resolveCommandReview(approved: boolean) {
  if (approved) confirmPendingAiCommandExecution()
  else closeAiCommandRiskConfirm()
}
function toggleHistory() {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) void nextTick(() => historyPopover.value?.querySelector('input')?.focus())
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!historyOpen.value) return
  const target = event.target
  if (!(target instanceof Node)) return
  if (historyPopover.value?.contains(target)) return
  if (historyButton.value?.contains(target)) return
  historyOpen.value = false
}

function selectSession(sessionId: string) {
  emit('selectSession', sessionId)
  historyOpen.value = false
}

function createSession() {
  emit('createSession')
  historyOpen.value = false
}

function deleteSession(sessionId: string) {
  if (sessionActivityLabel(sessionId)) return
  emit('deleteSession', sessionId)
}

function openRenameSessionDialog(session: WorkspaceSession) {
  renamingSession.value = session
  sessionNameDraft.value = session.name || '当前会话'
  historyOpen.value = false
}

function closeRenameSessionDialog() {
  renamingSession.value = null
  sessionNameDraft.value = ''
}

function submitRenameSession() {
  const session = renamingSession.value
  const nextName = sessionNameDraft.value.trim()
  if (!session || !nextName) return
  emit('renameSession', session.id, nextName)
  closeRenameSessionDialog()
}

function sessionTimeLabel(session: WorkspaceSession) {
  const value = session.updatedAt || session.createdAt
  if (!value) return ''
  const time = Date.parse(value)
  if (Number.isNaN(time)) return value
  const diff = Date.now() - time
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
    if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.max(1, Math.floor(diff / minute))} 分钟前`
  if (diff < day) return `${Math.max(1, Math.floor(diff / hour))} 小时前`
  return `${Math.max(1, Math.floor(diff / day))} 天前`
}

watch(
  () => props.messages.map((message) => `${message.id}:${message.text.length}:${message.streaming ? '1' : '0'}:${message.agentSteps?.map(step => `${step.status}:${step.output?.length}`).join(',')}`).join('|'),
  () => {
    if (!followingLatest.value) hasNewContent.value = true
    followMessageContent()
  },
  { flush: 'post' }
)

watch(() => props.workspaceSessionId, scrollMessagesToLatest, { flush: 'post' })
watch(() => props.active, active => {
  historyOpen.value = false
  if (active !== false) { followMessageContent(); void nextTick(resizeComposer) }
})
watch(askText, resizeComposer, { flush: 'post' })

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  contentResizeObserver = new ResizeObserver(() => {
    // A completed step may grow when expanded. Keep the AI header anchored; only
    // active streaming/agent runs should follow the newest content.
    if (isAsking.value || agentRunActive.value) followMessageContent()
  })
  if (messageContent.value) contentResizeObserver.observe(messageContent.value)
  if (messageList.value) contentResizeObserver.observe(messageList.value)
  scrollMessagesToLatest()
  resizeComposer()
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  contentResizeObserver?.disconnect()
  if (messageScrollFrame !== undefined) cancelAnimationFrame(messageScrollFrame)
  if (aiCommandNoticeTimer) window.clearTimeout(aiCommandNoticeTimer)
  stopAnswerTimer()
})

watch(
  () => canSendMessage.value,
  (usable, wasUsable) => {
    if (usable && !wasUsable) focusComposer()
  },
  { flush: 'post' }
)
const QUICK_STARTER_PROMPTS = [
  '排查当前终端报错并给出原因',
  '检查服务器 CPU、内存与磁盘占用',
  '解释最近一条命令的输出结果'
] as const

function applyQuickPrompt(prompt: string) {
  if (!canSendMessage.value) return
  askText.value = prompt
  focusComposer()
}

defineExpose({ stopActiveAiWork })
</script>

<template>
  <section class="assistant-panel ai-chat-panel">
    <div class="chat-head">
      <strong class="chat-session-title" :title="activeSessionTitle">{{ activeSessionTitle }}</strong>
      <div class="chat-head-actions">
        <button ref="historyButton" class="chat-icon" type="button" title="会话列表" aria-label="会话列表" :aria-expanded="historyOpen" @click="toggleHistory"><UiIcon name="history" /></button>
        <button class="chat-icon" type="button" title="新建会话" aria-label="新建会话" @click="createSession"><UiIcon name="plus" /></button>
      </div>
      <div v-if="historyOpen" ref="historyPopover" class="session-history-popover" @keydown.esc.stop="historyOpen = false; historyButton?.focus()">
        <div class="session-search">
          <span><UiIcon name="search" size="14" /></span>
          <input v-model="sessionSearch" placeholder="搜索会话..." aria-label="搜索会话" />
        </div>
        <div class="session-history-list">
          <article
            v-for="session in filteredSessions"
            :key="session.id"
            class="session-history-row"
            :class="{ active: session.id === workspaceSessionId }"
            :data-session-id="session.id"
            role="button"
            tabindex="0"
            @click="selectSession(session.id)"
            @keydown.enter.prevent="selectSession(session.id)"
          >
            <span class="session-history-main">
              <strong>{{ formatSessionDisplayTitle(session.name) }}</strong>
              <span v-if="sessionActivityLabel(session.id)" class="session-activity" :class="{ 'is-waiting': sessionActivities?.[session.id]?.status === 'waiting-approval' }" :title="sessionActivities?.[session.id]?.label" role="status"><span aria-hidden="true">●</span> {{ sessionActivityLabel(session.id) }}</span>
              <small v-if="sessionActivities?.[session.id]?.mode === 'agent'" :title="sessionActivities[session.id].terminalLabel">终端 · {{ sessionActivities[session.id].terminalLabel }}</small>
              <small v-else>{{ session.summary ? `${session.summary} · 来源 ${sessionSourceLabel(session)}` : `来源 · ${sessionSourceLabel(session)}` }}</small>
            </span>
            <span class="session-history-time">{{ sessionTimeLabel(session) }}</span>
            <span class="session-history-actions">
              <button class="icon-button" type="button" title="编辑会话" aria-label="编辑会话" @click.stop="openRenameSessionDialog(session)"><UiIcon name="edit" /></button>
              <button class="icon-button danger" type="button" :disabled="Boolean(sessionActivityLabel(session.id))" :title="sessionActivityLabel(session.id) ? '请先停止该会话的任务' : '删除会话'" aria-label="删除会话" @click.stop="deleteSession(session.id)"><UiIcon name="trash" /></button>
            </span>
          </article>
          <p v-if="filteredSessions.length === 0" class="empty-state">暂无会话</p>
        </div>
      </div>
    </div>
    <Transition name="dialog-motion">
    <div v-if="renamingSession" class="modal-backdrop" role="presentation" @click.self="closeRenameSessionDialog">
      <form class="modal rename-modal" role="dialog" aria-modal="true" aria-label="编辑会话名称" @submit.prevent="submitRenameSession">
        <div class="modal-head">
          <div>
            <strong>编辑会话名称</strong>
            <span>{{ renamingSession.name || '当前会话' }}</span>
          </div>
          <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="closeRenameSessionDialog"><UiIcon name="close" /></button>
        </div>
        <label class="rename-field">
          <span>会话名称</span>
          <input v-model="sessionNameDraft" autofocus maxlength="80" placeholder="输入会话名称" />
        </label>
        <div class="modal-actions">
          <button class="text-button" type="button" @click="closeRenameSessionDialog">取消</button>
          <button class="text-button" type="submit" :disabled="!sessionNameDraft.trim()">保存</button>
        </div>
      </form>
    </div>
    </Transition>
    <Transition name="dialog-motion">
    <CommandPolicyReview
      v-if="aiCommandRiskConfirmOpen"
      :class="{ 'agent-risk-review': agentRiskReviewOpen }"
      :items="commandReviewItems"
      :note="commandReviewNote"
      :agent="agentRiskReviewOpen"
      :explain="explainPendingAiCommandRisk"
      :explain-unavailable="hasUsableConfig ? '' : '暂无可用 AI 配置'"
      :confirm-hint="commandReviewHint"
      @resolve="resolveCommandReview"
      @skip="skipAgentRiskReview"
      @stop="stopAgentRiskReview"
    >
      <template v-if="agentRiskReviewOpen && agentPendingApproval?.proposal.sshRequest && agentPendingApproval.proposal.sshTarget" #context>
        <SshTaskContext :request="agentPendingApproval.proposal.sshRequest" :target="agentPendingApproval.proposal.sshTarget" />
      </template>
      <template #explanation="{ text }"><AiMarkdownMessage :content="text" /></template>
    </CommandPolicyReview>
    </Transition>
    <div class="chat-context" :class="{ expanded: contextOpen }">
      <div class="chat-context-main">
        <span class="chat-target" :title="executionTargetTitle || currentConnectionLabel"><UiIcon name="terminal" size="13" /><span>当前目标 · {{ (executionTargetLabel || currentConnectionLabel).replace(/^当前\s+/, '') }}</span></span>
        <button class="chat-context-toggle" type="button" :title="contextSummaryLabel" :aria-expanded="contextOpen" @click="contextOpen = !contextOpen">
          <span>终端内容 · {{ terminalContextChars.toLocaleString('zh-CN') }} 字符</span>
          <UiIcon :name="contextOpen ? 'arrow-up' : 'arrow-down'" size="12" />
        </button>
      </div>
      <p v-if="aiCommandExecutionNotice" class="chat-inline-notice" role="status" :title="aiCommandExecutionNoticeTitle">{{ aiCommandExecutionNotice }}</p>
      <div v-if="contextOpen" class="chat-context-detail">
        <p class="chat-context-help">仅控制附带的终端内容；对话历史及 Agent 本次工具结果仍保留。</p>
        <span><strong>终端</strong>{{ formatCharacterCount(terminalContext.terminalSnapshot.length) }}</span>
        <span><strong>命令历史</strong>{{ aiContextHistoryCount }}/{{ aiEligibleHistoryCount }} 条</span>
        <span><strong>选中内容</strong>{{ selectedTerminalContext ? formatCharacterCount(selectedTerminalContext.text.length) : '未加入' }}</span>
        <span><strong>上下文</strong>{{ contextStatusLabel }}</span>
        <span v-if="sessionUsage" :title="formatMessageUsageTitle(sessionUsage)"><strong>Token</strong>{{ formatMessageUsageLabel(sessionUsage) }} · {{ sessionUsage.requests }} 次请求</span>
        <span v-if="compactedConversationCount > 0" title="更早的对话已由 AI 压缩为摘要，并继续作为背景提供给模型"><strong>历史压缩</strong>{{ compactedConversationCount }} 条早期消息已并入摘要</span>
      </div>
    </div>
    <div class="chat-viewport">
    <div ref="messageList" class="chat-message-list" tabindex="0" aria-label="对话记录" @scroll="handleMessageScroll">
    <div ref="messageContent" class="chat-message-content">
      <HostKnowledgePanel :model="hostKnowledge" :messages="messages" :task-busy="composerBusy" />
      <AgentInterruptedRuns :runs="interruptedAgentRuns.filter(run => run.messageId !== agentRunMessageId)" :error="checkpointLoadError" :busy="composerBusy" @recover="startAgentRecovery" @reply="replyToAgentTask" />
      <div v-if="!hasUsableConfig" class="chat-empty">
        <span class="chat-empty-badge"><UiIcon name="settings" size="20" /></span>
        <strong class="chat-empty-title">尚未配置 AI 模型</strong>
        <p class="chat-empty-subtitle">添加 OpenAI 兼容或自定义接口后即可开始对话与 Agent 任务。</p>
        <button class="chat-button primary" type="button" @click="emit('configureAi')">管理 AI 配置</button>
      </div>
      <div v-else-if="messages.length === 0" class="chat-empty">
        <span class="chat-empty-badge is-brand"><UiIcon name="ai" size="20" /></span>
        <strong class="chat-empty-title">有什么可以帮你？</strong>
        <p class="chat-empty-subtitle">结合当前终端上下文分析排查，或切换 Agent 逐步执行。</p>
        <div class="chat-quick-prompts">
          <button
            v-for="prompt in QUICK_STARTER_PROMPTS"
            :key="prompt"
            class="chat-quick-prompt"
            type="button"
            :disabled="!canSendMessage"
            @click="applyQuickPrompt(prompt)"
          >
            <span>{{ prompt }}</span>
            <UiIcon name="chevron-right" size="12" />
          </button>
        </div>
      </div>
      <AiMessageItem
        v-for="message in messages"
        :key="message.id"
        :message="message"
        :source="messageSourceLabel(message)"
        :duration="messageAnswerDuration(message) ? formatAnswerDuration(messageAnswerDuration(message)) : ''"
      >
          <div v-if="message.streaming" class="chat-progress" :class="{ 'needs-decision': message.id === currentAssistantMessageId && needsAgentDecision }">
            <span class="chat-progress-dot" />
            {{ message.id === currentAssistantMessageId ? activityLabel : message.mode === 'agent' ? '任务执行中' : message.text ? '正在回复' : '正在思考' }} · {{ formatAnswerDuration(messageAnswerDuration(message)) }}
          </div>
          <AgentTaskProgress v-if="message.mode === 'agent'" :message="message" />
          <AgentWorkLog v-if="message.mode === 'agent'" :message="message">
          <AgentTimeline :message="message" :group-completed="!hasCompletedAgentWork(message)">
            <template #default="{ entry }">
              <AgentStepCard
                v-if="entry.kind === 'tool'"
                :step="entry.step"
                :awaiting-approval="isAwaitingApprovalStep(message, entry.step)"
                :approval-saving="isAwaitingApprovalStep(message, entry.step) && agentApprovalSaving"
                :awaiting-timeout="isAwaitingTimeoutStep(message, entry.step)"
                :proposal="agentPendingApproval?.proposal"
                :timeout-info="agentPendingTimeout?.info"
                :now-ms="agentNowMs"
                :high-risk-armed="agentHighRiskArmed"
                :target-label="messageSourceLabel(message)"
                :failure-detail="stepOwnsError(message) && entry.step.id === failedAgentStep(message)?.id ? message.text : ''"
                :can-restore="Boolean(props.agentFileTools?.edits) && !composerBusy && message.connectionId === props.connectionId"
                :can-retry="stepOwnsError(message) && entry.step.id === failedAgentStep(message)?.id && canRetryMessage(message)"
                :retry-disabled-reason="retryBlockedReason(message)"
                :observation-stopped="message.agentStatus === 'stopped'"
                @execute="resolveAgentApproval('execute')"
                @review-risk="openAgentRiskReview"
                @execute-and-allow="resolveAgentApproval('execute-and-allow')"
                @execute-and-allow-exact="resolveAgentApproval('execute-and-allow-exact')"
                @skip="resolveAgentApproval('skip')"
                @stop="agentPendingApproval ? resolveAgentApproval('stop') : stopAgentRun()"
                @wait="resolveAgentTimeout('wait')"
                @timeout-stop="resolveAgentTimeout('stop')"
                @interrupt="interruptAgentCommand(message, entry.step)"
                @restore="(changeId, path) => startFileRestore(changeId, path)"
                @retry="retryMessage(message)"
                @focus-terminal="emit('focusTerminal')"
              />
              <AiReasoning v-else-if="entry.kind === 'thinking'" :content="entry.text" :legacy="entry.legacy" />
              <AiMarkdownMessage
                v-else
                class="agent-commentary"
                :content="entry.text"
                :interactive-commands="false"
              />
            </template>
          </AgentTimeline>
          </AgentWorkLog>
          <AgentRecoveryReview v-if="message.id === agentRunMessageId && agentPendingRecovery" :review="agentPendingRecovery.review" :saving="agentRecoverySaving" :target-label="messageSourceLabel(message)" @decide="resolveAgentRecovery" />
          <details v-if="message.agentRecovery?.resolutions.length" class="agent-recovery-history">
            <summary>恢复时的核对结论 · {{ message.agentRecovery.resolutions.length }} 项</summary>
            <p v-for="item in message.agentRecovery.resolutions" :key="item.stepId">{{ item.observation }}（依据：{{ item.evidenceStepIds.join('、') }}）</p>
          </details>
          <template v-if="message.mode === 'agent' && message.text && !message.error && !message.streaming">
            <p v-if="isMessageCollapsed(message)" class="chat-response-preview">{{ message.text.slice(0, 400) }}...</p>
            <AiMarkdownMessage v-else :content="message.text" :interactive-commands="false" />
          </template>
          <template v-if="message.agentStatus === 'waiting-input'">
            <AgentTaskReply v-for="run in interruptedAgentRuns.filter(run => run.messageId === message.id && run.state.status === 'waiting-input')" :key="run.runId" :run="run" :busy="composerBusy" @reply="replyToAgentTask" />
          </template>
          <AgentFileChanges v-if="message.mode === 'agent'" :steps="message.agentSteps" :changes="message.agentFileChanges" @inspect="revealAgentFileStep(message, $event)" />
          <div v-if="message.mode === 'agent' && message.agentStatus === 'done' && !message.streaming" class="agent-script-export">
            <button type="button" class="agent-script-export-chip" :disabled="composerBusy || taskScriptLoading" @click="prepareTaskScript(message)">
              <UiIcon name="script" size="13" />
              <span>{{ taskScriptLoading && taskScriptMessageId === message.id ? '读取任务记录…' : '整理为脚本' }}</span>
            </button>
            <p v-if="taskScriptMessageId === message.id && taskScriptError" role="status">{{ taskScriptError }}</p>
            <AgentTaskScript v-if="taskScriptMessageId === message.id && taskScriptSource" :source="taskScriptSource" @create="openTaskScript" @close="taskScriptSource = null" />
          </div>
          <AiReasoning v-if="message.mode !== 'agent' && message.reasoning" :content="message.reasoning" />
          <p v-if="taskSummary(message)" class="chat-task-summary">{{ taskSummary(message) }}</p>
          <p v-if="message.stopReason && message.stopReason !== message.text" class="chat-stop-reason">{{ message.stopReason }}</p>
          <template v-if="aiStreamPartialText(message)">
            <p class="chat-inline-notice">回复已中断，已保留收到的内容。</p>
            <AiMarkdownMessage :content="aiStreamPartialText(message)" :interactive-commands="false" />
          </template>
          <AiErrorNotice
            v-if="message.error && !stepOwnsError(message)"
            :detail="message.text"
            :suggested-command="message.mode === 'agent' ? '' : message.command || ''"
            :can-retry="canRetryMessage(message)"
            :retry-disabled-reason="retryBlockedReason(message)"
            :retry-label="retryButtonLabel(message)"
            :retry-title="retryButtonTitle(message)"
            @retry="retryMessage(message)"
            @execute-command="executeGeneratedCommand($event, message)"
          />
          <p v-if="message.text && !message.error && (message.mode !== 'agent' || message.streaming) && isMessageCollapsed(message)" class="chat-response-preview">{{ message.text.slice(0, 400) }}...</p>
          <AiMarkdownMessage
            v-else-if="message.text && !message.error && (message.mode !== 'agent' || message.streaming)"
            :content="message.text"
            :interactive-commands="message.role === 'assistant' && message.mode !== 'agent'"
            @execute-command="executeGeneratedCommand($event, message)"
          />
        <div v-if="!message.error && shouldCollapseMessage(message)" class="chat-collapse-footer">
          <button class="chat-text-button" type="button" :aria-expanded="isMessageExpanded(message)" @click="toggleMessage(message.id)">
            <span>{{ isMessageExpanded(message) ? '收起回复' : '展开完整回复' }}</span>
            <UiIcon v-if="isMessageExpanded(message)" name="arrow-up" size="13" />
            <UiIcon v-else name="arrow-down" size="13" />
          </button>
        </div>
      </AiMessageItem>
    </div>
    </div>
    <button v-if="!followingLatest" class="chat-latest" type="button" :title="hasNewContent ? '有新内容，回到最新' : '回到最新'" aria-label="回到最新" @click="scrollMessagesToLatest"><UiIcon name="arrow-down" size="13" /><span>{{ hasNewContent ? '有新内容' : '回到最新' }}</span></button>
    </div>
    <div class="chat-composer">
      <div v-if="composerBusy" class="chat-activity" :class="{ 'needs-decision': needsAgentDecision }">
        <span class="chat-activity-stage" role="status"><span class="chat-progress-dot" aria-hidden="true" />{{ activityLabel }}</span>
        <span v-if="activityStepLabel" class="chat-activity-step">{{ activityStepLabel }}</span>
        <span v-if="!agentPreparing" class="chat-activity-time" role="timer" aria-live="off" title="本次总耗时，包含执行命令与等待确认">{{ formatAnswerDuration(answerElapsedSeconds) }}</span>
        <button v-if="needsAgentDecision" type="button" class="chat-text-button chat-activity-jump" :aria-label="agentPendingRecovery ? '查看恢复核对' : agentPendingApproval ? '查看待确认命令' : '查看超时命令'" :title="agentPendingRecovery ? '查看恢复核对' : agentPendingApproval ? '查看待确认命令' : '查看超时命令'" @click="revealActiveStep">查看<UiIcon name="arrow-up" size="12" /></button>
      </div>
      <div v-if="selectedTerminalContext" class="chat-selection">
        <UiIcon name="terminal" size="14" />
        <span>{{ formatSelectedLineRange(selectedTerminalContext) }} · {{ formatCharacterCount(selectedTerminalContext.text.length) }}</span>
        <button class="chat-icon" type="button" title="移除选中上下文" aria-label="移除选中上下文" @click="emit('clearSelection')"><UiIcon name="close" size="13" /></button>
      </div>
      <div v-if="panelMode === 'agent' && agentModeNotice" class="chat-mode-notice">{{ agentModeNotice }}</div>
      <div v-if="panelMode === 'agent' && agentSessionGrantCount" class="chat-selection chat-session-grants">
        <span>本会话已允许 {{ agentSessionGrantCount }} 条完整命令</span>
        <button type="button" class="chat-text-button" @click="revokeSessionCommandGrants">撤销授权</button>
      </div>
      <div class="chat-input-shell" :class="{ 'is-running': composerBusy, 'is-awaiting-decision': needsAgentDecision }" :data-flow="composerFlow">
      <div class="chat-input-aura" aria-hidden="true">
        <span class="chat-input-aura-wash" />
        <span class="chat-input-aura-edge" />
      </div>
      <textarea
        ref="composerInput"
        v-model="askText"
        :disabled="!canSendMessage"
        rows="2"
        :placeholder="composerPlaceholder"
        :title="composerPlaceholder"
        aria-label="询问 AI"
        @focus="historyOpen = false"
        @keydown="handleComposerKeydown"
      />
      <div class="chat-composer-toolbar">
      <div class="chat-mode-switch" role="group" aria-label="AI 模式">
        <button
          type="button"
          :aria-pressed="panelMode === 'chat'"
          :class="{ active: panelMode === 'chat' }"
          :disabled="composerBusy"
          title="普通对话:AI 回答问题并给出可点击执行的命令"
          @click="selectPanelMode('chat')"
        >对话</button>
        <button
          type="button"
          :aria-pressed="panelMode === 'agent'"
          :class="{ active: panelMode === 'agent' }"
          :disabled="composerBusy"
          title="Agent:AI 循环提出命令,经审批在当前终端执行并观察结果"
          @click="selectPanelMode('agent')"
        >Agent</button>
      </div>
      <AiComposerSelect class="chat-config-select" :model-value="selectedConfigId" :options="composerConfigOptions"
        :disabled="composerBusy" :title="aiConfigLabel" label="选择 AI 配置" @update:model-value="emit('selectConfig', $event)" />
      <AiComposerSelect class="chat-reasoning-select" :model-value="activeSession?.reasoningEffort ?? 'inherit'" :options="sessionReasoningOptions"
        :trigger-label="sessionReasoningLabel" :disabled="composerBusy || !workspaceSessionId" :title="sessionReasoningTitle" label="推理强度"
        align-right compact-menu @update:model-value="selectReasoningEffort" />
      <AiComposerSelect class="chat-terminal-context" :model-value="terminalContextMode" :options="terminalContextOptions"
        :icon="terminalContextMode === 'none' ? 'eye-off' : terminalContextMode === 'selection' ? 'file' : 'terminal'"
        :disabled="composerBusy" :title="terminalContextTitle" label="附带终端内容"
        @update:model-value="terminalContextMode = normalizeTerminalContextMode($event)" />
      <button class="chat-icon" type="button" title="管理 AI 配置" aria-label="管理 AI 配置" @click="emit('configureAi')"><UiIcon name="settings" size="14" /></button>
      <AiComposerSelect v-if="panelMode === 'agent' && !composerBusy"
        class="chat-permission-select"
        :model-value="fullAccessNextRun ? 'full-access' : 'default'"
        :options="agentPermissionOptions"
        :icon="fullAccessNextRun ? 'alert' : 'shield'"
        align-right
        show-chevron
        compact-menu
        :disabled="fullAccessConfirming"
        :title="fullAccessNextRun ? '完全权限：仅作用于下一次新建任务' : '默认权限：保留风险检查与逐项审批'"
        label="Agent 执行权限"
        @update:model-value="selectAgentPermission"
      />
      <button
        class="chat-icon chat-send"
        :class="{ 'is-stop': composerBusy }"
        type="button"
        :title="composerBusy ? (agentPreparing || agentRunActive ? '停止任务' : '停止回答') : 'Ctrl+Enter / ⌘+Enter 发送'"
        :aria-label="composerBusy ? '停止' : '发送'"
        :disabled="!composerBusy && (!canSendMessage || !askText.trim())"
        @click="composerPrimaryAction()"
      >
        <UiIcon v-if="composerBusy" name="stop" /><UiIcon v-else name="arrow-up" />
      </button>
      </div>
      </div>
    </div>
  </section>
</template>

<style src="../styles/ai-panel.css" scoped></style>
