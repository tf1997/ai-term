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

const APP_VERSION = '0.4.4'
const APP_CHANNEL = 'Stable'
const APP_LICENSE = 'Apache-2.0'
const APP_AUTHOR = 'tf1997 & gpt-6-astra & gpt-5.5 & gpt-5.6-sol'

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
        <div class="about-identity">
          <img class="about-logo" src="/icon.svg" alt="" aria-hidden="true" />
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
        <button class="icon-button about-close-btn" type="button" title="关闭" aria-label="关闭" @click="closeAboutPage">
          <UiIcon name="close" size="15" />
        </button>
      </header>

      <div class="about-card-body">
        <section class="about-metrics" aria-label="运行信息">
          <article v-for="item in aboutRuntimeStats" :key="item.label" class="about-metric-item">
            <span>{{ item.label }}</span>
            <strong>{{ item.value }}</strong>
          </article>
        </section>

        <section class="about-capabilities" aria-label="核心能力">
          <article v-for="item in aboutSignals" :key="item.label" class="about-capability-item">
            <span class="about-capability-icon">
              <UiIcon :name="item.icon" size="15" />
            </span>
            <div class="about-capability-copy">
              <strong>{{ item.label }}</strong>
              <small>{{ item.value }}</small>
            </div>
          </article>
        </section>

        <p class="about-author-line">Author · {{ APP_AUTHOR }}</p>
      </div>

      <footer class="about-card-footer">
        <button type="button" class="about-copy-btn" @click="copyAboutInfo">
          <UiIcon name="copy" size="14" />
          <span>复制运行信息</span>
        </button>
        <button class="primary" type="button" @click="closeAboutPage">完成</button>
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
  gap: 0;
  padding: 0;
  border: 1px solid var(--border-default, var(--workbench-line));
  border-radius: var(--radius-lg, 12px);
  background: var(--bg-panel, var(--workbench-panel));
  color: var(--text-primary, var(--workbench-text));
  box-shadow: var(--shadow-modal);
  overflow: hidden;
}

.about-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 16px 16px 20px;
  border-bottom: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

.about-identity {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.about-logo {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 10px;
}

.about-title-group {
  display: grid;
  gap: 4px;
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
  font-size: 17px;
  font-weight: 600;
  line-height: 1.25;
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
  font-weight: 500;
}

.about-title-group p {
  margin: 0;
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-sm);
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
  display: grid;
  gap: 14px;
  padding: 16px 20px;
}

.about-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.about-metric-item {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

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

.about-capabilities {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.about-capability-item {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 9px 11px;
  border: 1px solid var(--border-subtle, var(--workbench-line-soft));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

.about-capability-icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-track, var(--workbench-hover));
  color: var(--text-secondary, var(--workbench-muted));
}

.about-capability-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.about-capability-copy strong {
  color: var(--text-primary, var(--workbench-text-strong));
  font-size: var(--font-sm);
  font-weight: 600;
}

.about-capability-copy small {
  color: var(--text-secondary, var(--workbench-muted));
  font-size: var(--font-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.about-author-line {
  margin: 0;
  color: var(--text-muted, var(--workbench-quiet));
  font-family: var(--font-mono);
  font-size: var(--font-xs);
}

.about-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid var(--border-subtle, var(--workbench-line-soft));
  background: var(--bg-elevated, var(--workbench-panel-strong));
}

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
</style>
