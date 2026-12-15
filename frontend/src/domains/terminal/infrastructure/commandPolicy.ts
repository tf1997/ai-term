import { invoke } from '@tauri-apps/api/tauri'
import type { CommandIntent, CommandIntentReference, ExecutionContext, ExecutionTarget, TerminalProbe } from '../../../shared/security/commandPolicy'

export function commandExecutionTarget(sessionId: string) {
  return invoke<ExecutionTarget>('command_execution_target', { sessionId })
}

export function updateCommandContext(expected: ExecutionTarget, context: ExecutionContext) {
  return invoke<ExecutionTarget>('update_command_context', { expected, context })
}

export function analyzeCommandIntent(expected: ExecutionTarget, source: string, operation: CommandIntent['operation'], capture: CommandIntent['capture']['kind'] = 'none') {
  return invoke<CommandIntent>('analyze_command_intent', { expected, source, operation, capture })
}

export function beginAgentFullAccess(expected: ExecutionTarget, acknowledged: boolean) {
  return invoke<string>('begin_agent_full_access', { expected, acknowledged })
}

export function endAgentFullAccess(expected: ExecutionTarget, ticket: string) {
  return invoke<boolean>('end_agent_full_access', { expected, ticket })
}

export function analyzeAgentFullAccessCommand(expected: ExecutionTarget, source: string, capture: CommandIntent['capture']['kind'], ticket: string) {
  return invoke<CommandIntent>('analyze_agent_full_access_command', { expected, source, capture, ticket })
}

export function prepareTerminalProbe(expected: ExecutionTarget, probe: TerminalProbe) {
  return invoke<CommandIntent>('prepare_terminal_probe', { expected, probe })
}

export function approveCommandIntent(reference: CommandIntentReference, reviewedSource: string) {
  return invoke<void>('approve_command_intent', { reference, reviewedSource })
}

export function dispatchCommandIntent(reference: CommandIntentReference) {
  return invoke<void>('dispatch_command_intent', { reference })
}

export function cancelCommandIntent(reference: CommandIntentReference) {
  return invoke<boolean>('cancel_command_intent', { reference })
}
