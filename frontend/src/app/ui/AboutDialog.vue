<script setup lang="ts">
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
}

const APP_VERSION = '0.5.0'
const APP_CHANNEL = 'Stable'
const APP_LICENSE = 'Apache-2.0'
const APP_AUTHOR = 'tf1997'

const aboutSignals: AboutSignal[] = [
  { icon: 'terminal', label: '终端核心', value: 'PTY / SSH · WebGL 渲染' },
  { icon: 'ai', label: 'AI 协作', value: 'Chat / Agent / 脚本工作台' },
  { icon: 'network', label: '文件传输', value: 'SFTP / 堡垒机路由' },
  { icon: 'shield', label: '安全控制', value: '命令审批 · 风险识别' },
  { icon: 'database', label: '本地存储', value: 'SQLite · 系统钥匙串' }
]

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
    emit('toast', 'success', '关于信息已复制', '版本与运行状态已写入剪贴板。')
  } catch (error) {
    emit('toast', 'error', '复制失败', formatError(error))
  }
}
</script>

<template>
  <div class="modal-backdrop about-backdrop-modern" role="presentation" @click.self="closeAboutPage">
    <section
      class="modal about-card-modern"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-title"
      aria-describedby="about-summary"
    >
      <header class="about-card-head">
        <div class="about-headline">
          <span class="about-eyebrow"><span class="about-live-dot" aria-hidden="true" /> AI TERM · SSH WORKSPACE</span>
          <button class="icon-button about-close-btn" type="button" title="关闭" aria-label="关闭" @click="closeAboutPage">
            <UiIcon name="close" size="15" />
          </button>
        </div>
        <div class="about-hero">
          <div class="about-identity">
            <img class="about-logo" src="/icon.svg" alt="" aria-hidden="true" />
            <div class="about-title-group">
              <div class="about-title-row">
                <h2 id="about-title">AI Term</h2>
                <span class="about-pill accent">v{{ APP_VERSION }}</span>
              </div>
              <p id="about-summary">面向服务器操作的现代 AI 终端工作台</p>
            </div>
          </div>
          <div class="about-product-line">
            <span>终端</span><UiIcon name="terminal" size="13" /><i />
            <span>连接</span><UiIcon name="network" size="13" /><i />
            <span>AI 协作</span><UiIcon name="ai" size="13" />
          </div>
          <div class="about-scanline" aria-hidden="true"><span /></div>
        </div>
      </header>

      <div class="about-card-body">
        <section class="about-metrics" aria-label="运行信息">
          <article v-for="item in aboutRuntimeStats" :key="item.label" class="about-metric-item">
            <strong>{{ item.value }}</strong>
            <span>{{ item.label }}</span>
          </article>
        </section>

        <section class="about-capabilities" aria-label="核心能力">
          <div class="about-section-heading">
            <h3>为实际运维而构建</h3>
            <span>CORE CAPABILITIES</span>
          </div>
          <div class="about-capability-list">
            <article v-for="(item, index) in aboutSignals" :key="item.label" class="about-capability-item">
              <span class="about-capability-index">{{ String(index + 1).padStart(2, '0') }}</span>
              <span class="about-capability-icon"><UiIcon :name="item.icon" size="15" /></span>
              <strong>{{ item.label }}</strong>
              <small>{{ item.value }}</small>
              <UiIcon name="arrow-right" size="13" class="about-capability-arrow" />
            </article>
          </div>
        </section>
      </div>

      <footer class="about-card-footer">
        <div class="about-author"><span>BUILT BY</span><strong>{{ APP_AUTHOR }}</strong></div>
        <div class="about-footer-actions">
          <button type="button" class="about-copy-btn" @click="copyAboutInfo">
            <UiIcon name="copy" size="14" />
            <span>复制运行信息</span>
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
  width: min(560px, calc(100vw - 32px));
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
  animation: about-card-enter 320ms cubic-bezier(.2, .75, .25, 1) both;
}

.about-card-head {
  display: grid;
  gap: 14px;
  padding: 13px 20px 15px;
  border-bottom: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-chrome, var(--workbench-panel-strong));
}

.about-headline { display: flex; align-items: center; justify-content: space-between; min-height: 28px; animation: about-content-enter 360ms 40ms both; }
.about-eyebrow { display: inline-flex; align-items: center; gap: 8px; color: var(--text-secondary, var(--workbench-muted)); font-family: var(--font-mono); font-size: var(--font-xs); letter-spacing: .06em; }
.about-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); animation: about-status-pulse 2.4s ease-in-out infinite; }

.about-hero { position: relative; display: grid; gap: 10px; padding-bottom: 2px; }

.about-identity {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
  animation: about-content-enter 420ms 90ms both;
}

.about-logo {
  flex: none;
  width: 52px;
  height: 52px;
  border-radius: 12px;
  box-shadow: var(--shadow-card);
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
  margin: 0 6px 0 0;
  font-size: var(--font-xl);
  font-weight: 600;
  line-height: 1.1;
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
}

.about-pill.accent {
  border-color: var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-track, var(--workbench-hover));
  color: var(--text-primary, var(--workbench-text));
  font-weight: 600;
}

.about-title-group p {
  margin: 0;
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-sm);
}

.about-product-line { display: flex; align-items: center; gap: 8px; color: var(--text-secondary, var(--workbench-muted)); font-size: var(--font-xs); animation: about-content-enter 420ms 150ms both; }
.about-product-line .ui-icon { color: var(--text-muted, var(--workbench-quiet)); }
.about-product-line i { width: 1px; height: 12px; margin: 0 3px; background: var(--border-default, var(--workbench-line)); }
.about-scanline { position: relative; height: 2px; overflow: hidden; border-radius: 999px; background: var(--bg-track, var(--workbench-hover)); }
.about-scanline > span { position: absolute; inset: 0 auto 0 0; width: 22%; border-radius: inherit; background: color-mix(in srgb, var(--accent) 58%, var(--bg-track)); transform: translateX(-110%); animation: about-scan 3.2s cubic-bezier(.55, 0, .35, 1) 300ms infinite; }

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
  display: grid;
  align-content: start;
  gap: 18px;
  min-height: 0;
  overflow: auto;
  padding: 16px 20px 18px;
}

.about-metrics {
  display: flex;
  align-items: stretch;
  padding: 12px 0;
  border-block: 1px solid var(--border-subtle, var(--workbench-line-soft));
}

.about-metric-item {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  padding: 1px 12px;
  border-right: 1px solid var(--border-subtle, var(--workbench-line-soft));
  animation: about-content-enter 360ms both;
}

.about-metric-item:nth-child(2) { animation-delay: 45ms; }
.about-metric-item:nth-child(3) { animation-delay: 90ms; }
.about-metric-item:nth-child(4) { animation-delay: 135ms; }

.about-metric-item:first-child { padding-left: 0; }
.about-metric-item:last-child { padding-right: 0; border-right: 0; }
.about-metric-item strong { order: 0; }
.about-metric-item span { order: 1; }

.about-metric-item span {
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-xs);
}

.about-metric-item strong {
  color: var(--text-primary, var(--workbench-text-strong));
  font-family: var(--font-mono);
  font-size: var(--font-lg);
  font-variant-numeric: tabular-nums;
}

.about-capabilities { display: grid; gap: 8px; }
.about-section-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.about-section-heading h3 { margin: 0; color: var(--text-primary, var(--workbench-text-strong)); font-size: var(--font-lg); font-weight: 600; }
.about-section-heading > span { color: var(--text-muted, var(--workbench-quiet)); font-family: var(--font-mono); font-size: var(--font-xs); letter-spacing: .04em; }
.about-capability-list { display: grid; }

.about-capability-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 46px;
  padding: 7px 4px;
  border-bottom: 1px solid var(--border-subtle, var(--workbench-line-soft));
  animation: about-content-enter 360ms both;
}

.about-capability-item:nth-child(2) { animation-delay: 45ms; }
.about-capability-item:nth-child(3) { animation-delay: 90ms; }
.about-capability-item:nth-child(4) { animation-delay: 135ms; }
.about-capability-item:nth-child(5) { animation-delay: 180ms; }
.about-capability-item:nth-child(6) { animation-delay: 225ms; }

.about-capability-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 30px;
  height: 30px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-track, var(--workbench-hover));
  color: var(--text-secondary, var(--workbench-muted));
}

.about-capability-index { flex: none; width: 22px; color: var(--text-muted, var(--workbench-quiet)); font-family: var(--font-mono); font-size: var(--font-xs); font-variant-numeric: tabular-nums; }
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

.about-capability-arrow { flex: none; color: var(--text-muted, var(--workbench-quiet)); }

.about-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-elevated, var(--workbench-panel-strong));
  animation: about-content-enter 400ms 180ms both;
}

@keyframes about-card-enter {
  from { opacity: 0; transform: translateY(8px) scale(.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes about-content-enter {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes about-status-pulse {
  50% { opacity: .48; transform: scale(.82); }
}

@keyframes about-scan {
  from { transform: translateX(-110%); }
  to { transform: translateX(465%); }
}

.about-author { display: grid; gap: 3px; }
.about-author > span { color: var(--text-muted, var(--workbench-quiet)); font-family: var(--font-mono); font-size: var(--font-xs); letter-spacing: .05em; }
.about-author > strong { color: var(--text-primary, var(--workbench-text-strong)); font-family: var(--font-mono); font-size: var(--font-sm); font-weight: 600; }
.about-footer-actions { display: flex; align-items: center; gap: 8px; }

.about-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  font-size: var(--font-sm);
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
  .about-logo { width: 44px; height: 44px; }
  .about-title-row h2 { font-size: var(--font-xl); }
  .about-metric-item { padding-inline: 7px; }
  .about-metric-item strong { font-size: var(--font-lg); }
  .about-capability-item { gap: 7px; }
  .about-capability-index { width: 18px; }
  .about-capability-arrow { display: none; }
  .about-card-footer { padding-inline: 14px; }
  .about-copy-btn { padding-inline: 8px; }
}

@media (prefers-reduced-motion: reduce) {
  .about-card-modern,
  .about-headline,
  .about-identity,
  .about-product-line,
  .about-live-dot,
  .about-scanline > span,
  .about-metric-item,
  .about-capability-item,
  .about-card-footer { animation: none; }
}
</style>
