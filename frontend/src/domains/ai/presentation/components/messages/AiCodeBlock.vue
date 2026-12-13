<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import UiIcon from '../../../../../shared/ui/UiIcon.vue'
import AiCodeText from './AiCodeText.vue'
import { useCopyFeedback } from './useCopyFeedback'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  content: string
  label?: string
  kind?: 'command' | 'output' | 'code'
  flat?: boolean
  full?: boolean
  emptyText?: string
}>(), {
  label: '代码',
  kind: 'code',
  flat: false,
  full: false,
  emptyText: '无输出'
})

const { copyFeedback, copyText } = useCopyFeedback()
const previewOpen = ref(false)
const previewWrap = ref(false)
const codeBlock = ref<HTMLElement | null>(null)
const codeContent = ref<HTMLElement | null>(null)
const commandClipped = ref(false)
const previewTheme = ref<Record<string, string>>({})
const previewDialog = ref<HTMLElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
let returnFocus: HTMLElement | null = null
const copyLabel = computed(() => copyFeedback.value || `复制${props.label}`)
const expandLabel = computed(() => `展开${props.label}`)
const lineCount = computed(() => props.content ? props.content.trimEnd().split('\n').length : 0)
let contentObserver: ResizeObserver | undefined

function measurePreview() {
  const element = codeContent.value
  commandClipped.value = props.kind === 'command' && !props.full && Boolean(element && element.scrollHeight > element.clientHeight + 1)
}

function copySelection(event: ClipboardEvent) {
  const element = event.currentTarget as HTMLElement | null
  const selection = document.getSelection()
  if (!event.clipboardData || !element || !selection || selection.isCollapsed || selection.rangeCount !== 1) return
  const range = selection.getRangeAt(0)
  if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return
  // Preserve selected source text without line numbers or grid-generated separators.
  event.clipboardData.setData('text/plain', range.toString())
  event.preventDefault()
}

onMounted(() => {
  contentObserver = new ResizeObserver(measurePreview)
  if (codeContent.value) contentObserver.observe(codeContent.value)
  measurePreview()
})

watch([codeContent, () => props.content, () => props.full, () => props.kind], () => {
  contentObserver?.disconnect()
  if (codeContent.value) contentObserver?.observe(codeContent.value)
  measurePreview()
}, { flush: 'post' })

async function openPreview() {
  returnFocus = document.activeElement as HTMLElement | null
  if (codeBlock.value) {
    const style = getComputedStyle(codeBlock.value)
    // Teleported dialogs retain the active workbench theme outside the panel.
    const tokens = ['--chat-text', '--chat-muted', '--chat-surface', '--chat-subtle', '--chat-line', '--chat-accent', '--workbench-action-bg', '--workbench-action-hover', '--workbench-action-active', '--workbench-action-text', '--workbench-action-border', '--workbench-text', '--workbench-muted', '--workbench-panel', '--workbench-panel-strong', '--workbench-line', '--workbench-accent', '--font-mono']
    previewTheme.value = Object.fromEntries(tokens.map((token) => [token, style.getPropertyValue(token).trim()]).filter(([, value]) => value))
  }
  previewWrap.value = props.kind === 'command'
  previewOpen.value = true
  await nextTick()
  closeButton.value?.focus()
}

function closePreview() {
  previewOpen.value = false
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
  returnFocus = null
}

function handleDialogKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closePreview()
    return
  }
  if (event.key !== 'Tab') return
  const elements = [...(previewDialog.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]') ?? [])]
  const first = elements[0]
  const last = elements[elements.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

onBeforeUnmount(() => {
  contentObserver?.disconnect()
  if (previewOpen.value && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
})
</script>

<template>
  <section ref="codeBlock" v-bind="$attrs" class="tool-code" :class="[{ 'tool-code-flat': flat, 'tool-code-full': full }, `tool-code-${kind}`]" :aria-label="label">
    <div class="tool-code-toolbar">
      <div class="tool-code-meta">
        <span class="tool-code-label">{{ label }}</span>
        <span v-if="kind === 'output' && lineCount > 1" class="tool-code-line-count">{{ lineCount }} 行</span>
        <slot name="meta" />
      </div>
      <div class="tool-code-actions">
        <span class="tool-code-feedback" role="status" aria-live="polite">{{ copyFeedback }}</span>
        <button class="tool-code-icon" type="button" :title="copyLabel" :aria-label="copyLabel" :disabled="!content" @click="copyText(content)">
          <UiIcon name="copy" size="14" />
        </button>
        <button v-if="content" class="tool-code-icon" type="button" :title="expandLabel" :aria-label="expandLabel" @click="openPreview">
          <UiIcon name="maximize" size="14" />
        </button>
        <slot name="actions" />
      </div>
    </div>
    <div class="tool-code-body">
      <pre v-if="content" class="tool-code-content" ref="codeContent" tabindex="0" :aria-label="`${label}内容`" @copy="copySelection"><AiCodeText :content="content" :line-numbers="kind !== 'output'" :wrap="kind === 'command'" /></pre>
      <p v-else class="tool-code-empty">{{ emptyText }}</p>
    </div>
    <button v-if="commandClipped" class="tool-code-more" type="button" @click="openPreview"><span>查看完整{{ label }}</span><UiIcon name="arrow-right" size="13" /></button>
  </section>

  <Teleport to="body">
    <Transition name="dialog-motion">
    <div v-if="previewOpen" class="tool-preview-backdrop" :style="previewTheme" @click.self="closePreview">
      <section ref="previewDialog" class="tool-preview-dialog" role="dialog" aria-modal="true" :aria-label="`${label}详情`" @keydown="handleDialogKey">
        <header class="tool-preview-header">
          <div class="tool-preview-title">
            <strong>{{ label }}详情</strong>
            <span class="tool-preview-count">{{ lineCount }} 行</span>
          </div>
          <div class="tool-preview-actions">
            <span v-if="copyFeedback" class="tool-preview-feedback" role="status" aria-live="polite">{{ copyFeedback }}</span>
            <label class="tool-preview-wrap"><input v-model="previewWrap" type="checkbox"><span>自动换行</span></label>
            <slot name="preview-actions" :close="closePreview" />
            <button class="tool-code-icon" type="button" :title="copyLabel" :aria-label="copyLabel" @click="copyText(content)">
              <UiIcon name="copy" size="14" />
            </button>
            <span class="tool-preview-divider" aria-hidden="true" />
            <button ref="closeButton" class="tool-code-icon" type="button" title="关闭" aria-label="关闭" @click="closePreview">
              <UiIcon name="close" size="15" />
            </button>
          </div>
        </header>
        <div class="tool-preview-body">
          <pre class="tool-preview-content" :class="{ 'is-wrapped': previewWrap }" tabindex="0" @copy="copySelection"><AiCodeText :content="content" :line-numbers="kind !== 'output'" :wrap="previewWrap" /></pre>
        </div>
      </section>
    </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.tool-code {
  --code-line-background: var(--chat-surface, var(--workbench-panel));
  min-width: 0;
  width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid var(--chat-line, var(--workbench-line));
  border-radius: var(--ai-card-radius);
  background: var(--chat-surface, var(--workbench-panel));
  color: var(--chat-text, var(--workbench-text));
  letter-spacing: 0;
}
.tool-code-flat { border: 0; border-radius: 0; }
.tool-code-body, .tool-preview-body { min-width: 0; padding: var(--code-block-inset, 12px); }
.tool-code-toolbar { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 36px; padding: 4px var(--code-block-inset, 12px); border-bottom: 1px solid var(--chat-line, var(--workbench-line)); background: var(--chat-elevated, var(--chat-surface, var(--workbench-panel-strong))); }
.tool-code-meta, .tool-code-actions { display: flex; align-items: center; flex-wrap: nowrap; gap: 7px; min-width: 0; }
.tool-code-meta { min-height: 28px; line-height: var(--ai-leading-ui); }
.tool-code-meta .ui-icon, .tool-code-actions .ui-icon { display: block; flex: 0 0 auto; }
.tool-code-actions { position: relative; flex: 0 0 auto; justify-content: flex-end; gap: 3px; }
.tool-code-label { min-width: 0; color: var(--chat-muted, var(--workbench-muted)); font-size: var(--ai-font-ui); font-weight: var(--ai-weight-medium); line-height: var(--ai-leading-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tool-code-line-count { color: var(--chat-muted, var(--workbench-muted)); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); font-variant-numeric: tabular-nums; white-space: nowrap; }
.tool-code-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 28px; padding: 0; border: 0; border-radius: 4px; color: var(--chat-muted, var(--workbench-muted)); background: transparent; cursor: pointer; }
.tool-code-icon:hover:not(:disabled) { background: var(--chat-line, var(--workbench-line)); color: var(--chat-text, var(--workbench-text)); }
.tool-code-icon:disabled { opacity: .4; cursor: default; }
.tool-code-icon:focus-visible, .tool-code-more:focus-visible, .tool-code-content:focus-visible, .tool-preview-content:focus-visible { outline: 2px solid var(--focus-border, var(--border-strong)); outline-offset: -2px; }
.tool-code-content:focus-visible, .tool-preview-content:focus-visible { outline-offset: 2px; }
.tool-code-feedback { position: absolute; bottom: -22px; right: 0; z-index: 1; padding: 1px 6px; border-radius: 3px; background: var(--chat-text, var(--workbench-text)); color: var(--chat-surface, var(--workbench-panel-strong)); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); white-space: nowrap; pointer-events: none; }
.tool-code-feedback:empty { display: none; }
.tool-code-content, .tool-preview-content { margin: 0; padding: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--chat-muted, #8d98a5) 58%, transparent) transparent; scrollbar-gutter: stable; tab-size: 4; font-family: var(--font-mono, 'JetBrains Mono', Consolas, monospace); font-size: var(--ai-font-ui); font-weight: var(--ai-weight-normal); line-height: var(--ai-leading-ui); white-space: pre; letter-spacing: 0; }
.tool-step-error-detail { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--chat-muted, #8d98a5) 58%, transparent) transparent; scrollbar-gutter: stable; }
.tool-code-content::-webkit-scrollbar, .tool-preview-content::-webkit-scrollbar, .tool-step-error-detail::-webkit-scrollbar { width: 10px; height: 10px; }
.tool-code-content::-webkit-scrollbar-track, .tool-preview-content::-webkit-scrollbar-track, .tool-step-error-detail::-webkit-scrollbar-track { background: transparent; }
.tool-code-content::-webkit-scrollbar-thumb, .tool-preview-content::-webkit-scrollbar-thumb, .tool-step-error-detail::-webkit-scrollbar-thumb { min-height: 32px; border: 3px solid transparent; border-radius: 999px; background: color-mix(in srgb, var(--chat-muted, #8d98a5) 58%, transparent); background-clip: padding-box; }
.tool-code-content::-webkit-scrollbar-thumb:hover, .tool-preview-content::-webkit-scrollbar-thumb:hover, .tool-step-error-detail::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--chat-text, #22272d) 42%, transparent); background-clip: padding-box; }
.tool-code-content::-webkit-scrollbar-corner, .tool-preview-content::-webkit-scrollbar-corner, .tool-step-error-detail::-webkit-scrollbar-corner { background: transparent; }
.tool-code-content { max-height: 216px; }
.tool-code-command .tool-code-content, .tool-code-output { background: var(--chat-surface, var(--workbench-panel-strong)); }
/* Spacing stays outside the scroll viewport, preserving four complete preview lines. */
.tool-code-command .tool-code-content { white-space: pre-wrap; overflow-wrap: anywhere; max-height: calc(var(--ai-leading-ui) * 4); }
.tool-code-full .tool-code-content { max-height: none; }
.tool-code-more { display: flex; align-items: center; gap: 5px; width: 100%; height: 30px; padding: 0 var(--code-block-inset, 12px); border: 0; border-radius: 0; background: transparent; color: var(--chat-muted, var(--workbench-muted)); font-size: var(--ai-font-ui); text-align: left; line-height: var(--ai-leading-ui); }
.tool-code-more:hover { background: var(--chat-hover, var(--workbench-panel)); color: var(--chat-text, var(--workbench-text)); }
.tool-code-empty { margin: 0; padding: 0; color: var(--chat-muted, var(--workbench-muted)); font-size: var(--ai-font-ui); line-height: var(--ai-leading-ui); }
.tool-preview-backdrop { position: fixed; inset: 0; z-index: 2200; display: grid; place-items: center; padding: 24px; background: var(--backdrop-scrim, rgba(15, 23, 42, 0.34)); backdrop-filter: blur(6px); }
.tool-preview-dialog { --code-line-background: var(--bg-panel, var(--chat-surface, var(--workbench-panel-strong))); display: flex; flex-direction: column; width: min(920px, 100%); max-height: min(760px, calc(100dvh - 48px)); min-width: 0; overflow: hidden; border: 1px solid var(--border-default, var(--chat-line, var(--workbench-line))); border-radius: var(--radius-lg, 12px); background: var(--bg-panel, var(--chat-surface, var(--workbench-panel-strong))); color: var(--text-primary, var(--chat-text, var(--workbench-text))); box-shadow: var(--shadow-modal, 0 24px 56px rgba(0, 0, 0, 0.35)); }
.tool-preview-header { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 48px; padding: 10px 14px 10px 16px; border-bottom: 1px solid var(--border-subtle, var(--chat-line, var(--workbench-line))); background: var(--bg-chrome, var(--chat-surface, var(--workbench-panel-strong))); }
.tool-preview-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.tool-preview-header strong { min-width: 0; font-weight: 600; font-size: var(--font-lg, 14px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.35; }
.tool-preview-count { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border: 1px solid var(--border-subtle, var(--chat-line)); border-radius: 999px; background: var(--bg-track, var(--chat-elevated)); color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-xs, 11px); font-variant-numeric: tabular-nums; line-height: 1; }
.tool-preview-actions { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 8px; }
.tool-preview-feedback { color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-xs, 11px); white-space: nowrap; }
.tool-preview-wrap { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; color: var(--text-secondary, var(--chat-muted)); font-size: var(--font-sm, 12px); line-height: 1.4; cursor: pointer; user-select: none; white-space: nowrap; transition: background-color 130ms ease, color 130ms ease; }
.tool-preview-wrap:hover { background: var(--bg-hover, var(--chat-hover)); color: var(--text-primary, var(--chat-text)); }
.tool-preview-wrap input[type='checkbox'] { appearance: auto; display: inline-block; width: 14px; height: 14px; flex: 0 0 14px; margin: 0; padding: 0; border: 0; border-radius: 2px; background: transparent; box-shadow: none; accent-color: var(--control-check, #64748b); }
.tool-preview-divider { width: 1px; height: 14px; background: var(--border-default, var(--chat-line)); flex: none; }
.tool-preview-body { display: flex; flex: 0 1 auto; min-height: 0; overflow: hidden; }
.tool-preview-content { flex: 1; min-width: 0; min-height: 80px; overscroll-behavior: contain; }
.tool-preview-content.is-wrapped { white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 480px) {
  .tool-preview-backdrop { padding: 12px; }
  .tool-preview-dialog { max-height: calc(100dvh - 24px); }
}
</style>
