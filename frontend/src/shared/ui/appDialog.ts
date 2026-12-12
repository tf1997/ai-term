import { readonly, ref } from 'vue'

export type AppDialogKind = 'alert' | 'confirm' | 'prompt'

export interface AppDialogOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  defaultValue?: string
  placeholder?: string
}

export interface ActiveAppDialog {
  id: number
  kind: AppDialogKind
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  danger: boolean
  defaultValue: string
  placeholder: string
}

interface PendingDialogEntry {
  dialog: ActiveAppDialog
  resolve: (value: unknown) => void
}

let nextDialogId = 1
let mountedHosts = 0
const queue: PendingDialogEntry[] = []
const currentDialog = ref<ActiveAppDialog | null>(null)

function flushNext() {
  if (currentDialog.value) return
  const next = queue.shift()
  if (!next) return
  currentDialog.value = next.dialog
  activeEntry = next
}

let activeEntry: PendingDialogEntry | null = null

export function registerAppDialogHost() {
  mountedHosts += 1
  return () => {
    mountedHosts = Math.max(0, mountedHosts - 1)
  }
}

export function useAppDialogState() {
  return {
    activeDialog: readonly(currentDialog),
    resolveDialog(result: boolean | string | null) {
      const entry = activeEntry
      activeEntry = null
      currentDialog.value = null
      entry?.resolve(result)
      flushNext()
    }
  }
}

function enqueue<T>(kind: AppDialogKind, options: AppDialogOptions): Promise<T> {
  return new Promise<T>((resolve) => {
    const dialog: ActiveAppDialog = {
      id: nextDialogId++,
      kind,
      title: options.title ?? (kind === 'prompt' ? '输入内容' : kind === 'alert' ? '提示' : '请确认'),
      message: options.message,
      confirmLabel: options.confirmLabel ?? (options.danger ? '确认删除' : '确定'),
      cancelLabel: options.cancelLabel ?? '取消',
      danger: options.danger === true,
      defaultValue: options.defaultValue ?? '',
      placeholder: options.placeholder ?? ''
    }
    queue.push({ dialog, resolve: resolve as (value: unknown) => void })
    flushNext()
  })
}

export async function appAlert(message: string, options: Omit<AppDialogOptions, 'message'> = {}): Promise<void> {
  if (mountedHosts === 0 && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(message)
    return
  }
  await enqueue<boolean>('alert', { ...options, message, title: options.title ?? '提示' })
}

export async function appConfirm(message: string, options: Omit<AppDialogOptions, 'message'> = {}): Promise<boolean> {
  if (mountedHosts === 0 && typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return window.confirm(message)
  }
  return enqueue<boolean>('confirm', {
    ...options,
    message,
    title: options.title ?? (options.danger ? '确认操作' : '请确认'),
    confirmLabel: options.confirmLabel ?? (options.danger ? '确认' : '确定')
  })
}

export async function appPrompt(
  message: string,
  defaultValue = '',
  options: Omit<AppDialogOptions, 'message' | 'defaultValue'> = {}
): Promise<string | null> {
  if (mountedHosts === 0 && typeof window !== 'undefined' && typeof window.prompt === 'function') {
    return window.prompt(message, defaultValue)
  }
  return enqueue<string | null>('prompt', {
    ...options,
    message,
    defaultValue,
    title: options.title ?? '输入名称'
  })
}
