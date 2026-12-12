import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'

const frontendDir = resolve(import.meta.dirname, '..')
const repoRoot = resolve(frontendDir, '..')
const bridgePort = process.env.AI_TERM_DEV_BRIDGE_PORT || '14201'
const vitePort = process.env.AI_TERM_VITE_PORT || '5173'
const token = process.env.AI_TERM_DEV_BRIDGE_TOKEN || randomBytes(16).toString('hex')
const bridgeUrl = `http://127.0.0.1:${bridgePort}`
const headless = process.env.AI_TERM_DEV_BRIDGE_HEADLESS ?? '1'

const children = []
let shuttingDown = false

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    try {
      child.kill('SIGTERM')
    } catch {}
  }
  setTimeout(() => process.exit(code), 300)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

console.log(`[dev:bridge] Starting Rust Tauri backend (bridge on ${bridgeUrl}, headless=${headless})...`)
const backend = spawn(
  'cargo',
  ['run', '--manifest-path', resolve(repoRoot, 'src-tauri/Cargo.toml')],
  {
    cwd: repoRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      AI_TERM_DEV_BRIDGE: '1',
      AI_TERM_DEV_BRIDGE_PORT: bridgePort,
      AI_TERM_DEV_BRIDGE_TOKEN: token,
      AI_TERM_DEV_BRIDGE_HEADLESS: headless
    }
  }
)
children.push(backend)
backend.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[dev:bridge] Backend exited with code ${code ?? 1}`)
    shutdown(code ?? 1)
  }
})

async function waitForBridge() {
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline && !shuttingDown) {
    try {
      const res = await fetch(`${bridgeUrl}/health`, {
        headers: { 'X-AI-Term-Bridge-Token': token }
      })
      if (res.ok) {
        const body = await res.json()
        if (body.ok && body.ready) return true
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  return false
}

const ready = await waitForBridge()
if (!ready) {
  console.error('[dev:bridge] Timed out waiting for Tauri Dev Bridge to become ready.')
  shutdown(1)
}

console.log(`[dev:bridge] Backend ready! Starting Vite on http://127.0.0.1:${vitePort}/ ...`)
const vite = spawn(
  'npx',
  ['vite', '--host', '127.0.0.1', '--port', vitePort, '--strictPort'],
  {
    cwd: frontendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_BRIDGE_URL: bridgeUrl,
      VITE_DEV_BRIDGE_TOKEN: token
    }
  }
)
children.push(vite)
vite.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 0)
})

console.log('')
console.log('======================================================================')
console.log(`  Chrome Dev Preview (Real Rust Backend): http://127.0.0.1:${vitePort}/`)
console.log(`  Bridge Endpoint:                        ${bridgeUrl}`)
console.log('======================================================================')
console.log('')
