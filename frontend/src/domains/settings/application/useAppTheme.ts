import { onBeforeUnmount, onMounted, readonly, ref, watch } from 'vue'
import type { AppTheme } from '../domain/settings'
import { loadAppTheme, persistAppTheme } from '../infrastructure/storage/settingsStorage'
import type { SettingsStorage } from '../infrastructure/storage/settingsStorage'
import { syncDesktopWindowTheme } from '../../../shared/platform/windowChrome'

interface AppThemeOptions {
  storage?: SettingsStorage
  onThemeChange?: (theme: AppTheme) => void
}

export function useAppTheme(options: AppThemeOptions = {}) {
  const appTheme = ref<AppTheme>(loadAppTheme(options.storage))
  const themeToggleButton = ref<HTMLButtonElement | null>(null)
  let mountedThemeToggleButton: HTMLButtonElement | null = null
  let lastThemeToggleAt = Number.NEGATIVE_INFINITY
  let suppressNextMouseDown = false
  let suppressNextPointerClick = false
  let lastPointerDownAt = Number.NEGATIVE_INFINITY

  function toggleAppTheme() {
    appTheme.value = appTheme.value === 'light' ? 'dark' : 'light'
    options.onThemeChange?.(appTheme.value)
  }

  function handleThemeTogglePointerDown(event: Event) {
    if (event.type === 'pointerdown' || event.type === 'mousedown') {
      const mouseButton = (event as MouseEvent).button
      if (mouseButton !== undefined && mouseButton !== 0) return
    }
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    const now = performance.now()
    if (event.type === 'mousedown') {
      if (suppressNextMouseDown && now - lastPointerDownAt < 3000) {
        suppressNextMouseDown = false
        return
      }
      suppressNextMouseDown = false
      lastPointerDownAt = now
      suppressNextPointerClick = true
    } else if (event.type === 'click') {
      const detail = (event as MouseEvent).detail
      // Ignore the trailing click from the same pointer press even if heavy
      // theme repaint or a slow click pushes release past 160ms. Keyboard click has detail === 0.
      if (suppressNextPointerClick && detail !== 0 && now - lastPointerDownAt < 3000) {
        suppressNextPointerClick = false
        suppressNextMouseDown = false
        return
      }
      suppressNextPointerClick = false
      suppressNextMouseDown = false
    } else {
      lastPointerDownAt = now
      suppressNextMouseDown = true
      suppressNextPointerClick = true
    }
    if (now - lastThemeToggleAt < 160) return
    lastThemeToggleAt = now
    toggleAppTheme()
  }

  watch(appTheme, (theme) => {
    persistAppTheme(theme, options.storage)
    const root = document.documentElement
    root.dataset.theme = theme
    root.classList.toggle('theme-light', theme === 'light')
    root.classList.toggle('theme-dark', theme === 'dark')
    void syncDesktopWindowTheme(theme)
  }, { immediate: true })

  onMounted(() => {
    mountedThemeToggleButton = themeToggleButton.value
    mountedThemeToggleButton?.addEventListener('pointerdown', handleThemeTogglePointerDown, true)
    mountedThemeToggleButton?.addEventListener('mousedown', handleThemeTogglePointerDown, true)
    mountedThemeToggleButton?.addEventListener('click', handleThemeTogglePointerDown, true)
  })

  onBeforeUnmount(() => {
    mountedThemeToggleButton?.removeEventListener('pointerdown', handleThemeTogglePointerDown, true)
    mountedThemeToggleButton?.removeEventListener('mousedown', handleThemeTogglePointerDown, true)
    mountedThemeToggleButton?.removeEventListener('click', handleThemeTogglePointerDown, true)
    mountedThemeToggleButton = null
  })

  return {
    appTheme: readonly(appTheme),
    themeToggleButton,
    toggleAppTheme
  }
}
