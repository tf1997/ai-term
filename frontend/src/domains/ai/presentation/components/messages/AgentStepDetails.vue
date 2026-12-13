<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'
import AiCodeText from './AiCodeText.vue'
import { useCopyFeedback } from './useCopyFeedback'

const props = withDefaults(defineProps<{
  inputLabel?: string
  detailsTitle?: string
  command: string
  output?: string
  stdout?: string
  stderr?: string
  failureDetail?: string
  targetLabel?: string
  exitCode?: number
  duration?: string
  autoApproved?: boolean
}>(), { inputLabel: '命令', detailsTitle: '命令与完整输出' })
const open = ref(false)
const wrap = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const dialog = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const theme = ref<Record<string, string>>({})
const { copyFeedback, copyText } = useCopyFeedback()
const sections = computed(() => [
  { kind: 'command', label: props.inputLabel, content: props.command },
  ...(props.stdout !== undefined ? [{ kind: 'stdout', label: '标准输出 · stdout', content: props.stdout }, { kind: 'stderr', label: '错误输出 · stderr', content: props.stderr ?? '' }] : props.output !== undefined ? [{ kind: 'output', label: props.exitCode === undefined ? '输出' : `输出 · exit ${props.exitCode}`, content: props.output }] : []),
  ...(props.failureDetail ? [{ kind: 'error', label: '错误详情', content: props.failureDetail }] : [])
])

async function show() {
  if (trigger.value) {
    const style = getComputedStyle(trigger.value)
    const tokens = [
      '--chat-text', '--chat-muted', '--chat-surface', '--chat-elevated',
      '--chat-code', '--chat-line', '--chat-accent', '--chat-hover',
      '--bg-chrome', '--border-subtle', '--font-mono'
    ]
    theme.value = Object.fromEntries(tokens.map(token => [token, style.getPropertyValue(token).trim()]))
  }
  wrap.value = false
  open.value = true
  await nextTick()
  closeButton.value?.focus({ preventScroll: true })
}
function close() {
  open.value = false
  if (trigger.value?.isConnected) trigger.value.focus({ preventScroll: true })
}
function handleKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
  } else if (event.key === 'Tab') {
    const elements = [...(dialog.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]') ?? [])]
    const first = elements[0], last = elements[elements.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
  }
}
onBeforeUnmount(() => { if (open.value && trigger.value?.isConnected) trigger.value.focus({ preventScroll: true }) })
</script>

<template>
  <button ref="trigger" class="tool-step-details" type="button" aria-haspopup="dialog" :aria-expanded="open" @click="show">
    <UiIcon name="terminal" size="13" /><span>查看{{ detailsTitle }}</span>
    <UiIcon name="chevron-right" size="13" />
  </button>
  <Teleport to="body">
    <Transition name="dialog-motion">
      <div v-if="open" class="agent-detail-backdrop" :style="theme" @click.self="close">
        <section ref="dialog" class="agent-detail-dialog" role="dialog" aria-modal="true" :aria-label="detailsTitle" @keydown="handleKey">
          <header class="agent-detail-head">
            <div class="agent-detail-title-group">
              <div class="agent-detail-title-row">
                <strong>{{ detailsTitle }}</strong>
                <span v-if="autoApproved || duration" class="agent-detail-meta">
                  <span v-if="autoApproved" class="agent-detail-pill">自动执行</span>
                  <span v-if="duration" class="agent-detail-pill">{{ duration }}</span>
                </span>
              </div>
              <p v-if="targetLabel" class="agent-detail-source" :title="targetLabel">{{ targetLabel }}</p>
            </div>
            <div class="agent-detail-actions">
              <div class="agent-detail-options">
                <span v-if="copyFeedback" class="agent-detail-feedback" role="status">{{ copyFeedback }}</span>
                <label class="agent-detail-wrap"><input v-model="wrap" type="checkbox" /><span>自动换行</span></label>
              </div>
              <span class="agent-detail-divider" aria-hidden="true" />
              <button ref="closeButton" class="agent-detail-icon" type="button" aria-label="关闭" title="关闭" @click="close"><UiIcon name="close" size="15" /></button>
            </div>
          </header>
          <div class="agent-detail-body" tabindex="0" aria-label="执行详情">
            <section v-for="section in sections" :key="section.kind" class="agent-detail-section" :data-kind="section.kind">
              <header><span>{{ section.label }}</span><button class="agent-detail-icon" type="button" :disabled="!section.content" :aria-label="`复制${section.kind === 'output' ? '输出' : section.label}`" :title="`复制${section.kind === 'output' ? '输出' : section.label}`" @click="copyText(section.content)"><UiIcon name="copy" size="14" /></button></header>
              <pre v-if="section.content" :class="{ 'is-wrapped': section.kind !== 'output' || wrap }"><AiCodeText :content="section.content" :line-numbers="false" :wrap="section.kind !== 'output' || wrap" /></pre>
              <p v-else class="agent-detail-empty">{{ inputLabel === '命令' ? '命令已结束，没有输出。' : '没有返回内容。' }}</p>
            </section>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.tool-step-details { display: flex; align-items: center; width: 100%; min-width: 0; min-height: 34px; height: auto; gap: 6px; padding: 7px 12px; border: 0; border-top: 1px solid var(--chat-line); border-radius: 0; color: var(--chat-muted); background: transparent; text-align: left; font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.tool-step-details:hover:not(:disabled) { background: var(--chat-hover); color: var(--chat-text); }
.tool-step-details > .ui-icon { flex-shrink: 0; }
.tool-step-details > .ui-icon:last-child { margin-left: auto; }
.tool-step-details:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: -2px; }
.agent-detail-backdrop { position: fixed; z-index: 2200; inset: 0; display: grid; place-items: center; padding: 24px; background: var(--backdrop-scrim, rgba(15, 23, 42, 0.34)); backdrop-filter: blur(6px); }
.agent-detail-dialog { display: flex; flex-direction: column; width: min(780px, 100%); max-height: min(820px, calc(100dvh - 48px)); min-width: 0; overflow: hidden; border: 1px solid var(--border-default, var(--chat-line)); border-radius: var(--radius-lg, 12px); background: var(--bg-panel, var(--chat-surface)); color: var(--text-primary, var(--chat-text)); box-shadow: var(--shadow-modal, 0 24px 56px rgba(0, 0, 0, 0.35)); }
.agent-detail-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 52px; padding: 11px 14px 11px 16px; border-bottom: 1px solid var(--border-subtle, var(--chat-line)); background: var(--bg-chrome, var(--chat-surface)); }
.agent-detail-title-group { min-width: 0; flex: 1 1 auto; display: grid; gap: 2px; }
.agent-detail-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; min-width: 0; }
.agent-detail-head strong { font-size: var(--font-lg, 14px); font-weight: 600; line-height: 1.35; color: var(--text-primary, var(--chat-text)); }
.agent-detail-meta { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 5px; font-variant-numeric: tabular-nums; }
.agent-detail-pill { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border: 1px solid var(--border-subtle, var(--chat-line)); border-radius: 999px; background: var(--bg-track, var(--chat-elevated)); color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-xs, 11px); line-height: 1; white-space: nowrap; }
.agent-detail-source { margin: 0; font-size: var(--font-sm, 12px); color: var(--text-secondary, var(--chat-muted)); line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agent-detail-actions { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 10px; }
.agent-detail-options { display: inline-flex; align-items: center; gap: 10px; color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-sm, 12px); line-height: 1.4; }
.agent-detail-feedback { color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-xs, 11px); white-space: nowrap; }
.agent-detail-wrap { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; cursor: pointer; user-select: none; white-space: nowrap; transition: background-color 130ms ease, color 130ms ease; }
.agent-detail-wrap:hover { background: var(--bg-hover, var(--chat-hover)); color: var(--text-primary, var(--chat-text)); }
.agent-detail-options input { appearance: auto; flex: none; width: 14px; height: 14px; margin: 0; padding: 0; accent-color: var(--control-check, #64748b); }
.agent-detail-divider { width: 1px; height: 14px; background: var(--border-default, var(--chat-line)); flex: none; }
.agent-detail-icon { display: inline-grid; place-items: center; flex: 0 0 28px; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; color: var(--text-secondary, var(--chat-muted)); background: transparent; cursor: pointer; }
.agent-detail-icon:hover:not(:disabled) { background: var(--bg-hover, var(--chat-hover)); color: var(--text-primary, var(--chat-text)); }
.agent-detail-icon:focus-visible, .agent-detail-options input:focus-visible, .agent-detail-body:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: -2px; }
.agent-detail-body { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; padding: 14px 16px 16px; scrollbar-width: thin; scrollbar-color: var(--text-muted, var(--chat-muted)) transparent; }
.agent-detail-section { margin-bottom: 16px; min-width: 0; }
.agent-detail-section:last-child { margin-bottom: 0; }
.agent-detail-section > header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-sm, 12px); line-height: 1.4; }
.agent-detail-section pre { box-sizing: border-box; margin: 0; padding: 12px; width: 100%; max-width: 100%; overflow: auto; border: 1px solid var(--border-subtle, var(--chat-line)); border-radius: 8px; background: var(--chat-code, var(--bg-canvas)); color: var(--text-primary, var(--chat-text)); font: var(--font-sm, 12px)/1.55 var(--font-mono); white-space: pre; scrollbar-width: thin; }
.agent-detail-section pre.is-wrapped { white-space: pre-wrap; overflow-wrap: anywhere; }
.agent-detail-empty { margin: 0; padding: 12px; color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-sm, 12px); line-height: 1.4; }
@media (max-width: 480px) { .agent-detail-backdrop { padding: 12px; } .agent-detail-dialog { max-height: calc(100dvh - 24px); } }
</style>
