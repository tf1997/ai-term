<script setup lang="ts">
import { createAgentFileToolService } from '../../domains/transfer'
import { captureSurfaceWidth } from '../../shared/ui/surfaceMotion'
import { useCommandPolicyReview, commandReviewerKey, createApplicationCommandExecutor, createSshTaskService } from '../../domains/terminal/index'
import { CommandPolicyReview } from '../../domains/terminal/views'
import type { CommandRiskExplainer } from '../../domains/terminal/index'
import { explainCommandRisk } from '../../domains/ai/index'
import { AiMarkdownMessage } from '../../domains/ai/views'
import { commandPolicyRisks } from '../../shared/security/commandPolicyPresentation'
import AboutDialog from './AboutDialog.vue'
import WindowCaptionControls from './WindowCaptionControls.vue'
import { desktopPlatform } from '../../shared/platform/platform'
import { startDesktopWindowDragging, toggleMaximizeDesktopWindow } from '../../shared/platform/windowChrome'
import { useChromeSelection } from '../layout/useChromeSelection'
import { useTerminalInputRouter } from '../../domains/terminal/index'
import { useScriptRecording } from '../../domains/scripts/index'
import type { TerminalPaneHandle as TerminalPaneInstance } from '../../domains/terminal/types'
import { useConnectionProfiles } from '../../domains/connections/index'
import { useAiConfigs } from '../../domains/ai/index'
import { normalizeConnectionProfileForSave } from '../../domains/connections/index'
import { formatError } from '../../shared/platform/errors'
import { provide, computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

import type { ConnectionProfile } from '../../domains/connections/types'
import type { AppUserSettings } from '../../domains/settings/types'
import { useUserSettings } from '../../domains/settings/index'
import { useAppTheme } from '../../domains/settings/index'
import { useWorkspaceResize } from '../layout/useWorkspaceResize'
import { useSessionView } from '../layout/useSessionView'
import type { SessionView } from '../layout/useSessionView'
import { useToasts } from '../../shared/ui/useToasts'
import { useContextMenu } from '../../shared/ui/useContextMenu'
import { terminalContextMenu } from '../../domains/terminal/index'
import { useCommandHistory } from '../../domains/terminal/index'
import { useWorkspaceSessions } from '../../domains/ai/index'
import { useAiMessages } from '../../domains/ai/index'
import { DEFAULT_AI_SESSION_ID } from '../../domains/ai/index'
import { loadWorkspaceLayoutPreferences, persistWorkspaceLayoutPreferences } from '../../domains/settings/index'
import type { TerminalTab } from '../../domains/terminal/types'
import { useTerminalTabs } from '../../domains/terminal/index'
import type { CommandRecordedEvent, TerminalOutputDeltaEvent, TerminalOutputEvent, TerminalSelectionEvent } from '../../domains/terminal/types'

import { deleteAgentCommandAllowlistEntry, listAgentCommandAllowlist, saveAgentCommandAllowlistEntries } from '../../domains/ai/infrastructure/api'
import { listConnectionProfiles, saveConnectionProfile } from '../../domains/connections/infrastructure/api'
import type { AgentAllowlistEntry, AgentCommandHandle, AgentCommandRunOptions, AiSessionActivity, AiTerminalContext } from '../../domains/ai/types'
import { createReadyAgentCommand } from '../../domains/terminal'

import { createStableRefRegistry } from '../../domains/terminal/index'
import { ConnectionSidebar } from '../../domains/connections/views'
import ContextMenu from '../../shared/ui/ContextMenu.vue'
import AppDialogHost from '../../shared/ui/AppDialogHost.vue'
import { appAlert, appConfirm } from '../../shared/ui/appDialog'
import { SettingsSidebar } from '../../domains/settings/views'
import { TerminalPane, TerminalTabsBar } from '../../domains/terminal/views'
import { FileTransferPanel, TransferTaskCenter } from '../../domains/transfer/views'
import type { TerminalFileBridge, TransferJob } from '../../domains/transfer/index'
import { localOpenPath, localParentPath } from '../../domains/transfer/index'
import WorkspacePanel from './WorkspacePanel.vue'
import UiIcon from '../../shared/ui/UiIcon.vue'

type LeftPanelMode = 'connections' | 'settings'
const LOCAL_CONNECTION_ID = 'local'
const currentPlatform = desktopPlatform()
const showCustomWindowControls = currentPlatform === 'windows'
const connectingProfileId = ref('')
const aboutOpen = ref(false)
const layoutPreferences = loadWorkspaceLayoutPreferences()
const leftPanelMode = ref<LeftPanelMode>(layoutPreferences.leftPanelMode)
const leftCollapsed = ref(layoutPreferences.leftCollapsed)
const rightCollapsed = ref(layoutPreferences.rightCollapsed)
const workspacePanelTab = ref<'history' | 'ai' | 'scripts'>(layoutPreferences.workspacePanelTab)
watch([leftCollapsed, rightCollapsed, workspacePanelTab, leftPanelMode], () => {
  persistWorkspaceLayoutPreferences({ leftCollapsed: leftCollapsed.value, rightCollapsed: rightCollapsed.value, workspacePanelTab: workspacePanelTab.value, leftPanelMode: leftPanelMode.value })
})
const terminalTabState = useTerminalTabs()
const {
  terminalTabs, activeTerminalId, activeTerminal, targetTerminalIds, targetConnectionIds,
  multiTerminalInputEnabled, terminalTargetLabel, terminalTargetTitle, selectTerminalTab,
  addTerminalTab, removeTerminalTab, removeTerminalTabs, moveTerminalTab, updateTerminalStatus, isTerminalTargetSelected,
  pausedTerminalSyncIds, toggleTerminalTarget, setTerminalTargets, selectAllTerminalTargets,
  resetTerminalTargetsToActive
} = terminalTabState
/** Each running conversation owns its original terminal, including background conversations. */
const agentTakeoverTerminalIds = ref(new Set<string>())
const aiSessionActivities = ref<Record<string, AiSessionActivity>>({})
const { activeView, selectView } = useSessionView({ activeTerminalId, terminalTabs })
const visitedFileTerminals = ref<string[]>([])
const filePanelTabs = computed(() => terminalTabs.value.filter(tab => visitedFileTerminals.value.includes(tab.id)))
type FilePanelHandle = {
  focusView: () => void
  acceptTerminalOutput: (event: TerminalOutputDeltaEvent) => void
  openLocation: (job: TransferJob) => Promise<void>
  confirmClose: () => boolean | Promise<boolean>
}
const filePanelRegistry = createStableRefRegistry<FilePanelHandle>()
const terminalFileBridges = new Map<string, TerminalFileBridge>()
const terminalContextVersions = ref<Record<string, number>>({})
const filePanelRoutes = ref<Record<string, string>>({})
watch([activeTerminalId, activeView], ([id, view]) => {
  if (view === 'files' && !visitedFileTerminals.value.includes(id)) visitedFileTerminals.value.push(id)
}, { immediate: true })
const remoteFileSessions = computed(() => terminalTabs.value.filter(tab => tab.profile).map(tab => ({ id: tab.id, title: tab.title })))
// SFTP tabs open a workspace without establishing a live SSH session.
const connectedProfileIds = computed(() => [...new Set(
  terminalTabs.value.filter((tab) => tab.profile && tab.status === 'remote').map((tab) => tab.connectionId)
)])
const pendingConnectionProfileIds = computed(() => [...new Set(
  terminalTabs.value.filter((tab) => tab.profile && tab.status === 'connecting').map((tab) => tab.connectionId)
)])
// shallowRef: component instances are only accessed imperatively; deep
// reactivity would proxy every TerminalPane instance for no benefit.
const terminalRefRegistry = createStableRefRegistry<TerminalPaneInstance>()
const terminalRefs = shallowRef(terminalRefRegistry.values)
const terminalSnapshots = ref<Record<string, string>>({})
const terminalOutputEvents = ref<Record<string, TerminalOutputDeltaEvent>>({})
const terminalSelections = ref<Record<string, TerminalSelectionEvent>>({})
const activeAiSessionId = ref('')
const workspaceSessionState = useWorkspaceSessions({
  onRenameError: (error) => { connectionError.value = formatError(error) }
})
const {
  workspaceSessions, isDraftWorkspaceSession, workspaceSessionById, createDraftWorkspaceSession,
  renameWorkspaceSession, updateWorkspaceSessionTitle, updateWorkspaceSessionContextSummary,
  setWorkspaceSessionMode, setWorkspaceSessionReasoningEffort, loadWorkspaceSessionList
} = workspaceSessionState
const {
  aiMessagesBySession, aiContextBySession, appendAiMessageToActiveTerminal, updateAiMessage,
  setAiContextForTerminal, loadAiSessionState, deleteAiSession
} = useAiMessages(workspaceSessionState)
const { commandHistoryForConnection, loadCommandHistoryForConnection, recordCommandForConnection } = useCommandHistory()
const { contextMenu, openContextMenu, closeContextMenu } = useContextMenu()
const { toasts, showToast, dismissToast } = useToasts()
const policyReview = useCommandPolicyReview()
const aiRiskExplainUnavailable = computed(() => aiConfig.value.baseUrl.trim() && aiConfig.value.model.trim() && (aiConfig.value.apiKey?.trim() || activeAiRuntimeApiKey.value.trim()) ? '' : '暂无可用 AI 配置')
const explainReviewedCommandRisk: CommandRiskExplainer = (item, onText) => explainCommandRisk({
  config: aiConfig.value, apiKey: activeAiRuntimeApiKey.value, requestId: `command-review-risk-${Date.now()}`,
  command: item.intent.source, risks: commandPolicyRisks(item.intent)
}, onText)
provide(commandReviewerKey, policyReview.review)
const { execute: applicationCommandExecutor, agentPolicy: agentCommandPolicy } = createApplicationCommandExecutor({
  panes: terminalRefs, tabs: () => terminalTabs.value, targets: () => [...targetTerminalIds.value],
  isAgentControlled: id => agentTakeoverTerminalIds.value.has(id), review: policyReview.review
})
const { executeCommandOnTargetTerminals, fillHistoryCommandOnActiveTerminal, pinQuickCommandOnActiveTerminal, writeInputToTargetTerminals, syncTerminalInputToTargets, handleTerminalInputWriteFailure } = useTerminalInputRouter({
  tabs: terminalTabState,
  applicationCommandExecutor,
  terminalRefs,
  showToast,
  isTerminalAgentControlled: terminalId => agentTakeoverTerminalIds.value.has(terminalId)
})
const { profiles, selectedProfileId, profileStoreStatus, connectionError, connectionSaveState, connectionSaveError, connectionEditorOpen, connectionEditorMode, connectionDraft, selectedProfile, sidebarProfile, connectionLabels, selectProfile, createProfile, editSelectedProfile, copySelectedProfile, closeConnectionEditor, loadProfiles, saveSelectedProfile, deleteSelectedProfile } = useConnectionProfiles({ openConnectionsPanel, showToast })
const { aiConfigs, selectedAiConfigId, aiConfigSaveState, aiConfigSaveError, aiConfigEditorOpen, aiConfigEditorMode, aiConfigDraft, aiConfig, settingsAiConfig, activeAiRuntimeApiKey, createAiConfig, selectAiConfig, editAiConfig, closeAiConfigEditor, saveAiConfig, deleteSelectedAiConfig, loadAiConfig } = useAiConfigs({ profileStoreStatus, openSettingsPanel, showToast })
const { appSettings, updateUserSettings: saveUserSettings } = useUserSettings()
async function confirmAgentFullAccess() {
  const confirmed = await appConfirm('启用后，Agent 后续任务将跳过命令、文件读写和独立 SSH 操作的风险校验与逐项确认，模型提出的操作会自动执行，可能删除或覆盖数据。仅建议在可丢弃的测试服务器使用。可随时切回默认权限；终端连接、目标绑定、版本核对和传输校验仍会生效。若造成损失或执行结果未知，请自行负责，与本项目无关。', {
    title: '持续启用完全权限？',
    confirmLabel: '我已了解风险，继续',
    danger: true
  })
  return confirmed ? true : null
}
const { appTheme, themeToggleButton, toggleAppTheme } = useAppTheme({
  onThemeChange(theme) {
    showToast('info', '主题已切换', theme === 'light' ? '已切换为白色主题。' : '已切换为深色主题。')
  }
})
let terminalOutputSequence = 0

const activeTerminalSnapshot = computed(() => {
  return terminalSnapshots.value[activeTerminalId.value] ?? ''
})

const activeTerminalOutputEvent = computed(() => {
  return terminalOutputEvents.value[activeTerminalId.value]
})

const activeTerminalSelection = computed(() => {
  return terminalSelections.value[activeTerminalId.value]
})

const activeConnectionId = computed(() => activeTerminal.value?.connectionId ?? LOCAL_CONNECTION_ID)
const { activeScriptRecording, startScriptRecording, stopScriptRecording, clearScriptRecording, appendRecordingOutput, appendRecordingCommand, removeScriptRecording } = useScriptRecording({ activeTerminalId, activeConnectionId, activeAiSessionId })
const activeWorkspaceSessionId = computed(() => activeAiSessionId.value)

const activeCommandHistory = computed(() => {
  return commandHistoryForConnection(activeConnectionId.value)
})

function commandHistoryForTab(tab: TerminalTab) {
  return commandHistoryForConnection(tab.connectionId)
}
const activeAiMessages = computed(() => {
  return aiMessagesBySession.value[activeAiSessionId.value] ?? []
})

const activeAiContextStatus = computed(() => {
  return aiContextBySession.value[activeAiSessionId.value]
})

const activeWorkspaceSessions = computed(() => {
  return workspaceSessions.value
})

const aboutRuntimeStats = computed(() => [
  { label: '终端', value: String(terminalTabs.value.length) },
  { label: '连接', value: String(profiles.value.length) },
  { label: '会话', value: String(activeWorkspaceSessions.value.length) },
  { label: '主题', value: appTheme.value === 'light' ? 'Light' : 'Dark' }
])

const sftpWorkbenchActive = computed(() => activeView.value === 'files')
const {
  workspaceWidth,
  workspaceMinWidth,
  workspaceMaxWidth,
  workspaceResizing,
  workspaceLayoutStyle,
  beginWorkspaceResize,
  handleWorkspaceResizeKeydown
} = useWorkspaceResize({ leftCollapsed, rightCollapsed, sftpWorkbenchActive })

const leftSidebarPanel = ref<HTMLElement>()
const connectionsPanelButton = ref<HTMLButtonElement>()
const settingsPanelButton = ref<HTMLButtonElement>()
const leftPanelVisible = computed(() => !leftCollapsed.value)

// Capture before Vue patches the parent grid; measuring in before-leave can
// already see a collapsed zero-width column on a docked layout.
watch(leftPanelVisible, visible => {
  if (!visible && leftSidebarPanel.value) captureSurfaceWidth(leftSidebarPanel.value)
}, { flush: 'sync' })
watch(() => rightCollapsed.value || sftpWorkbenchActive.value, collapsed => {
  const panel = document.getElementById('session-workspace-tools')
  if (collapsed && panel) captureSurfaceWidth(panel)
}, { flush: 'sync' })

function leftPanelTrigger() {
  return leftPanelMode.value === 'connections' ? connectionsPanelButton.value : settingsPanelButton.value
}

function closeLeftPanel() {
  leftCollapsed.value = true
  void nextTick(() => leftPanelTrigger()?.focus())
}

async function connectProfileFromSidebar(profileId: string) {
  const draft = profiles.value.find((profile) => profile.id === profileId)
  if (!draft) return
  selectedProfileId.value = profileId
  try {
    connectingProfileId.value = profileId
    connectionError.value = ''
    const profile = normalizeConnectionProfileForSave(draft)
    await saveConnectionProfile(profile)
    profileStoreStatus.value = 'ready'
    await ensureActiveAiSession(profile.id)
    createTerminalTab(profile)
    await nextTick()
    profiles.value = await listConnectionProfiles()
    selectedProfileId.value = profile.id
  } catch (error) {
    profileStoreStatus.value = 'error'
    connectionError.value = formatError(error)
  } finally {
    connectingProfileId.value = ''
  }
}

async function createLocalTerminalTab() {
  await ensureActiveAiSession(LOCAL_CONNECTION_ID)
  createTerminalTab()
}

function openLocalTerminal() {
  selectedProfileId.value = ''
  void createLocalTerminalTab()
}


function openConnectionsPanel() {
  leftPanelMode.value = 'connections'
  leftCollapsed.value = false
}

function openSettingsPanel() {
  leftPanelMode.value = 'settings'
  leftCollapsed.value = false
}

function toggleConnectionsPanel() {
  if (isLeftPanelActive('connections')) {
    closeLeftPanel()
    return
  }
  openConnectionsPanel()
}

function toggleSettingsPanel() {
  if (isLeftPanelActive('settings')) {
    closeLeftPanel()
    return
  }
  openSettingsPanel()
}

function openAboutPage() {
  aboutOpen.value = true
  closeContextMenu()
}

function closeAboutPage() {
  aboutOpen.value = false
}

function isLeftPanelActive(mode: LeftPanelMode) {
  return leftPanelMode.value === mode && leftPanelVisible.value
}

function leftPanelButtonTitle(mode: LeftPanelMode) {
  if (isLeftPanelActive(mode)) return mode === 'connections' ? '收起连接管理' : '收起设置中心'
  return mode === 'connections' ? '打开连接管理' : '打开设置中心'
}

function openConnectionContextMenu(event: MouseEvent, profileId: string) {
  const profile = profiles.value.find((item) => item.id === profileId)
  if (!profile) return
  selectProfile(profileId)
  openContextMenu(event, profile.name, [
    {
      id: 'connect',
      label: '连接服务器',
      action: () => void connectProfileFromSidebar(profileId)
    },
    {
      id: 'edit',
      label: '编辑连接',
      action: () => editSelectedProfile(profileId)
    },
    {
      id: 'copy',
      label: '\u590d\u5236\u8fde\u63a5',
      action: () => copySelectedProfile(profileId)
    },
    {
      id: 'new',
      label: '新建连接',
      action: createProfile
    },
    {
      id: 'delete',
      label: '删除连接',
      danger: true,
      action: () => void deleteSelectedProfile(profileId)
    }
  ])
}

function openAiConfigContextMenu(event: MouseEvent, configId: string) {
  selectAiConfig(configId)
  openContextMenu(event, configId, [
    {
      id: 'select',
      label: '使用此配置',
      action: () => selectAiConfig(configId)
    },
    {
      id: 'edit',
      label: '编辑 AI 配置',
      action: () => editAiConfig(configId)
    },
    {
      id: 'new',
      label: '新建 AI 配置',
      action: createAiConfig
    },
    {
      id: 'delete',
      label: '删除 AI 配置',
      danger: true,
      action: () => void deleteSelectedAiConfig(configId)
    }
  ])
}

function openTerminalTabContextMenu(event: MouseEvent, tab: TerminalTab) {
  const menu = terminalContextMenu({
    tabs: terminalTabs.value, tabId: tab.id, activeId: activeTerminalId.value, targetIds: targetTerminalIds.value,
    protectedIds: [...agentTakeoverTerminalIds.value],
    select: id => { selectTerminalTab(id); focusActiveTerminalFromWorkspace() },
    toggleTarget: toggleTerminalTarget,
    create: () => { openLocalTerminal(); focusActiveTerminalFromWorkspace() },
    close: closeTerminalTab, closeOthers: closeOtherTerminalTabs, closeRight: closeTerminalTabsToRight,
  })
  if (menu) openContextMenu(event, menu.title, menu.items, menu.description)
}
function openTerminalAreaContextMenu(event: MouseEvent) {
  openContextMenu(event, activeTerminal.value?.title ?? '终端', [
    {
      id: 'copy-output',
      label: '复制当前终端内容',
      disabled: !activeTerminalSnapshot.value,
      action: () => void copyActiveTerminalSnapshot()
    },
    {
      id: 'clear',
      label: '清屏',
      action: () => terminalRefs.value[activeTerminalId.value]?.clearTerminal()
    },
    {
      id: 'disconnect',
      label: '断开当前会话',
      action: () => terminalRefs.value[activeTerminalId.value]?.disconnectFromButton()
    },
    {
      id: 'select-all-targets',
      label: '同步全部终端',
      disabled: terminalTabs.value.length <= 1 || targetTerminalIds.value.length === terminalTabs.value.length,
      action: selectAllTerminalTargets
    },
    {
      id: 'reset-targets',
      label: '停止同步',
      disabled: !multiTerminalInputEnabled.value,
      action: resetTerminalTargetsToActive
    },
    {
      id: 'new-local',
      label: '新建本地终端',
      action: openLocalTerminal
    },
    {
      id: 'close-tab',
      label: '关闭当前标签',
      danger: true,
      disabled: terminalTabs.value.length === 1,
      action: () => closeTerminalTab(activeTerminalId.value)
    },
    {
      id: 'close-others',
      label: '关闭其他终端',
      danger: true,
      disabled: terminalTabs.value.length <= 1,
      action: () => closeOtherTerminalTabs(activeTerminalId.value)
    }
  ])
}
async function copyActiveTerminalSnapshot() {
  if (!activeTerminalSnapshot.value) {
    showToast('warning', '没有可复制内容', '当前终端还没有输出。')
    return
  }
  try {
    await navigator.clipboard?.writeText(activeTerminalSnapshot.value)
    showToast('success', '已复制终端输出')
  } catch (error) {
    showToast('error', '复制失败', formatError(error))
  }
}

function updateUserSettings(settings: AppUserSettings) {
  if (saveUserSettings(settings)) {
    showToast('success', '设置已保存', '终端字体和字号已同步到当前终端。')
  } else {
    showToast('warning', '设置已应用，但未保存', '本地存储不可用，重新打开应用后可能恢复原设置。')
  }
}


async function ensureActiveAiSession(sourceConnectionId = activeConnectionId.value, name = 'Untitled') {
  await loadWorkspaceSessionList()
  const current = workspaceSessionById(activeAiSessionId.value)
  if (current) {
    await loadAiSessionState(current.id)
    return current
  }
  const session = workspaceSessions.value.find((item) => !isDraftWorkspaceSession(item.id))
    ?? createDraftWorkspaceSession(sourceConnectionId, DEFAULT_AI_SESSION_ID, name)
  activeAiSessionId.value = session.id
  await loadAiSessionState(session.id)
  return session
}

async function createWorkspaceSession(connectionId = activeConnectionId.value, name?: string) {
  await loadWorkspaceSessionList()
  return createDraftWorkspaceSession(connectionId, undefined, name)
}


async function createWorkspaceSessionForActiveConnection() {
  const origin = activeTerminal.value
  const activeSession = workspaceSessionById(activeAiSessionId.value)
  const mode = activeSession?.aiMode ?? 'chat'
  try {
    const session = await createWorkspaceSession(origin?.connectionId ?? activeConnectionId.value)
    await setWorkspaceSessionMode(session.id, mode)
    if (activeSession?.reasoningEffort) await setWorkspaceSessionReasoningEffort(session.id, activeSession.reasoningEffort)
    if (origin && agentTakeoverTerminalIds.value.has(origin.id)) createTerminalTab(origin.profile)
    selectWorkspaceSession(session.id)
  } catch (error) {
    connectionError.value = formatError(error)
  }
}


const agentAllowlist = ref<AgentAllowlistEntry[]>([])

async function loadAgentAllowlist() {
  try {
    agentAllowlist.value = await listAgentCommandAllowlist()
  } catch (error) {
    console.error('failed to load agent command allowlist', error)
  }
}

async function persistAgentPattern(pattern: string, sourceCommand: string) {
  await saveAgentCommandAllowlistEntries([pattern], sourceCommand)
  await loadAgentAllowlist()
  showToast('success', '已加入允许列表', `后续无风险命令匹配此前缀时自动执行：${pattern}`)
}

async function persistAgentPatterns(patterns: string[], sourceCommand: string) {
  const uniquePatterns = [...new Set(patterns.map((pattern) => pattern.trim()).filter(Boolean))]
  if (!uniquePatterns.length) return
  await saveAgentCommandAllowlistEntries(uniquePatterns, sourceCommand)
  await loadAgentAllowlist()
  showToast('success', '已加入允许列表', `已原子保存 ${uniquePatterns.length} 个命令前缀，后续复合命令可按段自动执行。`)
}

async function allowAgentPattern(pattern: string, sourceCommand: string) {
  try {
    await persistAgentPattern(pattern, sourceCommand)
  } catch (error) {
    showToast('error', '允许列表保存失败', formatError(error))
  }
}

async function removeAgentAllowlistPattern(pattern: string) {
  try {
    await deleteAgentCommandAllowlistEntry(pattern)
    await loadAgentAllowlist()
  } catch (error) {
    showToast('error', '允许列表删除失败', formatError(error))
  }
}

async function clearAgentAllowlist() {
  try {
    await Promise.all(agentAllowlist.value.map((entry) => deleteAgentCommandAllowlistEntry(entry.pattern)))
    await loadAgentAllowlist()
    showToast('success', '允许列表已清空', 'Agent 命令将恢复人工审批')
  } catch (error) {
    showToast('error', '允许列表清空失败', formatError(error))
  }
}

/** Agent 执行入口:任务开始时绑定的 terminalId 在整个任务期间不变(文档 6.6)。 */
function agentCommandDispatchFailure(reason: string): AgentCommandHandle {
  return {
    result: Promise.resolve({
      status: 'dispatch-failed',
      output: '',
      durationMs: 0,
      truncated: false,
      failureReason: reason
    }),
    peekOutput: () => '',
    cancel: () => {}
  }
}

function agentCommandRunner(terminalId: string, command: string, options?: AgentCommandRunOptions): AgentCommandHandle {
  const tab = terminalTabs.value.find((item) => item.id === terminalId)
  if (!tab) return agentCommandDispatchFailure('任务绑定的终端标签已关闭')
  if (
    options?.connectionGeneration !== undefined &&
    tab.connectionGeneration !== options.connectionGeneration
  ) {
    return agentCommandDispatchFailure('任务绑定的终端已经重新连接；为避免向新会话误发命令，请重新发起任务')
  }
  const pane = terminalRefs.value[terminalId]
  if (!pane) return agentCommandDispatchFailure('任务绑定的终端组件暂不可用')
  const dispatchGuard = () => {
    const currentTab = terminalTabs.value.find((item) => item.id === terminalId)
    if (!currentTab) return '任务绑定的终端标签已关闭'
    if (
      options?.connectionGeneration !== undefined &&
      currentTab.connectionGeneration !== options.connectionGeneration
    ) {
      return '任务绑定的终端已经重新连接；为避免向新会话误发命令，请重新发起任务'
    }
    if (terminalRefs.value[terminalId] !== pane) return '任务绑定的终端组件已经替换'
    return ''
  }
  const start = () => pane.runCommandAndCapture(command, {
    maxOutputChars: options?.maxOutputChars,
    internal: options?.internal,
    intent: options?.intent,
    probe: options?.probe,
    dispatchGuard
  })
  return options?.waitForReady ? createReadyAgentCommand(pane.commandExecutionReadiness, dispatchGuard, start) : start()
}

const sshTasks = createSshTaskService({
  async target(terminalId, generation) {
    const tab = terminalTabs.value.find(item => item.id === terminalId)
    const pane = terminalRefs.value[terminalId]
    if (!tab?.profile || tab.status !== 'remote' || !pane || tab.connectionGeneration !== generation) throw new Error('独立 SSH 任务绑定的连接已关闭或重连')
    const target = await pane.prepareExecutionTarget(false)
    const current = terminalTabs.value.find(item => item.id === terminalId)
    if (!current || current.connectionGeneration !== generation || terminalRefs.value[terminalId] !== pane) throw new Error('独立任务来源连接已变化')
    return target
  }
})
const availableSshTasks = computed(() => {
  const tab = activeTerminal.value
  return tab?.profile && tab.status === 'remote' && !tab.profile.menuProfileId ? sshTasks : undefined
})

const agentFileTools = createAgentFileToolService({
  async target(terminalId, generation) {
    const tab = terminalTabs.value.find(item => item.id === terminalId)
    const pane = terminalRefs.value[terminalId]
    if (!tab || !pane || tab.connectionGeneration !== generation) throw new Error('文件工具绑定的终端已关闭或重连')
    const target = await pane.prepareExecutionTarget(true)
    const current = terminalTabs.value.find(item => item.id === terminalId)
    if (!current || current.connectionGeneration !== generation || terminalRefs.value[terminalId] !== pane) throw new Error('文件工具绑定的终端已变化')
    return target
  },
  capture: (terminalId, generation, plan) => agentCommandRunner(terminalId, plan.intent.source, { intent: plan.intent, internal: true, waitForReady: true, connectionGeneration: generation, maxOutputChars: plan.maxOutputChars })
})

function handleAgentTakeoverChange(terminalId: string, active: boolean) {
  if (active) agentTakeoverTerminalIds.value.add(terminalId)
  else agentTakeoverTerminalIds.value.delete(terminalId)
}

/** Agent 模式可用性快检(同步):返回空串表示可用,否则为不可用原因。 */
function agentAvailabilityCheck(terminalId = activeTerminalId.value): string {
  const pane = terminalRefs.value[terminalId]
  if (!pane) return '当前终端不可用'
  if (!pane.agentCapturePreparing()) {
    const readiness = pane.commandExecutionReadiness()
    if (readiness === 'line-busy') return '当前终端命令行已有输入或补全内容,请先提交或清空'
    if (readiness === 'shell-busy') return 'Shell 尚未返回可执行提示符,请等待当前命令结束'
    if (readiness === 'unavailable') return '当前终端不可用或连接已断开'
  }
  if (!pane.agentCaptureSupported()) {
    return '当前终端的 shell 不支持命令捕获(既无 shell integration 语义标记,也不支持 POSIX printf 哨兵),Agent 暂不可用'
  }
  return ''
}

/**
 * 可用性确认(异步):无语义标记的终端会跑一次哨兵探针。
 * 返回空串表示可用,否则为不可用原因。
 */
async function agentAvailabilityConfirm(terminalId = activeTerminalId.value): Promise<string> {
  const pane = terminalRefs.value[terminalId]
  if (!pane) return '当前终端不可用'
  const mode = await pane.ensureAgentCapture()
  if (mode === 'unsupported') {
    return '当前终端的 shell 不支持哨兵捕获(需 POSIX printf 与 $?),Agent 暂不可用;远端为 fish/PowerShell/cmd 时会出现这种情况'
  }
  return ''
}

const aiTerminalContexts = computed<Record<string, AiTerminalContext>>(() => Object.fromEntries(terminalTabs.value.map(tab => [tab.id, {
  terminalId: tab.id, terminalConnectionGeneration: tab.connectionGeneration, connectionId: tab.connectionId,
  executionTargetLabel: tab.title, executionTargetTitle: tab.title, executionTargetConnectionIds: [tab.connectionId],
  terminalSnapshot: terminalSnapshots.value[tab.id] ?? '', terminalSelection: terminalSelections.value[tab.id],
  commandHistory: commandHistoryForTab(tab),
  sshTasks: tab.profile && tab.status === 'remote' && !tab.profile.menuProfileId ? sshTasks : undefined,
  agentAvailabilityCheck: () => agentAvailabilityCheck(tab.id), agentAvailabilityConfirm: () => agentAvailabilityConfirm(tab.id)
}])))

function handleAiSessionActivity(activity: AiSessionActivity) {
  aiSessionActivities.value = { ...aiSessionActivities.value, [activity.sessionId]: activity }
}

async function deleteWorkspaceSessionForActiveConnection(sessionId: string) {
  if (aiSessionActivities.value[sessionId]?.status && aiSessionActivities.value[sessionId].status !== 'idle') {
    showToast('warning', '会话任务尚未结束', '请先切回该会话停止任务，再删除会话。')
    return
  }
  const sessions = workspaceSessions.value
  if (sessions.length <= 1) {
    await appAlert('至少保留一个会话', { title: '无法删除会话' })
    return
  }
  const session = sessions.find((item) => item.id === sessionId)
  if (!session) return
  if (!await appConfirm(`删除 AI 会话「${session.name}」？\n该会话中的 AI 消息会被删除，命令历史不受影响。`, { title: '删除 AI 会话', confirmLabel: '删除', danger: true })) return
  try {
    if (!await deleteAiSession(sessionId)) return
    delete aiSessionActivities.value[sessionId]
    const remaining = workspaceSessions.value
    if (activeWorkspaceSessionId.value === sessionId) {
      selectWorkspaceSession(remaining[0].id)
    }
  } catch (error) {
    connectionError.value = formatError(error)
  }
}

function selectWorkspaceSession(sessionId: string) {
  if (!workspaceSessionById(sessionId)) return
  const activity = aiSessionActivities.value[sessionId]
  if (activity?.mode === 'agent' && terminalTabs.value.some(tab => tab.id === activity.terminalId)) selectTerminalTab(activity.terminalId)
  activeAiSessionId.value = sessionId
  void loadAiSessionState(sessionId)
}

function focusAiTerminal() {
  const activity = aiSessionActivities.value[activeAiSessionId.value]
  if (activity?.mode === 'agent' && terminalTabs.value.some(tab => tab.id === activity.terminalId)) selectTerminalTab(activity.terminalId)
  focusActiveTerminalFromWorkspace()
}

function clearAiTerminalSelection() {
  const activity = aiSessionActivities.value[activeAiSessionId.value]
  const terminalId = activity?.mode === 'agent' ? activity.terminalId : activeTerminalId.value
  delete terminalSelections.value[terminalId]
}

function createTerminalTab(profile?: ConnectionProfile) {
  const tab = addTerminalTab(profile)
  void loadCommandHistoryForConnection(tab.connectionId)
}

async function closeTerminalTab(tabId: string) {
  if (agentTakeoverTerminalIds.value.has(tabId)) {
    showToast('warning', '终端正在被 Agent 使用', '任务结束后才能关闭此终端；你可以切换到其他终端。')
    return
  }
  if ((await filePanelRegistry.values[tabId]?.confirmClose()) === false) return
  if (!removeTerminalTab(tabId)) return
  cleanUpClosedTerminal(tabId)
}

function cleanUpClosedTerminal(tabId: string) {
  visitedFileTerminals.value = visitedFileTerminals.value.filter(id => id !== tabId)
  filePanelRegistry.remove(tabId)
  terminalFileBridges.delete(tabId)
  delete terminalContextVersions.value[tabId]
  delete filePanelRoutes.value[tabId]
  delete terminalSnapshots.value[tabId]
  delete terminalOutputEvents.value[tabId]
  delete terminalSelections.value[tabId]
  terminalRefRegistry.remove(tabId)
  removeScriptRecording(tabId)
}

async function closeOtherTerminalTabs(tabId: string) {
  if (!terminalTabs.value.some(tab => tab.id === tabId)) return
  const ids = terminalTabs.value
    .filter(tab => tab.id !== tabId && !agentTakeoverTerminalIds.value.has(tab.id))
    .map(tab => tab.id)
  for (const id of ids) {
    if ((await filePanelRegistry.values[id]?.confirmClose()) === false) return
  }
  const closedIds = removeTerminalTabs(ids, tabId)
  closedIds.forEach(cleanUpClosedTerminal)
}

async function closeTerminalTabsToRight(tabId: string) {
  const index = terminalTabs.value.findIndex(tab => tab.id === tabId)
  if (index < 0) return
  const ids = terminalTabs.value.slice(index + 1)
    .filter(tab => !agentTakeoverTerminalIds.value.has(tab.id))
    .map(tab => tab.id)
  for (const id of ids) {
    if ((await filePanelRegistry.values[id]?.confirmClose()) === false) return
  }
  const closedIds = removeTerminalTabs(ids, tabId)
  closedIds.forEach(cleanUpClosedTerminal)
}

function focusActiveTerminal() {
  const terminalId = activeTerminalId.value
  void nextTick(() => {
    if (activeView.value === 'terminal' && activeTerminalId.value === terminalId) {
      terminalRefs.value[terminalId]?.focusTerminal()
    }
  })
}

function selectSessionView(view: SessionView) {
  selectView(view)
  if (view === 'terminal') focusActiveTerminal()
  else void nextTick(() => filePanelRegistry.values[activeTerminalId.value]?.focusView())
}

function terminalFileBridge(terminalId: string): TerminalFileBridge {
  let bridge = terminalFileBridges.get(terminalId)
  if (!bridge) {
    bridge = {
      readiness: () => terminalRefs.value[terminalId]?.commandExecutionReadiness() ?? 'unavailable',
      write: data => terminalRefs.value[terminalId]?.writeFileInput(data) ?? false,
      finish: command => terminalRefs.value[terminalId]?.finishFileInput(command),
      interrupt: () => terminalRefs.value[terminalId]?.interruptFileInput() ?? false
    }
    terminalFileBridges.set(terminalId, bridge)
  }
  return bridge
}

function selectFileSession(terminalId: string) {
  selectTerminalTab(terminalId)
  selectSessionView('files')
}

async function connectFileProfile(profileId: string) {
  await connectProfileFromSidebar(profileId)
  if (activeTerminal.value?.connectionId === profileId) selectSessionView('files')
}

async function openTransferLocation(job: TransferJob) {
  if (job.direction === 'download') {
    try { await localOpenPath(localParentPath(job.targetPath)) }
    catch (error) { showToast('error', '无法打开下载位置', formatError(error)) }
    return
  }
  let tab = terminalTabs.value.find(item => item.id === job.binding.terminalId)
  if (!tab) {
    const profile = profiles.value.find(item => item.id === job.binding.connectionId)
    if (!profile) { showToast('error', '无法打开原目标', '原连接配置已删除。'); return }
    tab = addTerminalTab({ ...profile, fileTransferMode: profile.connectionRole === 'bastion' ? 'sftp-gateway' : 'sftp-direct' })
    if (job.binding.override.profileRoute) filePanelRoutes.value[tab.id] = job.binding.override.profileRoute
  }
  selectFileSession(tab.id)
  await nextTick()
  await filePanelRegistry.values[tab.id]?.openLocation(job)
}

function handleSessionViewKeydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const tabs = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const currentIndex = tabs.indexOf(event.target as HTMLButtonElement)
  if (currentIndex < 0) return
  event.preventDefault()
  const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  selectView(nextIndex === 0 ? 'terminal' : 'files')
  tabs[nextIndex]?.focus({ preventScroll: true })
}

function updateTerminalOutput(event: TerminalOutputEvent) {
  if (!terminalTabs.value.some(tab => tab.id === event.terminalId)) return
  const previousSnapshot = terminalSnapshots.value[event.terminalId] ?? ''
  const delta = terminalOutputDelta(previousSnapshot, event.snapshot)
  terminalSnapshots.value[event.terminalId] = event.snapshot
  terminalOutputEvents.value = {
    ...terminalOutputEvents.value,
    [event.terminalId]: {
      terminalId: event.terminalId,
      snapshot: event.snapshot,
      delta,
      sequence: ++terminalOutputSequence
    }
  }
  appendRecordingOutput(event.terminalId, delta)
}

function handleTerminalProtocolOutput(event: TerminalOutputDeltaEvent) {
  filePanelRegistry.values[event.terminalId]?.acceptTerminalOutput(event)
}

function updateTerminalSelection(event: TerminalSelectionEvent) {
  if (!terminalTabs.value.some(tab => tab.id === event.terminalId)) return
  terminalSelections.value = {
    ...terminalSelections.value,
    [event.terminalId]: event
  }
}

function recordCommand(event: CommandRecordedEvent) {
  const tab = terminalTabs.value.find((item) => item.id === event.terminalId)
  if (!tab) return
  if (/(?:^|[;&|\s])(?:ssh|mosh|su|login|exit|logout)(?:\s|$)|(?:^|[;&|\s])sudo\s+(?:-[^\s]*[is]\b|su\b)/.test(event.command)) {
    terminalContextVersions.value[event.terminalId] = (terminalContextVersions.value[event.terminalId] ?? 0) + 1
  }
  const connectionId = tab.connectionId
  const entry = recordCommandForConnection(connectionId, event)
  if (entry) appendRecordingCommand(event.terminalId, event.command)
}

function terminalOutputDelta(previousSnapshot: string, nextSnapshot: string) {
  if (!previousSnapshot) return nextSnapshot
  if (nextSnapshot.startsWith(previousSnapshot)) return nextSnapshot.slice(previousSnapshot.length)
  if (nextSnapshot.length > previousSnapshot.length) return nextSnapshot.slice(previousSnapshot.length)
  return nextSnapshot.slice(-80_000)
}

function focusActiveTerminalFromWorkspace() {
  selectSessionView('terminal')
}

async function refreshConnectionProfilesAfterTerminalAuth(profileId: string) {
  try {
    profiles.value = await listConnectionProfiles()
    if (profiles.value.some((profile) => profile.id === profileId)) {
      selectedProfileId.value = profileId
    }
    showToast('success', 'SSH \u8ba4\u8bc1\u5df2\u4fdd\u5b58', '\u4e0b\u6b21\u8fde\u63a5\u5c06\u81ea\u52a8\u8ba4\u8bc1')
  } catch (error) {
    showToast('error', '\u8fde\u63a5\u5237\u65b0\u5931\u8d25', formatError(error))
  }
}

function isTitlebarInteractiveTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(
    target.closest('button, input, select, textarea, a, [role="tab"], [role="button"], .tab, .terminal-tabs-popover, .window-caption-controls')
  )
}

function handleTitlebarMouseDown(event: MouseEvent) {
  if (event.button !== 0 || event.detail > 1 || isTitlebarInteractiveTarget(event.target)) return
  void startDesktopWindowDragging()
}

function handleTitlebarDoubleClick(event: MouseEvent) {
  if (isTitlebarInteractiveTarget(event.target)) return
  void toggleMaximizeDesktopWindow()
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (aboutOpen.value) closeAboutPage()
  }
}

useChromeSelection()

onMounted(() => {
  void loadProfiles()
  void loadAiConfig()
  void ensureActiveAiSession(LOCAL_CONNECTION_ID)
  void loadCommandHistoryForConnection(LOCAL_CONNECTION_ID)
  void loadAgentAllowlist()
  window.addEventListener('keydown', handleGlobalKeydown)
})

watch(activeConnectionId, (connectionId) => {
  void loadCommandHistoryForConnection(connectionId)
})

watch(
  () => [activeAiSessionId.value, isDraftWorkspaceSession(activeAiSessionId.value)],
  () => { void loadAiSessionState(activeAiSessionId.value) }
)


onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <CommandPolicyReview v-if="policyReview.pending.value" :items="policyReview.pending.value.items" :note="policyReview.pending.value.note" :explain="explainReviewedCommandRisk" :explain-unavailable="aiRiskExplainUnavailable" @resolve="policyReview.resolve">
    <template #explanation="{ text }"><AiMarkdownMessage :content="text" /></template>
  </CommandPolicyReview>
  <div class="app-shell" :class="{ 'left-collapsed': leftCollapsed, 'right-collapsed': rightCollapsed, 'sftp-workbench-active': sftpWorkbenchActive, 'workspace-is-resizing': workspaceResizing, 'theme-light': appTheme === 'light', 'theme-dark': appTheme === 'dark' }" :style="workspaceLayoutStyle">
    <header class="titlebar" @mousedown="handleTitlebarMouseDown" @dblclick="handleTitlebarDoubleClick">
      <div class="brand" title="AI Term">
        <img class="brand-mark" src="/icon.svg" alt="" aria-hidden="true" />
        <span class="brand-name">AI Term</span>
      </div>
      <TerminalTabsBar
        :terminal-tabs="terminalTabs"
        :active-terminal-id="activeTerminalId"
        :target-terminal-ids="targetTerminalIds"
        :paused-terminal-ids="pausedTerminalSyncIds"
        :agent-controlled-terminal-ids="[...agentTakeoverTerminalIds]"
        :terminal-target-title="terminalTargetTitle"
        @select="selectTerminalTab"
        @move="moveTerminalTab"
        @close="closeTerminalTab"
        @close-others="closeOtherTerminalTabs"
        @create="openLocalTerminal"
        @toggle-target="toggleTerminalTarget"
        @set-targets="setTerminalTargets"
        @select-all-targets="selectAllTerminalTargets"
        @reset-targets="resetTerminalTargetsToActive"
        @context-menu="openTerminalTabContextMenu"
        @open-popover="closeContextMenu"
        @focus-terminal="focusActiveTerminal"
      />
      <div class="titlebar-utilities">
        <nav class="session-view-tabs" role="tablist" aria-label="当前会话视图" @keydown="handleSessionViewKeydown">
          <button
            id="session-view-terminal"
            type="button"
            role="tab"
            :aria-selected="activeView === 'terminal'"
            aria-controls="session-terminal-view"
            :tabindex="activeView === 'terminal' ? 0 : -1"
            :class="{ active: activeView === 'terminal' }"
            @click="selectSessionView('terminal')"
          >
            <UiIcon name="terminal" size="14" />
            <span>终端</span>
          </button>
          <button
            id="session-view-files"
            type="button"
            role="tab"
            :aria-selected="activeView === 'files'"
            aria-controls="session-files-view"
            :tabindex="activeView === 'files' ? 0 : -1"
            :class="{ active: activeView === 'files' }"
            @click="selectSessionView('files')"
          >
            <UiIcon name="folder" size="14" />
            <span>文件</span>
          </button>
        </nav>
        <TransferTaskCenter @open-location="openTransferLocation" />
        <button
          class="session-tools-toggle"
          :class="{ active: activeView === 'terminal' && !rightCollapsed }"
          type="button"
          :disabled="activeView !== 'terminal'"
          :aria-expanded="activeView === 'terminal' && !rightCollapsed"
          aria-controls="session-workspace-tools"
          :title="activeView !== 'terminal' ? '切换到终端视图后可使用辅助工具' : rightCollapsed ? '打开 AI、历史与脚本' : '收起辅助工具'"
          @click="rightCollapsed = !rightCollapsed"
        >
          <UiIcon name="ai" size="14" />
          <span>辅助工具</span>
        </button>
      </div>
      <WindowCaptionControls v-if="showCustomWindowControls" />
    </header>
    <aside class="app-rail" aria-label="主导航">
      <button
        ref="connectionsPanelButton"
        class="rail-button"
        :class="{ active: isLeftPanelActive('connections') }"
        :title="leftPanelButtonTitle('connections')"
        :aria-label="leftPanelButtonTitle('connections')"
        :aria-expanded="isLeftPanelActive('connections')"
        aria-controls="left-sidebar-panel"
        @click="toggleConnectionsPanel"
      >
        <UiIcon name="server" />
      </button>
      <button
        class="rail-button"
        :class="{ active: isLeftPanelActive('settings') }"
        :title="leftPanelButtonTitle('settings')"
        :aria-label="leftPanelButtonTitle('settings')"
        ref="settingsPanelButton"
        :aria-expanded="isLeftPanelActive('settings')"
        aria-controls="left-sidebar-panel"
        @click="toggleSettingsPanel"
      >
        <UiIcon name="settings" />
      </button>
      <button
        ref="themeToggleButton"
        class="rail-button theme-toggle-button"
        type="button"
        :title="appTheme === 'light' ? '切换深色主题' : '切换白色主题'"
        :aria-label="appTheme === 'light' ? '切换深色主题' : '切换白色主题'"
        @click="toggleAppTheme"
      >
        <UiIcon :name="appTheme === 'light' ? 'moon' : 'sun'" />
      </button>
      <button
        class="rail-button"
        :class="{ active: aboutOpen }"
        type="button"
        title="&#20851;&#20110; AI Term"
        aria-label="&#20851;&#20110; AI Term"
        @click="openAboutPage"
      >
        <UiIcon name="info" />
      </button>
    </aside>
    <Transition name="sidebar-motion">
    <section
      id="left-sidebar-panel"
      ref="leftSidebarPanel"
      v-show="leftPanelVisible"
      :inert="!leftPanelVisible"
      class="left-sidebar-panel"
      :aria-label="leftPanelMode === 'connections' ? '连接管理' : '设置中心'"
    >
      <div class="sidebar-layout-controls">
        <button class="icon-button sidebar-drawer-close" type="button" title="收起侧栏" aria-label="收起侧栏" @click="closeLeftPanel">
          <UiIcon name="arrow-left" size="14" />
        </button>
      </div>
      <Transition name="sidebar-content-motion" mode="out-in">
      <ConnectionSidebar
        v-if="leftPanelMode === 'connections'"
        :profiles="profiles"
        :selected-profile-id="selectedProfileId"
        :selected-profile="sidebarProfile"
        :connecting-profile-id="connectingProfileId"
        :connected-profile-ids="connectedProfileIds"
        :pending-connection-profile-ids="pendingConnectionProfileIds"
        :connection-error="connectionError"
        :editor-open="connectionEditorOpen"
        :editor-mode="connectionEditorMode"
        :save-state="connectionSaveState"
        :save-error="connectionSaveError"
        @select="selectProfile"
        @edit="editSelectedProfile"
        @copy="copySelectedProfile"
        @delete="deleteSelectedProfile"
        @open-menu="openConnectionContextMenu"
        @close-editor="closeConnectionEditor"
        @connect="connectProfileFromSidebar"
        @create="createProfile"
        @save="saveSelectedProfile"
      />
      <SettingsSidebar
        v-else
        :ai-configs="aiConfigs"
        :selected-ai-config-id="selectedAiConfigId"
        :ai-config="settingsAiConfig"
        :editor-open="aiConfigEditorOpen"
        :editor-mode="aiConfigEditorMode"
        :save-state="aiConfigSaveState"
        :save-error="aiConfigSaveError"
        :settings="appSettings"
        :agent-allowlist="agentAllowlist"
        @select-ai-config="selectAiConfig"
        @create-ai-config="createAiConfig"
        @edit-ai-config="editAiConfig"
        @delete-ai-config="deleteSelectedAiConfig"
        @open-menu="openAiConfigContextMenu"
        @close-ai-config="closeAiConfigEditor"
        @delete-agent-pattern="removeAgentAllowlistPattern"
        @add-agent-pattern="(pattern: string) => allowAgentPattern(pattern, '')"
        @clear-agent-patterns="clearAgentAllowlist"
        @save-ai-config="saveAiConfig"
        @update-settings="updateUserSettings"
      />
      </Transition>
    </section>
    </Transition>
    <section id="session-terminal-view" v-show="activeView === 'terminal'" class="terminal-stack" role="tabpanel" aria-labelledby="session-view-terminal" @contextmenu.prevent="openTerminalAreaContextMenu">
      <TerminalPane
        v-for="tab in terminalTabs"
        v-show="tab.id === activeTerminalId"
        :key="tab.id"
        :ref="terminalRefRegistry.refFor(tab.id)"
        :id="`terminal-panel-${tab.id}`"
        role="tabpanel"
        :aria-labelledby="`terminal-tab-${tab.id}`"
        :terminal-id="tab.id"
        :active="tab.id === activeTerminalId && activeView === 'terminal'"
        :agent-controlled="agentTakeoverTerminalIds.has(tab.id)"
        :profile="tab.profile"
        :connect-request="tab.connectRequest"
        :command-history="commandHistoryForTab(tab)"
        :terminal-settings="appSettings"
        :app-theme="appTheme"
        @terminal-output="updateTerminalOutput"
        @terminal-protocol-output="handleTerminalProtocolOutput"
        @terminal-selection="updateTerminalSelection"
        @terminal-input="syncTerminalInputToTargets"
        @terminal-input-write-failed="handleTerminalInputWriteFailure"
        @command-recorded="recordCommand"
        @status-changed="updateTerminalStatus"
        @profile-updated="refreshConnectionProfilesAfterTerminalAuth"
      />
    </section>
    <section id="session-files-view" v-show="activeView === 'files'" class="session-files-view" role="tabpanel" aria-labelledby="session-view-files">
      <FileTransferPanel
        v-for="tab in filePanelTabs"
        v-show="tab.id === activeTerminalId"
        :key="tab.id"
        :ref="filePanelRegistry.refFor(tab.id)"
        :terminal-id="tab.id"
        :connection-id="tab.connectionId"
        :profile="tab.profile"
        :terminal-status="tab.status"
        :terminal-connection-generation="tab.connectionGeneration"
        :terminal-context-version="terminalContextVersions[tab.id] ?? 0"
        :terminal-bridge="terminalFileBridge(tab.id)"
        :profile-route="filePanelRoutes[tab.id]"
        :active="tab.id === activeTerminalId && activeView === 'files'"
        :profiles="profiles"
        :sessions="remoteFileSessions"
        @select-session="selectFileSession"
        @connect-profile="connectFileProfile"
        @create-connection="createProfile"
        @focus-terminal="focusActiveTerminalFromWorkspace"
      />
    </section>
    <div
      v-if="!rightCollapsed && !sftpWorkbenchActive"
      class="workspace-resizer"
      role="separator"
      tabindex="0"
      aria-label="调整辅助工具宽度"
      title="拖动调整宽度；方向键调整，Home 最窄，End 最宽"
      aria-orientation="vertical"
      :aria-valuenow="workspaceWidth"
      :aria-valuemin="workspaceMinWidth"
      :aria-valuemax="workspaceMaxWidth"
      @pointerdown="beginWorkspaceResize"
      @keydown="handleWorkspaceResizeKeydown"
    />
    <WorkspacePanel
      :active-tab="workspacePanelTab"
      id="session-workspace-tools"
      :collapsed="rightCollapsed || activeView === 'files'"
      :terminal-id="activeTerminalId"
      :connection-id="activeConnectionId"
      :connection-profile="activeTerminal?.profile"
      :terminal-status="activeTerminal?.status ?? 'idle'"
      :terminal-connection-generation="activeTerminal?.connectionGeneration ?? 0"
      :workspace-session-id="activeWorkspaceSessionId"
      :workspace-sessions="activeWorkspaceSessions"
      :connection-labels="connectionLabels"
      :execution-target-label="terminalTargetLabel"
      :execution-target-title="terminalTargetTitle"
      :execution-target-connection-ids="targetConnectionIds"
      :ai-configs="aiConfigs"
      :selected-ai-config-id="selectedAiConfigId"
      :ai-config="aiConfig"
      :api-key="activeAiRuntimeApiKey"
      :terminal-snapshot="activeTerminalSnapshot"
      :terminal-output-event="activeTerminalOutputEvent"
      :terminal-selection="activeTerminalSelection"
      :command-history="activeCommandHistory"
      :ai-messages="activeAiMessages"
      :ai-messages-by-session="aiMessagesBySession"
      :ai-context-by-session="aiContextBySession"
      :ai-terminal-contexts="aiTerminalContexts"
      :ai-context-status="activeAiContextStatus"
      :script-recording="activeScriptRecording"
      :agent-availability-check="agentAvailabilityCheck"
      :agent-availability-confirm="agentAvailabilityConfirm"
      :agent-command-runner="agentCommandRunner"
      :agent-command-policy="agentCommandPolicy"
      :agent-file-tools="agentFileTools"
      :ssh-tasks="availableSshTasks"
      :application-command-executor="applicationCommandExecutor"
      :agent-takeover-change="handleAgentTakeoverChange"
      :agent-allowlist-patterns="agentAllowlist.map((entry) => entry.pattern)"
      :agent-allow-pattern="persistAgentPattern"
      :agent-allow-patterns="persistAgentPatterns"
      :agent-builtin-readonly-enabled="appSettings.agentAutoExecReadonly"
      :agent-command-timeout-ms="appSettings.agentCommandTimeoutSec * 1000"
      :full-access-confirmation="confirmAgentFullAccess"
      @select-ai-config="selectAiConfig"
      @ai-session-activity="handleAiSessionActivity"
      @configure-ai="editAiConfig()"
      @clear-terminal-selection="clearAiTerminalSelection"
      @select-workspace-session="selectWorkspaceSession"
      @create-workspace-session="createWorkspaceSessionForActiveConnection"
      @rename-workspace-session="renameWorkspaceSession"
      @delete-workspace-session="deleteWorkspaceSessionForActiveConnection"
      @update-workspace-session-title="updateWorkspaceSessionTitle"
      @update-workspace-session-context-summary="updateWorkspaceSessionContextSummary"
      @set-workspace-session-mode="setWorkspaceSessionMode"
      @set-workspace-session-reasoning-effort="setWorkspaceSessionReasoningEffort"
      @append-ai-message="appendAiMessageToActiveTerminal"
      @update-ai-message="updateAiMessage"
      @set-ai-context-status="setAiContextForTerminal"
      @fill-command="fillHistoryCommandOnActiveTerminal"
      @pin-quick-command="pinQuickCommandOnActiveTerminal"
      @execute-command="executeCommandOnTargetTerminals"
      @ai-error="showToast('error', 'AI 请求失败', $event)"
      @write-terminal-input="writeInputToTargetTerminals"
      @focus-terminal="focusAiTerminal"
      @start-script-recording="startScriptRecording"
      @stop-script-recording="stopScriptRecording"
      @clear-script-recording="clearScriptRecording"
      @workspace-tab-changed="workspacePanelTab = $event"
    />
    <Transition name="dialog-motion">
    <AboutDialog v-if="aboutOpen" :app-theme="appTheme" :right-collapsed="rightCollapsed" :workspace-panel-tab="workspacePanelTab" :about-runtime-stats="aboutRuntimeStats" :terminal-count="terminalTabs.length" :profile-count="profiles.length" :session-count="activeWorkspaceSessions.length" @close="closeAboutPage" @toast="showToast" />
    </Transition>
    <div v-if="toasts.length" class="toast-stack" aria-live="polite" aria-atomic="false">
      <article v-for="toast in toasts" :key="toast.id" class="app-toast" :class="toast.kind">
        <span>
          <strong>{{ toast.title }}</strong>
          <small v-if="toast.message">{{ toast.message }}</small>
        </span>
        <button class="icon-button" type="button" title="关闭通知" aria-label="关闭通知" @click="dismissToast(toast.id)">
          <UiIcon name="close" size="12" />
        </button>
      </article>
    </div>
    <ContextMenu
      v-if="contextMenu"
      v-bind="contextMenu"
      @close="closeContextMenu"
    />
    <AppDialogHost />
  </div>
</template>
