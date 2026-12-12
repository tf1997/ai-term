/**
 * Dev-only browser bridge connecting Vite in Chrome directly to the real
 * debug-mode Tauri Rust backend via local HTTP (/invoke) + SSE (/events).
 * Never active in production builds or inside native Tauri desktop windows.
 */

const STORAGE_URL_KEY = 'ai-term:dev-bridge-url'
const STORAGE_TOKEN_KEY = 'ai-term:dev-bridge-token'

interface BridgeConfig {
  url: string
  token: string
}

interface TauriIpcMessage {
  cmd: string
  callback: number
  error: number
  __tauriModule?: string
  message?: {
    cmd?: string
    event?: string
    eventId?: number
    handler?: number
    payload?: unknown
    path?: string
    data?: string
  }
  [key: string]: unknown
}

function isLocalBridgeUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  } catch {
    return false
  }
}

function resolveBridgeConfig(): BridgeConfig | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const queryUrl = params.get('devBridge')?.trim()
  const queryToken = params.get('devBridgeToken')?.trim()
  if (queryUrl === 'off') {
    try {
      window.sessionStorage.removeItem(STORAGE_URL_KEY)
      window.sessionStorage.removeItem(STORAGE_TOKEN_KEY)
    } catch {}
    return null
  }
  if (queryUrl && queryToken && isLocalBridgeUrl(queryUrl)) {
    const normalized = queryUrl.replace(/\/+$/, '')
    try {
      window.sessionStorage.setItem(STORAGE_URL_KEY, normalized)
      window.sessionStorage.setItem(STORAGE_TOKEN_KEY, queryToken)
    } catch {}
    return { url: normalized, token: queryToken }
  }

  const envUrl = (import.meta.env.VITE_DEV_BRIDGE_URL as string | undefined)?.trim()
  const envToken = (import.meta.env.VITE_DEV_BRIDGE_TOKEN as string | undefined)?.trim()
  if (envUrl && envToken && isLocalBridgeUrl(envUrl)) {
    return { url: envUrl.replace(/\/+$/, ''), token: envToken }
  }

  try {
    const storedUrl = window.sessionStorage.getItem(STORAGE_URL_KEY)?.trim()
    const storedToken = window.sessionStorage.getItem(STORAGE_TOKEN_KEY)?.trim()
    if (storedUrl && storedToken && isLocalBridgeUrl(storedUrl)) {
      return { url: storedUrl, token: storedToken }
    }
  } catch {}
  return null
}

function invokeCallback(id: number | undefined, value: unknown) {
  if (id === undefined) return
  const fn = (window as unknown as Record<string, unknown>)[`_${id}`]
  if (typeof fn === 'function') fn(value)
}

async function waitForBridgeReady(config: BridgeConfig): Promise<boolean> {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${config.url}/health`, {
        headers: { 'X-AI-Term-Bridge-Token': config.token }
      })
      if (response.ok) {
        const payload = await response.json() as { ok?: boolean; ready?: boolean }
        if (payload.ok && payload.ready) return true
      }
    } catch {
      // Wait briefly while backend initializes.
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120))
  }
  return false
}

export async function installDevBridgeIfConfigured(): Promise<boolean> {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false
  const win = window as unknown as Record<string, unknown>
  if ('__TAURI_IPC__' in win) return false
  const config = resolveBridgeConfig()
  if (!config) return false

  const ready = await waitForBridgeReady(config)
  if (!ready) {
    console.warn(`[AI Term Dev Bridge] Backend bridge at ${config.url} is not ready; running in browser preview mode.`)
    return false
  }

  let nextEventId = 1
  const listeners = new Map<string, Map<number, number>>()

  const eventSource = new EventSource(`${config.url}/events?token=${encodeURIComponent(config.token)}`)
  eventSource.onmessage = (messageEvent) => {
    try {
      const parsed = JSON.parse(messageEvent.data) as { event?: string; payload?: unknown }
      if (!parsed.event) return
      const handlers = listeners.get(parsed.event)
      if (!handlers) return
      for (const [eventId, callbackId] of handlers.entries()) {
        invokeCallback(callbackId, {
          event: parsed.event,
          id: eventId,
          windowLabel: 'main',
          payload: parsed.payload
        })
      }
    } catch {
      // Ignore malformed SSE frames.
    }
  }
  window.addEventListener('beforeunload', () => eventSource.close(), { once: true })

  function handleTauriModule(payload: TauriIpcMessage): boolean {
    const mod = payload.__tauriModule
    const msg = payload.message ?? {}
    if (mod === 'Event') {
      if (msg.cmd === 'listen' && typeof msg.event === 'string' && typeof msg.handler === 'number') {
        const id = nextEventId++
        let map = listeners.get(msg.event)
        if (!map) {
          map = new Map()
          listeners.set(msg.event, map)
        }
        map.set(id, msg.handler)
        queueMicrotask(() => invokeCallback(payload.callback, id))
        return true
      }
      if (msg.cmd === 'unlisten' && typeof msg.event === 'string' && typeof msg.eventId === 'number') {
        listeners.get(msg.event)?.delete(msg.eventId)
        queueMicrotask(() => invokeCallback(payload.callback, null))
        return true
      }
      if (msg.cmd === 'emit' && typeof msg.event === 'string') {
        const handlers = listeners.get(msg.event)
        if (handlers) {
          for (const [eventId, callbackId] of handlers.entries()) {
            invokeCallback(callbackId, { event: msg.event, id: eventId, windowLabel: 'main', payload: msg.payload })
          }
        }
        queueMicrotask(() => invokeCallback(payload.callback, null))
        return true
      }
    }
    if (mod === 'Window') {
      const result = msg.cmd === 'isMaximized' ? false : null
      queueMicrotask(() => invokeCallback(payload.callback, result))
      return true
    }
    if (mod === 'Shell' && msg.cmd === 'open' && typeof msg.path === 'string') {
      window.open(msg.path, '_blank', 'noopener,noreferrer')
      queueMicrotask(() => invokeCallback(payload.callback, null))
      return true
    }
    if (mod === 'Clipboard') {
      if (msg.cmd === 'readText') {
        void navigator.clipboard.readText().then(
          (text) => invokeCallback(payload.callback, text),
          (err) => invokeCallback(payload.error, String(err))
        )
        return true
      }
      if (msg.cmd === 'writeText' && typeof msg.data === 'string') {
        void navigator.clipboard.writeText(msg.data).then(
          () => invokeCallback(payload.callback, null),
          (err) => invokeCallback(payload.error, String(err))
        )
        return true
      }
    }
    return false
  }

  ;(window as unknown as Record<string, unknown>).__AI_TERM_DEV_BRIDGE__ = true
  ;(window as unknown as Record<string, unknown>).__TAURI_IPC__ = (payload: TauriIpcMessage) => {
    if (payload.__tauriModule && handleTauriModule(payload)) return
    const { cmd, callback, error, __tauriModule: tauriModule, ...args } = payload
    void fetch(`${config.url}/invoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AI-Term-Bridge-Token': config.token
      },
      body: JSON.stringify({ cmd, args, tauriModule })
    })
      .then(async (response) => {
        const data = await response.json() as { ok: boolean; value?: unknown; error?: unknown }
        if (data.ok) invokeCallback(callback, data.value)
        else invokeCallback(error, data.error ?? 'Dev bridge command failed')
      })
      .catch((err) => {
        invokeCallback(error, err instanceof Error ? err.message : String(err))
      })
  }

  console.info(`[AI Term Dev Bridge] Connected to real Rust backend at ${config.url}`)
  return true
}
