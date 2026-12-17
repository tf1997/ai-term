import type { AiProviderConfig } from './provider'
import type { AiContextStatus, AiMessage, WorkspaceSession } from './conversation'
import type { CommandHistoryEntry, TerminalSelectionEvent } from '../../terminal/types'
import type { AgentCommandHandle, AgentCommandRunOptions, AiPanelMode } from './agent'
import type { AgentCommandPolicy, ApplicationCommandExecutor } from '../../../shared/security/commandPolicy'

import type { AgentFileToolService } from '../../transfer/index'
import type { SshTaskService } from '../../terminal/types'

export interface AiSessionActivity {
  sessionId: string
  terminalId: string
  mode: AiPanelMode
  terminalLabel: string
  status: 'idle' | 'preparing' | 'running' | 'waiting-approval' | 'waiting-input'
  label: string
}

export type AiTerminalContext = Pick<AiPanelProps, 'terminalId' | 'terminalConnectionGeneration' | 'connectionId'
  | 'executionTargetLabel' | 'executionTargetTitle' | 'executionTargetConnectionIds' | 'terminalSnapshot'
  | 'terminalSelection' | 'commandHistory' | 'agentAvailabilityCheck' | 'agentAvailabilityConfirm' | 'sshTasks'>

export interface AiPanelProps {
  active?: boolean
  sessionActivities?: Record<string, AiSessionActivity>
  sshTasks?: SshTaskService
  agentFileTools?: AgentFileToolService
  agentCommandPolicy?: AgentCommandPolicy
  applicationCommandExecutor?: ApplicationCommandExecutor
  terminalId: string
  terminalConnectionGeneration: number
  connectionId: string
  workspaceSessionId: string
  workspaceSessions: WorkspaceSession[]
  connectionLabels: Record<string, string>
  executionTargetLabel: string
  executionTargetTitle: string
  executionTargetConnectionIds: string[]
  selectedConfigId: string
  configs?: AiProviderConfig[]
  config: AiProviderConfig
  apiKey: string
  terminalSnapshot: string
  terminalSelection?: TerminalSelectionEvent
  commandHistory: CommandHistoryEntry[]
  messages: AiMessage[]
  contextStatus?: AiContextStatus
  agentAvailabilityCheck?: () => string
  /** 异步确认(无标记终端会跑哨兵探针);返回空串表示可用。 */
  agentAvailabilityConfirm?: () => Promise<string>
  agentCommandRunner?: (terminalId: string, command: string, options?: AgentCommandRunOptions) => AgentCommandHandle
  /** Agent 任务接管目标终端时通知宿主，任务结束后传入 false 释放。 */
  agentTakeoverChange?: (terminalId: string, active: boolean) => boolean | void
  agentAllowlistPatterns?: string[]
  /** Resolves only after the allowlist entry is saved; rejection prevents dispatch. */
  agentAllowPattern?: (pattern: string, sourceCommand: string) => Promise<void>
  agentAllowPatterns?: (patterns: string[], sourceCommand: string) => Promise<void>
  agentBuiltinReadonlyEnabled?: boolean
  fullAccessConfirmation?: () => Promise<boolean | null>
  /** 每个任务的最大步数(设置项);未传时用 agentLoop 的默认值。 */
  /** 单条命令等待多久后询问用户(设置项);未传时用 agentLoop 的默认值。 */
  agentCommandTimeoutMs?: number
}

export interface AiPanelEvents {
  activityChange: [activity: AiSessionActivity]
  createScriptDraft: [draft: import('../../scripts/types').TaskScriptDraft]
  selectConfig: [configId: string]
  configureAi: []
  clearSelection: []
  focusTerminal: []
  appendMessage: [message: AiMessage]
  updateMessage: [message: AiMessage]
  setContextStatus: [connectionId: string, workspaceSessionId: string, status: AiContextStatus]
  executeCommand: [command: string]
  selectSession: [sessionId: string]
  createSession: []
  renameSession: [sessionId: string, name: string]
  deleteSession: [sessionId: string]
  updateSessionTitle: [connectionId: string, sessionId: string, title: string]
  updateSessionContextSummary: [sessionId: string, summary: string, lastMessageId: string]
  setSessionMode: [sessionId: string, mode: AiPanelMode]
  setSessionReasoningEffort: [sessionId: string, reasoningEffort: import('./provider').AiReasoningEffort | null]
  aiError: [detail: string]
}

export type AiPanelEmit = <Event extends keyof AiPanelEvents>(event: Event, ...args: AiPanelEvents[Event]) => void

export interface AiSessionPanelsProps extends AiPanelProps {
  messagesBySession?: Record<string, AiMessage[]>
  contextBySession?: Record<string, AiContextStatus>
  terminalContexts?: Record<string, AiTerminalContext>
}
