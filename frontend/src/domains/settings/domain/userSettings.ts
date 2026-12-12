import type { AppUserSettings, TerminalTheme } from './settings'
import type { DesktopPlatform } from '../../../shared/platform/platform'

const SELECTABLE_TERMINAL_THEMES = new Set<TerminalTheme>([
  'midnight',
  'tokyo-night',
  'catppuccin',
  'one-dark',
  'matrix'
])

// Boolean callers retain the historical Windows / system defaults.
export type SettingsPlatform = DesktopPlatform | boolean

export const SYSTEM_TERMINAL_FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
export const WINDOWS_TERMINAL_FONT_FAMILY = '"Cascadia Mono", "Cascadia Code", "JetBrains Mono", Consolas, monospace'
export const LEGACY_WINDOWS_TERMINAL_FONT_FAMILY = '"JetBrains Mono", ui-monospace, monospace'
export const LINUX_TERMINAL_FONT_FAMILY = 'JetBrains Mono, Consolas, monospace'
export const LINUX_SYSTEM_TERMINAL_FONT_FAMILY = '"Ubuntu Mono", "DejaVu Sans Mono", "Liberation Mono", monospace'
export const DEFAULT_TERMINAL_FONT_SIZE = 13
export const WINDOWS_DEFAULT_TERMINAL_FONT_SIZE = 14
export const MIN_TERMINAL_FONT_SIZE = 11
export const MAX_TERMINAL_FONT_SIZE = 22
export const DEFAULT_AGENT_COMMAND_TIMEOUT_SEC = 120
export const MIN_AGENT_COMMAND_TIMEOUT_SEC = 15
export const MAX_AGENT_COMMAND_TIMEOUT_SEC = 600

export function createDefaultUserSettings(platform: SettingsPlatform): AppUserSettings {
  const windowsPlatform = platform === true || platform === 'windows'
  return {
    debugMode: false,
    terminalFontFamily: windowsPlatform ? WINDOWS_TERMINAL_FONT_FAMILY : platform === 'linux' ? LINUX_TERMINAL_FONT_FAMILY : SYSTEM_TERMINAL_FONT_FAMILY,
    terminalFontSize: windowsPlatform ? WINDOWS_DEFAULT_TERMINAL_FONT_SIZE : DEFAULT_TERMINAL_FONT_SIZE,
    terminalTheme: 'midnight',
    defaultShell: 'system',
    agentAutoExecReadonly: true,
    agentCommandTimeoutSec: DEFAULT_AGENT_COMMAND_TIMEOUT_SEC
  }
}

function parseNumericSetting(value: unknown): number {
  return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
}

function clampBudget(value: unknown, minimum: number, maximum: number, fallback: number): number {
  const parsed = Math.round(parseNumericSetting(value))
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.max(minimum, Math.min(maximum, parsed))
}

export function clampAgentCommandTimeoutSec(value: unknown): number {
  return clampBudget(value, MIN_AGENT_COMMAND_TIMEOUT_SEC, MAX_AGENT_COMMAND_TIMEOUT_SEC, DEFAULT_AGENT_COMMAND_TIMEOUT_SEC)
}

export function normalizeUserSettings(value: unknown, platform: SettingsPlatform): AppUserSettings {
  const defaults = createDefaultUserSettings(platform)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults
  const settings = value as Record<string, unknown>
  const terminalFontFamily = typeof settings.terminalFontFamily === 'string' ? settings.terminalFontFamily.trim() : ''
  const terminalFontSize = parseNumericSetting(settings.terminalFontSize) || defaults.terminalFontSize
  const defaultShell = typeof settings.defaultShell === 'string' ? settings.defaultShell.trim() : ''

  const rawTheme = typeof settings.terminalTheme === 'string' ? settings.terminalTheme.trim() as TerminalTheme : 'midnight'
  const terminalTheme: TerminalTheme = SELECTABLE_TERMINAL_THEMES.has(rawTheme) ? rawTheme : 'midnight'

  return {
    debugMode: settings.debugMode === true,
    terminalFontFamily: terminalFontFamily || defaults.terminalFontFamily,
    terminalFontSize: Math.max(MIN_TERMINAL_FONT_SIZE, Math.min(MAX_TERMINAL_FONT_SIZE, terminalFontSize)),
    terminalTheme,
    defaultShell: defaultShell || defaults.defaultShell,
    agentAutoExecReadonly: typeof settings.agentAutoExecReadonly === 'boolean'
      ? settings.agentAutoExecReadonly
      : defaults.agentAutoExecReadonly,
    agentCommandTimeoutSec: clampAgentCommandTimeoutSec(settings.agentCommandTimeoutSec)
  }
}
