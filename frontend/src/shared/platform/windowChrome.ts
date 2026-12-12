import { invoke } from '@tauri-apps/api/tauri'

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    !('__AI_TERM_DEV_BRIDGE__' in window) &&
    ('__TAURI_IPC__' in window || '__TAURI__' in window)
  )
}

async function getAppWindow() {
  const { appWindow } = await import('@tauri-apps/api/window')
  return appWindow
}

export async function showDesktopWindow(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    const appWindow = await getAppWindow()
    await appWindow.show()
  } catch {
    // Ignore outside desktop runtime or when already shown.
  }
}

export async function syncDesktopWindowTheme(theme: 'dark' | 'light'): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    await invoke('sync_window_theme', { theme })
  } catch {
    // Ignore when running outside Tauri desktop runtime.
  }
}

export async function minimizeDesktopWindow(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    const appWindow = await getAppWindow()
    await appWindow.minimize()
  } catch {
    // Ignore outside desktop runtime.
  }
}

export async function toggleMaximizeDesktopWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  try {
    const appWindow = await getAppWindow()
    await appWindow.toggleMaximize()
    return await appWindow.isMaximized()
  } catch {
    return false
  }
}

export async function closeDesktopWindow(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    const appWindow = await getAppWindow()
    await appWindow.close()
  } catch {
    // Ignore outside desktop runtime.
  }
}

export async function startDesktopWindowDragging(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    const appWindow = await getAppWindow()
    await appWindow.startDragging()
  } catch {
    // Ignore outside desktop runtime.
  }
}

export async function subscribeWindowMaximized(
  listener: (maximized: boolean) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {}
  let active = true
  const sync = async () => {
    try {
      const appWindow = await getAppWindow()
      const maximized = await appWindow.isMaximized()
      if (active) listener(maximized)
    } catch {
      // Ignore outside desktop runtime.
    }
  }
  await sync()
  try {
    const appWindow = await getAppWindow()
    const unlisten = await appWindow.onResized(() => {
      void sync()
    })
    return () => {
      active = false
      unlisten()
    }
  } catch {
    return () => {
      active = false
    }
  }
}
