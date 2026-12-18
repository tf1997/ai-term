<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import UiIcon from '../../shared/ui/UiIcon.vue'
import { formatError } from '../../shared/platform/errors'
import type { ToastKind } from '../../shared/ui/overlays'

const props = defineProps<{
  appTheme: string
  rightCollapsed: boolean
  workspacePanelTab: string
  aboutRuntimeStats: Array<{ label: string; value: string }>
  terminalCount: number
  profileCount: number
  sessionCount: number
}>()
const emit = defineEmits<{ close: []; toast: [kind: ToastKind, title: string, message?: string] }>()
const closeAboutPage = () => emit('close')

type AboutSignalIcon = 'ai' | 'database' | 'network' | 'shield' | 'terminal'

interface AboutSignal {
  icon: AboutSignalIcon
  label: string
  value: string
  command: string
  stack: string
  detail: string
}

const APP_VERSION = '0.5.0'
const APP_CHANNEL = 'Stable'
const APP_LICENSE = 'Apache-2.0'
const APP_AUTHOR = 'tf1997'

const aboutSignals: AboutSignal[] = [
  {
    icon: 'terminal',
    label: '终端核心',
    value: 'PTY / SSH · WebGL 渲染',
    command: 'aiterm --pty webgl2 --ssh multiplex',
    stack: 'XTERM · PTY',
    detail: '原生 Rust PTY 与 SSH 多路会话，支持 WebGL2 加速与哨兵输出捕获'
  },
  {
    icon: 'ai',
    label: 'AI 协作',
    value: 'Chat / Agent / 脚本工作台',
    command: 'aiterm agent --stream --context live',
    stack: 'CHAT · AGENT',
    detail: '实时结合终端上下文对话、任务编排执行、文件差异审阅与脚本沉淀'
  },
  {
    icon: 'network',
    label: '文件传输',
    value: 'SFTP / 堡垒机路由',
    command: 'aiterm sftp --route bastion --native',
    stack: 'SFTP · BASTION',
    detail: '原生 SFTP 与跳板机链路直连，支持目录浏览、远程编辑与终端传输'
  },
  {
    icon: 'shield',
    label: '安全控制',
    value: '命令审批 · 风险识别',
    command: 'aiterm policy --inspect --approval',
    stack: 'POLICY · LEASE',
    detail: '后端目标绑定、命令风险分级审批、脱敏保护与可追溯执行记录'
  },
  {
    icon: 'database',
    label: '本地存储',
    value: 'SQLite · 系统钥匙串',
    command: 'aiterm store --sqlite --keychain',
    stack: 'SQLITE · OS KEY',
    detail: '会话、配置与历史本地 SQLite 持久化，凭据由系统安全钥匙串托管'
  }
]

const cardRef = ref<HTMLElement>()
const activeSignalIndex = ref(0)
const copied = ref(false)
const logoPulse = ref(false)
const pointerActive = ref(false)
const pointerStyle = ref<Record<string, string>>({
  '--mx': '50%',
  '--my': '20%',
  '--tilt-x': '0deg',
  '--tilt-y': '0deg'
})
const countProgress = ref(1)

let copyResetTimer: ReturnType<typeof setTimeout> | null = null
let logoPulseTimer: ReturnType<typeof setTimeout> | null = null
let countFrameId: number | null = null

const activeSignal = computed(() => aboutSignals[activeSignalIndex.value] ?? aboutSignals[0])

const displayedRuntimeStats = computed(() =>
  props.aboutRuntimeStats.map(item => {
    if (/^\d+$/.test(item.value.trim()) && countProgress.value < 1) {
      const target = Number(item.value)
      return { ...item, displayValue: String(Math.round(target * countProgress.value)), isNumeric: true, active: target > 0 }
    }
    const numeric = /^\d+$/.test(item.value.trim())
    return {
      ...item,
      displayValue: item.value,
      isNumeric: numeric,
      active: numeric ? Number(item.value) > 0 : true
    }
  })
)

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function handleCardPointerMove(event: PointerEvent) {
  if (prefersReducedMotion()) return
  const card = cardRef.value
  if (!card) return
  const rect = card.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const nx = Math.max(-1, Math.min(1, (x / rect.width) * 2 - 1))
  const ny = Math.max(-1, Math.min(1, (y / rect.height) * 2 - 1))
  pointerActive.value = true
  pointerStyle.value = {
    '--mx': `${x.toFixed(1)}px`,
    '--my': `${y.toFixed(1)}px`,
    '--tilt-x': `${(-ny * 5).toFixed(2)}deg`,
    '--tilt-y': `${(nx * 6).toFixed(2)}deg`
  }
}

function handleCardPointerLeave() {
  pointerActive.value = false
  pointerStyle.value = {
    ...pointerStyle.value,
    '--tilt-x': '0deg',
    '--tilt-y': '0deg'
  }
}

function selectSignal(index: number) {
  if (index >= 0 && index < aboutSignals.length) {
    activeSignalIndex.value = index
  }
}

function handleSignalKeydown(event: KeyboardEvent, index: number) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    event.preventDefault()
    const next = (index + 1) % aboutSignals.length
    selectSignal(next)
    ;(cardRef.value?.querySelectorAll<HTMLButtonElement>('.about-capability-item')[next])?.focus()
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    event.preventDefault()
    const prev = (index - 1 + aboutSignals.length) % aboutSignals.length
    selectSignal(prev)
    ;(cardRef.value?.querySelectorAll<HTMLButtonElement>('.about-capability-item')[prev])?.focus()
  }
}

function triggerLogoPulse() {
  if (prefersReducedMotion()) return
  logoPulse.value = false
  if (logoPulseTimer) clearTimeout(logoPulseTimer)
  requestAnimationFrame(() => {
    logoPulse.value = true
    logoPulseTimer = setTimeout(() => {
      logoPulse.value = false
    }, 640)
  })
}

async function copyAboutInfo() {
  if (!navigator.clipboard?.writeText) {
    emit('toast', 'error', '复制失败', '当前环境不支持剪贴板写入。')
    return
  }
  const info = [
    `AI Term v${APP_VERSION}`,
    `Author: ${APP_AUTHOR}`,
    `Channel: ${APP_CHANNEL}`,
    `License: ${APP_LICENSE}`,
    `Theme: ${props.appTheme}`,
    `Terminal tabs: ${props.terminalCount}`,
    `Saved connections: ${props.profileCount}`,
    `Active workspace sessions: ${props.sessionCount}`,
    `Workspace panel: ${props.rightCollapsed ? 'collapsed' : props.workspacePanelTab}`
  ].join('\n')
  try {
    await navigator.clipboard.writeText(info)
    copied.value = true
    if (copyResetTimer) clearTimeout(copyResetTimer)
    copyResetTimer = setTimeout(() => {
      copied.value = false
    }, 1800)
    emit('toast', 'success', '关于信息已复制', '版本与运行状态已写入剪贴板。')
  } catch (error) {
    emit('toast', 'error', '复制失败', formatError(error))
  }
}

onMounted(() => {
  if (prefersReducedMotion()) return
  const hasNumeric = props.aboutRuntimeStats.some(item => /^\d+$/.test(item.value.trim()) && Number(item.value) > 0)
  if (!hasNumeric) return
  countProgress.value = 0
  const start = performance.now()
  const duration = 380
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    countProgress.value = 1 - Math.pow(1 - t, 3)
    if (t < 1) {
      countFrameId = requestAnimationFrame(tick)
    } else {
      countProgress.value = 1
      countFrameId = null
    }
  }
  countFrameId = requestAnimationFrame(tick)
})

onBeforeUnmount(() => {
  if (copyResetTimer) clearTimeout(copyResetTimer)
  if (logoPulseTimer) clearTimeout(logoPulseTimer)
  if (countFrameId != null) cancelAnimationFrame(countFrameId)
})
</script>

<template>
  <div class="modal-backdrop about-backdrop-modern" role="presentation" @click.self="closeAboutPage">
    <section
      ref="cardRef"
      class="modal about-card-modern"
      :class="{ 'is-pointer-active': pointerActive }"
      :style="pointerStyle"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
      aria-describedby="about-summary"
      @pointermove="handleCardPointerMove"
      @pointerleave="handleCardPointerLeave"
    >
      <div class="about-top-beam" aria-hidden="true" />
      <div class="about-spotlight" aria-hidden="true" />

      <header class="about-card-head">
        <div class="about-hero-grid" aria-hidden="true" />
        <div class="about-hero-glow" aria-hidden="true" />

        <div class="about-headline">
          <span class="about-eyebrow">
            <span class="about-live-beacon" aria-hidden="true">
              <span class="about-live-ring" />
              <span class="about-live-dot" />
            </span>
            AI TERM · SSH WORKSPACE
          </span>
          <button class="icon-button about-close-btn" type="button" title="关闭" aria-label="关闭" @click="closeAboutPage">
            <UiIcon name="close" size="15" />
          </button>
        </div>

        <div class="about-hero">
          <div class="about-identity">
            <button
              type="button"
              class="about-logo-stage"
              :class="{ 'is-pulsing': logoPulse }"
              title="AI Term"
              aria-label="AI Term 图标"
              @click="triggerLogoPulse"
            >
              <span class="about-logo-ring" aria-hidden="true" />
              <img class="about-logo" src="/icon.svg" alt="" aria-hidden="true" />
            </button>

            <div class="about-title-group">
              <div class="about-title-row">
                <h2 id="about-title">AI Term</h2>
                <span class="about-pill accent">v{{ APP_VERSION }}</span>
                <span class="about-pill">{{ APP_CHANNEL }}</span>
                <span class="about-pill">{{ APP_LICENSE }}</span>
              </div>
              <p id="about-summary">面向服务器操作的现代 AI 终端工作台</p>
            </div>
          </div>

          <div class="about-terminal-bar" aria-label="当前模块指令预览">
            <div class="about-terminal-cmd">
              <span class="about-prompt-glyph" aria-hidden="true">&gt;</span>
              <span class="about-cmd-text">{{ activeSignal.command }}</span>
              <span class="about-cursor" aria-hidden="true" />
            </div>
            <div class="about-product-line" aria-hidden="true">
              <span><UiIcon name="terminal" size="12" />终端</span>
              <i />
              <span><UiIcon name="network" size="12" />连接</span>
              <i />
              <span><UiIcon name="ai" size="12" />AI 协作</span>
            </div>
          </div>

          <div class="about-scanline" aria-hidden="true"><span /></div>
        </div>
      </header>

      <div class="about-card-body">
        <section class="about-metrics" aria-label="运行信息">
          <article v-for="(item, index) in displayedRuntimeStats" :key="item.label" class="about-metric-item">
            <div class="about-metric-head">
              <span class="about-metric-label">{{ item.label }}</span>
              <span
                class="about-metric-dot"
                :class="{ 'is-live': item.active && item.isNumeric }"
                aria-hidden="true"
              />
            </div>
            <strong class="about-metric-value">{{ item.displayValue }}</strong>
            <span class="about-metric-code" aria-hidden="true">0{{ index + 1 }}</span>
          </article>
        </section>

        <section class="about-capabilities" aria-label="核心能力">
          <div class="about-section-heading">
            <h3>为实际运维而构建</h3>
            <span>CORE CAPABILITIES</span>
          </div>

          <div class="about-capability-list" role="listbox" aria-label="核心能力列表">
            <button
              v-for="(item, index) in aboutSignals"
              :key="item.label"
              type="button"
              role="option"
              class="about-capability-item"
              :class="{ 'is-active': index === activeSignalIndex }"
              :aria-selected="index === activeSignalIndex"
              @mouseenter="selectSignal(index)"
              @focus="selectSignal(index)"
              @click="selectSignal(index)"
              @keydown="handleSignalKeydown($event, index)"
            >
              <span class="about-capability-index">{{ String(index + 1).padStart(2, '0') }}</span>
              <span class="about-capability-icon"><UiIcon :name="item.icon" size="14" /></span>
              <strong>{{ item.label }}</strong>
              <small>{{ item.value }}</small>
              <span class="about-capability-tail" aria-hidden="true">
                <span v-if="index === activeSignalIndex" class="about-active-dot" />
                <UiIcon name="arrow-right" size="13" class="about-capability-arrow" />
              </span>
            </button>
          </div>

          <div class="about-signal-inspector" aria-live="polite">
            <span class="about-inspector-tag">{{ activeSignal.stack }}</span>
            <p class="about-inspector-detail">{{ activeSignal.detail }}</p>
          </div>
        </section>
      </div>

      <footer class="about-card-footer">
        <div class="about-author">
          <span>BUILT BY</span>
          <div class="about-author-line">
            <strong>{{ APP_AUTHOR }}</strong>
            <i aria-hidden="true" />
            <small>RUST · TAURI · VUE 3</small>
          </div>
        </div>
        <div class="about-footer-actions">
          <button type="button" class="about-copy-btn" :class="{ 'is-copied': copied }" @click="copyAboutInfo">
            <UiIcon :name="copied ? 'check' : 'copy'" size="14" />
            <span>{{ copied ? '已复制' : '复制运行信息' }}</span>
          </button>
          <button class="primary" type="button" @click="closeAboutPage">完成</button>
        </div>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.about-backdrop-modern {
  z-index: 60;
}

.about-card-modern {
  position: relative;
  width: min(580px, calc(100vw - 32px));
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  max-height: min(760px, calc(100dvh - 40px));
  gap: 0;
  padding: 0;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-lg, 12px);
  background: var(--bg-panel, var(--workbench-panel));
  color: var(--text-primary, var(--workbench-text));
  box-shadow: var(--shadow-modal);
  overflow: hidden;
  isolation: isolate;
  animation: about-card-enter 320ms cubic-bezier(.2, .75, .25, 1) both;
}

.about-top-beam {
  position: absolute;
  inset: 0 0 auto 0;
  z-index: 4;
  height: 1px;
  background: linear-gradient(
    90deg,
    transparent 4%,
    color-mix(in srgb, var(--accent) 68%, transparent) 28%,
    color-mix(in srgb, #38bdf8 62%, transparent) 54%,
    color-mix(in srgb, #818cf8 48%, transparent) 78%,
    transparent 96%
  );
  opacity: 0.85;
  pointer-events: none;
}

.about-spotlight {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(
    260px circle at var(--mx, 50%) var(--my, 20%),
    color-mix(in srgb, var(--accent) 7%, transparent) 0%,
    color-mix(in srgb, #38bdf8 4%, transparent) 40%,
    transparent 74%
  );
  transition: opacity 240ms ease;
}

.about-card-modern.is-pointer-active .about-spotlight {
  opacity: 1;
}

.about-card-head {
  position: relative;
  display: grid;
  gap: 12px;
  padding: 14px 20px 14px;
  border-bottom: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-chrome, var(--workbench-panel-strong));
  overflow: hidden;
}

.about-hero-grid {
  position: absolute;
  inset: 0;
  z-index: 0;
  background-image: radial-gradient(color-mix(in srgb, var(--text-muted) 26%, transparent) 1px, transparent 1px);
  background-size: 16px 16px;
  mask-image: radial-gradient(ellipse 92% 95% at 50% 18%, #000 32%, transparent 96%);
  -webkit-mask-image: radial-gradient(ellipse 92% 95% at 50% 18%, #000 32%, transparent 96%);
  pointer-events: none;
}

.about-hero-glow {
  position: absolute;
  inset: -44px -20px auto -20px;
  z-index: 0;
  height: 150px;
  background:
    radial-gradient(220px 96px at 18% 42%, color-mix(in srgb, var(--accent) 13%, transparent), transparent 72%),
    radial-gradient(240px 104px at 78% 28%, color-mix(in srgb, #38bdf8 10%, transparent), transparent 74%);
  pointer-events: none;
  animation: about-aurora 11s ease-in-out infinite alternate;
}

.about-headline,
.about-hero {
  position: relative;
  z-index: 1;
}

.about-headline {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
  animation: about-content-enter 340ms 30ms both;
}

.about-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary, var(--workbench-muted));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  letter-spacing: 0.08em;
}

.about-live-beacon {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 12px;
  height: 12px;
}

.about-live-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--accent) 60%, transparent);
  animation: about-beacon-ripple 2.4s cubic-bezier(0.2, 0.7, 0.3, 1) infinite;
}

.about-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 65%, transparent);
  animation: about-status-pulse 2.4s ease-in-out infinite;
}

.about-hero {
  display: grid;
  gap: 12px;
}

.about-identity {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
  perspective: 520px;
  animation: about-content-enter 400ms 75ms both;
}

.about-logo-stage {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 58px;
  height: 58px;
  padding: 2px;
  border: 0;
  border-radius: 15px;
  background: transparent;
  cursor: pointer;
  transform: rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg));
  transition: transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.about-logo-stage:hover {
  background: transparent;
  border-color: transparent;
}

.about-logo-stage:focus-visible {
  outline: 2px solid var(--focus-border);
  outline-offset: 2px;
}

.about-logo-stage.is-pulsing {
  animation: about-logo-pop 560ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.about-logo-ring {
  position: absolute;
  inset: 0;
  border-radius: 15px;
  padding: 1px;
  background: conic-gradient(
    from 0deg,
    color-mix(in srgb, var(--accent) 72%, transparent) 0deg,
    color-mix(in srgb, #38bdf8 62%, transparent) 85deg,
    color-mix(in srgb, #818cf8 45%, transparent) 160deg,
    color-mix(in srgb, var(--border-default) 80%, transparent) 235deg,
    color-mix(in srgb, var(--accent) 72%, transparent) 360deg
  );
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  pointer-events: none;
  animation: about-ring-spin 9s linear infinite;
}

.about-logo {
  display: block;
  width: 52px;
  height: 52px;
  border-radius: 13px;
  box-shadow: 0 6px 18px color-mix(in srgb, #000 18%, transparent), 0 0 0 1px var(--border-subtle);
}

.about-title-group {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.about-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.about-title-row h2 {
  margin: 0 4px 0 0;
  font-size: var(--font-xl);
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: -0.015em;
  color: var(--text-primary, var(--workbench-text-strong));
}

.about-pill {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: 999px;
  background: var(--bg-panel, var(--workbench-panel));
  color: var(--text-secondary, var(--workbench-muted));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  line-height: 1;
}

.about-pill.accent {
  border-color: var(--border-default, var(--workbench-line));
  background: var(--bg-elevated, var(--workbench-panel-strong));
  color: var(--text-primary, var(--workbench-text));
  font-weight: 600;
}

.about-title-group p {
  margin: 0;
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-sm);
  line-height: 1.4;
}

.about-terminal-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 30px;
  padding: 4px 10px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-md, 8px);
  background: color-mix(in srgb, var(--bg-canvas) 66%, var(--bg-panel));
  animation: about-content-enter 400ms 130ms both;
}

.about-terminal-cmd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  color: var(--text-primary);
}

.about-prompt-glyph {
  flex: none;
  color: var(--accent-text, var(--accent));
  font-weight: 600;
}

.about-cmd-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}

.about-cursor {
  flex: none;
  width: 7px;
  height: 2px;
  border-radius: 999px;
  background: var(--accent);
  align-self: flex-end;
  margin-bottom: 3px;
  animation: about-cursor-blink 1.15s steps(1, end) infinite;
}

.about-product-line {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted, var(--workbench-quiet));
  font-size: var(--font-xs);
}

.about-product-line > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.about-product-line i {
  width: 1px;
  height: 10px;
  background: var(--border-default, var(--workbench-line));
}

.about-scanline {
  position: relative;
  height: 2px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--bg-track, var(--workbench-hover));
}

.about-scanline > span {
  position: absolute;
  inset: 0 auto 0 0;
  width: 28%;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    transparent,
    color-mix(in srgb, var(--accent) 82%, transparent) 45%,
    color-mix(in srgb, #38bdf8 78%, transparent) 85%,
    transparent
  );
  transform: translateX(-110%);
  animation: about-scan 3s cubic-bezier(.55, 0, .35, 1) 240ms infinite;
}

.about-close-btn {
  width: 28px;
  height: 28px;
  border: 0;
  background: transparent;
  color: var(--text-secondary, var(--workbench-muted));
}

.about-close-btn:hover {
  background: var(--bg-hover, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text-strong));
}

.about-card-body {
  position: relative;
  z-index: 1;
  display: grid;
  align-content: start;
  gap: 16px;
  min-height: 0;
  overflow: auto;
  padding: 16px 20px 18px;
}

.about-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.about-metric-item {
  position: relative;
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-chrome, var(--workbench-panel-strong));
  transition: border-color 160ms ease, background-color 160ms ease, transform 160ms ease;
  animation: about-content-enter 360ms both;
}

.about-metric-item:hover {
  border-color: var(--border-default, var(--workbench-line));
  background: var(--bg-elevated, var(--workbench-panel-strong));
  transform: translateY(-1px);
}

.about-metric-item:nth-child(2) { animation-delay: 45ms; }
.about-metric-item:nth-child(3) { animation-delay: 90ms; }
.about-metric-item:nth-child(4) { animation-delay: 135ms; }

.about-metric-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.about-metric-label {
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-xs);
  line-height: 1.2;
}

.about-metric-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--border-strong);
}

.about-metric-dot.is-live {
  background: var(--accent);
  box-shadow: 0 0 6px color-mix(in srgb, var(--accent) 55%, transparent);
}

.about-metric-value {
  color: var(--text-primary, var(--workbench-text-strong));
  font-family: var(--font-mono);
  font-size: var(--font-xl);
  font-weight: 600;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
}

.about-metric-code {
  position: absolute;
  right: 9px;
  bottom: 7px;
  color: var(--text-muted, var(--workbench-quiet));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  opacity: 0.42;
  pointer-events: none;
}

.about-capabilities {
  display: grid;
  gap: 8px;
}

.about-section-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.about-section-heading h3 {
  margin: 0;
  color: var(--text-primary, var(--workbench-text-strong));
  font-size: var(--font-md);
  font-weight: 600;
}

.about-section-heading > span {
  color: var(--text-muted, var(--workbench-quiet));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  letter-spacing: 0.06em;
}

.about-capability-list {
  display: grid;
  gap: 4px;
}

.about-capability-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: auto;
  min-width: 0;
  min-height: 40px;
  padding: 6px 9px;
  border: 1px solid transparent;
  border-radius: var(--radius-md, 8px);
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
  animation: about-content-enter 340ms both;
}

.about-capability-item:nth-child(2) { animation-delay: 40ms; }
.about-capability-item:nth-child(3) { animation-delay: 80ms; }
.about-capability-item:nth-child(4) { animation-delay: 120ms; }
.about-capability-item:nth-child(5) { animation-delay: 160ms; }

.about-capability-item:hover,
.about-capability-item.is-active {
  border-color: var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-chrome, var(--workbench-hover));
}

.about-capability-item.is-active {
  border-color: var(--border-default, var(--workbench-line));
  background: var(--bg-elevated, var(--workbench-panel-strong));
  box-shadow: var(--shadow-card);
}

.about-capability-item:focus-visible {
  outline: 2px solid var(--focus-border);
  outline-offset: -2px;
}

.about-capability-index {
  flex: none;
  width: 20px;
  color: var(--text-muted, var(--workbench-quiet));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  font-variant-numeric: tabular-nums;
}

.about-capability-item.is-active .about-capability-index {
  color: var(--text-secondary);
}

.about-capability-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-track, var(--workbench-hover));
  color: var(--text-secondary, var(--workbench-muted));
  transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
}

.about-capability-item.is-active .about-capability-icon {
  border-color: var(--border-default, var(--workbench-line));
  background: var(--bg-panel);
  color: var(--text-primary);
}

.about-capability-item > strong {
  flex: none;
  color: var(--text-primary, var(--workbench-text-strong));
  font-size: var(--font-sm);
  font-weight: 600;
}

.about-capability-item > small {
  min-width: 0;
  flex: 1 1 auto;
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.about-capability-tail {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.about-active-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 6px color-mix(in srgb, var(--accent) 60%, transparent);
}

.about-capability-arrow {
  flex: none;
  color: var(--text-muted, var(--workbench-quiet));
  transition: transform 160ms ease, color 160ms ease;
}

.about-capability-item.is-active .about-capability-arrow {
  color: var(--text-primary);
  transform: translateX(2px);
}

.about-signal-inspector {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 34px;
  padding: 7px 10px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-chrome, var(--workbench-panel-strong));
}

.about-inspector-tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs, 4px);
  background: var(--bg-panel);
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  font-weight: 500;
  letter-spacing: 0.04em;
}

.about-inspector-detail {
  margin: 0;
  min-width: 0;
  color: var(--text-secondary);
  font-size: var(--font-xs);
  line-height: 1.45;
}

.about-card-footer {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-chrome, var(--workbench-panel-strong));
  animation: about-content-enter 380ms 160ms both;
}

@keyframes about-card-enter {
  from { opacity: 0; transform: translateY(10px) scale(.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes about-content-enter {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes about-status-pulse {
  50% { opacity: 0.56; transform: scale(0.84); }
}

@keyframes about-beacon-ripple {
  0% { opacity: 0.7; transform: scale(0.55); }
  75%, 100% { opacity: 0; transform: scale(1.65); }
}

@keyframes about-scan {
  from { transform: translateX(-110%); }
  to { transform: translateX(465%); }
}

@keyframes about-ring-spin {
  to { transform: rotate(360deg); }
}

@keyframes about-aurora {
  from { transform: translate3d(-8px, 0, 0) scale(1); }
  to { transform: translate3d(12px, 4px, 0) scale(1.04); }
}

@keyframes about-cursor-blink {
  0%, 54% { opacity: 1; }
  55%, 100% { opacity: 0.16; }
}

@keyframes about-logo-pop {
  0% { transform: scale(1); }
  36% { transform: scale(1.08); }
  100% { transform: scale(1); }
}

.about-author {
  display: grid;
  gap: 2px;
}

.about-author > span {
  color: var(--text-muted, var(--workbench-quiet));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  letter-spacing: 0.06em;
}

.about-author-line {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.about-author-line > strong {
  color: var(--text-primary, var(--workbench-text-strong));
  font-family: var(--font-mono);
  font-size: var(--font-sm);
  font-weight: 600;
}

.about-author-line > i {
  width: 1px;
  height: 11px;
  background: var(--border-default);
}

.about-author-line > small {
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: var(--font-xs);
  letter-spacing: 0.04em;
}

.about-footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.about-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  font-size: var(--font-sm);
}

.about-copy-btn.is-copied .ui-icon {
  color: var(--accent-text, var(--accent));
}

.about-card-footer .primary {
  height: 30px;
  min-width: 72px;
  padding: 0 14px;
  font-size: var(--font-sm);
}

@media (max-width: 540px) {
  .about-card-head { padding-inline: 14px; }
  .about-card-body { padding-inline: 14px; }
  .about-identity { gap: 12px; }
  .about-logo-stage { width: 50px; height: 50px; }
  .about-logo { width: 44px; height: 44px; }
  .about-product-line { display: none; }
  .about-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .about-capability-item { gap: 7px; padding-inline: 7px; }
  .about-capability-index { width: 18px; }
  .about-capability-arrow { display: none; }
  .about-signal-inspector { flex-direction: column; align-items: flex-start; gap: 6px; }
  .about-author-line > i,
  .about-author-line > small { display: none; }
  .about-card-footer { padding-inline: 14px; }
  .about-copy-btn { padding-inline: 8px; }
}

@media (prefers-reduced-motion: reduce) {
  .about-card-modern,
  .about-hero-glow,
  .about-headline,
  .about-identity,
  .about-logo-ring,
  .about-logo-stage,
  .about-terminal-bar,
  .about-live-ring,
  .about-live-dot,
  .about-cursor,
  .about-scanline > span,
  .about-metric-item,
  .about-capability-item,
  .about-card-footer {
    animation: none;
    transition: none;
  }

  .about-spotlight {
    display: none;
  }
}
</style>
