export type TerminalTheme =
  | 'midnight'
  | 'tokyo-night'
  | 'catppuccin'
  | 'one-dark'
  | 'matrix'
  | 'light'
export type AppTheme = 'dark' | 'light'

export interface AppUserSettings {
  debugMode: boolean
  terminalFontFamily: string
  terminalFontSize: number
  terminalTheme: TerminalTheme
  defaultShell: string
  agentAutoExecReadonly: boolean
  agentCommandTimeoutSec: number
}
