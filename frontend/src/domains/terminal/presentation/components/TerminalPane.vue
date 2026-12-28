<script setup lang="ts">
import { useTerminalCapture } from '../../application/useTerminalCapture'
import { useTerminalEvents } from '../../application/useTerminalEvents'
import { useQuickCommands } from '../../application/useQuickCommands'
import { inject, computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import type { IDisposable, ITheme } from '@xterm/xterm'
import { readText as readClipboardText, writeText as writeClipboardText } from '@tauri-apps/api/clipboard'
import '@xterm/xterm/css/xterm.css'
import { connectProfile, connectLocalTerminal, forgetAiTermKnownHost, disconnectTerminal, terminalResize, terminalSessionActive, terminalWrite } from '../../infrastructure/api'
import { saveConnectionProfile } from '../../../connections/infrastructure/api'
import { createDefaultUserSettings } from '../../../settings/index'
import type { AuthEndpoint, ConnectionProfile } from '../../../connections/types'
import type { CommandHistoryEntry, CommandRecordedEvent, TerminalInputEvent, TerminalInputSyncState, TerminalInputWriteFailureEvent, TerminalInputWriteSource, TerminalOutputDeltaEvent, TerminalOutputEvent, TerminalSelectionEvent } from '../../domain/events'
import { createInternalTerminalOutputFilter } from '../../domain/internalTerminalOutput'
import { createSentinelDisplayFilter } from '../../domain/sentinelDisplayFilter'
import { isTerminalProtocolResponse } from '../../domain/terminalProtocolResponse'
import { isInternalTerminalCommand, wrapInternalTerminalCommand } from '../../domain/internalTerminalCommand'
import { isSensitiveCommand } from '../../../../shared/security/commandPrivacy'
import { attachShellIntegration } from '../../domain/shellIntegration'
import type { AttachedShellIntegration } from '../../domain/shellIntegration'





import { desktopPlatform, isWindowsPlatform } from '../../../../shared/platform/platform'
import { resolveTerminalFontFamily } from '../../domain/terminalFont'
import { loadTerminalFonts } from '../../application/terminalFontLoading'
import UiIcon from '../../../../shared/ui/UiIcon.vue'

import type { CommandIntent, CommandIntentReference, ExecutionTarget } from '../../../../shared/security/commandPolicy'
import * as commandPolicy from '../../infrastructure/commandPolicy'
import { commandReviewerKey } from '../../application/useCommandPolicyReview'
import { createReadyAgentCommand } from '../../domain/deferredAgentCommand'
import { parseCommandContext } from '../../domain/commandContext'

const reviewCommand = inject(commandReviewerKey, undefined)
const platform = desktopPlatform()
const defaultTerminalSettings = createDefaultUserSettings(platform)
const terminalTypographyOptions = isWindowsPlatform()
  ? { lineHeight: 1.25, letterSpacing: 0, fontWeight: '400' as const, fontWeightBold: '600' as const }
  : platform === 'linux'
    ? { lineHeight: 1, letterSpacing: 0, fontWeight: '400' as const, fontWeightBold: '600' as const }
    : { lineHeight: 1.15, letterSpacing: 0, fontWeight: 'normal' as const, fontWeightBold: 'bold' as const }

type TerminalRuntimeStatus = 'idle' | 'connecting' | 'local' | 'remote' | 'sftp' | 'preview' | 'error'
type TerminalSessionKind = 'local' | 'remote' | 'sftp' | 'preview'
type CompletionSuggestionSource = 'pinned' | 'system' | 'history' | 'session'
type TerminalTheme = 'midnight' | 'tokyo-night' | 'catppuccin' | 'one-dark' | 'matrix' | 'light'
type TerminalInputTrackResult = 'idle' | 'changed' | 'submitted'
type TerminalInputContext = 'shell' | 'sensitive' | 'unknown'
type TerminalCommandReadiness = 'ready' | 'line-busy' | 'shell-busy' | 'unavailable'

interface TerminalVisualSettings {
  terminalFontFamily: string
  terminalFontSize: number
  terminalTheme: TerminalTheme
  debugMode?: boolean
}

interface TerminalInputBatch {
  intent?: CommandIntentReference
  generation: number
  sessionId: string
  data: string
  source: TerminalInputWriteSource
  sourceTerminalId?: string
  commits: Array<() => void>
  failures: Array<(error: unknown) => void>
}

interface PendingTerminalInput {
  generation: number
  data: string
}

interface DeferredCommandCapture {
  promptText: string
  startLine: number
}

interface PreparedTerminalInputOptions {
  intent?: CommandIntentReference
  source: TerminalInputWriteSource
  sourceTerminalId?: string
  submittedCommands?: readonly string[]
  preserveFocus?: boolean
  onWritten?: () => void
  onWriteFailed?: (error: unknown) => void
}

type ShellPromptKind = 'powershell' | 'cmd' | 'posix' | 'generic' | 'bare'

interface ShellPromptSignature {
  kind: ShellPromptKind
  identity: string
  sigil: string
}

interface SshHostKeyTarget {
  host: string
  port: number
  label: string
}
interface CompletionSuggestion {
  command: string
  source: CompletionSuggestionSource
  count?: number
}

const props = defineProps<{
  terminalId: string
  active: boolean
  /** Agent 正在使用此终端时，屏蔽所有人工输入和普通命令派发。 */
  agentControlled?: boolean
  profile?: ConnectionProfile
  connectRequest: number
  commandHistory: CommandHistoryEntry[]
  terminalSettings?: TerminalVisualSettings
  appTheme?: 'dark' | 'light'
}>()

const emit = defineEmits<{
  terminalOutput: [event: TerminalOutputEvent]
  terminalProtocolOutput: [event: TerminalOutputDeltaEvent]
  terminalSelection: [event: TerminalSelectionEvent]
  terminalInput: [event: TerminalInputEvent]
  terminalInputWriteFailed: [event: TerminalInputWriteFailureEvent]
  commandRecorded: [event: CommandRecordedEvent]
  statusChanged: [terminalId: string, status: TerminalRuntimeStatus]
  profileUpdated: [profileId: string]
}>()

const terminalHost = ref<HTMLDivElement | null>(null)
const terminalBodyWrap = ref<HTMLDivElement | null>(null)
const terminalCompletion = ref<HTMLDivElement | null>(null)
const quickCommandSettingsButton = ref<HTMLButtonElement | null>(null)
let terminal: Terminal | undefined
let terminalDisposed = false
let terminalAppearanceVersion = 0
let fitAddon: FitAddon | undefined
let webglAddon: WebglAddon | undefined
let sessionId = ''
const { attachTerminalEvents, detachTerminalEvents } = useTerminalEvents({
  sessionId: () => sessionId,
  ingestTerminalOutput,
  captureOutput: data => ingestCaptureOutput(data),
  handleTerminalSessionClosed
})
let connectionAttempt = 0
let resizeObserver: ResizeObserver | undefined
// Leave one cell unused so fractional font metrics and a stable scrollbar gutter
// cannot clip the glyph rendered in the last PTY column.
const TERMINAL_SAFE_COLUMN_MARGIN = 1
const TERMINAL_RECONNECT_HINT = '按 Ctrl+R 重新连接终端。'
let terminalFitFrame = 0
let terminalScrollFrame = 0
let scrollAfterParse = false
let terminalAttributeResetSent = false
let forcePtyResizeOnNextFit = false
let dataDisposable: IDisposable | undefined
let writeParsedDisposable: IDisposable | undefined
let selectionDisposable: IDisposable | undefined
let selectionRenderDisposable: IDisposable | undefined
let terminalSelectionNormalizing = false
let terminalOutputBuffer = ''
const internalOutputFilter = createInternalTerminalOutputFilter({ debug: () => props.terminalSettings?.debugMode === true })
const sentinelDisplayFilter = createSentinelDisplayFilter()
let internalOutputTimer: number | undefined
let terminalProtocolSequence = 0
let terminalOutputEmitTimer: number | undefined
const TERMINAL_OUTPUT_EMIT_INTERVAL = 200
const TERMINAL_OUTPUT_BUFFER_LIMIT = 1_500_000
let selectionCopyTimer: number | undefined
const SELECTION_COPY_DEBOUNCE = 150
let inputCommandBuffer = ''
let inputCommandCursor = 0
let inputCommandReliable = true
let lastTrackedUserInputAt = 0
let terminalInputContext: TerminalInputContext = 'unknown'
let shellPromptText = ''
let shellPromptSignature: ShellPromptSignature | undefined
let shellPromptDiscoveryOpen = true
let shellCommandAwaitingPrompt = false
let applicationPromptPending: { markers: boolean } | undefined
let terminalWasInAlternateBuffer = false
let pendingTrackedCommands: string[] = []
let pendingDeferredCommandCaptures: DeferredCommandCapture[] = []
let completionDebounceTimer: number | undefined
let completionSuppressedForHistoryNavigation = false
let shellIntegrationAttachment: AttachedShellIntegration | undefined
let sessionIntegrationAttempted = -1
let sessionIntegrationScheduled = false
const { agentCaptureMode, agentCapturePreparing, agentCaptureSupported, ensureAgentCapture, ensureBracketedCapture, runCommandAndCapture, ingestCaptureOutput, abortActiveCapture, invalidateCaptureCapability } = useTerminalCapture({
  getSessionId: () => sessionId,
  bracketedPasteEnabled: () => terminal?.modes.bracketedPasteMode === true,
  getShellIntegration: () => shellIntegrationAttachment,
  commandExecutionReadiness,
  // Native production capture only accepts backend-owned operations.
  executeCommand: () => false,
  dispatchIntent: (intent, failed, timeoutMs) => dispatchPreparedCommand(intent, failed, undefined, timeoutMs),
  finishInternalOutput: intent => finishFileInput(intent.terminalInput),
  prepareProbe: async probe => commandPolicy.prepareTerminalProbe(await commandPolicy.commandExecutionTarget(sessionId), probe),
  cancelIntent: intent => commandPolicy.cancelCommandIntent(intent.reference),
  // Queue behind the command dispatch, bound to this session and never synced
  // to other terminals. The capture keeps observing actual completion.
  resumeCapturedOutput: intent => { if (intent.capture.kind === 'sentinel') releaseSentinelPendingOutput() },
  interruptCommand: () => {
    if (!terminalBackendInputReady()) return false
    return enqueueTerminalInput('\x03', 'direct')
  },
  enableShellIntegration: () => shellIntegrationInjectionEnabled() && activeSessionProfile.value?.shellIntegration !== false,
  onCaptureCancelled: () => {
    if (shellIntegrationInputActive()) applicationPromptPending = undefined
  }
})
let pendingInputControlSequence = ''
let terminalInputGeneration = 0
let terminalInputReady = false
let failedTerminalInputGeneration: number | undefined
const terminalInputQueue: TerminalInputBatch[] = []
const terminalInputPumpGenerations = new Set<number>()
const pendingPreReadyTerminalInput: PendingTerminalInput[] = []
const PRE_READY_INPUT_LIMIT = 64 * 1024
let pendingPreReadyTerminalInputSize = 0
const pendingTerminalProtocolResponses: string[] = []
const deferredCommandCaptureTimers = new Set<number>()
let lastRightClickPasteAt = 0
let quickCommandBarNoticeTimer: number | undefined
const status = ref<TerminalRuntimeStatus>('idle')
const terminalSize = ref({ cols: 80, rows: 24 })
const activeSession = ref<TerminalSessionKind>('local')
const activeSessionProfile = ref<ConnectionProfile | undefined>(undefined)
const terminalCompletionOpen = ref(false)
const completionSuggestions = ref<CompletionSuggestion[]>([])
const selectedCompletionIndex = ref(-1)
const completionPrefixLength = ref(0)
const completionPlacement = ref<'above' | 'below'>('below')
const completionPositionStyle = ref<Record<string, string>>({ left: '8px', top: '8px', width: 'min(430px, calc(100% - 16px))' })
const localCommandHistory = ref<string[]>([])
const { DEFAULT_QUICK_COMMANDS, QUICK_COMMAND_STORAGE_KEY_PREFIX, QUICK_COMMAND_LIMIT, QUICK_COMMANDS_CHANGED_EVENT, quickCommands, quickCommandSettingsOpen, quickCommandItems, quickCommandRecommendations, quickCommandResetConfirm, quickCommandNotice, quickCommandError, loadQuickCommands, persistQuickCommands, handleQuickCommandsChanged, quickCommandStorageKey, safeQuickCommandList, normalizeQuickCommandList, normalizedQuickCommandItems, quickCommandEnabledCount, quickCommandHasBlockingIssues, quickCommandCanSave, syncQuickCommandItems, quickCommandDuplicate, quickCommandStatus, shouldShowQuickCommandMessage, addQuickCommandItem, removeQuickCommandItem, moveQuickCommandItem, handleQuickCommandSettingsPointerDown, openQuickCommandSettings, closeQuickCommandSettings, saveQuickCommandSettings, commitQuickCommands, pinQuickCommand, resetQuickCommandDraft, confirmResetQuickCommandDraft, cancelResetQuickCommandDraft, addQuickCommandRecommendation, appendQuickCommandRecommendations, replaceQuickCommandsWithRecommendations, quickCommandHistorySeed, isHighRiskQuickCommand, localQuickCommandRecommendations, recommendQuickCommandsFromHistory } = useQuickCommands({ props, terminalCompletionOpen, historyCommandSuggestions, refreshCompletionSuggestions })
const COMPLETION_DEBOUNCE_MS = 400
const COMPLETION_LIMIT = 6
const quickCommandBarNotice = ref('')
const sshAuthPromptOpen = ref(false)
const sshAuthPassword = ref('')
const sshAuthError = ref('')
const sshAuthSaving = ref(false)
const sshAuthFailedDetail = ref('')
const sshHostKeyPromptOpen = ref(false)
const sshHostKeySaving = ref(false)
const sshHostKeyError = ref('')
const sshHostKeyFailedDetail = ref('')
const sshHostKeyKnownHosts = ref('')
const sshHostKeyTarget = ref<SshHostKeyTarget | undefined>(undefined)
function startConnectionAttempt() {
  connectionAttempt += 1
  return connectionAttempt
}

function isCurrentConnectionAttempt(attempt: number) {
  return attempt === connectionAttempt
}

function createTerminalSessionId(kind: TerminalSessionKind) {
  const suffix = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `${kind}-${props.terminalId}-${suffix}`
}

function emitTerminalStatus(value = status.value) {
  emit('statusChanged', props.terminalId, value)
}

function cloneConnectionProfile(profile: ConnectionProfile): ConnectionProfile {
  return JSON.parse(JSON.stringify(profile)) as ConnectionProfile
}

function sshAuthTargetLabel(_profile?: ConnectionProfile) {
  return 'SSH 服务器'
}

function shouldAskForSshPassword(error: unknown) {
  if (!props.profile || isSftpProfile(props.profile)) return false
  const message = formatError(error)
  return (
    message.includes('password: no saved password') ||
    message.includes('SSH \u8ba4\u8bc1\u5931\u8d25') ||
    message.includes('Authentication failed') ||
    message.includes('no saved password')
  )
}

function openSshAuthPrompt(detail: string) {
  sshAuthFailedDetail.value = detail
  sshAuthPassword.value = ''
  sshAuthError.value = ''
  sshAuthSaving.value = false
  sshAuthPromptOpen.value = true
  void nextTick(() => {
    const input = document.querySelector<HTMLInputElement>('.ssh-auth-modal input[type="password"]')
    input?.focus()
  })
}

function closeSshAuthPrompt() {
  if (sshAuthSaving.value) return
  sshAuthPromptOpen.value = false
  sshAuthPassword.value = ''
  sshAuthError.value = ''
}

async function submitSshAuthPassword() {
  if (!props.profile) return
  const password = sshAuthPassword.value
  if (!password) {
    sshAuthError.value = '\u8bf7\u8f93\u5165\u5bc6\u7801'
    return
  }
  sshAuthSaving.value = true
  sshAuthError.value = ''
  try {
    const updated = cloneConnectionProfile(props.profile)
    const endpoint = updated.target
    updated.jumpMode = 'direct'
    updated.menuProfileId = ''
    updated.fileTransferMode = 'auto'
    endpoint.authMode = 'password'
    endpoint.password = password
    await saveConnectionProfile(updated)
    emit('profileUpdated', updated.id)
    sshAuthPromptOpen.value = false
    sshAuthPassword.value = ''
    await connectRemote()
  } catch (error) {
    sshAuthError.value = formatError(error)
  } finally {
    sshAuthSaving.value = false
  }
}

function shouldAskForSshHostKeyReset(error: unknown) {
  const message = formatError(error)
  return message.includes('SSH host key verification failed') && message.includes('AI Term known_hosts')
}

function endpointPort(endpoint: AuthEndpoint) {
  return endpoint.port ?? 22
}

function endpointHostPort(endpoint: AuthEndpoint) {
  return `${endpoint.host}:${endpointPort(endpoint)}`
}

function endpointLabelForHostKey(endpoint: AuthEndpoint) {
  const username = endpoint.username?.trim()
  return `${username ? `${username}@` : ''}${endpointHostPort(endpoint)}`
}

function endpointMatchesHostKeyDetail(endpoint: AuthEndpoint, detail: string) {
  const host = endpoint.host?.trim()
  if (!host) return false
  return detail.includes(endpointLabelForHostKey(endpoint)) || detail.includes(endpointHostPort(endpoint))
}

function resolveSshHostKeyTarget(detail: string): SshHostKeyTarget | undefined {
  const profile = activeSessionProfile.value ?? props.profile
  if (!profile) return undefined
  const candidates = [profile.target, profile.gateway].filter((endpoint) => endpoint.host?.trim())
  const endpoint = candidates.find((candidate) => endpointMatchesHostKeyDetail(candidate, detail)) ?? candidates[0]
  if (!endpoint) return undefined
  return {
    host: endpoint.host.trim(),
    port: endpointPort(endpoint),
    label: endpointLabelForHostKey(endpoint)
  }
}

function extractKnownHostsPath(detail: string) {
  return detail.match(/Known hosts:\s*([^\r\n]+)/)?.[1]?.trim() ?? ''
}

function openSshHostKeyPrompt(detail: string) {
  const target = resolveSshHostKeyTarget(detail)
  if (!target) return
  sshHostKeyTarget.value = target
  sshHostKeyFailedDetail.value = detail
  sshHostKeyKnownHosts.value = extractKnownHostsPath(detail)
  sshHostKeyError.value = ''
  sshHostKeySaving.value = false
  sshHostKeyPromptOpen.value = true
}

function closeSshHostKeyPrompt() {
  if (sshHostKeySaving.value) return
  sshHostKeyPromptOpen.value = false
  sshHostKeyError.value = ''
}

async function confirmSshHostKeyReset() {
  const target = sshHostKeyTarget.value
  if (!target) return
  sshHostKeySaving.value = true
  sshHostKeyError.value = ''
  try {
    const removed = await forgetAiTermKnownHost(target.host, target.port)
    sshHostKeyPromptOpen.value = false
    const notice = removed > 0
      ? `\r\n[AI Term] 已移除 ${target.label} 的旧主机密钥记录，正在重新连接。\r\n`
      : `\r\n[AI Term] 没有找到 ${target.label} 的旧主机密钥记录，正在重新连接。\r\n`
    ingestTerminalOutput(notice, true)
    await connectRemote()
  } catch (error) {
    sshHostKeyError.value = formatError(error)
  } finally {
    sshHostKeySaving.value = false
  }
}

function systemCommandSuggestions() {
  const common = ['cd', 'ls', 'pwd', 'cat', 'grep', 'find', 'mkdir', 'touch', 'cp', 'mv', 'rm', 'echo', 'curl', 'wget', 'ssh', 'scp', 'rsync', 'tar', 'chmod', 'chown', 'ps', 'top', 'htop', 'kill', 'df -h', 'du -sh', 'free -m', 'ping', 'git status', 'git pull', 'git checkout', 'git log --oneline', 'docker ps', 'docker logs', 'kubectl get pods']
  const windows = ['dir', 'cd', 'cls', 'type', 'copy', 'move', 'del', 'findstr', 'where', 'tasklist', 'taskkill', 'ipconfig', 'netstat -ano', 'powershell', 'Get-Process', 'Get-Service', 'Get-ChildItem']
  const shellKind = shellPromptSignature?.kind
  if (shellKind === 'powershell' || shellKind === 'cmd') return [...windows, 'git status', 'docker ps']
  if (activeSession.value === 'remote') {
    return ['systemctl status', 'journalctl -xe', 'ss -tulpn', 'ip addr', ...common]
  }
  if (shellKind === 'posix') {
    return ['systemctl status', 'journalctl -xe', 'ss -tulpn', 'ip addr', ...common]
  }
  const platform = `${navigator.platform} ${navigator.userAgent}`.toLowerCase()
  if (platform.includes('win')) {
    return [...windows, 'wmic cpu get loadpercentage', ...common]
  }
  if (platform.includes('mac')) {
    return ['brew update', 'brew upgrade', 'open .', 'pbcopy', 'pbpaste', 'sw_vers', 'system_profiler', ...common]
  }
  return ['apt update', 'apt list --upgradable', 'systemctl status', 'journalctl -xe', 'ss -tulpn', 'ip addr', ...common]
}

function historyCommandSuggestions() {
  const persisted = props.commandHistory.map((entry) => entry.command)
  const persistedCommands = new Set(persisted)
  return [...persisted, ...localCommandHistory.value.filter((command) => !persistedCommands.has(command))]
}
function buildCompletionSuggestions(prefix = completionInputLine().trimStart()) {
  const normalizedPrefix = prefix.toLowerCase()
  const historyStats = new Map<string, { command: string; count: number; source: CompletionSuggestionSource; lastIndex: number; lastExitCode?: number }>()
  const matchesPrefix = (command: string) => !normalizedPrefix || command.toLowerCase().startsWith(normalizedPrefix)
  const addHistory = (command: string, source: CompletionSuggestionSource, index: number, exitCode?: number) => {
    const value = command.trim()
    if (!value || isSensitiveCommand(value)) return
    if (!matchesPrefix(value)) return
    const current = historyStats.get(value)
    if (current) {
      current.count += 1
      if (index >= current.lastIndex) {
        current.lastIndex = index
        current.lastExitCode = exitCode
      }
      if (source === 'session') current.source = source
      return
    }
    historyStats.set(value, { command: value, count: 1, source, lastIndex: index, lastExitCode: exitCode })
  }

  const historyCommandKeys = new Set<string>()
  props.commandHistory.forEach((entry, index) => {
    const key = entry.command.trim()
    if (key) historyCommandKeys.add(key)
    addHistory(entry.command, 'history', index, entry.exitCode)
  })
  localCommandHistory.value.forEach((command, index) => {
    const value = command.trim()
    if (historyCommandKeys.has(value)) {
      const persisted = historyStats.get(value)
      if (persisted) persisted.source = 'session'
      return
    }
    addHistory(command, 'session', props.commandHistory.length + index)
  })

  const pinnedSuggestions = quickCommands.value
    .map((command) => command.trim())
    .filter((command) => command && !isSensitiveCommand(command) && matchesPrefix(command))
    .map((command) => {
      const history = historyStats.get(command)
      historyStats.delete(command)
      return { command, source: 'pinned' as CompletionSuggestionSource, count: history?.count ?? 0 }
    })

  // 最近一次执行失败(退出码非 0)的命令排在同频次的成功命令之后
  const lastRunFailed = (entry: { lastExitCode?: number }) =>
    entry.lastExitCode !== undefined && entry.lastExitCode !== 0 ? 1 : 0
  const historySuggestions = [...historyStats.values()]
    .sort((a, b) => b.count - a.count || lastRunFailed(a) - lastRunFailed(b) || b.lastIndex - a.lastIndex || a.command.localeCompare(b.command))
    .map(({ command, source, count }) => ({ command, source, count }))

  const seen = new Set([
    ...pinnedSuggestions.map((suggestion) => suggestion.command),
    ...historySuggestions.map((suggestion) => suggestion.command)
  ])
  const systemSuggestions = systemCommandSuggestions()
    .map((command) => command.trim())
    .filter((command) => command && matchesPrefix(command) && !seen.has(command))
    .map((command) => ({ command, source: 'system' as CompletionSuggestionSource, count: 0 }))

  return [...pinnedSuggestions, ...historySuggestions, ...systemSuggestions].slice(0, COMPLETION_LIMIT)
}

function refreshCompletionSuggestions() {
  if (!canOfferCompletion() || !completionInputLine().trim()) {
    closeCompletion()
    return
  }
  completionSuggestions.value = buildCompletionSuggestions()
  selectedCompletionIndex.value = -1
  completionPrefixLength.value = completionInputLine().trimStart().length
  terminalCompletionOpen.value = completionSuggestions.value.length > 0
  if (terminalCompletionOpen.value) scheduleCompletionPosition()
}

function clearCompletionTimer() {
  if (completionDebounceTimer === undefined) return
  window.clearTimeout(completionDebounceTimer)
  completionDebounceTimer = undefined
}

function scheduleCompletionSuggestions() {
  clearCompletionTimer()
  if (!canOfferCompletion() || !completionInputLine().trim()) {
    closeCompletion()
    return
  }
  completionDebounceTimer = window.setTimeout(() => {
    completionDebounceTimer = undefined
    refreshCompletionSuggestions()
  }, COMPLETION_DEBOUNCE_MS)
}

function updateCompletionAfterInput(result: TerminalInputTrackResult) {
  if (result === 'submitted') {
    closeCompletion()
    return
  }
  if (result === 'changed') {
    completionSuppressedForHistoryNavigation = false
    scheduleCompletionSuggestions()
  }
}

function closeCompletion() {
  clearCompletionTimer()
  terminalCompletionOpen.value = false
  completionSuggestions.value = []
  selectedCompletionIndex.value = -1
  completionPrefixLength.value = 0
}

function completionSourceLabel(source: CompletionSuggestionSource) {
  if (source === 'pinned') return '固定'
  if (source === 'system') return '系统'
  if (source === 'history') return '历史'
  return '当前'
}

function scheduleCompletionPosition() {
  void nextTick(() => {
    window.requestAnimationFrame(positionTerminalCompletion)
  })
}

function positionTerminalCompletion() {
  const wrap = terminalBodyWrap.value
  const host = terminalHost.value
  const popup = terminalCompletion.value
  const screen = host?.querySelector<HTMLElement>('.xterm-screen')
  if (!terminal || !wrap || !popup || !screen || !terminalCompletionOpen.value) return

  const wrapRect = wrap.getBoundingClientRect()
  const screenRect = screen.getBoundingClientRect()
  if (!wrapRect.width || !wrapRect.height || !screenRect.width || !screenRect.height) return

  const cellWidth = screenRect.width / Math.max(1, terminal.cols)
  const cellHeight = screenRect.height / Math.max(1, terminal.rows)
  const cursorX = Math.max(0, Math.min(terminal.cols - 1, terminal.buffer.active.cursorX))
  const cursorY = Math.max(0, Math.min(terminal.rows - 1, terminal.buffer.active.cursorY))
  const cursorLeft = screenRect.left - wrapRect.left + cursorX * cellWidth
  const cursorTop = screenRect.top - wrapRect.top + cursorY * cellHeight
  const maxWidth = Math.max(1, Math.min(430, wrap.clientWidth - 16))
  const popupHeight = popup.offsetHeight
  const popupWidth = Math.min(popup.offsetWidth || maxWidth, maxWidth)
  const gap = 6
  const spaceAbove = cursorTop
  const spaceBelow = wrap.clientHeight - cursorTop - cellHeight
  const placement = spaceBelow >= popupHeight + gap || spaceBelow >= spaceAbove ? 'below' : 'above'
  const maxLeft = Math.max(8, wrap.clientWidth - popupWidth - 8)
  const left = Math.min(Math.max(8, cursorLeft), maxLeft)
  const desiredTop = placement === 'below'
    ? cursorTop + cellHeight + gap
    : cursorTop - popupHeight - gap
  const top = Math.min(Math.max(8, desiredTop), Math.max(8, wrap.clientHeight - popupHeight - 8))

  completionPlacement.value = placement
  completionPositionStyle.value = {
    left: `${left}px`,
    top: `${top}px`,
    width: `${maxWidth}px`
  }
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!terminalCompletionOpen.value) return
  const target = event.target instanceof Node ? event.target : null
  if (target && terminalBodyWrap.value?.contains(target)) return
  closeCompletion()
}

function acceptCompletionSuggestion(suggestion: CompletionSuggestion) {
  if (!suggestion) return false
  const current = completionInputLine().trimStart()
  if (!suggestion.command.toLowerCase().startsWith(current.toLowerCase())) return false
  const tail = suggestion.command.slice(current.length)
  if (!tail) {
    closeCompletion()
    return false
  }
  if (tail && !sendInteractiveTerminalInput(tail)) return false
  closeCompletion()
  return true
}

function isHistoryNavigationInput(data: string) {
  return data === '\x1b[A' || data === '\x1bOA' || data === '\x1b[B' || data === '\x1bOB'
}

function moveCompletionSelection(delta: number) {
  const count = completionSuggestions.value.length
  if (!count) return
  const current = selectedCompletionIndex.value
  selectedCompletionIndex.value = current < 0
    ? (delta > 0 ? 0 : count - 1)
    : (current + delta + count) % count
  void nextTick(() => {
    terminalCompletion.value
      ?.querySelectorAll<HTMLElement>('[role="option"]')[selectedCompletionIndex.value]
      ?.scrollIntoView({ block: 'nearest' })
  })
}

function handleCompletionInput(data: string) {
  if (!terminalCompletionOpen.value) return false
  if (data === '\x1b') {
    closeCompletion()
    return true
  }
  if (data === '\x1b[B' || data === '\x1bOB') {
    moveCompletionSelection(1)
    return true
  }
  if (data === '\x1b[A' || data === '\x1bOA') {
    // 未选中任何项时按 ↑ 仍走 shell 历史;进入列表后 ↑ 在首项回到未选中态
    if (selectedCompletionIndex.value < 0) {
      completionSuppressedForHistoryNavigation = true
      closeCompletion()
      return false
    }
    if (selectedCompletionIndex.value === 0) {
      selectedCompletionIndex.value = -1
      return true
    }
    moveCompletionSelection(-1)
    return true
  }
  if ((data === '\r' || data === '\n') && selectedCompletionIndex.value >= 0) {
    const suggestion = completionSuggestions.value[selectedCompletionIndex.value]
    if (suggestion && acceptCompletionSuggestion(suggestion)) return true
  }
  closeCompletion()
  return false
}

function renderIdlePrompt(term: Terminal) {
  term.reset()
  term.writeln('No active shell.')
  term.writeln('Use New Local Shell to start a local terminal.')
  term.writeln('')
  scrollTerminalToBottom()
}

function isSftpProfile(profile?: ConnectionProfile) {
  return profile?.fileTransferMode === 'sftp-direct' || profile?.fileTransferMode === 'sftp-gateway'
}

function terminalHostIsMeasurable(element: HTMLElement) {
  return props.active && element.clientWidth > 0 && element.clientHeight > 0
}

function currentTerminalSize() {
  syncTerminalSize()
  return terminal ? { cols: terminal.cols, rows: terminal.rows } : terminalSize.value
}

function scrollTerminalToBottom() {
  if (terminalScrollFrame) return
  terminalScrollFrame = window.requestAnimationFrame(() => {
    terminalScrollFrame = 0
    terminal?.scrollToBottom()
  })
}

function terminalIsPinnedToBottom() {
  if (!terminal) return true
  const buffer = terminal.buffer.active
  return buffer.viewportY >= buffer.baseY - 1
}

function writeTerminalView(data: string, forceScroll = false) {
  if (!terminal || !data) return
  terminalAttributeResetSent = false
  scrollAfterParse ||= forceScroll || terminalIsPinnedToBottom()
  terminal.write(data)
}

// xterm calls onWriteParsed at most once per frame. Keep byte parsing immediate,
// but avoid re-reading the same screen and scheduling layout for every chunk.
function afterTerminalWriteParsed() {
  if (scrollAfterParse) scrollTerminalToBottom()
  scrollAfterParse = false
  updateTerminalInputContextFromOutput(true)
  if (shellIntegrationInputActive()) {
    // 集成模式下输入内容以屏幕回显为准:回显落地后再评估是否弹补全,
    // Tab 补全、autosuggestion、历史翻找造成的行内容变化都会经过这里
    if (shellIntegrationCommandLine().trim()) {
      scheduleCompletionSuggestions()
    } else if (terminalCompletionOpen.value) {
      closeCompletion()
    }
  } else if (recoverTrackedTerminalInputFromRenderedLine()) {
    scheduleCompletionSuggestions()
  }
  if (terminalCompletionOpen.value) scheduleCompletionPosition()
  scheduleSessionIntegration()
}

function scheduleSessionIntegration() {
  if (sessionIntegrationScheduled || sessionIntegrationAttempted === terminalInputGeneration
      || activeSession.value !== 'remote' || status.value !== 'remote'
      || !shellIntegrationInjectionEnabled() || activeSessionProfile.value?.shellIntegration === false
      || ['powershell', 'cmd'].includes(shellPromptSignature?.kind ?? '')
      || commandExecutionReadiness() !== 'ready') return
  const generation = terminalInputGeneration
  sessionIntegrationScheduled = true
  void nextTick(() => {
    sessionIntegrationScheduled = false
    if (generation !== terminalInputGeneration || commandExecutionReadiness() !== 'ready') return
    sessionIntegrationAttempted = generation
    void ensureAgentCapture().catch(() => { /* Availability is retried when an Agent task starts. */ })
  })
}

function syncTerminalSize(forcePtyResize = false) {
  if (!terminal || !fitAddon || !terminalHost.value || !terminalHostIsMeasurable(terminalHost.value)) return
  const wasPinnedToBottom = terminalIsPinnedToBottom()
  const buffer = terminal.buffer.active
  let viewportLine = buffer.viewportY
  while (viewportLine > 0 && buffer.getLine(viewportLine)?.isWrapped) viewportLine -= 1
  const viewportCellOffset = (buffer.viewportY - viewportLine) * terminal.cols
  // Anchor the logical line so reflow above it and height changes cannot shift
  // the history being read. The start of a wrapped line survives width changes.
  const viewportMarker = wasPinnedToBottom ? undefined : terminal.registerMarker(viewportLine - buffer.baseY - buffer.cursorY)
  const previous = { cols: terminal.cols, rows: terminal.rows }
  const proposed = fitAddon.proposeDimensions()
  try {
    if (proposed) {
      const cols = Math.max(2, proposed.cols - TERMINAL_SAFE_COLUMN_MARGIN)
      const rows = Math.max(1, proposed.rows)
      if (cols !== terminal.cols || rows !== terminal.rows) terminal.resize(cols, rows)
    } else {
      fitAddon.fit()
    }
    if (wasPinnedToBottom) scrollTerminalToBottom()
    else if (viewportMarker) {
      terminal.scrollToLine(viewportMarker.isDisposed ? 0 : viewportMarker.line + Math.floor(viewportCellOffset / terminal.cols))
    }
  } finally {
    viewportMarker?.dispose()
  }
  const size = { cols: terminal.cols, rows: terminal.rows }
  const changed = size.cols !== previous.cols || size.rows !== previous.rows
  if (terminalSize.value.cols !== size.cols || terminalSize.value.rows !== size.rows) terminalSize.value = size
  if (sessionId && (changed || forcePtyResize)) {
    void terminalResize(sessionId, size.cols, size.rows)
  }
  if (forcePtyResize) terminal.refresh(0, terminal.rows - 1)
  if (terminalCompletionOpen.value) scheduleCompletionPosition()
}

function scheduleTerminalSizeSync(forcePtyResize = false) {
  forcePtyResizeOnNextFit ||= forcePtyResize
  if (terminalFitFrame) return
  terminalFitFrame = window.requestAnimationFrame(() => {
    terminalFitFrame = 0
    const force = forcePtyResizeOnNextFit
    forcePtyResizeOnNextFit = false
    syncTerminalSize(force)
  })
}

function emitTerminalSnapshot() {
  if (terminalOutputEmitTimer !== undefined) {
    window.clearTimeout(terminalOutputEmitTimer)
    terminalOutputEmitTimer = undefined
  }
  emit('terminalOutput', {
    terminalId: props.terminalId,
    snapshot: terminalOutputBuffer
  })
}

// Coalesce the full-snapshot broadcast: high-output commands fire the data
// handler dozens–hundreds of times/sec, and each emit fans a ~1.5 MB string
// out to the parent and every context-consuming panel. A trailing timer
// collapses a burst into one emit per interval; the local input-context and
// completion updates below still run per chunk since they only read state.
// AI 上下文、录制使用过滤后的低频快照；SFTP 使用独立的原始增量事件。
// 更高频率会在 vim 等全屏程序持续重绘时把右侧面板的重渲染打满主线程。
function scheduleTerminalSnapshotEmit() {
  if (terminalOutputEmitTimer !== undefined) return
  terminalOutputEmitTimer = window.setTimeout(() => {
    terminalOutputEmitTimer = undefined
    emitTerminalSnapshot()
  }, TERMINAL_OUTPUT_EMIT_INTERVAL)
}

function setTerminalOutputBuffer(text: string) {
  terminalOutputBuffer = text
}

function appendTerminalOutput(data: string) {
  // 追加依赖 V8 的 rope 优化;超限一倍才压缩,避免高频输出时每块都整体拷贝 1.5MB
  terminalOutputBuffer = `${terminalOutputBuffer}${data}`
  if (terminalOutputBuffer.length > TERMINAL_OUTPUT_BUFFER_LIMIT * 2) {
    terminalOutputBuffer = terminalOutputBuffer.slice(-TERMINAL_OUTPUT_BUFFER_LIMIT)
  }
  if (terminalCompletionOpen.value) scheduleCompletionPosition()
  scheduleTerminalSnapshotEmit()
}

// 上屏与入快照必须成对且快照在先。xterm 的 WriteBuffer 在"用户刚敲过键且写队列
// 为空"时(_didUserInput 低延迟快路径)会同步解析本次 write 并同步触发回调,回调
// 里跑的是提示符识别与命令捕获;先 append 再 write 才能保证这些消费方看到的快照
// 不会比屏幕旧。历史上提示符识别读的是字节流尾巴,这个顺序反了会让命令(或 Ctrl+C)
// 之后的新提示符认不出来,快捷命令/历史填入随即误报"Shell 尚未返回可输入提示符"。
function syncInternalOutputFlushTimer() {
  const deadline = internalOutputFilter.nextDeadline()
  if (deadline === undefined) return
  scheduleInternalOutputFlush(Math.max(10, deadline - Date.now() + 10))
}

function ingestTerminalOutput(data: string, forceScroll = false) {
  emit('terminalProtocolOutput', {
    terminalId: props.terminalId,
    snapshot: '',
    delta: data,
    sequence: ++terminalProtocolSequence
  })
  data = internalOutputFilter.push(sentinelDisplayFilter.push(data))
  syncInternalOutputFlushTimer()
  if (!data) return
  appendTerminalOutput(data)
  writeTerminalView(data, forceScroll)
}

function flushInternalOutput() {
  if (internalOutputTimer !== undefined) window.clearTimeout(internalOutputTimer)
  internalOutputTimer = undefined
  const data = internalOutputFilter.push(sentinelDisplayFilter.push(''))
  syncInternalOutputFlushTimer()
  if (data) { appendTerminalOutput(data); writeTerminalView(data) }
}

function scheduleInternalOutputFlush(delay: number) {
  if (internalOutputTimer !== undefined) window.clearTimeout(internalOutputTimer)
  internalOutputTimer = window.setTimeout(flushInternalOutput, delay)
}

function resetInternalOutput() {
  applicationPromptPending = undefined
  if (internalOutputTimer !== undefined) window.clearTimeout(internalOutputTimer)
  internalOutputTimer = undefined
  internalOutputFilter.reset()
  sentinelDisplayFilter.reset()
}

function finishFileInput(command: string) {
  internalOutputFilter.finish(command)
  scheduleInternalOutputFlush(2_010)
}

function resumeUserOutput() {
  const remaining = sentinelDisplayFilter.resume()
  if (remaining) { appendTerminalOutput(remaining); writeTerminalView(remaining) }
  internalOutputFilter.resume()
  flushInternalOutput()
  scheduleInternalOutputFlush(2_010)
}

function releaseSentinelPendingOutput() {
  const remaining = sentinelDisplayFilter.releasePending()
  if (remaining) { appendTerminalOutput(remaining); writeTerminalView(remaining) }
}

function internalPromptRestorePrefix() {
  const buffer = terminal?.buffer.active
  if (!buffer) return '\r\x1b[2K'
  let row = buffer.baseY + buffer.cursorY
  const cursorRow = row
  while (row > buffer.baseY && buffer.getLine(row)?.isWrapped) row--
  const move = cursorRow > row ? `\x1b[${cursorRow - row}A` : ''
  return `\r${move}\x1b[J`
}

function syncTerminalSelectionVisibility() {
  if (!terminal?.element) return
  const selection = terminal.getSelectionPosition()
  const viewportTop = terminal.buffer.active.viewportY
  // xterm 5.5 clamps offscreen selections to row zero. Hide only the overlay;
  // preserve the selected buffer cells so scrolling back restores the highlight.
  const lastSelectedRow = selection ? selection.end.y - (selection.end.x === 0 ? 1 : 0) : 0
  const offscreen = Boolean(selection && (lastSelectedRow < viewportTop || selection.start.y >= viewportTop + terminal.rows))
  terminal.element.classList.toggle('terminal-selection-offscreen', offscreen)
}

function selectedLineRange(text: string) {
  const selectionPosition = terminal?.getSelectionPosition()
  if (selectionPosition) {
    // getSelectionPosition uses zero-based buffer coordinates, independent of
    // viewport scrolling. The end cell is exclusive, including at column zero.
    return {
      startLine: selectionPosition.start.y + 1,
      endLine: Math.max(selectionPosition.start.y + 1, selectionPosition.end.y + (selectionPosition.end.x > 0 ? 1 : 0))
    }
  }
  const lineCount = Math.max(1, text.split(/\r?\n/).length)
  const endLine = Math.max(1, terminalOutputBuffer.split('\n').length)
  return {
    startLine: Math.max(1, endLine - lineCount + 1),
    endLine
  }
}

function normalizedTerminalSelectionText(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '')
}

function normalizeTerminalSelectionToContent() {
  if (!terminal || terminalSelectionNormalizing) return false
  const selection = terminal.getSelectionPosition()
  if (!selection) return false

  const buffer = terminal.buffer.active
  const cols = terminal.cols
  // Preserve the user's selection start, including indentation and leading blank lines.
  const firstOffset = selection.start.y * cols + selection.start.x
  let lastOffset: number | undefined

  for (let rowIndex = selection.start.y; rowIndex <= selection.end.y; rowIndex += 1) {
    const line = buffer.getLine(rowIndex)
    if (!line) continue
    const startColumn = rowIndex === selection.start.y ? selection.start.x : 0
    const endColumn = rowIndex === selection.end.y ? selection.end.x : cols
    if (endColumn <= startColumn) continue

    let selectedContentEnd: number | undefined
    for (let column = startColumn; column < Math.min(endColumn, cols); column += 1) {
      const cell = line.getCell(column)
      if (!cell?.getChars().trim()) continue
      selectedContentEnd = Math.min(cols, column + Math.max(1, cell.getWidth()))
    }
    if (selectedContentEnd === undefined) continue

    lastOffset = rowIndex * cols + selectedContentEnd
  }

  terminalSelectionNormalizing = true
  try {
    if (lastOffset === undefined) {
      terminal.clearSelection()
      return true
    }

    const currentEnd = selection.end.y * cols + selection.end.x
    if (currentEnd === lastOffset) return false

    terminal.select(firstOffset % cols, Math.floor(firstOffset / cols), lastOffset - firstOffset)
    return true
  } finally {
    terminalSelectionNormalizing = false
  }
}

function emitTerminalSelection(text: string) {
  const normalized = normalizedTerminalSelectionText(text)
  if (!normalized) {
    emit('terminalSelection', {
      terminalId: props.terminalId,
      text: '',
      startLine: 0,
      endLine: 0
    })
    return
  }
  const range = selectedLineRange(normalized)
  emit('terminalSelection', {
    terminalId: props.terminalId,
    text: normalized,
    startLine: range.startLine,
    endLine: Math.max(range.startLine, range.endLine)
  })
}

async function copySelectionToClipboard() {
  normalizeTerminalSelectionToContent()
  const selectedText = normalizedTerminalSelectionText(terminal?.getSelection() ?? '')
  emitTerminalSelection(selectedText)
  if (!selectedText.trim()) return
  try {
    await writeClipboard(selectedText)
  } catch (error) {
    console.warn('failed to copy terminal selection', error)
  }
}

async function readClipboard() {
  try {
    return (await readClipboardText()) ?? ''
  } catch {
    return (await navigator.clipboard?.readText()) ?? ''
  }
}

async function writeClipboard(text: string) {
  try {
    await writeClipboardText(text)
  } catch {
    await navigator.clipboard?.writeText(text)
  }
}

function recordCommand(command: string, exitCode?: number) {
  const value = command.trim()
  if (!value || isSensitiveCommand(value) || isInternalTerminalCommand(value)) return
  localCommandHistory.value = [...localCommandHistory.value, value].slice(-120)
  emit('commandRecorded', {
    terminalId: props.terminalId,
    command: value,
    ...(exitCode === undefined ? {} : { exitCode })
  })
}

function renderedLogicalLineAt(startLine: number) {
  const buffer = terminal?.buffer.active
  if (!buffer) return ''

  let value = ''
  for (let lineIndex = startLine; lineIndex < buffer.length; lineIndex += 1) {
    const line = buffer.getLine(lineIndex)
    if (!line || (lineIndex > startLine && !line.isWrapped)) break
    value += line.translateToString(true)
  }
  return value.trimEnd()
}

function currentRenderedCommandLinePosition() {
  const buffer = terminal?.buffer.active
  if (!buffer) return { startLine: -1, text: '' }
  let startLine = buffer.baseY + buffer.cursorY
  while (startLine > 0 && buffer.getLine(startLine)?.isWrapped) startLine -= 1
  return { startLine, text: renderedLogicalLineAt(startLine) }
}

function currentRenderedCommandLine() {
  return currentRenderedCommandLinePosition().text
}

function recoverTrackedTerminalInputFromRenderedLine() {
  if (inputCommandReliable || terminalInputContext !== 'shell' || !shellPromptText) return false
  const renderedLine = currentRenderedCommandLine()
  if (!renderedLine.startsWith(shellPromptText)) return false
  const command = renderedLine.slice(shellPromptText.length).trimStart()
  inputCommandBuffer = command
  inputCommandCursor = command.length
  inputCommandReliable = true
  return true
}

function submittedTerminalCommand(fallback: string) {
  if (terminalInputContext === 'sensitive' || terminal?.buffer.active.type === 'alternate') return ''
  if (inputCommandReliable && terminalInputContext === 'shell') return fallback.trim()
  const renderedLine = currentRenderedCommandLine()
  if (inputCommandReliable && shellPromptText && renderedLine.startsWith(shellPromptText)) return fallback.trim()
  return ''
}

function deferredCommandCapture(): DeferredCommandCapture | undefined {
  if (
    !shellPromptText ||
    terminalInputContext === 'sensitive' ||
    terminal?.buffer.active.type === 'alternate'
  ) return undefined
  const rendered = currentRenderedCommandLinePosition()
  if (rendered.startLine < 0 || !rendered.text.startsWith(shellPromptText)) return undefined
  return { promptText: shellPromptText, startLine: rendered.startLine }
}

function renderedCommandForCapture(capture: DeferredCommandCapture) {
  const renderedLine = renderedLogicalLineAt(capture.startLine)
  if (!renderedLine.startsWith(capture.promptText)) return ''
  return renderedLine.slice(capture.promptText.length).trim()
}

function scheduleDeferredCommandCapture(capture: DeferredCommandCapture) {
  const delays = [40, 120, 300, 650]
  let previousCandidate = ''
  const attempt = (index: number) => {
    const timer = window.setTimeout(() => {
      deferredCommandCaptureTimers.delete(timer)
      const candidate = renderedCommandForCapture(capture)
      if (candidate && candidate === previousCandidate) {
        recordCommand(candidate)
        return
      }
      if (candidate) previousCandidate = candidate
      if (index + 1 < delays.length) {
        attempt(index + 1)
      } else if (previousCandidate) {
        recordCommand(previousCandidate)
      }
    }, delays[index])
    deferredCommandCaptureTimers.add(timer)
  }
  attempt(0)
}

function commitTrackedCommands(commands: string[]) {
  commands.forEach(recordCommand)
}

function advanceTerminalInputGeneration() {
  resetInternalOutput()
  abortActiveCapture('终端会话已关闭或重新连接')
  const staleInput = terminalInputQueue.splice(0)
  staleInput.forEach((batch) => {
    batch.failures.forEach((failure) => runTerminalInputFailure(
      failure,
      new Error('终端会话已关闭或重新连接')
    ))
  })
  deferredCommandCaptureTimers.forEach((timer) => window.clearTimeout(timer))
  deferredCommandCaptureTimers.clear()
  shellIntegrationAttachment?.tracker.reset()
  terminalInputReady = false
  terminalInputGeneration += 1
  failedTerminalInputGeneration = undefined
  pendingTrackedCommands = []
  pendingDeferredCommandCaptures = []
  pendingInputControlSequence = ''
  shellPromptText = ''
  shellPromptSignature = undefined
  shellPromptDiscoveryOpen = true
  shellCommandAwaitingPrompt = false
  terminalWasInAlternateBuffer = false
  pendingPreReadyTerminalInput.length = 0
  pendingPreReadyTerminalInputSize = 0
  pendingTerminalProtocolResponses.length = 0
}

function terminalBackendInputReady() {
  return Boolean(
    sessionId &&
    terminalInputReady &&
    failedTerminalInputGeneration !== terminalInputGeneration
  )
}

function handleTerminalProtocolResponse(data: string) {
  // Automatic terminal reports must not cancel hidden output, invalidate capture
  // capability, enter command history or synchronize as user keystrokes.
  if (!isTerminalProtocolResponse(data)) return false
  pendingTerminalProtocolResponses.push(data)
  flushTerminalProtocolResponses()
  return true
}

function flushTerminalProtocolResponses() {
  if (!terminalBackendInputReady() || pendingTerminalProtocolResponses.length === 0) return
  const data = pendingTerminalProtocolResponses.splice(0).join('')
  enqueueTerminalInput(data, 'direct')
}

function terminalMayBecomeInputReady() {
  return status.value === 'connecting' && failedTerminalInputGeneration !== terminalInputGeneration
}

function bufferPreReadyTerminalInput(data: string) {
  if (!data || !terminalMayBecomeInputReady()) return false
  if (pendingPreReadyTerminalInputSize + data.length > PRE_READY_INPUT_LIMIT) {
    pendingPreReadyTerminalInput.length = 0
    pendingPreReadyTerminalInputSize = 0
    return false
  }
  pendingPreReadyTerminalInput.push({ generation: terminalInputGeneration, data })
  pendingPreReadyTerminalInputSize += data.length
  return true
}

function flushPreReadyTerminalInput() {
  if (!terminalBackendInputReady() || pendingPreReadyTerminalInput.length === 0) return
  const pending = pendingPreReadyTerminalInput.splice(0)
  pendingPreReadyTerminalInputSize = 0
  pending
    .filter((item) => item.generation === terminalInputGeneration)
    .forEach((item) => {
      if (!forwardInteractiveTerminalInput(item.data)) invalidateTrackedTerminalInput()
    })
}

function sameTerminalInputBatch(
  batch: TerminalInputBatch,
  generation: number,
  activeSessionId: string,
  source: TerminalInputWriteSource,
  sourceTerminalId?: string
) {
  return !batch.intent && batch.generation === generation &&
    batch.sessionId === activeSessionId &&
    batch.source === source &&
    batch.sourceTerminalId === sourceTerminalId
}

function enqueueTerminalInput(
  data: string,
  source: TerminalInputWriteSource,
  commits: Array<() => void> = [],
  failures: Array<(error: unknown) => void> = [],
  sourceTerminalId?: string,
  intent?: CommandIntentReference
) {
  if (!data || !terminalBackendInputReady()) return false
  const generation = terminalInputGeneration
  const activeSessionId = sessionId
  const tail = terminalInputQueue[terminalInputQueue.length - 1]
  if (!intent && tail && sameTerminalInputBatch(tail, generation, activeSessionId, source, sourceTerminalId)) {
    tail.data += data
    tail.commits.push(...commits)
    tail.failures.push(...failures)
  } else {
    terminalInputQueue.push({
      generation,
      intent,
      sessionId: activeSessionId,
      data,
      source,
      sourceTerminalId,
      commits: [...commits],
      failures: [...failures]
    })
  }
  if (shellPromptSignature) shellPromptDiscoveryOpen = false
  void pumpTerminalInputQueue(generation)
  return true
}

async function pumpTerminalInputQueue(generation = terminalInputGeneration) {
  if (terminalInputPumpGenerations.has(generation)) return
  terminalInputPumpGenerations.add(generation)
  try {
    while (true) {
      const batchIndex = terminalInputQueue.findIndex((item) => item.generation === generation)
      if (batchIndex < 0) break
      const [batch] = terminalInputQueue.splice(batchIndex, 1)
      if (!batch) continue
      if (
        batch.generation !== terminalInputGeneration ||
        batch.sessionId !== sessionId ||
        !terminalInputReady ||
        failedTerminalInputGeneration === batch.generation
      ) {
        batch.failures.forEach((failure) => runTerminalInputFailure(
          failure,
          new Error('终端会话在写入前已切换或不可用')
        ))
        continue
      }
      try {
        if (batch.intent && batch.data.startsWith('\x1b[200~') && !terminal?.modes.bracketedPasteMode) {
          void commandPolicy.cancelCommandIntent(batch.intent).catch(() => {})
          throw new Error('队列派发前括号粘贴模式已关闭，请重新准备命令')
        }
        if (batch.intent) await commandPolicy.dispatchCommandIntent(batch.intent)
        else await terminalWrite(batch.sessionId, batch.data)
      } catch (error) {
        if (batch.generation !== terminalInputGeneration || batch.sessionId !== sessionId) continue
        if (batch.intent && !formatError(error).includes('实际效果可能未知')) {
          // A stale/denied intent is not evidence of a disconnected transport.
          shellCommandAwaitingPrompt = false
          invalidateTrackedTerminalInput()
          batch.failures.forEach(failure => runTerminalInputFailure(failure, error))
          continue
        }
        terminalInputReady = false
        failedTerminalInputGeneration = batch.generation
        // The backend may reject a write without emitting a close event. Expose
        // recovery through Ctrl+R while keeping any remaining output available.
        status.value = 'error'
        pendingTrackedCommands = []
        invalidateTrackedTerminalInput()
        ingestTerminalOutput(`\r\nTerminal input failed: ${formatError(error)}\r\n${TERMINAL_RECONNECT_HINT}\r\n`, true)
        batch.failures.forEach((failure) => runTerminalInputFailure(failure, error))
        for (let index = terminalInputQueue.length - 1; index >= 0; index -= 1) {
          const queued = terminalInputQueue[index]
          if (queued?.generation !== batch.generation) continue
          terminalInputQueue.splice(index, 1)
          queued.failures.forEach((failure) => runTerminalInputFailure(failure, error))
        }
        emit('terminalInputWriteFailed', {
          terminalId: props.terminalId,
          sourceTerminalId: batch.sourceTerminalId,
          source: batch.source,
          message: formatError(error)
        })
        continue
      }
      if (batch.generation === terminalInputGeneration && batch.sessionId === sessionId && terminalInputReady) {
        batch.commits.forEach(runTerminalInputCommit)
      }
    }
  } finally {
    terminalInputPumpGenerations.delete(generation)
    if (terminalInputQueue.some((batch) => batch.generation === generation)) {
      void pumpTerminalInputQueue(generation)
    }
  }
}

function resetTrackedTerminalInput(context: TerminalInputContext = terminalInputContext) {
  inputCommandBuffer = ''
  inputCommandCursor = 0
  inputCommandReliable = true
  terminalInputContext = context
  completionSuppressedForHistoryNavigation = false
}

function parseShellPrompt(value: string): ShellPromptSignature | undefined {
  const text = value.trimEnd()
  if (!text || text.length > 512) return undefined

  if (/^PS\s+[^>\r\n]+>$/.test(text)) {
    return { kind: 'powershell', identity: 'powershell', sigil: '>' }
  }

  const cmdPrompt = /^([A-Za-z]):\\[^>\r\n]*>$/.exec(text)
  if (cmdPrompt) {
    return { kind: 'cmd', identity: cmdPrompt[1]?.toLowerCase() ?? '', sigil: '>' }
  }

  const posixPrompt = /^(?:\([^)]+\)\s*)?\[?([^\s@\[\]]+@[^\s:\]\[]+)(?:[:\s][^\r\n]*)?\]?([#$%])$/.exec(text)
  if (posixPrompt) {
    return {
      kind: 'posix',
      identity: posixPrompt[1]?.toLowerCase() ?? '',
      sigil: posixPrompt[2] ?? ''
    }
  }

  if (/^[$#%>]$/.test(text)) {
    return { kind: 'bare', identity: text, sigil: text }
  }

  const genericPrompt = /^[^\r\n]{2,160}([$#%>\u276f\u279c\u203a\u03bb\u00bb])$/.exec(text)
  if (genericPrompt) {
    return { kind: 'generic', identity: text, sigil: genericPrompt[1] ?? '' }
  }

  return undefined
}

function recognizedShellPrompt(lastLine: string) {
  const text = lastLine.trimEnd()
  if (!text) return undefined

  const candidate = parseShellPrompt(text)
  if (shellPromptDiscoveryOpen) {
    return candidate ? { text, signature: candidate } : undefined
  }

  const learned = shellPromptSignature
  if (!learned || !shellPromptText) return undefined
  if (text.startsWith(shellPromptText) && text.length > shellPromptText.length) return undefined
  if (
    (text === shellPromptText || text.endsWith(shellPromptText)) &&
    (learned.kind !== 'bare' || shellCommandAwaitingPrompt)
  ) {
    return { text: shellPromptText, signature: learned }
  }
  // 命令提交后等待新提示符时,接受强特征提示符并重新学习签名,
  // 覆盖嵌套 ssh/su/堡垒机跳转等切换 shell 身份的场景
  if (
    shellCommandAwaitingPrompt &&
    candidate &&
    (candidate.kind === 'posix' || candidate.kind === 'cmd' || candidate.kind === 'powershell')
  ) {
    return { text, signature: candidate }
  }
  if (learned.kind === 'bare') return undefined
  if (!candidate) return undefined
  if (learned.kind === 'powershell' && candidate.kind === 'powershell') {
    return { text, signature: candidate }
  }
  if (learned.kind === 'cmd' && candidate.kind === 'cmd') {
    return { text, signature: candidate }
  }
  if (
    learned.kind === 'posix' &&
    candidate.kind === 'posix' &&
    learned.identity === candidate.identity &&
    learned.sigil === candidate.sigil
  ) {
    return { text, signature: candidate }
  }
  if (
    learned.kind === 'generic' &&
    candidate.kind === 'generic' &&
    learned.sigil === candidate.sigil &&
    shellCommandAwaitingPrompt
  ) {
    return { text, signature: candidate }
  }
  return undefined
}

// 远端把行按终端宽度截断时(如 systemctl 的 ellipsized 输出)可能连同 SGR 重置
// 或 OSC 8 超链接结束序列一起截掉,导致下划线/反显/超链接状态泄漏到后续所有
// 输出。未关闭的 OSC 8 超链接在 xterm.js 中会把之后每个单元格都渲染成虚线下
// 划线,且 SGR 重置按设计不清除链接状态,必须单独补 \x1b]8;;ST。提示符回归时
// 若光标前的字符仍带这些属性,向显示层补一个完整重置。
function clearLeakedTextAttributes() {
  if (!terminal || terminalAttributeResetSent) return
  const buffer = terminal.buffer.active
  if (buffer.type === 'alternate' || buffer.cursorX <= 0) return
  const cell = buffer.getLine(buffer.baseY + buffer.cursorY)?.getCell(buffer.cursorX - 1)
  if (!cell) return
  if (
    cell.isUnderline() ||
    cell.isInverse() ||
    cell.isBlink() ||
    cell.isStrikethrough() ||
    cell.isDim() ||
    cell.isItalic()
  ) {
    // Reset sequences also fire onWriteParsed, but cannot change the attributes
    // of the preceding cell. Do not keep re-emitting them for that same output.
    terminalAttributeResetSent = true
    terminal.write('\x1b[0m\x1b]8;;\x1b\\')
  }
}

function markTrackedTerminalInputAsShell() {
  shellCommandAwaitingPrompt = false
  clearLeakedTextAttributes()
  if (!inputCommandReliable) {
    resetTrackedTerminalInput('shell')
    return
  }
  terminalInputContext = 'shell'
  if (inputCommandBuffer.trim()) scheduleCompletionSuggestions()
}

function invalidateTrackedTerminalInput() {
  inputCommandBuffer = ''
  inputCommandCursor = 0
  inputCommandReliable = false
  closeCompletion()
}

// Shell integration(OSC 133)集成模式:tracker 处于 input 态(shell 上报了
// 提示符边界)时,输入内容与命令边界以语义标记为准;其余状态(如从集成 shell
// ssh 进无集成远端后 tracker 停在 executing)回落到启发式兜底层,互不锁死。
// 见 docs/shell-integration-development.md。
const SHELL_INTEGRATION_SETTING_KEY = 'ai-term:shell-integration'

function shellIntegrationInjectionEnabled() {
  return window.localStorage.getItem(SHELL_INTEGRATION_SETTING_KEY) !== '0'
}

function shellIntegrationInputActive() {
  return status.value !== 'preview'
    && terminal?.buffer.active.type !== 'alternate'
    && shellIntegrationAttachment?.tracker.state === 'input'
}

function shellIntegrationCommandLine() {
  return shellIntegrationInputActive() ? shellIntegrationAttachment!.tracker.commandLine() : ''
}

function completionInputLine() {
  return shellIntegrationInputActive() ? shellIntegrationCommandLine() : inputCommandBuffer
}

function canOfferCompletion() {
  if (shellIntegrationInputActive()) {
    return !completionSuppressedForHistoryNavigation
      && shellIntegrationCommandLine().trimStart().length >= 2
      && shellIntegrationAttachment!.tracker.cursorAtInputEnd()
  }
  return terminalInputContext === 'shell'
    && inputCommandReliable
    && !completionSuppressedForHistoryNavigation
    && inputCommandBuffer.trimStart().length >= 2
    && inputCommandCursor === inputCommandBuffer.length
}

function terminalLineReadyForAppInput() {
  if (shellIntegrationInputActive()) {
    return shellIntegrationCommandLine().trim().length === 0
  }
  if (terminalInputContext !== 'shell') return false
  if (inputCommandReliable && inputCommandBuffer.trim().length === 0) return true
  // 影子跟踪不可信时(Tab / ↑↓ / Alt 词跳转打成 unreliable,或被 read -n1、y/n
  // 确认这类不带回车的按键留下残留),缓冲代表不了实际行内容,据此判"行内有输入"
  // 会在明明是空提示符的行上误报。此时改以屏幕为准,并把跟踪状态一并校正,
  // 免得随后填入的命令被接在残留后面、连命令历史都记错。
  if (!trackedInputResidueIsStale()) return false
  resetTrackedTerminalInput('shell')
  return true
}

function terminalInputSyncState(): TerminalInputSyncState {
  const available = status.value === 'preview' || terminalBackendInputReady()
  return {
    available,
    context: terminalInputContext,
    reliable: available && terminalInputContext !== 'sensitive' && inputCommandReliable,
    command: terminalInputContext === 'sensitive' ? '' : inputCommandBuffer,
    cursor: terminalInputContext === 'sensitive' ? 0 : inputCommandCursor,
    pendingControlSequence: terminalInputContext === 'sensitive' ? '' : pendingInputControlSequence
  }
}

// 提示符识别只在输出到达时跑,终端静默期间 terminalInputContext 停在上一块数据
// 的结论。任何以"光标是否停在提示符上"为准的入口(就绪判定、填入、派发)都要先
// 复算一次,否则会拿陈旧状态否掉一条本可执行的命令。集成模式下边界由 OSC 133
// 语义标记给出,不走启发式复算。
function refreshTerminalInputContext() {
  if (!shellIntegrationInputActive()) updateTerminalInputContextFromOutput()
}

function commandExecutionReadiness(): TerminalCommandReadiness {
  if (status.value !== 'preview' && !terminalBackendInputReady()) return 'unavailable'
  if (applicationPromptPending) return 'shell-busy'
  if (internalOutputFilter.active()) return 'shell-busy'
  if (shellIntegrationInputActive()) {
    return shellIntegrationCommandLine().trim() ? 'line-busy' : 'ready'
  }
  refreshTerminalInputContext()
  if (terminalLineReadyForAppInput()) return 'ready'
  if (terminalInputContext === 'shell') return 'line-busy'
  return 'shell-busy'
}

// read -n1、y/n 确认、分页器按键等输入会被程序直接消费而没有回车,跟踪缓冲会
// 残留这次按键;残留会永久挡住提示符识别,脚本/快捷命令随之一直报"未就绪"。
// 用户已停止输入且屏幕当前行就是干净的已学习提示符时,判定缓冲为残留。
const TRACKED_INPUT_STALE_AFTER_MS = 1_500

function trackedInputResidueIsStale() {
  if (Date.now() - lastTrackedUserInputAt < TRACKED_INPUT_STALE_AFTER_MS) return false
  if (!shellPromptText || !terminal || terminal.buffer.active.type === 'alternate') return false
  const rendered = currentRenderedCommandLine()
  if (!rendered) return false
  if (rendered === shellPromptText) return true
  return shellPromptSignature?.kind !== 'bare' && rendered.endsWith(shellPromptText)
}

function updateTerminalInputContextFromOutput(freshOutput = false) {
  if (applicationPromptPending && (!freshOutput || applicationPromptPending.markers)) return
  if (terminal?.buffer.active.type === 'alternate') {
    terminalWasInAlternateBuffer = true
    terminalInputContext = 'unknown'
    invalidateTrackedTerminalInput()
    return
  }
  if (terminalWasInAlternateBuffer) {
    terminalWasInAlternateBuffer = false
    // 退出全屏程序(vim 等)后 shell 会重绘提示符,视同等待新提示符
    shellCommandAwaitingPrompt = true
  }
  // 以屏幕为准,而不是在原始字节流上用正则复原最后一行 —— 后者做不到:
  //   · \r 一律删掉会把原地重画的前后内容拼成一行(Ctrl+U 之后就认不出提示符)
  //   · OSC 的 [^BEL]* 是贪婪的,ST 结尾的 OSC 后面再来一个 BEL 结尾的,
  //     中间的提示符会被整段吞掉
  //   · 私有参数 CSI(\e[>4;2m)不匹配剥离正则,DCS/APC(\eP…\e\\)根本没处理
  //   · 尾巴按长度截断还会从转义序列中间切开
  // xterm 已经把这些都解释完了,而 trackedInputResidueIsStale /
  // recoverTrackedTerminalInputFromRenderedLine / submittedTerminalCommand
  // 用的本来就是这个事实来源,统一到一处也免得两套结论互相打架。
  const lastLine = currentRenderedCommandLine()
  if (!lastLine) return
  if (/(?:password|passphrase|verification code|one[- ]time(?: password| code)?|otp|pin|token)[^\n]{0,40}[:：]?\s*$/i.test(lastLine)) {
    resetTrackedTerminalInput('sensitive')
    closeCompletion()
    return
  }
  if (inputCommandBuffer.length > 0) {
    if (!trackedInputResidueIsStale()) return
    resetTrackedTerminalInput()
  }
  // 已在已知提示符上且跟踪可信时跳过重认。跟踪一旦被打成 unreliable 就不能再跳:
  // 此路径下 markTrackedTerminalInputAsShell() 正是唯一能把它修回可信的地方,
  // 跳过就会一直卡在"命令行已有输入"上。
  if (!shellPromptDiscoveryOpen && terminalInputContext === 'shell' && inputCommandReliable) return
  const prompt = recognizedShellPrompt(lastLine)
  if (!prompt) return
  shellPromptText = prompt.text
  shellPromptSignature = prompt.signature
  applicationPromptPending = undefined
  markTrackedTerminalInputAsShell()
}

function insertTrackedTerminalText(text: string) {
  if (!text || terminalInputContext === 'sensitive') return
  inputCommandBuffer = `${inputCommandBuffer.slice(0, inputCommandCursor)}${text}${inputCommandBuffer.slice(inputCommandCursor)}`
  inputCommandCursor += text.length
}

function deleteTrackedTerminalWord() {
  if (inputCommandCursor <= 0) return
  const before = inputCommandBuffer.slice(0, inputCommandCursor)
  const start = before.search(/\s*\S+\s*$/)
  const deleteFrom = start === -1 ? 0 : start
  inputCommandBuffer = `${inputCommandBuffer.slice(0, deleteFrom)}${inputCommandBuffer.slice(inputCommandCursor)}`
  inputCommandCursor = deleteFrom
}

function previousTrackedTextBoundary(text: string, cursor: number) {
  if (cursor <= 0) return 0
  const codePoints = Array.from(text.slice(0, cursor))
  const previous = codePoints[codePoints.length - 1]
  return Math.max(0, cursor - (previous?.length ?? 1))
}

function nextTrackedTextBoundary(text: string, cursor: number) {
  if (cursor >= text.length) return text.length
  const [next] = Array.from(text.slice(cursor))
  return Math.min(text.length, cursor + (next?.length ?? 1))
}

function trackUserInput(data: string): TerminalInputTrackResult {
  lastTrackedUserInputAt = Date.now()
  if (isHistoryNavigationInput(data)) {
    completionSuppressedForHistoryNavigation = true
    invalidateTrackedTerminalInput()
    return 'idle'
  }
  if (data === '\x1b[D' || data === '\x1bOD') {
    if (inputCommandReliable) inputCommandCursor = previousTrackedTextBoundary(inputCommandBuffer, inputCommandCursor)
    closeCompletion()
    return 'idle'
  }
  if (data === '\x1b[C' || data === '\x1bOC') {
    if (inputCommandReliable && inputCommandCursor >= inputCommandBuffer.length) {
      invalidateTrackedTerminalInput()
      return 'idle'
    }
    if (inputCommandReliable) inputCommandCursor = nextTrackedTextBoundary(inputCommandBuffer, inputCommandCursor)
    closeCompletion()
    return 'idle'
  }
  if (data === '\x1b[H' || data === '\x1bOH') {
    if (inputCommandReliable) inputCommandCursor = 0
    closeCompletion()
    return 'idle'
  }
  if (data === '\x1b[F' || data === '\x1bOF') {
    invalidateTrackedTerminalInput()
    return 'idle'
  }
  if (data === '\x1b[3~') {
    if (inputCommandReliable && inputCommandCursor < inputCommandBuffer.length) {
      const deleteTo = nextTrackedTextBoundary(inputCommandBuffer, inputCommandCursor)
      inputCommandBuffer = `${inputCommandBuffer.slice(0, inputCommandCursor)}${inputCommandBuffer.slice(deleteTo)}`
    }
    closeCompletion()
    return 'changed'
  }
  if (data === '\t') {
    invalidateTrackedTerminalInput()
    return 'idle'
  }
  if (data.includes('\x1b') && !data.includes('\x1b[200~') && !data.includes('\x1b[201~')) {
    invalidateTrackedTerminalInput()
    return 'idle'
  }

  const commandInput = stripCommandInputControlSequences(data)
  const allowDeferredCapture = data === '\r' || data === '\n'
  let result: TerminalInputTrackResult = 'idle'
  for (const character of commandInput) {
    const code = character.charCodeAt(0)
    if (code === 13 || code === 10) {
      // 集成模式下命令由 OSC 133;C/D 精确捕获(含退出码),跳过影子捕获避免重复记录
      const integrationCaptures = shellIntegrationInputActive()
      const command = integrationCaptures ? '' : submittedTerminalCommand(inputCommandBuffer)
      const deferredCapture = integrationCaptures || command || !allowDeferredCapture
        ? undefined
        : deferredCommandCapture()
      if (command) pendingTrackedCommands.push(command)
      if (deferredCapture) pendingDeferredCommandCaptures.push(deferredCapture)
      if (terminalInputContext === 'shell' || command || deferredCapture) {
        shellCommandAwaitingPrompt = true
      }
      resetTrackedTerminalInput('unknown')
      result = 'submitted'
    } else if (code === 127 || code === 8) {
      if (terminalInputContext !== 'sensitive' && inputCommandReliable && inputCommandCursor > 0) {
        const deleteFrom = previousTrackedTextBoundary(inputCommandBuffer, inputCommandCursor)
        inputCommandBuffer = `${inputCommandBuffer.slice(0, deleteFrom)}${inputCommandBuffer.slice(inputCommandCursor)}`
        inputCommandCursor = deleteFrom
      }
      result = inputCommandBuffer.trim() ? 'changed' : 'submitted'
    } else if (code === 1) {
      if (inputCommandReliable) inputCommandCursor = 0
    } else if (code === 3) {
      // Ctrl+C 与回车一样会让 shell 重画一行新提示符,同样要进入"等待新提示符"
      // 态,否则 generic/bare 签名的复认条件收不拢,连续多行认不出提示符
      shellCommandAwaitingPrompt = true
      resetTrackedTerminalInput('unknown')
      result = 'submitted'
    } else if (code === 5) {
      invalidateTrackedTerminalInput()
    } else if (code === 11) {
      if (inputCommandReliable) inputCommandBuffer = inputCommandBuffer.slice(0, inputCommandCursor)
      result = inputCommandBuffer.trim() ? 'changed' : 'submitted'
    } else if (code === 21) {
      if (inputCommandReliable) {
        inputCommandBuffer = inputCommandBuffer.slice(inputCommandCursor)
        inputCommandCursor = 0
      }
      result = inputCommandBuffer.trim() ? 'changed' : 'submitted'
    } else if (code === 23) {
      if (inputCommandReliable) deleteTrackedTerminalWord()
      result = inputCommandBuffer.trim() ? 'changed' : 'submitted'
    } else if (code < 32) {
      invalidateTrackedTerminalInput()
    } else if (character >= ' ') {
      insertTrackedTerminalText(character)
      result = 'changed'
    }
  }
  return result
}

function terminalInputSafeForSync(
  data: string,
  beforeState: TerminalInputSyncState,
  afterState: TerminalInputSyncState
) {
  if (data === '\x03') return true
  if (!beforeState.available || beforeState.context !== 'shell' || !beforeState.reliable) return false
  if (data === '\r' || data === '\n') return true
  if (data.includes('\r') || data.includes('\n') || data === '\t') return false
  if (data.startsWith('\x1b[200~') || data.endsWith('\x1b[201~')) return false
  const isBackspace = data === '\x7f' || data === '\b'
  if (!isBackspace && Array.from(data).some((character) => (character.codePointAt(0) ?? 0) < 32)) return false
  if (data.includes('\x1b')) return false
  return afterState.context === 'shell' && afterState.reliable
}

function stripCommandInputControlSequences(data: string) {
  let visible = ''
  for (const char of data) {
    if (pendingInputControlSequence) {
      if (!skipInputControlSequence(char)) {
        visible += char
      }
      continue
    }
    if (char === '\x1b') {
      pendingInputControlSequence = char
      continue
    }
    visible += char
  }
  return visible
}

function skipInputControlSequence(char: string) {
  pendingInputControlSequence += char
  if (pendingInputControlSequence.length > 32) {
    pendingInputControlSequence = ''
    return false
  }
  const code = char.charCodeAt(0)
  const isPendingCsiInputSequence = pendingInputControlSequence.startsWith('\x1b[')
  if (isPendingCsiInputSequence && pendingInputControlSequence.length > 2 && code >= 0x40 && code <= 0x7e) {
    pendingInputControlSequence = ''
  } else if (!isPendingCsiInputSequence && code >= 0x40 && code <= 0x7e) {
    pendingInputControlSequence = ''
  }
  return true
}

function resolvedTerminalSettings() {
  return {
    terminalFontFamily: resolveTerminalFontFamily(
      props.terminalSettings?.terminalFontFamily || defaultTerminalSettings.terminalFontFamily,
      platform
    ),
    terminalFontSize: Math.max(11, Math.min(22, Number(props.terminalSettings?.terminalFontSize) || defaultTerminalSettings.terminalFontSize)),
    terminalTheme: props.appTheme === 'light' ? 'light' : props.terminalSettings?.terminalTheme || 'midnight'
  }
}

function terminalThemeOptions(theme: TerminalTheme): ITheme {
  if (theme === 'tokyo-night') {
    return {
      background: '#1a1b26',
      foreground: '#c0caf5',
      cursor: '#c0caf5',
      cursorAccent: '#1a1b26',
      selectionBackground: '#33467c80',
      selectionInactiveBackground: '#33467c44',
      black: '#15161e',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#a9b1d6',
      brightBlack: '#565f89',
      brightRed: '#ff899d',
      brightGreen: '#9fe044',
      brightYellow: '#faba4a',
      brightBlue: '#8db0ff',
      brightMagenta: '#c7a9ff',
      brightCyan: '#a4daff',
      brightWhite: '#c0caf5'
    }
  }
  if (theme === 'catppuccin') {
    return {
      background: '#1e1e2e',
      foreground: '#cdd6f4',
      cursor: '#f5e0dc',
      cursorAccent: '#1e1e2e',
      selectionBackground: '#585b7066',
      selectionInactiveBackground: '#585b7038',
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#f5c2e7',
      cyan: '#94e2d5',
      white: '#bac2de',
      brightBlack: '#585b70',
      brightRed: '#f38ba8',
      brightGreen: '#a6e3a1',
      brightYellow: '#f9e2af',
      brightBlue: '#89b4fa',
      brightMagenta: '#f5c2e7',
      brightCyan: '#94e2d5',
      brightWhite: '#a6adc8'
    }
  }
  if (theme === 'one-dark') {
    return {
      background: '#1e2127',
      foreground: '#abb2bf',
      cursor: '#528bff',
      cursorAccent: '#1e2127',
      selectionBackground: '#3e445199',
      selectionInactiveBackground: '#3e445155',
      black: '#282c34',
      red: '#e06c75',
      green: '#98c379',
      yellow: '#e5c07b',
      blue: '#61afef',
      magenta: '#c678dd',
      cyan: '#56b6c2',
      white: '#abb2bf',
      brightBlack: '#5c6370',
      brightRed: '#e88388',
      brightGreen: '#a8cc8c',
      brightYellow: '#dbab79',
      brightBlue: '#71bef2',
      brightMagenta: '#d290e4',
      brightCyan: '#66c2cd',
      brightWhite: '#d7dae0'
    }
  }
  if (theme === 'matrix') {
    return {
      background: '#050807',
      foreground: '#d8ffe7',
      cursor: '#b8dfcb',
      cursorAccent: '#050807',
      selectionBackground: '#789b893d',
      selectionInactiveBackground: '#7b8c8129',
      black: '#15251d',
      red: '#ff7d7d',
      green: '#63ff91',
      yellow: '#f2ff86',
      blue: '#8cc8ff',
      magenta: '#d5a6ed',
      cyan: '#5ff1d2',
      white: '#c1ddcc',
      brightBlack: '#7b9b87',
      brightRed: '#ffaaaa',
      brightGreen: '#a0ffbb',
      brightYellow: '#f6ffb1',
      brightBlue: '#b3dbff',
      brightMagenta: '#e7c8f5',
      brightCyan: '#9af5e1',
      brightWhite: '#e4ffef'
    }
  }
  if (theme === 'light') {
    return {
      background: '#ffffff',
      foreground: '#111827',
      cursor: '#0f8a5f',
      cursorAccent: '#ffffff',
      selectionBackground: '#5b7b9b2e',
      selectionInactiveBackground: '#64748b1f',
      black: '#172033',
      red: '#c03443',
      green: '#0f8a5f',
      yellow: '#9a6312',
      blue: '#2563eb',
      magenta: '#9333ea',
      cyan: '#087c91',
      white: '#647083',
      brightBlack: '#64748b',
      brightRed: '#b91c1c',
      brightGreen: '#0b744f',
      brightYellow: '#85580f',
      brightBlue: '#1d4ed8',
      brightMagenta: '#7e22ce',
      brightCyan: '#0e7490',
      brightWhite: '#374151'
    }
  }
  return {
    background: '#0b0d11',
    foreground: '#e2e8f0',
    cursor: '#57d69a',
    cursorAccent: '#0b0d11',
    selectionBackground: '#829bb83d',
    selectionInactiveBackground: '#8b9aab29',
    black: '#20272e',
    red: '#f08080',
    green: '#6dd9a0',
    yellow: '#efc47e',
    blue: '#88b7ff',
    magenta: '#c8a0e8',
    cyan: '#60d8e8',
    white: '#c4cdd5',
    brightBlack: '#7d8b99',
    brightRed: '#ffa0a0',
    brightGreen: '#95e9bc',
    brightYellow: '#ffdc91',
    brightBlue: '#b0ceff',
    brightMagenta: '#dfbdf5',
    brightCyan: '#91e8f2',
    brightWhite: '#edf2f7'
  }
}

let appliedTerminalTheme: TerminalTheme | undefined

// Share xterm's resolved palette with the host and the fractional row below it.
const terminalSurfaceStyle = computed(() => {
  const theme = terminalThemeOptions(resolvedTerminalSettings().terminalTheme)
  return { '--terminal-background': theme.background, '--terminal-foreground': theme.foreground }
})

async function applyTerminalAppearance() {
  const version = ++terminalAppearanceVersion
  if (!terminal || terminalDisposed) return
  const settings = resolvedTerminalSettings()
  const familyChanged = terminal.options.fontFamily !== settings.terminalFontFamily
  const sizeChanged = terminal.options.fontSize !== settings.terminalFontSize
  if (appliedTerminalTheme !== settings.terminalTheme) {
    terminal.options.theme = terminalThemeOptions(settings.terminalTheme)
    appliedTerminalTheme = settings.terminalTheme
  }
  if (familyChanged || sizeChanged) {
    await loadTerminalFonts(settings.terminalFontFamily, settings.terminalFontSize, [terminalTypographyOptions.fontWeight, terminalTypographyOptions.fontWeightBold])
    if (terminalDisposed || version !== terminalAppearanceVersion) return
    // Changing options now invalidates xterm's measurements with the loaded font,
    // rather than fitting the stale cell width after a font-display swap.
    if (familyChanged) terminal.options.fontFamily = settings.terminalFontFamily
    if (sizeChanged) terminal.options.fontSize = settings.terminalFontSize
    scheduleTerminalSizeSync(true)
  }
}

function handleTerminalKeyEvent(event: KeyboardEvent) {
  if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing || event.key.toLowerCase() !== 'r') return true
  if (!props.active || isSftpProfile(props.profile)) return true
  // Keep Ctrl+R available to the shell while connected. During connection,
  // consume it so repeated presses cannot queue history search in the new shell.
  if (status.value !== 'idle' && status.value !== 'error' && status.value !== 'connecting') return true
  event.preventDefault()
  event.stopPropagation()
  if (event.type === 'keydown' && !event.repeat && !props.agentControlled && status.value !== 'connecting') {
    if (props.profile) void connectRemote()
    else void connectLocal()
  }
  return false
}

onMounted(async () => {
  if (!terminalHost.value) return
  const initialSettings = resolvedTerminalSettings()
  await loadTerminalFonts(initialSettings.terminalFontFamily, initialSettings.terminalFontSize, [terminalTypographyOptions.fontWeight, terminalTypographyOptions.fontWeightBold])
  if (terminalDisposed || !terminalHost.value) return

  terminal = new Terminal({
    cursorBlink: true,
    cursorStyle: 'bar',
    cursorWidth: 2,
    cursorInactiveStyle: 'bar',
    convertEol: false,
    // ANSI/256-color/truecolor output can set its own background (for example TUI menus).
    // Keep text readable against each cell's background in every terminal theme.
    minimumContrastRatio: 4.5,
    fontFamily: initialSettings.terminalFontFamily,
    fontSize: initialSettings.terminalFontSize,
    ...terminalTypographyOptions,
    theme: terminalThemeOptions(initialSettings.terminalTheme)
  })
  terminal.attachCustomKeyEventHandler(handleTerminalKeyEvent)
  appliedTerminalTheme = initialSettings.terminalTheme
  writeParsedDisposable = terminal.onWriteParsed(afterTerminalWriteParsed)
  fitAddon = new FitAddon()
  terminal.loadAddon(fitAddon)
  shellIntegrationAttachment = attachShellIntegration(terminal, {
    onPromptReady: () => { applicationPromptPending = undefined },
    onInputStart: () => {
      completionSuppressedForHistoryNavigation = false
    },
    onCommandStart: () => closeCompletion(),
    onCommandFinished: (result) => recordCommand(result.command, result.exitCode)
  })
  terminal.open(terminalHost.value)
  try {
    const addon = new WebglAddon()
    addon.onContextLoss(() => {
      addon.dispose()
      if (webglAddon === addon) webglAddon = undefined
    })
    terminal.loadAddon(addon)
    webglAddon = addon
  } catch {
    // Gracefully fall back to the default DOM renderer if WebGL is unavailable.
  }
  syncTerminalSize()
  void applyTerminalAppearance()
  if (props.active) terminal.focus()

  dataDisposable = terminal.onData((data) => {
    if (handleTerminalProtocolResponse(data)) return
    if (props.agentControlled) {
      closeCompletion()
      return
    }
    if (terminalInputDestinationAvailable()) {
      if (handleCompletionInput(data)) return
      forwardInteractiveTerminalInput(data)
      return
    }
    bufferPreReadyTerminalInput(data)
  })
  selectionDisposable = terminal.onSelectionChange(() => {
    syncTerminalSelectionVisibility()
    if (terminalSelectionNormalizing) return
    const activeTerminal = terminal
    if (activeTerminal?.hasSelection() && !normalizedTerminalSelectionText(activeTerminal.getSelection()).trim()) {
      normalizeTerminalSelectionToContent()
      emitTerminalSelection('')
      return
    }
    // xterm reports completed mouse selections and programmatic changes.
    // Debounce these notifications into a single clipboard IPC + selection emit.
    if (selectionCopyTimer !== undefined) window.clearTimeout(selectionCopyTimer)
    selectionCopyTimer = window.setTimeout(() => {
      selectionCopyTimer = undefined
      void copySelectionToClipboard()
    }, SELECTION_COPY_DEBOUNCE)
  })
  selectionRenderDisposable = terminal.onRender(syncTerminalSelectionVisibility)
  terminalHost.value.addEventListener('pointerdown', handleTerminalPointerDown, true)
  terminalHost.value.addEventListener('contextmenu', handleTerminalContextMenu, true)
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  quickCommandSettingsButton.value?.addEventListener('pointerdown', handleQuickCommandSettingsPointerDown, true)

  resizeObserver = new ResizeObserver(() => scheduleTerminalSizeSync())
  resizeObserver.observe(terminalHost.value)
  // Display scale and font loading can change rendered cell dimensions while
  // the host stays the same size. Refit after xterm updates its actual grid.
  const terminalScreen = terminalHost.value.querySelector('.xterm-screen')
  if (terminalScreen) resizeObserver.observe(terminalScreen)

  if (isSftpProfile(props.profile)) {
    enterSftpProfileMode()
  } else if (props.profile) {
    await connectRemote()
  } else {
    await connectLocal()
  }
})

watch(status, (value) => emitTerminalStatus(value), { immediate: true })
watch(status, scheduleSessionIntegration)

watch([() => props.terminalSettings, () => props.appTheme], applyTerminalAppearance)

watch(
  () => props.active,
  async (active) => {
    if (!active) return
    await nextTick()
    scheduleTerminalSizeSync(true)
    focusTerminalUnlessNavigatingTabs()
  }
)

watch(
  () => props.connectRequest,
  async () => {
    if (!terminal || props.connectRequest === 0) return
    if (props.profile) {
      if (isSftpProfile(props.profile)) {
        enterSftpProfileMode()
      } else {
        await connectRemote()
      }
    } else {
      await connectLocal()
    }
  }
)

watch(
  () => props.profile?.id,
  () => {
    if (!terminal || props.profile || sessionId) return
    void connectLocal()
  }
)

function handleTerminalSessionClosed(reason: string) {
  if (!sessionId) return
  const closedSessionId = sessionId
  advanceTerminalInputGeneration()
  sessionId = ''
  status.value = 'idle'
  resetTrackedTerminalInput('unknown')
  closeCompletion()
  const message = `\r\nShell exited: ${reason}\r\n${TERMINAL_RECONNECT_HINT}\r\n`
  ingestTerminalOutput(message, true)
  void disconnectTerminal(closedSessionId)
}

async function verifyTerminalSessionStillActive(activeSessionId: string) {
  await new Promise((resolve) => window.setTimeout(resolve, 150))
  try {
    const active = await terminalSessionActive(activeSessionId)
    if (!active && sessionId === activeSessionId) {
      handleTerminalSessionClosed('eof')
      return false
    }
    return active
  } catch (error) {
    console.warn('failed to verify terminal session state', error)
    return sessionId === activeSessionId
  }
}

async function connectRemote() {
  if (!terminal || !terminalHost.value || !props.profile) return
  const attempt = startConnectionAttempt()
  const profile = props.profile
  let connectedSessionId = ''
  try {
    disconnect(false, false)
    activeSession.value = 'remote'
    activeSessionProfile.value = profile
    status.value = 'connecting'
    terminal.reset()
    const size = currentTerminalSize()
    terminal.writeln(`Connecting SSH profile: ${profile.name}`)
    scrollTerminalToBottom()
    setTerminalOutputBuffer(`Connecting SSH profile: ${profile.name}\n`)
    emitTerminalSnapshot()
    connectedSessionId = await connectProfile(profile.id, size.cols, size.rows)
    if (!isCurrentConnectionAttempt(attempt)) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    sessionId = connectedSessionId
    if (!await attachTerminalEvents()) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    if (!isCurrentConnectionAttempt(attempt) || sessionId !== connectedSessionId) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    const active = await verifyTerminalSessionStillActive(connectedSessionId)
    if (!isCurrentConnectionAttempt(attempt) || sessionId !== connectedSessionId) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    if (!active) return
    terminalInputReady = true
    flushTerminalProtocolResponses()
    flushPreReadyTerminalInput()
    status.value = 'remote'
    syncTerminalSize(true)
    await nextTick()
    focusTerminalUnlessNavigatingTabs()
  } catch (error) {
    if (!isCurrentConnectionAttempt(attempt)) {
      if (connectedSessionId) void disconnectTerminal(connectedSessionId)
      return
    }
    const failedSessionId = sessionId || connectedSessionId
    advanceTerminalInputGeneration()
    sessionId = ''
    detachTerminalEvents()
    if (failedSessionId) void disconnectTerminal(failedSessionId)
    status.value = 'error'
    activeSession.value = 'remote'
    activeSessionProfile.value = profile
    const detail = formatError(error)
    const message = `\r\nSSH connection failed: ${detail}\r\n${TERMINAL_RECONNECT_HINT}\r\n`
    ingestTerminalOutput(message, true)
    if (shouldAskForSshHostKeyReset(error)) {
      openSshHostKeyPrompt(detail)
    } else if (shouldAskForSshPassword(error)) {
      openSshAuthPrompt(detail)
    }
  }
}

async function connectLocal() {
  if (!terminal || !terminalHost.value) return
  const attempt = startConnectionAttempt()
  const requestedSessionId = createTerminalSessionId('local')
  let connectedSessionId = ''
  try {
    disconnect(false, false)
    status.value = 'connecting'
    activeSession.value = 'local'
    activeSessionProfile.value = undefined
    terminal.reset()
    terminal.writeln('Opening local shell...')
    scrollTerminalToBottom()
    setTerminalOutputBuffer('Opening local shell...\n')
    emitTerminalSnapshot()
    const size = currentTerminalSize()
    sessionId = requestedSessionId
    if (!await attachTerminalEvents()) throw new Error('Failed to attach local terminal events')
    connectedSessionId = await connectLocalTerminal(
      size.cols,
      size.rows,
      requestedSessionId,
      shellIntegrationInjectionEnabled()
    )
    if (!isCurrentConnectionAttempt(attempt)) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    if (connectedSessionId !== sessionId) {
      sessionId = connectedSessionId
      if (!await attachTerminalEvents()) {
        void disconnectTerminal(connectedSessionId)
        return
      }
    }
    if (!isCurrentConnectionAttempt(attempt) || sessionId !== connectedSessionId) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    const active = await verifyTerminalSessionStillActive(connectedSessionId)
    if (!isCurrentConnectionAttempt(attempt) || sessionId !== connectedSessionId) {
      void disconnectTerminal(connectedSessionId)
      return
    }
    if (!active) return
    terminalInputReady = true
    flushTerminalProtocolResponses()
    flushPreReadyTerminalInput()
    status.value = 'local'
    syncTerminalSize(true)
    await nextTick()
    focusTerminalUnlessNavigatingTabs()
  } catch (error) {
    if (!isCurrentConnectionAttempt(attempt)) {
      if (connectedSessionId) void disconnectTerminal(connectedSessionId)
      return
    }
    advanceTerminalInputGeneration()
    sessionId = ''
    detachTerminalEvents()
    if (connectedSessionId) void disconnectTerminal(connectedSessionId)
    if (isTauriUnavailableError(error)) {
      enterPreviewMode()
    } else {
      enterLocalShellErrorMode(error)
    }
  }
}

function enterLocalShellErrorMode(error: unknown) {
  terminalInputReady = false
  status.value = 'error'
  activeSession.value = 'local'
  activeSessionProfile.value = undefined
  sessionId = ''
  const detail = formatError(error)
  const message = `Local shell failed to start: ${detail}`
  terminal?.reset()
  terminal?.writeln('\x1b[31mLocal shell failed to start.\x1b[0m')
  terminal?.writeln(detail)
  terminal?.writeln('')
  terminal?.writeln(TERMINAL_RECONNECT_HINT)
  scrollTerminalToBottom()
  appendTerminalOutput(`${message}\n${TERMINAL_RECONNECT_HINT}\n`)
}

function enterPreviewMode() {
  terminalInputReady = false
  status.value = 'preview'
  activeSession.value = 'preview'
  activeSessionProfile.value = undefined
  sessionId = ''
  terminal?.clear()
  terminal?.writeln('\x1b[33mTauri backend is not available in browser preview.\x1b[0m')
  terminal?.writeln('Run `cargo run` inside src-tauri to attach a local shell.')
  terminal?.writeln('')
  appendTerminalOutput('Tauri backend is not available in browser preview.\nRun `cargo run` inside src-tauri to attach a local shell.\npreview$ ')
  writeTerminalView('\x1b[94mpreview\x1b[0m$ ', true)
  shellPromptText = 'preview$'
  shellPromptSignature = parseShellPrompt(shellPromptText)
  shellPromptDiscoveryOpen = false
  resetTrackedTerminalInput('shell')
}

function enterSftpProfileMode() {
  if (!terminal || !props.profile) return
  disconnect(false)
  terminalInputReady = false
  status.value = 'sftp'
  activeSession.value = 'sftp'
  activeSessionProfile.value = props.profile
  sessionId = ''
  terminal.reset()
  terminal.writeln('\x1b[36mSFTP profile is ready.\x1b[0m')
  terminal.writeln(`Profile: ${props.profile.name}`)
  terminal.writeln(`Target: ${props.profile.target.username || 'user'}@${props.profile.target.host || 'server'}`)
  terminal.writeln(`Mode: ${props.profile.fileTransferMode === 'sftp-gateway' ? 'SFTP 经网关' : 'SFTP 直连'}`)
  terminal.writeln('')
  terminal.writeln('Use the SFTP workspace on the right to browse, upload, and download files.')
  scrollTerminalToBottom()
  setTerminalOutputBuffer([
    'SFTP profile is ready.',
    `Profile: ${props.profile.name}`,
    `Target: ${props.profile.target.username || 'user'}@${props.profile.target.host || 'server'}`,
    `Mode: ${props.profile.fileTransferMode === 'sftp-gateway' ? 'SFTP 经网关' : 'SFTP 直连'}`,
    'Use the SFTP workspace on the right to browse, upload, and download files.'
  ].join('\n'))
  emitTerminalSnapshot()
  void nextTick(() => terminal?.focus())
}

function clearTerminal() {
  terminal?.clear()
}

async function copyTerminalOutput() {
  if (!terminalOutputBuffer.trim()) return
  await writeClipboard(terminalOutputBuffer)
}

function restartLocalTerminal() {
  if (props.agentControlled) {
    showQuickCommandBarNotice('Agent 正在接管当前终端，任务结束后恢复操作。')
    return
  }
  void connectLocal()
}

function showQuickCommandBarNotice(message: string) {
  quickCommandBarNotice.value = message
  if (quickCommandBarNoticeTimer !== undefined) window.clearTimeout(quickCommandBarNoticeTimer)
  quickCommandBarNoticeTimer = window.setTimeout(() => {
    quickCommandBarNotice.value = ''
    quickCommandBarNoticeTimer = undefined
  }, 2600)
}

function fillCommand(command: string) {
  const value = command.trim()
  if (!value) return false
  if (props.agentControlled) {
    showQuickCommandBarNotice('Agent 正在接管当前终端，暂不允许手动输入。')
    return false
  }
  // 提示语按就绪判定给,而不是看影子缓冲:缓冲为空只说明跟踪不知道行里有什么,
  // 不代表行是空的,反过来也一样
  const readiness = commandExecutionReadiness()
  if (readiness !== 'ready') {
    showQuickCommandBarNotice(
      readiness === 'line-busy'
        ? '当前命令行已有输入，请先提交或清空。'
        : readiness === 'unavailable'
          ? '当前终端不可用。'
          : '当前终端不在可识别的命令提示符。'
    )
    focusTerminal()
    return false
  }
  closeCompletion()
  if (sendInteractiveTerminalInput(value, false)) {
    showQuickCommandBarNotice('已填入终端，按 Enter 执行。')
    return true
  }
  showQuickCommandBarNotice('当前终端不可用。')
  return false
}

function terminalInputDestinationAvailable() {
  return status.value === 'preview' || terminalBackendInputReady()
}

function takePendingTrackedCommands() {
  return pendingTrackedCommands.splice(0)
}

function takePendingDeferredCommandCaptures() {
  return pendingDeferredCommandCaptures.splice(0)
}

function runTerminalInputCommit(commit: () => void) {
  try {
    commit()
  } catch (error) {
    console.error('failed to commit terminal input side effect', error)
  }
}

function runTerminalInputFailure(failure: (error: unknown) => void, error: unknown) {
  try {
    failure(error)
  } catch (callbackError) {
    console.error('failed to report terminal input failure', callbackError)
  }
}

function writePreparedTerminalInput(data: string, options: PreparedTerminalInputOptions) {
  if (!data || !terminalInputDestinationAvailable()) return false
  if (!options.intent) invalidateCaptureCapability()
  const submittedCommands = [...(options.submittedCommands ?? [])]
  const commits: Array<() => void> = []
  const failures: Array<(error: unknown) => void> = []
  if (submittedCommands.length > 0) {
    commits.push(() => commitTrackedCommands(submittedCommands))
  }
  if (options.onWritten) commits.push(options.onWritten)
  if (options.onWriteFailed) failures.push(options.onWriteFailed)

  if (terminalBackendInputReady()) {
    if (!enqueueTerminalInput(data, options.source, commits, failures, options.sourceTerminalId, options.intent)) return false
    // vim 鼠标模式下 xterm 会以 onData 形式发出鼠标上报等转义序列,并不代表
    // 用户在终端打字;此时不抢焦点,避免把 AI/脚本面板输入框的焦点拉回终端
    if (!options.preserveFocus && (options.source !== 'interactive' || !data.startsWith('\x1b'))) {
      void nextTick(() => terminal?.focus())
    }
    return true
  }
  if (status.value !== 'preview') return false
  ingestTerminalOutput(data, true)
  commits.forEach(runTerminalInputCommit)
  if (shellPromptSignature) shellPromptDiscoveryOpen = false
  return true
}

/** Review and execution share the immutable backend intent, including transport. */
async function prepareExecutionTarget(capture = false) {
  const boundSession = sessionId
  const generation = terminalInputGeneration
  const guard = () => sessionId !== boundSession || terminalInputGeneration !== generation ? '目标终端已经变化' : ''
  if (capture) {
    const mode = await ensureAgentCapture()
    if (guard()) throw new Error(guard())
    if (mode === 'unsupported') throw new Error('当前终端不支持可靠命令捕获')
  }
  let target = await commandPolicy.commandExecutionTarget(boundSession)
  if (guard()) throw new Error(guard())
  if (target.context.shell === 'unknown' && !['powershell', 'cmd'].includes(shellPromptSignature?.kind ?? '')) {
    const probe = createReadyAgentCommand(commandExecutionReadiness, guard, () => runCommandAndCapture('', { probe: { kind: 'context' }, maxOutputChars: 8192, dispatchGuard: guard }))
    const timer = window.setTimeout(() => probe.cancel(), 8000)
    try {
      const result = await probe.result
      if (guard()) throw new Error(guard())
      if (result.status === 'completed' && result.exitCode === 0 && !result.truncated) {
        const context = parseCommandContext(result.output)
        if (context) target = await commandPolicy.updateCommandContext(target, context)
      }
    } finally { window.clearTimeout(timer) }
  }
  // Probe END can precede the prompt. Wait for readiness without sending input.
  const ready = createReadyAgentCommand(commandExecutionReadiness, guard, () => ({
    result: Promise.resolve({ status: 'completed' as const, output: '', durationMs: 0, truncated: false }), peekOutput: () => '', cancel() {}
  }))
  const outcome = await ready.result
  if (outcome.status !== 'completed') throw new Error(outcome.failureReason ?? '终端未就绪')
  return target
}

async function waitForCommandExecutionReady() {
  const boundSession = sessionId
  const generation = terminalInputGeneration
  const guard = () => sessionId !== boundSession || terminalInputGeneration !== generation ? '目标终端已经变化' : ''
  const ready = createReadyAgentCommand(commandExecutionReadiness, guard, () => ({
    result: Promise.resolve({ status: 'completed' as const, output: '', durationMs: 0, truncated: false }), peekOutput: () => '', cancel() {}
  }))
  const outcome = await ready.result
  if (outcome.status !== 'completed') throw new Error(outcome.failureReason ?? '终端未就绪')
}

async function prepareCommandIntent(source: string, operation: CommandIntent['operation'] = 'command', capture = false, fullAccessTicket?: string) {
  const multiline = operation === 'command' && source.includes('\n')
  const boundSession = sessionId
  const boundGeneration = terminalInputGeneration
  const target = capture || multiline
    ? await prepareExecutionTarget(true)
    : await commandPolicy.commandExecutionTarget(boundSession)
  if (sessionId !== boundSession || terminalInputGeneration !== boundGeneration) throw new Error('目标终端已经变化，请重新分析')
  const mode = capture ? agentCaptureMode() : 'none'
  if (mode === 'unsupported') throw new Error('当前终端不支持可靠命令捕获')
  let transport: CommandIntent['capture']['kind'] = mode
  if (capture && multiline && agentCaptureMode() === 'markers') {
    transport = await ensureBracketedCapture() ? 'bracketed' : (capture ? 'sentinel' : mode)
  }
  return fullAccessTicket
    ? commandPolicy.analyzeAgentFullAccessCommand(target, source, transport, fullAccessTicket)
    : commandPolicy.analyzeCommandIntent(target, source, operation, transport)
}

async function executeCommand(command: string) {
  if (props.agentControlled || !command.trim()) return false
  let intent: CommandIntent | undefined
  try {
    intent = await prepareCommandIntent(command.trim())
    if (intent.analysis.decision !== 'allow') {
      if (!reviewCommand) throw new Error('命令审批界面未接入')
      if (!await reviewCommand([{ intent, label: activeSessionProfile.value?.name ?? props.terminalId }])) return false
      await commandPolicy.approveCommandIntent(intent.reference, intent.source)
    }
    return await new Promise<boolean>((resolve, reject) => {
      if (!dispatchPreparedCommand(intent!, reject, () => resolve(true))) resolve(false)
    })
  } catch (error) {
    showQuickCommandBarNotice(`命令未发送：${formatError(error)}`)
    return false
  } finally { if (intent) void commandPolicy.cancelCommandIntent(intent.reference).catch(() => {}) }
}

function dispatchPreparedCommand(intent: CommandIntent, onWriteFailed?: (error: unknown) => void, onWritten?: () => void, internalOutputTimeoutMs = 60_000) {
  if (intent.reference.target.sessionId !== sessionId || !terminalBackendInputReady()) return false
  if (applicationPromptPending || internalOutputFilter.active()) return false
  if (intent.capture.kind === 'bracketed' && !terminal?.modes.bracketedPasteMode) return false
  refreshTerminalInputContext()
  if (!terminalLineReadyForAppInput()) return false
  if (!intent.capture.internal) invalidateCaptureCapability()
  closeCompletion()
  const dispatched = intent.terminalInput.replace(/\r$/, '')
  if (intent.capture.internal) {
    internalOutputFilter.begin(dispatched, { debug: props.terminalSettings?.debugMode === true, timeoutMs: internalOutputTimeoutMs, restorePrefix: internalPromptRestorePrefix() })
    scheduleInternalOutputFlush(internalOutputTimeoutMs + 10)
  } else if (intent.capture.kind === 'sentinel') {
    const remaining = sentinelDisplayFilter.begin(intent.capture.nonce, intent.terminalInput, intent.source, props.terminalSettings?.debugMode === true)
    if (remaining) { appendTerminalOutput(remaining); writeTerminalView(remaining) }
    scheduleInternalOutputFlush(65_010)
  }
  if (intent.capture.kind === 'bracketed' && !intent.capture.internal) shellIntegrationAttachment?.tracker.setSubmittedCommand(intent.source)
  // Reserve this input before enqueueing: write acknowledgement and a probe's
  // sentinel result can both precede the next prompt being rendered.
  applicationPromptPending = { markers: shellIntegrationInputActive() }
  const accepted = writePreparedTerminalInput(intent.terminalInput, {
    source: 'command', intent: intent.reference, preserveFocus: props.agentControlled || intent.capture.internal,
    onWritten: () => { if (!intent.capture.internal && !shellIntegrationInputActive()) recordCommand(intent.source); onWritten?.() },
    onWriteFailed: error => { applicationPromptPending = undefined; if (intent.capture.internal) finishFileInput(dispatched); else shellIntegrationAttachment?.tracker.setSubmittedCommand(''); onWriteFailed?.(error) }
  })
  if (!accepted) { applicationPromptPending = undefined; if (intent.capture.internal) finishFileInput(dispatched); else shellIntegrationAttachment?.tracker.setSubmittedCommand(''); return false }
  shellCommandAwaitingPrompt = true
  resetTrackedTerminalInput('unknown')
  pendingInputControlSequence = ''
  return true
}

function forwardInteractiveTerminalInput(data: string, synchronize = true) {
  if (!data || !terminalInputDestinationAvailable()) return false
  shellIntegrationAttachment?.tracker.setSubmittedCommand('')
  if ((data.includes('\r') || data.includes('\n') || data.includes('\x03')) && shellIntegrationInputActive()) {
    applicationPromptPending = undefined
  }
  invalidateCaptureCapability()
  resumeUserOutput()
  const beforeState = terminalInputSyncState()
  const inputResult = trackUserInput(data)
  updateCompletionAfterInput(inputResult)
  const afterState = terminalInputSyncState()
  const submittedCommands = takePendingTrackedCommands()
  const deferredCaptures = takePendingDeferredCommandCaptures()
  const event: TerminalInputEvent | undefined = synchronize
    ? {
        terminalId: props.terminalId,
        data,
        beforeState,
        safeToSync: terminalInputSafeForSync(data, beforeState, afterState)
      }
    : undefined
  const accepted = writePreparedTerminalInput(data, {
    source: 'interactive',
    submittedCommands,
    onWritten: () => {
      deferredCaptures.forEach(scheduleDeferredCommandCapture)
      if (event) emit('terminalInput', event)
    }
  })
  if (!accepted) invalidateTrackedTerminalInput()
  return accepted
}

function sendInteractiveTerminalInput(data: string, synchronize = true) {
  return forwardInteractiveTerminalInput(data, synchronize)
}

function writeSyncedTerminalInput(data: string, sourceTerminalId: string) {
  if (props.agentControlled) return false
  if (!data || !terminalInputDestinationAvailable()) return false
  resumeUserOutput()
  const inputResult = trackUserInput(data)
  updateCompletionAfterInput(inputResult)
  const submittedCommands = takePendingTrackedCommands()
  const deferredCaptures = takePendingDeferredCommandCaptures()
  const accepted = writePreparedTerminalInput(data, {
    source: 'synced',
    sourceTerminalId,
    submittedCommands,
    onWritten: () => deferredCaptures.forEach(scheduleDeferredCommandCapture)
  })
  if (!accepted) invalidateTrackedTerminalInput()
  return accepted
}

function writeTerminalInput(data: string) {
  if (props.agentControlled) return false
  if (!data || !terminalInputDestinationAvailable()) return false
  resumeUserOutput()
  if (data.includes('\r') || data.includes('\n')) shellCommandAwaitingPrompt = true
  resetTrackedTerminalInput('unknown')
  pendingInputControlSequence = ''
  closeCompletion()
  return writePreparedTerminalInput(data, { source: 'direct' })
}

function writeFileInput(data: string): Promise<boolean> {
  if (props.agentControlled) return Promise.resolve(false)
  if (!data || !terminalBackendInputReady() || commandExecutionReadiness() !== 'ready') return Promise.resolve(false)
  const timeoutMs = data.includes('AI_TERM_IDENT_BEGIN_') ? 12_000 : 60_000
  const wrapped = `${wrapInternalTerminalCommand(data)}\n`
  const token = internalOutputFilter.begin(data, {
    debug: props.terminalSettings?.debugMode === true,
    echo: wrapped,
    timeoutMs,
    restorePrefix: internalPromptRestorePrefix()
  })
  if (token) scheduleInternalOutputFlush(timeoutMs + 10)
  if (data.includes('\r') || data.includes('\n')) shellCommandAwaitingPrompt = true
  resetTrackedTerminalInput('unknown')
  pendingInputControlSequence = ''
  closeCompletion()
  return new Promise((resolve, reject) => {
    const fail = (error: unknown) => { finishFileInput(data); reject(error) }
    const dispatched = token ? wrapped : data
    if (!enqueueTerminalInput(dispatched, 'direct', [() => resolve(true)], [fail])) {
      finishFileInput(data)
      resolve(false)
    }
  })
}

function interruptFileInput(): Promise<boolean> {
  if (props.agentControlled) return Promise.resolve(false)
  if (!terminalBackendInputReady()) return Promise.resolve(false)
  return new Promise((resolve, reject) => {
    if (!enqueueTerminalInput('\x03', 'direct', [() => resolve(true)], [reject])) resolve(false)
  })
}

async function pasteClipboardToTerminal() {
  if (props.agentControlled) return
  try {
    const text = await readClipboard()
    if (!text) return
    if (props.agentControlled) return
    if (terminal && terminalBackendInputReady()) {
      terminal.paste(text)
      return
    }
    sendInteractiveTerminalInput(text.replace(/\r?\n/g, '\r'))
  } catch (error) {
    console.warn('failed to paste terminal clipboard', error)
  }
}

function requestTerminalPaste(event: MouseEvent | PointerEvent) {
  event.preventDefault()
  event.stopPropagation()
  terminal?.focus()
  lastRightClickPasteAt = Date.now()
  void pasteClipboardToTerminal()
}

function handleTerminalPointerDown(event: PointerEvent) {
  if (event.button === 0 && selectionCopyTimer !== undefined) {
    // A previous selection's delayed normalization calls terminal.select(),
    // which would detach xterm's listeners in the middle of this new drag.
    window.clearTimeout(selectionCopyTimer)
    selectionCopyTimer = undefined
  }
  if (event.button !== 2) return
  requestTerminalPaste(event)
}

function handleTerminalContextMenu(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  if (Date.now() - lastRightClickPasteAt < 350) return
  requestTerminalPaste(event)
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function isTauriUnavailableError(error: unknown) {
  const message = formatError(error)
  return message.includes('__TAURI_IPC__') || message.includes('window.__TAURI_IPC__') || message.includes('invoke')
}

function disconnect(renderReady = true, cancelPending = true) {
  if (cancelPending) connectionAttempt += 1
  const previousSessionId = sessionId
  advanceTerminalInputGeneration()
  sessionId = ''
  activeSession.value = 'local'
  activeSessionProfile.value = undefined
  status.value = 'idle'
  resetTrackedTerminalInput('unknown')
  closeCompletion()
  detachTerminalEvents()
  if (previousSessionId) {
    void disconnectTerminal(previousSessionId)
  }
  if (renderReady && terminal) renderIdlePrompt(terminal)
}

function disconnectFromButton() {
  if (props.agentControlled) {
    showQuickCommandBarNotice('Agent 正在接管当前终端，任务结束后才能断开。')
    return
  }
  disconnect()
}

function focusTerminal() {
  terminal?.focus()
  terminalHost.value?.focus()
}

function focusTerminalUnlessNavigatingTabs() {
  if (!props.active || document.activeElement?.closest('.session-tabs, .session-view-tabs')) return
  focusTerminal()
}

onBeforeUnmount(() => {
  terminalDisposed = true
  terminalAppearanceVersion++
  terminalHost.value?.removeEventListener('pointerdown', handleTerminalPointerDown, true)
  terminalHost.value?.removeEventListener('contextmenu', handleTerminalContextMenu, true)
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  if (quickCommandBarNoticeTimer !== undefined) window.clearTimeout(quickCommandBarNoticeTimer)
  if (terminalOutputEmitTimer !== undefined) window.clearTimeout(terminalOutputEmitTimer)
  if (selectionCopyTimer !== undefined) window.clearTimeout(selectionCopyTimer)
  quickCommandSettingsButton.value?.removeEventListener('pointerdown', handleQuickCommandSettingsPointerDown, true)
  if (terminalFitFrame) window.cancelAnimationFrame(terminalFitFrame)
  if (terminalScrollFrame) window.cancelAnimationFrame(terminalScrollFrame)
  disconnect(false)
  resizeObserver?.disconnect()
  detachTerminalEvents()
  dataDisposable?.dispose()
  writeParsedDisposable?.dispose()
  selectionDisposable?.dispose()
  selectionRenderDisposable?.dispose()
  shellIntegrationAttachment?.dispose()
  shellIntegrationAttachment = undefined
  webglAddon?.dispose()
  webglAddon = undefined
  terminal?.dispose()
  fitAddon = undefined
})

defineExpose({
  prepareCommandIntent, prepareExecutionTarget, waitForCommandExecutionReady, dispatchPreparedCommand,
  agentCapturePreparing,
  agentCaptureSupported,
  clearTerminal,
  commandExecutionReadiness,
  disconnectFromButton,
  ensureAgentCapture,
  executeCommand,
  fillCommand,
  focusTerminal,
  pinQuickCommand,
  restartLocalTerminal,
  runCommandAndCapture,
  terminalInputSyncState,
  writeTerminalInput,
  writeFileInput,
  finishFileInput,
  interruptFileInput,
  writeSyncedTerminalInput
})
</script>

<template>
  <main class="terminal-pane" :class="{ 'agent-controlled': props.agentControlled }" :style="terminalSurfaceStyle">
    <section class="terminal-wrap">
      <div class="terminal-frame terminal-native-code">
        <div ref="terminalBodyWrap" class="terminal-body-wrap">
          <div v-if="props.agentControlled" class="terminal-agent-takeover" role="status">
            <span class="terminal-agent-emblem" aria-hidden="true"><UiIcon name="shield" size="18" /></span>
            <div class="terminal-agent-copy">
              <strong>Agent 接管中</strong>
              <span>此终端暂不可输入，任务结束后自动恢复</span>
            </div>
            <small>可切换其他终端继续操作</small>
          </div>
          <div ref="terminalHost" class="xterm-host" aria-label="终端直接输入" />
          <div
            v-if="terminalCompletionOpen"
            ref="terminalCompletion"
            class="terminal-completion"
            :data-side="completionPlacement"
            :style="completionPositionStyle"
            role="listbox"
            aria-label="命令推荐"
          >
            <button
              v-for="(suggestion, index) in completionSuggestions"
              :key="`${suggestion.source}-${suggestion.command}`"
              type="button"
              role="option"
              :class="{ selected: index === selectedCompletionIndex }"
              :aria-selected="index === selectedCompletionIndex"
              @pointerdown.prevent="acceptCompletionSuggestion(suggestion)"
            >
              <code>
                <mark>{{ suggestion.command.slice(0, completionPrefixLength) }}</mark><span class="completion-tail">{{ suggestion.command.slice(completionPrefixLength) }}</span>
              </code>
              <span class="completion-meta">
                <span class="completion-source" :class="suggestion.source">{{ completionSourceLabel(suggestion.source) }}</span>
                <span v-if="suggestion.count" class="completion-count">{{ suggestion.count }}×</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
    <section class="quick-command-bar" aria-label="固定命令">
      <span>固定命令</span>
      <button v-for="command in quickCommands" :key="command" type="button" :disabled="props.agentControlled" title="填入终端" @click="fillCommand(command)">
        {{ command }}
      </button>
      <span v-if="quickCommandBarNotice" class="quick-command-bar-notice" aria-live="polite">{{ quickCommandBarNotice }}</span>
      <button ref="quickCommandSettingsButton" class="icon-button" type="button" :disabled="props.agentControlled" title="固定命令设置" aria-label="固定命令设置" @click.stop="openQuickCommandSettings"><UiIcon name="settings" /></button>
    </section>

    <teleport to="body">
      <Transition name="dialog-motion">
      <div v-if="sshAuthPromptOpen" class="modal-backdrop" role="presentation">
        <section class="modal ssh-auth-modal" role="dialog" aria-modal="true" aria-label="SSH &#35748;&#35777;">
          <div class="modal-head">
            <div>
              <strong>SSH &#35748;&#35777;</strong>
              <span>{{ sshAuthTargetLabel(activeSessionProfile) }}&#38656;&#35201;&#30331;&#24405;&#23494;&#30721;</span>
            </div>
            <button class="icon-button" type="button" title="&#20851;&#38381;" aria-label="&#20851;&#38381;" :disabled="sshAuthSaving" @click="closeSshAuthPrompt"><UiIcon name="close" /></button>
          </div>
          <div class="ssh-auth-body">
            <div class="ssh-auth-target">
              <strong>{{ activeSessionProfile?.name ?? props.profile?.name }}</strong>
              <span>{{ activeSessionProfile ? `${activeSessionProfile.target.username || 'user'}@${activeSessionProfile.target.host || 'server'}` : '' }}</span>
            </div>
            <label>
              <span>&#23494;&#30721;</span>
              <input
                v-model="sshAuthPassword"
                type="password"
                autocomplete="current-password"
                placeholder="&#36755;&#20837;&#21518;&#20445;&#23384;&#21040;&#35813;&#36830;&#25509;"
                @keydown.enter.prevent="submitSshAuthPassword"
              />
            </label>
            <p class="ssh-auth-hint">&#23494;&#30721;&#20250;&#20445;&#23384;&#21040;&#24403;&#21069;&#36830;&#25509;&#37197;&#32622;&#12290;&#19979;&#27425;&#36830;&#25509;&#20250;&#22312; SSH &#35748;&#35777;&#38454;&#27573;&#33258;&#21160;&#20351;&#29992;&#65292;&#32456;&#31471;&#37324;&#19981;&#20877;&#37325;&#22797;&#24377;&#23494;&#30721;&#25552;&#31034;&#12290;</p>
            <p v-if="sshAuthFailedDetail" class="ssh-auth-detail">{{ sshAuthFailedDetail }}</p>
            <p v-if="sshAuthError" class="save-feedback error">{{ sshAuthError }}</p>
          </div>
          <div class="modal-actions">
            <button class="text-button" type="button" :disabled="sshAuthSaving" @click="closeSshAuthPrompt">{{ '\u53d6\u6d88' }}</button>
            <button class="text-button primary-action" type="button" :disabled="sshAuthSaving" @click="submitSshAuthPassword">
              {{ sshAuthSaving ? '\u8fde\u63a5\u4e2d...' : '\u4fdd\u5b58\u5e76\u8fde\u63a5' }}
            </button>
          </div>
        </section>
      </div>
      </Transition>
    </teleport>

    <teleport to="body">
      <Transition name="dialog-motion">
      <div v-if="sshHostKeyPromptOpen" class="modal-backdrop" role="presentation">
        <section class="modal ssh-host-key-modal" role="dialog" aria-modal="true" aria-label="SSH 主机密钥变更">
          <div class="modal-head">
            <div>
              <strong>SSH 主机密钥变更</strong>
              <span>远端主机身份与 AI Term 记录不一致</span>
            </div>
            <button class="icon-button" type="button" title="关闭" aria-label="关闭" :disabled="sshHostKeySaving" @click="closeSshHostKeyPrompt"><UiIcon name="close" /></button>
          </div>
          <div class="ssh-auth-body ssh-host-key-body">
            <div class="ssh-auth-target ssh-host-key-target">
              <strong>{{ sshHostKeyTarget?.label }}</strong>
              <span v-if="sshHostKeyKnownHosts">记录文件：{{ sshHostKeyKnownHosts }}</span>
              <span v-else>AI Term known_hosts</span>
            </div>
            <p class="ssh-host-key-risk">这通常发生在服务器重装、IP 复用或堡垒机目标变更后，也可能代表中间人攻击。请先确认远端新指纹可信，再更新本机记录。</p>
            <p v-if="sshHostKeyFailedDetail" class="ssh-auth-detail ssh-host-key-detail">{{ sshHostKeyFailedDetail }}</p>
            <p v-if="sshHostKeyError" class="save-feedback error">{{ sshHostKeyError }}</p>
          </div>
          <div class="modal-actions">
            <button class="text-button" type="button" :disabled="sshHostKeySaving" @click="closeSshHostKeyPrompt">取消</button>
            <button class="text-button primary-action" type="button" :disabled="sshHostKeySaving" @click="confirmSshHostKeyReset">
              {{ sshHostKeySaving ? '处理中...' : '已确认，更新并重连' }}
            </button>
          </div>
        </section>
      </div>
      </Transition>
    </teleport>

    <teleport to="body">
      <Transition name="dialog-motion">
      <div v-if="quickCommandSettingsOpen" class="modal-backdrop quick-command-backdrop" :class="props.appTheme === 'light' ? 'theme-light' : 'theme-dark'" role="presentation">
        <section class="modal quick-command-modal" role="dialog" aria-modal="true" aria-label="固定命令设置">
          <div class="modal-head">
            <div>
              <strong>固定命令</strong>
              <span>{{ quickCommandEnabledCount }} 个将启用</span>
            </div>
            <button class="icon-button" type="button" title="关闭" aria-label="关闭" @click="closeQuickCommandSettings"><UiIcon name="close" /></button>
          </div>

          <div class="quick-command-workbench">
            <div class="quick-command-summary" :class="{ warning: quickCommandHasBlockingIssues }">
              <span>逐条编辑，Enter 新增下一条</span>
              <span>{{ quickCommandHasBlockingIssues ? '存在需处理项' : '保存前会自动合并重复命令' }}</span>
            </div>

            <div class="quick-command-list" role="list">
              <div
                v-for="(command, index) in quickCommandItems"
                :key="index"
                class="quick-command-row"
                :class="{ invalid: quickCommandStatus(command, index).blocking }"
                role="listitem"
              >
                <span class="quick-command-index">{{ index + 1 }}</span>
                <input
                  v-model="quickCommandItems[index]"
                  spellcheck="false"
                  placeholder="输入命令，例如 df -h"
                  aria-label="固定命令"
                  @keydown.enter.prevent="addQuickCommandItem(index)"
                />
                <span
                  class="command-risk-status"
                  :class="`risk-${quickCommandStatus(command, index).level}`"
                  :title="quickCommandStatus(command, index).message"
                >
                  {{ quickCommandStatus(command, index).label }}
                </span>
                <div class="quick-command-row-actions">
                  <button class="icon-button" type="button" title="上移" aria-label="上移" :disabled="index === 0" @click="moveQuickCommandItem(index, -1)"><UiIcon name="arrow-up" /></button>
                  <button class="icon-button" type="button" title="下移" aria-label="下移" :disabled="index === quickCommandItems.length - 1" @click="moveQuickCommandItem(index, 1)"><UiIcon name="arrow-down" /></button>
                  <button class="icon-button danger" type="button" title="删除" aria-label="删除" @click="removeQuickCommandItem(index)"><UiIcon name="trash" /></button>
                </div>
                <small v-if="shouldShowQuickCommandMessage(command, index)">{{ quickCommandStatus(command, index).message }}</small>
              </div>
            </div>

            <button class="text-button quick-command-add-row" type="button" :disabled="quickCommandItems.length >= QUICK_COMMAND_LIMIT" @click="addQuickCommandItem()">
              <UiIcon name="plus" size="13" />
              <span>新增命令</span>
            </button>

            <div v-if="quickCommandRecommendations.length" class="quick-command-recommendations">
              <div class="quick-command-recommendation-head">
                <strong>推荐候选</strong>
                <span>{{ quickCommandRecommendations.length }} 条</span>
              </div>
              <div class="quick-command-recommendation-list">
                <button
                  v-for="command in quickCommandRecommendations"
                  :key="command"
                  class="quick-command-recommendation"
                  type="button"
                  @click="addQuickCommandRecommendation(command)"
                >
                  <code>{{ command }}</code>
                  <UiIcon name="plus" size="13" />
                </button>
              </div>
              <div class="quick-command-recommendation-actions">
                <button class="text-button" type="button" @click="appendQuickCommandRecommendations">全部追加</button>
                <button class="text-button" type="button" @click="replaceQuickCommandsWithRecommendations">替换为推荐</button>
              </div>
            </div>

            <div v-if="quickCommandResetConfirm" class="quick-command-reset-confirm">
              <span>确认恢复默认固定命令？当前草稿会被替换。</span>
              <button class="text-button" type="button" @click="cancelResetQuickCommandDraft">取消</button>
              <button class="text-button danger" type="button" @click="confirmResetQuickCommandDraft">确认恢复</button>
            </div>
          </div>

          <p v-if="quickCommandError" class="save-feedback error">{{ quickCommandError }}</p>
          <p v-else-if="quickCommandNotice" class="save-feedback ok">{{ quickCommandNotice }}</p>
          <div class="modal-actions quick-command-actions">
            <button class="text-button" type="button" @click="resetQuickCommandDraft">恢复默认</button>
            <button class="text-button" type="button" @click="recommendQuickCommandsFromHistory">根据历史推荐</button>
            <button class="text-button" type="button" @click="closeQuickCommandSettings">取消</button>
            <button class="text-button primary-action" type="button" :disabled="!quickCommandCanSave" @click="saveQuickCommandSettings">保存</button>
          </div>
        </section>
      </div>
      </Transition>
    </teleport>
  </main>
</template>
